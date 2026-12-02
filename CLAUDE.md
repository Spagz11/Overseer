# Project notes for Claude

- Game is an **iPhone-only PWA**, landscape, touch-only. No mouse/keyboard assumptions.
- Read `docs/GAME_DESIGN.md` and `docs/TECH_PLAN.md` before making changes.
- The player is an unseen overseer (no god powers, no faith). Combat is rare and survival-oriented; play is endless.
- Tone is realistic, deep and long-form, never arcade. Look is painterly 2.5D; follow `docs/ART_DIRECTION.md`.
- Only use assets with CC0/CC-BY/OGA-BY licenses and record each in `CREDITS.md`. Ask the owner for hero art using the ART REQUEST format.
- Stack: TypeScript, Vite, PixiJS v8, Vitest, Playwright, deployed to GitHub Pages.
- `src/sim/` must stay pure (no imports from `render/`, `ui/`, or DOM). Keep sim logic unit-tested.
- Verify UI changes with Playwright using an iPhone landscape device profile and screenshots.
- Respect iOS safe areas; save game state on `visibilitychange`.
