import type { LanguageCode } from '@accesspulse/shared';
import { speakText } from '../lib/api';
import {
  isHtmlAudioPaused,
  pauseHtmlAudio,
  playAudioBlob,
  resumeHtmlAudio,
  stopHtmlAudio,
} from './audio';

export type BargeInCommand = 'stop' | 'repeat' | null;

const STOP_PATTERNS = [
  'stop',
  'quiet',
  'be quiet',
  'shut up',
  'cancel',
  'रुको',
  'रुक जाओ',
  'बंद करो',
  'चुप',
  'थांबा',
  'थांब',
  'बंद करा',
];

const REPEAT_PATTERNS = [
  'repeat',
  'say that again',
  'say again',
  'again please',
  'दोहराओ',
  'फिर से बोलो',
  'फिर से कहो',
  'पुन्हा सांगा',
  'परत सांगा',
];

export function detectBargeInCommand(rawText: string): BargeInCommand {
  const normalized = rawText
    .trim()
    .toLowerCase()
    .replace(/[.,!?;:"'()।]+/g, ' ')
    .replace(/\s+/g, ' ');
  if (!normalized) return null;

  const words = normalized.split(' ');
  // Keep matching strict enough to avoid accidental hits inside long place queries.
  if (words.length <= 5) {
    if (
      STOP_PATTERNS.some(
        (phrase) => normalized === phrase || normalized.startsWith(`${phrase} `) || normalized.endsWith(` ${phrase}`),
      )
    ) {
      return 'stop';
    }
    if (
      REPEAT_PATTERNS.some(
        (phrase) => normalized === phrase || normalized.startsWith(`${phrase} `) || normalized.endsWith(` ${phrase}`),
      )
    ) {
      return 'repeat';
    }
  }
  return null;
}

const SPEECH_LANG_TAGS: Record<LanguageCode, string> = {
  en: 'en-IN',
  hi: 'hi-IN',
  mr: 'mr-IN',
};

let activeSpeechToken = 0;

export function stopSpeaking(): void {
  activeSpeechToken++;
  stopHtmlAudio();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

export function pauseSpeaking(): boolean {
  if (pauseHtmlAudio()) return true;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
        window.speechSynthesis.pause();
        return true;
      }
    } catch {
      // ignore
    }
  }
  return false;
}

export function resumeSpeaking(): boolean {
  if (resumeHtmlAudio()) return true;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
        return true;
      }
    } catch {
      // ignore
    }
  }
  return false;
}

export function isSpeakingPaused(): boolean {
  if (isHtmlAudioPaused()) return true;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      return window.speechSynthesis.paused;
    } catch {
      return false;
    }
  }
  return false;
}

function speakWithBrowserSynthesis(
  text: string,
  language: LanguageCode,
  speechRate: number,
  token: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve(false);
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      const targetTag = SPEECH_LANG_TAGS[language];
      utterance.lang = targetTag;
      utterance.rate = Math.min(1.5, Math.max(0.75, speechRate));

      const voices = window.speechSynthesis.getVoices();
      const exactVoice = voices.find((v) => v.lang.toLowerCase() === targetTag.toLowerCase());
      const prefixVoice = voices.find((v) =>
        v.lang.toLowerCase().startsWith(language.toLowerCase()),
      );
      if (exactVoice ?? prefixVoice) {
        utterance.voice = exactVoice ?? prefixVoice ?? null;
      }

      utterance.onend = () => resolve(token === activeSpeechToken);
      utterance.onerror = () => resolve(false);

      if (token !== activeSpeechToken) {
        resolve(false);
        return;
      }
      window.speechSynthesis.speak(utterance);
    } catch {
      resolve(false);
    }
  });
}

export interface SpeakWithFallbackOptions {
  text: string;
  language: LanguageCode;
  speechRate?: number;
  onCaption?: (text: string) => void;
  onStateChange?: (state: 'speaking' | 'idle') => void;
}

export interface SpeakWithFallbackResult {
  source: 'api' | 'browser' | 'caption-only' | 'cancelled';
}

/**
 * Calls POST /api/speak (cached Gemini TTS) and gracefully falls back to
 * Web Speech API speechSynthesis, always showing live text captions.
 */
export async function speakWithFallback({
  text,
  language,
  speechRate = 1.0,
  onCaption,
  onStateChange,
}: SpeakWithFallbackOptions): Promise<SpeakWithFallbackResult> {
  const cleanText = text.trim();
  if (!cleanText) return { source: 'cancelled' };

  stopSpeaking();
  const token = activeSpeechToken;

  onCaption?.(cleanText);
  onStateChange?.('speaking');

  try {
    const audioBlob = await speakText({
      text: cleanText,
      language,
      speechRate,
    });
    if (token !== activeSpeechToken) {
      return { source: 'cancelled' };
    }
    await playAudioBlob(audioBlob, speechRate);
    if (token === activeSpeechToken) onStateChange?.('idle');
    return { source: 'api' };
  } catch {
    if (token !== activeSpeechToken) {
      return { source: 'cancelled' };
    }
    const ok = await speakWithBrowserSynthesis(cleanText, language, speechRate, token);
    if (token === activeSpeechToken) onStateChange?.('idle');
    return { source: ok ? 'browser' : 'caption-only' };
  }
}
