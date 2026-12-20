import type {
  FunctionResponse,
  LiveServerMessage,
  Session,
  ToolListUnion,
} from '@google/genai';
import type { AskCompanionPayload, LanguageCode, MobilityProfile } from '@accesspulse/shared';
import {
  analyzeVisionSnapshot,
  askFallback,
  mintLiveToken,
  type LiveTokenResponse,
} from '../lib/api';
import {
  BlobMicRecorder,
  LIVE_INPUT_SAMPLE_RATE,
  PcmMicRecorder,
  PcmPlaybackQueue,
  isPcmAudioSupported,
  playBase64Audio,
  stopHtmlAudio,
} from './audio';
import { detectBargeInCommand, speakWithFallback, stopSpeaking } from './speech';
import { executeLiveToolCall, type VoiceCitations } from './tools';

export type LiveConnectionState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'speaking'
  | 'fallback'
  | 'error';

export type VoiceMode = 'live' | 'fallback';

export interface LiveSessionStatus {
  state: LiveConnectionState;
  mode: VoiceMode;
  turnId: number;
  transcript: string;
  caption: string;
  lastAnswer: string;
  citations: VoiceCitations;
  companion?: AskCompanionPayload;
  error?: string;
}

export interface AccessPulseLiveClientOptions {
  language: LanguageCode;
  profile: MobilityProfile;
  placeId?: string;
  handsFree?: boolean;
  onStatus: (status: LiveSessionStatus) => void;
}

const MAX_RECONNECT_ATTEMPTS = 2;

export class AccessPulseLiveClient {
  private language: LanguageCode;
  private profile: MobilityProfile;
  private placeId?: string;
  private handsFree: boolean;
  private onStatus: (status: LiveSessionStatus) => void;

  private state: LiveConnectionState = 'idle';
  private mode: VoiceMode = 'live';
  private turnId = 0;
  private transcript = '';
  private caption = '';
  private lastAnswer = '';
  private citations: VoiceCitations = {};
  private companion?: AskCompanionPayload;
  private error?: string;

  private session: Session | null = null;
  private tokenData: LiveTokenResponse | null = null;
  private resumeHandle: string | null = null;
  private reconnectAttempts = 0;
  private intentionallyClosed = false;
  private liveAvailable = true;
  private pendingTurnAnswer = '';
  private pendingTurnTranscript = '';
  private lastBargeInText = '';

  private pcmMic = new PcmMicRecorder();
  private blobMic = new BlobMicRecorder();
  private playback: PcmPlaybackQueue;
  private disposed = false;

  constructor(options: AccessPulseLiveClientOptions) {
    this.language = options.language;
    this.profile = options.profile;
    this.placeId = options.placeId;
    this.handsFree = options.handsFree ?? false;
    this.onStatus = options.onStatus;

    this.playback = new PcmPlaybackQueue(() => {
      if (this.disposed) return;
      if (this.state === 'speaking') {
        this.setState(this.session && this.mode === 'live' ? 'listening' : 'idle');
      }
    });
  }

  updateContext(next: {
    language: LanguageCode;
    profile: MobilityProfile;
    placeId?: string;
    handsFree?: boolean;
  }): void {
    const contextChanged =
      this.language !== next.language ||
      this.profile.preset !== next.profile.preset ||
      JSON.stringify(this.profile.thresholds) !== JSON.stringify(next.profile.thresholds) ||
      this.placeId !== next.placeId;

    this.language = next.language;
    this.profile = next.profile;
    this.placeId = next.placeId;
    if (typeof next.handsFree === 'boolean') {
      this.handsFree = next.handsFree;
    }

    // Close stale Live session if language or profile changed so the next turn mints a fresh token
    if (contextChanged && this.session) {
      this.closeLiveSessionOnly();
      this.resumeHandle = null;
      this.tokenData = null;
    }
  }

  private emit(): void {
    if (this.disposed) return;
    this.onStatus({
      state: this.state,
      mode: this.mode,
      turnId: this.turnId,
      transcript: this.transcript,
      caption: this.caption,
      lastAnswer: this.lastAnswer,
      citations: { ...this.citations },
      ...(this.companion ? { companion: this.companion } : {}),
      ...(this.error ? { error: this.error } : {}),
    });
  }

  private setState(next: LiveConnectionState, error?: string): void {
    this.state = next;
    this.error = error;
    this.emit();
  }

