/**
 * Gemini Live Voice Client boundary (Owner: Agent C).
 *
 * Planned responsibilities:
 * - Fetch ephemeral token from POST /api/live-token
 * - Stream 16 kHz PCM microphone audio & play 24 kHz PCM responses
 * - Route 4 function tools (find_place, get_place_summary, get_entrance_details, get_finding)
 * - Display live input/output captions
 * - Handle contextWindowCompression, sessionResumption, GoAway, stop/repeat barge-in
 * - Transparently fall back to POST /api/ask-fallback if WebSocket drops
 */
export type LiveConnectionState = 'idle' | 'connecting' | 'listening' | 'speaking' | 'fallback' | 'error';

export interface LiveSessionStatus {
  state: LiveConnectionState;
  transcript: string;
  caption: string;
  error?: string;
}
