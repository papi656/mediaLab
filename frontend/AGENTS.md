# AGENTS.md

Notes for coding agents working in `frontend/`.

## ui-sdk

This project uses `@ui-sdk/react` and `@ui-sdk/core` (requires React 19+, `@types/react` 19.2.10+).

Styles: `@ui-sdk/core/web.css` is imported once, in `src/index.css`, under
`@import "..." layer(components)` after `@import "tailwindcss"`, with `@layer ui-sdk;`
declared above both. Do not also import it in `main.tsx` — with Tailwind it belongs in
the global stylesheet only, otherwise Tailwind's base styles reset it.

Imports are per-entry (`@ui-sdk/react/button`); there is no root import.

Before using ui-sdk:

1. If the `ui-sdk` skill is installed, follow it.
2. Read `node_modules/@ui-sdk/react/docs/llms.txt`.

To build a new component:

3. Search `node_modules/@ui-sdk/react/docs/core.md` by heading for the relevant reference.
4. Read `node_modules/@ui-sdk/react/docs/rendering.md` (next to `core.md`).

Where it is used, so the same control is not built twice:

- `src/components/theme-toggle.tsx` — `SegmentedControl` (system / light / dark).
- `src/features/generate/ReferencePicker.tsx` — `FileInput` as the chooser; uploads go to
  the API, the thumbnails are server assets, and the chooser is cleared after each batch.
- `src/features/generate/ParamFields.tsx` — `NumberInput` + `Field` for images, seed and
  compression.
- `src/routes/Login.tsx` — `PasswordInput` with its reveal toggle.

Its parts read the app's palette through the `--ui-*` tokens mapped to the shadcn tokens
in `src/index.css`; restyle a part instead of hard-coding colors.

## Tests

`npm test` (Vitest + jsdom + Testing Library). `src/test/setup.ts` holds the jsdom stubs
the components need. Add tests for the wiring you change, and keep the agent snapshot
test in `src/test/agent.test.tsx` passing: every ui-sdk control must have a name.
