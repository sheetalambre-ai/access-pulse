---
name: live-api
description: How AccessPulse integrates Gemini Live voice Q&A with ephemeral tokens, session management, and fallback.
---

# AccessPulse Gemini Live API Skill

## Security & Model Rules
- **Never ship `GEMINI_API_KEY` to the browser.** The server mints a short-lived ephemeral token via `POST /api/live-token`.
- Read the Live model ID from `MODEL_CONFIG.live` (`GEMINI_LIVE_MODEL`).
- Use `apiVersion: "v1beta"` when required by the `@google/genai` SDK for Live / TTS / Transcription features.

## Audio & Session Settings
- Input audio: 16 kHz PCM; Output audio: 24 kHz PCM; optional camera frames (Walk-it-with-me mode only): JPEG at up to 1 fps.
- Enable `contextWindowCompression` so audio-only sessions do not terminate at 15 min (or audio+video at 2 min).
- Enable `sessionResumption` and handle `GoAway` events to reconnect gracefully.
- Enable input and output transcription so **every spoken word is displayed as a live caption**.

## Grounded Function Tools
Wire the 4 tools defined in `docs/api.md`:
1. `find_place(query)`
2. `get_place_summary(placeId)`
3. `get_entrance_details(entranceId)`
4. `get_finding(findingId)`

Always enforce `prompts/live-voice-system.md`: <25 words first reply, user's language (`en` / `hi` / `mr`), stop/repeat barge-in, never invent accessibility facts.

## Automatic Fallback
If the WebSocket fails to connect, loses network, or Live model quota is exhausted, transparently route the user's push-to-talk audio to `POST /api/ask-fallback` (Transcribe → tool-grounded answer → `gemini-3.8-flash-tts` audio) with zero loss of captioning or evidence linking.
