# AccessPulse Engineering Rules & Agent Ownership

## Core Engineering Rules
1. **TypeScript strict mode** everywhere (`strict: true`, `noUncheckedIndexedAccess: true`). No `any` in shared contracts or API responses.
2. **Never hardcode Gemini model IDs** in logic. All model IDs live in `apps/api/src/config/models.ts` and come from environment variables (`GEMINI_*_MODEL`). Run `npm run verify:models` after configuring `.env`.
3. **Never commit secrets** or log API keys, tokens, or raw credentials. Reference env var names only.
4. **No unapproved dependencies.** List any new npm package in your plan/PR summary before installing it.
5. **Respect folder ownership boundaries.** Only edit files inside your assigned folder. Shared contracts (`packages/shared/`, `docs/api.md`) change **only through the Integrator**.
6. **Never modify source documents**: `AccessPulse research and product blueprint.pdf` and `AccessPulse pitch deck.pptx`.
7. **Deterministic verdicts only.** `computeVerdict()` in `@accesspulse/shared` is pure TypeScript — never ask an LLM to emit a final usability verdict.
8. **Verification gate**: Run `npm run check` (typecheck + tests + build) before marking any task complete.

## Specialist Agent Ownership Boundaries

| Owner | Assigned Folders / Files | Responsibilities |
|---|---|---|
| **Integrator (Lead)** | Root configs, `packages/shared/`, `docs/api.md`, `RULES.md`, `AGENTS.md`, `skills/`, `fixtures/`, `apps/api/src/server.ts`, `apps/api/src/config/`, `apps/web/src/App.tsx`, `apps/web/src/lib/`, `apps/web/src/components/`, `apps/web/src/styles/` | Frozen contracts, monorepo config, model registry, design system, merges at hours 6/12/18/24 |
| **Agent A — Video Pipeline** | `apps/api/src/analysis/`, `prompts/` | Files API upload, Gemini video call (`videoMetadata.fps = 2`, structured output), Zod validation + 1 repair retry, `ffmpeg-static` frame extraction, voice-note transcription |
| **Agent B — API, Data & Verdict** | `apps/api/src/routes/`, `apps/api/src/storage/`, `apps/api/src/verdict/`, `apps/api/src/services/` | Dual-mode storage (`local` JSON + `gcp` Firestore/GCS), REST routes matching `docs/api.md`, Places API (New), ephemeral Live token, cached TTS, fallback Ask, institution report, Cloud Run deploy |
| **Agent C — Ask, Profile & Voice UX** | `apps/web/src/onboarding/`, `apps/web/src/ask/`, `apps/web/src/live/` | First-run language & 6 presets + thresholds, Home Ask mic screen, Place screen + Google Maps baseline comparison, Gemini Live WebSocket client with 4 function tools + barge-in + PTT fallback |
| **Agent D — Capture, Review, Evidence & Report UX** | `apps/web/src/capture/`, `apps/web/src/review/`, `apps/web/src/evidence/`, `apps/web/src/report/` | Guided 90s 720p capture + upload + polling, Yes/No/Edit review cards + Publish, Evidence video player + tappable barrier timeline, Printable institution report + Sugamya Bharat handoff |
| **Agent E — Verifier** | `tests/` (read-only on app code) | Playwright E2E demo script at `390x844` viewport, `@axe-core/playwright` WCAG 2.2 AA audit on every route, keyboard/focus & `aria-live` checks |

## Non-Negotiable Accessibility Acceptance Gates (Block Merge if Failing)
- **WCAG 2.2 AA**: Contrast ratio `>= 4.5:1` for text (`>= 3:1` for large text/UI components).
- **axe-core**: `0` serious or critical violations on every route.
- **Touch targets**: Minimum `48px` (aim for `56px` on primary controls).
- **Semantic HTML & Screen Readers**: TalkBack/VoiceOver operable, logical focus order, visible `focus-visible` outlines, labelled controls, `aria-live` regions for spoken status updates.
- **No colour-only meaning**: Every verdict pairs colour + icon + explicit text word (plus optional vibration cue).
- **Zoom & Preferences**: Usable at `200%` text size; respects `prefers-reduced-motion` and `prefers-color-scheme: dark`.
- **Captions & Alternatives**: Every spoken output is shown as live text; every video is backed by a structured findings list.
- **Honest Uncertainty**: Say "I couldn't see the door clearly" / mark low confidence or "Estimated" rather than guessing. Show staleness warning after 90 days.

## Parallel Branch Workflow
- Each agent works on its own branch/worktree (`feat/agent-a-video`, `feat/agent-b-api`, `feat/agent-c-ask`, `feat/agent-d-capture`, `test/agent-e-verify`).
- Merge checkpoints into `main` at Hours 6, 12, 18, and 24 (Feature Freeze).
- Use `fixtures/places.json` and `fixtures/findings/*.json` so UI agents never block on live video analysis.