  private mergeCitations(next: VoiceCitations): void {
    if (next.placeId || next.entranceId || next.findingId) {
      this.citations = {
        ...this.citations,
        ...(next.placeId ? { placeId: next.placeId } : {}),
        ...(next.entranceId ? { entranceId: next.entranceId } : {}),
        ...(next.findingId ? { findingId: next.findingId } : {}),
      };
      this.emit();
    }
  }

  private async connectWithApiVersion(
    token: LiveTokenResponse,
    apiVersion: 'v1beta' | 'v1alpha',
  ): Promise<Session> {
    const { GoogleGenAI, Modality } = await import('@google/genai');
    const ai = new GoogleGenAI({
      apiKey: token.token,
      httpOptions: { apiVersion },
    });

    const wrappedTools: ToolListUnion | undefined =
      Array.isArray(token.tools) && token.tools.length > 0
        ? (token.tools as Array<Record<string, unknown>>).every(
            (item) => 'functionDeclarations' in item,
          )
          ? (token.tools as ToolListUnion)
          : ([{ functionDeclarations: token.tools }] as ToolListUnion)
        : undefined;

    const session = await ai.live.connect({
      model: token.model,
      config: {
        responseModalities: [Modality.AUDIO],
        ...(token.systemInstruction ? { systemInstruction: token.systemInstruction } : {}),
        ...(wrappedTools ? { tools: wrappedTools } : {}),
        contextWindowCompression: {
          slidingWindow: {},
        },
        sessionResumption: this.resumeHandle ? { handle: this.resumeHandle } : {},
        inputAudioTranscription: {},
        outputAudioTranscription: {},
      },
      callbacks: {
        onopen: () => {
          this.reconnectAttempts = 0;
        },
        onmessage: (message: LiveServerMessage) => {
          void this.handleServerMessage(message);
        },
        onerror: (event: ErrorEvent) => {
          if (this.intentionallyClosed || this.disposed) return;
          const msg = event.message || 'Live voice connection error';
          void this.switchToFallback(msg);
        },
        onclose: () => {
          this.session = null;
          if (this.intentionallyClosed || this.disposed) return;
          if (this.resumeHandle && this.reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
            void this.reconnectLiveSession();
          } else {
            this.mode = 'fallback';
            this.liveAvailable = false;
            this.setState('fallback');
          }
        },
      },
    });

    return session;
  }

  private async connectWithVersionFallback(token: LiveTokenResponse): Promise<Session> {
    // Backend mints ephemeral tokens on v1alpha; try v1alpha first, then fall back to v1beta.
    try {
      return await this.connectWithApiVersion(token, 'v1alpha');
    } catch {
      return await this.connectWithApiVersion(token, 'v1beta');
    }
  }

  private async ensureLiveSession(): Promise<Session> {
    if (this.session) return this.session;

    const token = await mintLiveToken({
      language: this.language,
      profile: this.profile,
      ...(this.placeId ? { placeId: this.placeId } : {}),
    });
    this.tokenData = token;

    this.session = await this.connectWithVersionFallback(token);
    return this.session;
  }

  private async reconnectLiveSession(): Promise<void> {
    this.reconnectAttempts++;
    this.setState('connecting');
    try {
      let token =
        this.tokenData ??
        (await mintLiveToken({
          language: this.language,
          profile: this.profile,
          ...(this.placeId ? { placeId: this.placeId } : {}),
        }));
      this.tokenData = token;
      try {
        this.session = await this.connectWithVersionFallback(token);
      } catch {
        // Cached ephemeral token may be expired or single-use; mint one fresh token before falling back.
        token = await mintLiveToken({
          language: this.language,
          profile: this.profile,
          ...(this.placeId ? { placeId: this.placeId } : {}),
        });
        this.tokenData = token;
        this.session = await this.connectWithVersionFallback(token);
      }
      if (this.handsFree) {
        await this.startPcmMicStreaming();
      }
      this.setState('listening');
    } catch {
      await this.switchToFallback('Live voice reconnecting failed. Switched to fallback mode.');
    }
  }

