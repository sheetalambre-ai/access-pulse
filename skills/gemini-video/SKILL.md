---
name: gemini-video
description: How AccessPulse analyses 60-90s entrance route videos with Gemini and extracts evidence frames.
---

# AccessPulse Gemini Video Analysis Skill

## Model & SDK Rules
- Read the model ID from `MODEL_CONFIG.video` (`apps/api/src/config/models.ts`, backed by `GEMINI_VIDEO_MODEL`). Never hardcode a model ID.
- Run `npm run verify:models` first to confirm availability on the configured `GEMINI_API_KEY`.
- Use the `@google/genai` SDK (never legacy `@google/generative-ai`).

## Upload & Frame Sampling
1. If video <= 20 MB, inline upload is supported; **prefer Files API (`ai.files.upload`)** for route videos and poll until `file.state === 'ACTIVE'`.
2. Set `videoMetadata.fps = 2` (default 1 fps can miss kerbs and single steps in walking videos).
3. Skip agentic video mode on 90-second clips to avoid extra latency.
4. Instruct Gemini to emit `MM:SS` timestamps and never describe or identify people/faces/number plates.

## Structured Output & Validation
1. Pass `prompts/video-analysis.md` as system instructions.
2. Convert or mirror `GeminiAnalysisOutputSchema` (`@accesspulse/shared`) as `responseSchema`.
3. Parse the returned JSON with `GeminiAnalysisOutputSchema.safeParse()`.
4. On failure, execute **exactly 1 targeted repair retry** supplying the Zod error message. If retry fails, mark audit `failed` with a clear retryable message.
5. Do **not** ask Gemini for a final usability verdict — verdicts come strictly from `computeVerdict()`.

## Frame Extraction
1. Probe actual video duration before seeking. Clamp `startSeconds` to `[0, duration - 0.1]`.
2. Extract one JPEG frame per finding with `ffmpeg` / `ffmpeg-static` into `frames/{auditId}/{findingId}.jpg`.
3. Save `estimate` measurements with explicit `basis` and `isMeasured: false` until a contributor confirms a measurement during review.
