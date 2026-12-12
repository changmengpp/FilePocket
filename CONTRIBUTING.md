# Contributing

Thanks for improving KuraDocs. The project intentionally keeps a small, readable core.

## Setup

```powershell
.\scripts\setup-windows.cmd -SkipBuild
pnpm dev
```

## Before opening a PR

```powershell
pnpm typecheck
pnpm build:renderer
```

For changes affecting packaging, also run `pnpm build:win`.

## Code conventions

- TypeScript in `src/`; main process is plain CommonJS in `electron/`.
- Keep comments meaningful: explain *why*, not obvious syntax.
- No native Node modules. The portable build must remain installable without Visual Studio Build Tools.
- Never copy source from TagSpaces, Paperless-ngx, Files or other products. Independent implementation is a hard requirement.
- Do not add telemetry, analytics, auto-update, or a hosted backend without prior discussion.
- Any operation that can move or delete a file must be verified in the main process against `libraryRoot` / `watchPath`.

## UI expectations

- Tags are a first-class part of the interface; do not demote them to a settings page.
- Preserve horizontal tag rails in compact mode and flowing wrap in expanded mode.
- Keep keyboard access: visible focus, `aria-pressed` for toggle tags, labels for icon-only buttons.
- Test both light and dark themes at 1080×700 and 1500×940.
- Long file names, empty libraries, missing files, and API failures need explicit states.

## Commit messages

Short imperative subject, optional body explaining tradeoffs. Example:

```text
feat(tags): keep selected tags pinned while filtering

Selected tags sort first inside their category so users can see the
active filter after the board scrolls horizontally.
```

## License

By contributing you agree that your contribution is licensed under the MIT License.