  private async handleServerMessage(message: LiveServerMessage): Promise<void> {
    if (this.disposed) return;

    if (message.sessionResumptionUpdate?.resumable && message.sessionResumptionUpdate.newHandle) {
      this.resumeHandle = message.sessionResumptionUpdate.newHandle;
    }

    if (message.goAway && !this.intentionallyClosed) {
      if (this.reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
        this.closeLiveSessionOnly();
        void this.reconnectLiveSession();
        return;
      }
      await this.switchToFallback('Live session closing. Switched to fallback mode.');
      return;
    }

    if (message.toolCall?.functionCalls?.length) {
      const functionResponses: FunctionResponse[] = [];
      for (const call of message.toolCall.functionCalls) {
        const name = call.name ?? '';
        const args = (call.args ?? {}) as Record<string, unknown>;
        const result = await executeLiveToolCall(name, args, this.profile, this.placeId);
        this.mergeCitations(result.citations);
        functionResponses.push({
          ...(call.id ? { id: call.id } : {}),
          name,
          response: result.response,
        });
      }
      try {
        this.session?.sendToolResponse({ functionResponses });
      } catch {
        // Ignore if session closed while awaiting tool call
      }
    }

    const content = message.serverContent;
    if (!content) return;

    if (content.interrupted) {
      this.playback.stop();
      this.pendingTurnAnswer = '';
      if (this.session) this.setState('listening');
      return;
    }

    if (content.inputTranscription?.text) {
      const chunk = content.inputTranscription.text;
      this.pendingTurnTranscript = `${this.pendingTurnTranscript}${chunk}`;
      this.transcript = this.pendingTurnTranscript.trim();
      this.emit();

      const cmd = detectBargeInCommand(this.transcript);
      if (cmd && this.transcript !== this.lastBargeInText) {
        this.lastBargeInText = this.transcript;
        if (cmd === 'stop') {
          this.stopSpeaking();
          return;
        }
        if (cmd === 'repeat') {
          void this.repeatLast();
          return;
        }
      }
    }

    if (content.outputTranscription?.text) {
      if (!this.pendingTurnAnswer) {
        this.turnId += 1;
      }
      this.pendingTurnAnswer = `${this.pendingTurnAnswer}${content.outputTranscription.text}`;
      this.caption = this.pendingTurnAnswer.trim();
      this.lastAnswer = this.caption;
      this.emit();
    }

    const parts = content.modelTurn?.parts ?? [];
    for (const part of parts) {
      const inlineData = part.inlineData;
      if (inlineData?.data && inlineData.mimeType?.startsWith('audio/pcm')) {
        if (this.state !== 'speaking') {
          this.setState('speaking');
        }
        this.playback.enqueueBase64Pcm(inlineData.data);
      } else if (part.text && !content.outputTranscription?.text) {
        if (!this.pendingTurnAnswer) {
          this.turnId += 1;
        }
        this.pendingTurnAnswer = `${this.pendingTurnAnswer}${part.text}`;
        this.caption = this.pendingTurnAnswer.trim();
        this.lastAnswer = this.caption;
        this.emit();
      }
    }

    if (content.turnComplete) {
      if (this.pendingTurnAnswer.trim()) {
        this.lastAnswer = this.pendingTurnAnswer.trim();
        this.caption = this.lastAnswer;
      }
      this.pendingTurnAnswer = '';
      this.pendingTurnTranscript = '';
      this.lastBargeInText = '';
      if (!this.playback.isPlaying) {
        this.setState(this.handsFree && this.session ? 'listening' : 'idle');
      }
    }
  }

  private async startPcmMicStreaming(): Promise<void> {
    await this.pcmMic.start((base64Pcm16) => {
      if (!this.session) return;
      try {
        this.session.sendRealtimeInput({
          audio: {
            data: base64Pcm16,
            mimeType: `audio/pcm;rate=${LIVE_INPUT_SAMPLE_RATE}`,
          },
        });
      } catch {
        // Ignore transient send failures right as session closes
      }
    });
  }

  private closeLiveSessionOnly(): void {
    const active = this.session;
    this.session = null;
    if (active) {
      try {
        active.close();
      } catch {
        // ignore
      }
    }
  }

  private async switchToFallback(reason?: string): Promise<void> {
    this.liveAvailable = false;
    this.mode = 'fallback';
    this.pcmMic.stop();
    this.closeLiveSessionOnly();
    this.setState('fallback', reason);
  }

