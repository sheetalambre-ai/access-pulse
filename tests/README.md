# Verification Suite (`tests/` — Owner: Agent E)

This folder is reserved for **Agent E (Verifier)**. Agent E has read-only access to application code and owns all automated E2E and accessibility verification.

## Planned Suites
1. `e2e/demo-script.spec.ts` — Playwright walkthrough on a `390x844` mobile viewport covering the full 4-step demo script:
   - Search/ask about Ruby Hall Clinic and verify wheelchair verdict (`Main Gate: Not usable`, `Gate 2: Usable with help`).
   - Switch profile to Low Vision and verify verdict updates.
   - Open Evidence view and confirm findings list + timestamps render cleanly.
   - Open Institution Report and confirm Harmonised Guidelines 2021 clauses + Sugamya Bharat handoff link render.
2. `a11y/routes.spec.ts` — `@axe-core/playwright` check on every route with **0 serious/critical violations** as a merge blocker.

See [skills/a11y-check/SKILL.md](../skills/a11y-check/SKILL.md) for the full manual and automated checklist.
