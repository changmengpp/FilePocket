# Security policy

## Reporting a vulnerability

Please do not open a public issue for a vulnerability that could put users' files or API keys at risk.

Open a private security advisory on the GitHub repository, or contact the maintainers through the address listed in the repository profile. Include:

- KuraDocs version and Windows version;
- reproduction steps;
- whether the issue can read, modify, move or delete files outside the configured library;
- any relevant logs with secrets removed.

We aim to acknowledge within 7 days.

## Threat model

KuraDocs is a local desktop application. It assumes:

- the Windows user account and disk are trusted;
- the library folder and `KuraData` are controlled by that user;
- third-party AI endpoints configured by the user are outside our trust boundary.

### Protections in place

- Renderer is sandboxed: `nodeIntegration=false`, `contextIsolation=true`, `sandbox=true`.
- Only a whitelist of IPC methods is exposed by `electron/preload.cjs`.
- Arbitrary paths are never accepted from the renderer for destructive actions; the main process resolves the database id, verifies it is inside `libraryRoot` / `watchPath`, then acts.
- The `kura://` protocol only serves files that exist in the database, by id. It does not accept arbitrary paths.
- `shell.openExternal` accepts only http(s) URLs.
- No telemetry, no analytics, no remote update service.
- AI requests are made by the main process after explicit user configuration; the renderer never sees network credentials in a page context.

### Known limitations

- `config.json` stores the API key in plain text so that it works without OS-level keychain integration. Protect the Windows account and disk. Do not commit `KuraData` to Git.
- The portable EXE is not code-signed in this repository. Windows SmartScreen may warn. Verify the download hash and build from source if in doubt.
- Preview parsing of untrusted Office/PDF files is best-effort. Libraries are maintained upstream; keep dependencies updated before distributing.
- A malicious file could exploit a parser vulnerability. Run KuraDocs as a normal user, keep backups, and avoid opening untrusted documents in any viewer.

## Data-loss boundaries

- Soft delete (`trash_state='trashed'`) never touches the file.
- "Move to system recycle bin" calls `shell.trashItem`; only after explicit confirmation.
- Permanent delete requires a trash item plus an explicit acknowledgement checkbox.
- Auto-expiry only prompts; it never deletes files or index entries automatically.
- Removing `KuraData` deletes only the index/config, never original documents.