  async startListening(): Promise<void> {
    this.intentionallyClosed = false;
    this.stopSpeaking();
    this.error = undefined;
    this.pendingTurnTranscript = '';
    this.pendingTurnAnswer = '';
    this.turnId += 1;
    this.lastBargeInText = '';
    this.citations = {};
    this.companion = undefined;

    await this.playback.resume();

    if (this.liveAvailable && isPcmAudioSupported()) {
      this.setState('connecting');
      try {
        await this.ensureLiveSession();
        await this.startPcmMicStreaming();
        this.mode = 'live';
        this.setState('listening');
        return;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Live voice unavailable';
        await this.switchToFallback(message);
      }
    } else {
      this.mode = 'fallback';
    }

    // Automatic Push-to-Talk MediaRecorder fallback
    if (BlobMicRecorder.isSupported()) {
      try {
        await this.blobMic.start();
        this.setState('listening');
        return;
      } catch (err) {
        this.setState(
          'error',
          err instanceof Error ? err.message : 'Microphone permission denied',
        );
        return;
      }
    }

    this.setState('fallback', 'Voice recording unavailable. Please type your question below.');
  }

  async stopListening(): Promise<void> {
    if (this.mode === 'live' && this.session) {
      this.pcmMic.stop();
      try {
        this.session.sendRealtimeInput({ audioStreamEnd: true });
      } catch {
        // ignore
      }
      if (!this.playback.isPlaying && this.state === 'listening') {
        this.setState('idle');
      }
      return;
    }

    // Fallback MediaRecorder submission
    if (this.blobMic.isRecording) {
      this.setState('connecting');
      const blob = await this.blobMic.stop();
      if (!blob) {
        this.setState('fallback');
        return;
      }
      await this.submitFallbackAudio(blob);
      return;
    }

    this.setState(this.mode === 'fallback' ? 'fallback' : 'idle');
  }

  async sendTextQuery(queryText: string): Promise<void> {
    const clean = queryText.trim();
    if (!clean) return;

    this.transcript = clean;
    this.error = undefined;
    this.emit();

    const cmd = detectBargeInCommand(clean);
    if (cmd === 'stop') {
      this.stopSpeaking();
      return;
    }
    if (cmd === 'repeat') {
      await this.repeatLast();
      return;
    }

    this.stopSpeaking();
    this.turnId += 1;
    this.caption = '';
    this.citations = {};
    this.companion = undefined;

    if (this.mode === 'live' && this.session) {
      try {
        this.pendingTurnAnswer = '';
        this.session.sendRealtimeInput({ text: clean });
        this.setState('connecting');
        return;
      } catch {
        await this.switchToFallback('Live connection lost. Using fallback mode.');
      }
    }

    await this.submitFallbackText(clean);
  }

