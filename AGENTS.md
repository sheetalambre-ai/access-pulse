# AGENTS.md — AccessPulse Instructions for Coding Agents

Read [RULES.md](./RULES.md) and [docs/api.md](./docs/api.md) before making any changes.

## Quick Commands
- `npm run check` — Runs typecheck, unit/integration tests, and full build across all workspaces.
- `npm run dev` — Runs API (`:8080`) and Web (`:5173`, proxying `/api` and `/media`) concurrently.
- `npm run verify:models` — Smoke-tests candidate Gemini model IDs from `.env` against Google AI Studio.
- `npm run seed` — Resets `local-db/store.json` from `fixtures/places.json`.

## Hard Rules
1. Stay inside your assigned folder (see ownership table in `RULES.md`). Never edit `packages/shared/` or `docs/api.md` unless acting as the Integrator.
2. Never hardcode Gemini model IDs outside `apps/api/src/config/models.ts`.
3. Never commit secrets, `.env`, or API keys.
4. Preserve WCAG 2.2 AA gates on every UI change (`>= 48px` touch targets, `>= 4.5:1` contrast, icon + colour + text for verdicts, `aria-live` announcements, zero serious axe violations).
5. Run `npm run check` before reporting completion.
