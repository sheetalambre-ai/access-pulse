/**
 * Gemini Live Voice Client boundary (Owner: Agent C).
 */
export {
  AccessPulseLiveClient,
  type AccessPulseLiveClientOptions,
  type LiveConnectionState,
  type LiveSessionStatus,
  type VoiceMode,
} from './client';
export { useVoiceSession, type UseVoiceSessionOptions } from './useVoiceSession';
export {
  detectBargeInCommand,
  isSpeakingPaused,
  pauseSpeaking,
  resumeSpeaking,
  speakWithFallback,
  stopSpeaking,
  type BargeInCommand,
  type SpeakWithFallbackOptions,
  type SpeakWithFallbackResult,
} from './speech';
export {
  getOrCreateProfileUid,
  mergeVoicePrefs,
  readVoicePrefs,
  writeVoicePrefs,
  type VoicePrefs,
} from './prefs';
export { executeLiveToolCall, type VoiceCitations } from './tools';
