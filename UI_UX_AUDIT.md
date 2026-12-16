# Phase 8 · UI/UX audit

**Scope:** presentation-only review of the active React/Vite and Express/Kysely application on `phase7/advanced-design-studio`. The production site could not be reached from this environment because its hostname did not resolve. This audit therefore uses the checked-in routes, components, Phase 7 capability and release documents, and local disposable-browser checks; it is not a user study or a production-site audit.

## Findings addressed

- **Design-level choice needed explanation.** The first-use Studio selector was a row of level names with little guidance on what changes. Beginner, Intermediate and Advanced now each have a concise capability description, a visible Beginner recommendation, and an explanation that level changes do not discard saved designs. Skip and Beginner-default behavior are retained.
- **Setting errors could be easy to miss.** A failed preference read previously rendered a small inline retry message alongside a usable selector. It now presents a clear alert and retry action rather than inviting a change when the saved setting is unknown. Save failures remain explicit.
- **Studio cards used decorative gradients.** Saved-design tiles now use the same quiet surface and border treatment as the rest of the application.
- **Shared primitives varied in density.** Buttons, cards and page headers now use a more consistent radius, touch target and vertical rhythm.
- **Personal project progress was only inline text.** Project cards now pair the current Journey stage and next action with a labelled progress bar and percentage, without changing Journey calculations.
- **Reduced-motion support was selective.** The application-wide reduced-motion rule now suppresses animation and transition durations as well as smooth scrolling.

## Broader audit and remaining work

The route map in `apps/web/src/main.tsx` contains public/auth, workspace, project Journey, Design Studio, Orbit, external review, product/catalogue, settings and admin surfaces. The active shell is `components/Layout.tsx`; reusable controls are in `components/ui.tsx`; the personal project shell is in `personal-workspace/ProjectFrame.tsx`. Project Journey and Design Studio preserve separate personal and team-workspace routes.

The shell already includes a skip link, labelled menus, keyboard focus styling, mobile sidebar controls, explicit loading/error states and category-aware Studio creation. Phase 7 already covered complexity preferences, editor behavior and two viewport widths. Phase 8 expanded only a focused presentation slice. The dashboard widget system, most Journey stages, Orbit conversations, external artifact flows, auth forms, legacy workspace navigation and the detailed model/diagram editors still need a systematic visual, keyboard, contrast and mobile review. No accessibility certification is claimed.

No authentication, session, permissions, workspace scoping, APIs, schemas, migrations, Journey engine, review/approval/evidence rules, Orbit permissions, file handling, quotas, launch gate or production setting was changed.
