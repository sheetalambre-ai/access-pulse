---
name: a11y-check
description: WCAG 2.2 AA automated and manual accessibility verification checklist for AccessPulse.
---

# AccessPulse Accessibility Verification Skill

## Automated Gate (Agent E)
Run Playwright + `@axe-core/playwright` at `390x844` mobile viewport on every route:
- `/` (Home Ask)
- `/onboarding` (Language & Profile)
- `/places/place_ruby_hall_pune` (Place Detail)
- `/evidence/ent_ruby_main` (Evidence View)
- `/capture` (Guided Capture)
- `/review/aud_ruby_main` (Contributor Review)
- `/report/aud_ruby_main` (Institution Report)

**Merge Blocker**: Zero `serious` or `critical` axe-core violations allowed.

## Manual Checklist
- [ ] All interactive controls have `>= 48px` height/width (`>= 56px` on primary actions).
- [ ] Text contrast `>= 4.5:1` in both light and dark modes.
- [ ] Every verdict displays **colour + icon + text word** (never colour alone).
- [ ] Keyboard navigation (`Tab`, `Enter`, `Space`, `Arrow` keys) shows crisp focus rings and follows visual reading order.
- [ ] `Skip to main content` link works and moves focus to `#main-content`.
- [ ] Screen-reader announcements trigger via `aria-live` when verdicts update, places load, or spoken answers appear.
- [ ] Layout remains usable with no clipped text or horizontal scroll at **200% zoom**.
- [ ] `prefers-reduced-motion: reduce` disables non-essential animations.
- [ ] Every video has a structured text findings list alternative; every spoken response renders as live text captions.
- [ ] All uncertain or stale findings clearly state confidence / `"Estimated"` / `"May be out of date"`.
