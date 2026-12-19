/**
 * External Google services boundary (Owner: Agent B).
 *
 * Planned services:
 * - places-service.ts   : Places API (New) autocomplete & accessibilityOptions lookup
 * - live-token.ts       : Ephemeral Gemini Live token minting with pre-configured tools
 * - tts-service.ts      : Cached spoken summary generation via MODEL_CONFIG.tts
 * - fallback-ask.ts     : Push-to-talk transcription + tool-grounded reply + TTS fallback
 * - report-service.ts   : Institution report & Sugamya Bharat handoff payload builder
 */
export const SERVICES_READY = {
  placesApiNew: false,
  liveTokens: false,
  tts: false,
  askFallback: false,
} as const;