  async sendCameraSnapshot(
    imageBase64: string,
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
    question?: string,
  ): Promise<void> {
    const cleanBase64 = imageBase64.replace(/^data:[^;,]+;base64,/i, '').trim();
    if (!cleanBase64) return;

    const cleanQuestion = question?.trim();
    this.stopSpeaking();
    this.turnId += 1;
    this.error = undefined;
    this.caption = '';
    this.citations = {};
    this.companion = undefined;
    this.transcript = cleanQuestion || 'Camera snapshot shared';
    this.emit();

    if (this.session && this.mode === 'live') {
      try {
        this.pendingTurnAnswer = '';
        this.session.sendRealtimeInput({
          media: {
            data: cleanBase64,
            mimeType,
          },
        });
        const t = this.profile.thresholds;
        const promptLines = [
          `Camera snapshot from the traveler arriving now. Respond in ${this.language}.`,
          `Mobility profile: ${this.profile.preset} (maxStepCount=${t.maxStepCount}, maxStepHeightCm=${t.maxStepHeightCm}, minWidthCm=${t.minWidthCm}, needsHandrails=${t.needsHandrails}, needsTactilePaving=${t.needsTactilePaving}).`,
          cleanQuestion
            ? `Question: ${cleanQuestion}`
            : 'In under 35 calm, honest words, describe immediate obstacles, surface safety, and whether the path looks usable.',
        ];
        this.session.sendClientContent({
          turns: [{ role: 'user', parts: [{ text: promptLines.join(' ') }] }],
          turnComplete: true,
        });
        this.setState('connecting');
        return;
      } catch {
        await this.switchToFallback('Live camera unavailable. Analyzing snapshot instead.');
      }
    }

    this.setState('connecting');
    try {
      const res = await analyzeVisionSnapshot({
        imageBase64: cleanBase64,
        mimeType,
        language: this.language,
        profile: this.profile,
        ...(cleanQuestion ? { question: cleanQuestion } : {}),
      });
      this.caption = res.answerText;
      this.lastAnswer = res.answerText;
      this.setState('speaking');
      await speakWithFallback({
        text: res.answerText,
        language: this.language,
        speechRate: this.profile.speechRate,
        onCaption: (text) => {
          this.caption = text;
          this.emit();
        },
        onStateChange: (s) => {
          if (s === 'idle' && this.state === 'speaking') {
            this.setState(this.mode === 'fallback' ? 'fallback' : 'idle');
          }
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to analyze camera snapshot';
      this.caption = message;
      this.setState('error', message);
    }
  }

  private async submitFallbackAudio(blob: Blob): Promise<void> {
    this.caption = '';
    this.citations = {};
    this.companion = undefined;
    this.setState('connecting');
    const formData = new FormData();
    const ext = blob.type.includes('mp4') ? 'm4a' : 'webm';
    formData.append('audio', blob, `question.${ext}`);
    formData.append('language', this.language);
    formData.append('profile', JSON.stringify(this.profile));
    formData.append('includeAudio', 'false');
    if (this.placeId) {
      formData.append('placeId', this.placeId);
    }

    try {
      const response = await askFallback(formData);
      await this.handleFallbackResponse(response);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to process voice question';
      this.caption = message;
      this.setState('error', message);
    }
  }

  private async submitFallbackText(queryText: string): Promise<void> {
    this.setState('connecting');
    try {
      const response = await askFallback({
        queryText,
        language: this.language,
        profile: this.profile,
        includeAudio: false,
        ...(this.placeId ? { placeId: this.placeId } : {}),
      });
      await this.handleFallbackResponse(response);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to answer right now';
      this.caption = message;
      this.setState('error', message);
    }
  }

  private async handleFallbackResponse(response: {
    transcript: string;
    answerText: string;
    audioBase64?: string;
    citedPlaceId?: string;
    citedEntranceId?: string;
    citedFindingId?: string;
    companion?: AskCompanionPayload;
  }): Promise<void> {
    if (response.transcript) {
      this.transcript = response.transcript;
    }
    this.lastAnswer = response.answerText;
    this.caption = response.answerText;
    this.companion = response.companion;
    this.mergeCitations({
      ...(response.citedPlaceId ? { placeId: response.citedPlaceId } : {}),
      ...(response.citedEntranceId ? { entranceId: response.citedEntranceId } : {}),
      ...(response.citedFindingId ? { findingId: response.citedFindingId } : {}),
    });

    const cmd = detectBargeInCommand(this.transcript);
    if (cmd === 'stop') {
      this.stopSpeaking();
      return;
    }

    this.setState('speaking');
    if (response.audioBase64) {
      try {
        await playBase64Audio(response.audioBase64, 'audio/wav', this.profile.speechRate);
        if (this.state === 'speaking') this.setState('fallback');
        return;
      } catch {
        // Fall through to TTS/Web Speech fallback
      }
    }

    await speakWithFallback({
      text: response.answerText,
      language: this.language,
      speechRate: this.profile.speechRate,
      onCaption: (text) => {
        this.caption = text;
        this.emit();
      },
      onStateChange: (s) => {
        if (s === 'idle' && this.state === 'speaking') {
          this.setState('fallback');
        }
      },
    });
  }

  stopSpeaking(): void {
    this.playback.stop();
    stopHtmlAudio();
    stopSpeaking();
    if (this.state === 'speaking') {
      this.setState(this.mode === 'fallback' ? 'fallback' : this.session ? 'listening' : 'idle');
    }
  }

  async repeatLast(): Promise<void> {
    if (!this.lastAnswer.trim()) return;
    await speakWithFallback({
      text: this.lastAnswer,
      language: this.language,
      speechRate: this.profile.speechRate,
      onCaption: (text) => {
        this.caption = text;
        this.emit();
      },
      onStateChange: (s) => {
        if (s === 'speaking') {
          this.setState('speaking');
        } else if (this.state === 'speaking') {
          this.setState(this.mode === 'fallback' ? 'fallback' : 'idle');
        }
      },
    });
  }

  dispose(): void {
    this.disposed = true;
    this.intentionallyClosed = true;
    this.pcmMic.stop();
    this.blobMic.cancel();
    this.playback.dispose();
    stopHtmlAudio();
    stopSpeaking();
    this.closeLiveSessionOnly();
  }
}
