# AL-Dafter Developer Guide

This guide is for modifying AL-Dafter by hand. Read [AGENTS.md](../AGENTS.md) first; its exclusions and data-safety rules override convenience.

## 1. Run the project locally

### Windows / Linux desktop

Requirements: Node.js 24 (required for E2E and CI), npm, Git, and a desktop session.

```bash
npm ci
npm run dev
```

`npm run dev` starts electron-vite in watch mode. The renderer connects to the local SQLite vault through the preload bridge.

Production-style local build:

```bash
npm run build
npm start
```

Use a temporary data directory when testing destructive changes:

```bash
# Git Bash / Linux / macOS
AL_DAFTER_DATA_DIR="$PWD/.al-dafter/dev" npm run dev
```

PowerShell:

```powershell
$env:AL_DAFTER_DATA_DIR = "$PWD\.al-dafter\dev"
npm run dev
```

`.al-dafter/` is ignored by Git.

### Android

Requirements: Node 22.12+, JDK 21, Android SDK 36, and an Android device or emulator.

```bash
npm run build:mobile
npm run android:studio
```

`build:mobile` regenerates icons, builds the renderer, and runs `npx cap sync android`. The Android package ID is `com.aldafter.app`; minimum SDK is 26.

Release APK signing uses environment variables, never committed files:

- `AL_DAFTER_KEYSTORE_PATH`
- `AL_DAFTER_KEYSTORE_PASSWORD`
- `AL_DAFTER_KEY_ALIAS`
- `AL_DAFTER_KEY_PASSWORD`

### HTTPS / PWA

The service worker only registers on HTTPS. To test locally, serve `out/renderer` through an HTTPS static server. `http://localhost` is not enough for the production service-worker path.

```bash
npm run build
```

The build writes `out/renderer/ota/manifest.json` for same-origin schema 1 updates.

## 2. Verification commands

```bash
npm run typecheck
npm test
npm run verify
npm run test:e2e -- --workers=1
npm run security:audit
npm audit --audit-level=high
```

If Playwright browsers are installed under `D:/playwright-browsers`:

```bash
PLAYWRIGHT_BROWSERS_PATH="D:/playwright-browsers" npm run test:e2e -- --workers=1
```

There is no lint script. Do not report lint as a completed gate.

## 3. Recipe: add a block type or slash command

Use a simple text-like block as the model. The block kind is a string union, so TypeScript will identify exhaustive records that need updating.

1. Add the kind to `BlockKind` in `src/shared/types.ts`.
2. Add it to the validation sets in:
   - `src/shared/data/vault.ts` (`BLOCK_KINDS`)
   - `src/shared/crdt.ts` (`BLOCK_KINDS`)
   - `src/renderer/clipboard.ts` (`BLOCK_KINDS`)
3. Add editor schema, slash menu, and persistence support under `src/renderer/components/editor/`:
   - `blocknote-schema.ts` (custom BlockNote block spec)
   - `blocknote-persistence.ts` (round-trip mapping to/from `BlockRecord`)
   - `SlashMenu.tsx` and `block-menu-capabilities.ts`
4. Implement rendering in the custom BlockNote block component and register any structured options in `normalizeBlockData()` (`src/shared/data/vault-helpers.ts`). Keep metadata keys independent so concurrent Yjs map updates do not overwrite each other.
6. Add CSS in `src/renderer/styles.css` using the existing `.page-block`, `.block-*`, color, spacing, and theme tokens.
7. If the block has import/export behavior, update `src/renderer/page-format.ts` and `src/renderer/clipboard.ts`.
8. Add tests:
   - vault validation/persistence in `tests/vault.test.ts`
   - CRDT round trip/merge in `tests/p2p.test.ts`
   - UI insertion/shortcut in `tests/e2e/app.spec.ts`
9. Run `npm run verify` and the focused E2E test before running the full suite.

Checklist:

- The block appears in the slash menu and turn-into menu.
- Keyboard shortcut works if one was added.
- Content survives restart.
- The block survives an offline peer merge.
- Light/dark and narrow layouts do not overflow.

## 4. Recipe: customize themes, fonts, or sidebar behavior

### Themes and fonts

- Global colors, borders, radii, sidebar/topbar geometry, and responsive rules live in `src/renderer/styles.css`.
- Theme state is `AppSettings.theme` in `src/shared/types.ts` and is applied to `<html data-theme="...">` in `App.tsx`.
- Page font choices are `default`, `serif`, and `mono`; rendering is in `Editor.tsx` and typography rules are in `styles.css`.
- Keep light and dark values in CSS variables. Do not hardcode one theme's colors into a component.

### Sidebar behavior

- `App.tsx` owns `sidebarCollapsed`, `mobileSidebarOpen`, `toggleSidebar`, and the `Ctrl+\` shortcut.
- `Sidebar.tsx` renders the expanded header, tree, footer, mobile close button, and resize separator.
- `Topbar.tsx` renders the collapsed far-left trigger. It swaps the AL-Dafter logo to `PanelLeftOpen` on hover/focus and shows the open icon directly on touch devices.
- The expanded sidebar header intentionally contains only the collapse icon, search, new page, and add-section controls. Do not put the app logo next to the page title.

After sidebar changes, test:

- 270px and 430px expanded widths.
- Collapsed resting logo and hover icon.
- Light and dark themes.
- 390px mobile width with the backdrop and Escape key.
- No horizontal overflow at 320px, 768px, 1024px, and 1440px.

Relevant E2E tests are in `tests/e2e/app.spec.ts` under shell geometry, footer geometry, and native-size breakpoints.

## 5. Recipe: add a local image, cover, icon, or file asset

1. Read the file with `uploadAsset()` from `src/renderer/assets.tsx`. It validates MIME/size, optionally downscales images, hashes the bytes with SHA-256, and uploads 24 KiB chunks through `api.assets.putChunk`.
2. Store the returned `asset:<sha256>` reference in the page icon/cover or block `data.url` / `data.fileData` field. Do not store a new multi-megabyte data URL in the page record.
3. Render references with `AssetImage`, `useAssetUrl`, or `PageIcon`. These resolve the assembled local asset and retry when P2P chunks arrive.
4. SQLite persists binary chunks in schema v13 (`assets` + `asset_chunks`); IndexedDB v4 uses `assetMeta` + `assetChunks`; Yjs stores chunks in the root-level `assetChunks` map keyed `<assetId>:<index>` so concurrent uploads merge. Assembled bytes must match the SHA-256 ID before resolution; zero-byte assets are supported explicitly.
5. Test upload, reload, checksum rejection, zero-byte files, and two-peer transfer. Run `npm run security:audit` to ensure no user media enters the repository or release artifacts.

## 6. Recipe: adjust WebRTC STUN/TURN or P2P settings

Primary transport configuration lives in `src/renderer/p2p-sync.ts` and `src/renderer/webrtc-transport.ts` (with PeerJS fallback in `src/renderer/peerjs-transport.ts`). Users can also configure local-device custom Signaling WebSocket URLs and STUN/TURN servers directly in **Settings → Sync & devices → Network & relay servers**.

To change built-in defaults:

1. Update the signaling or ICE configuration in `src/renderer/p2p-sync.ts` / `src/renderer/webrtc-transport.ts`.
2. Apply equivalent PeerJS peer options in `src/renderer/peerjs-transport.ts` if the fallback must share the same relay.
3. Never commit TURN credentials. Keep credentials in local device settings or untracked environment configuration.
4. Keep update envelopes end-to-end encrypted (`AES-256-GCM`); TURN sees encrypted WebRTC transport data only.
5. Run `tests/p2p-engine.test.ts`, `tests/peerjs-transport.test.ts`, and `tests/e2e/sync.spec.ts`.

Do not replace the pairing secret or room ID format without a migration plan. Existing QR/text codes use `ADP2P1.<roomId>.<encryptionKey>`.

## 7. Recipe: publish a fast OTA web update

Use this path for renderer-only changes that do not require Electron or Android native code.

1. Update `package.json` to a new stable version, for example:

   ```bash
   npm version 0.3.1 --no-git-tag-version --ignore-scripts
   node scripts/prepare-release-version.mjs
   ```

2. Build and verify:

   ```bash
   npm run verify
   PLAYWRIGHT_BROWSERS_PATH="D:/playwright-browsers" npm run test:e2e -- --workers=1
   npm audit --audit-level=high
   npm run package:ota
   ```

3. Inspect `release-artifacts/`:

   - `web-bundle.zip`
   - `ota-manifest.json`
   - `SHA256SUMS`

4. Commit with the exact marker `[ota-only]` in the commit message:

   ```bash
   git add .
   git commit -m "Ship renderer refresh [ota-only]"
   git push origin main
   ```

5. GitHub Actions skips Windows/Linux/Android, builds the web OTA artifact, publishes a lightweight GitHub release containing only the ZIP, manifest, and checksums, and mirrors those files to the public `ota` branch for browser CORS.

The remote service worker fetches:

```text
https://api.github.com/repos/Mostafa-Taher-git/Al-Dafter/contents/ota-manifest.json?ref=ota&t=<timestamp>
```

It then downloads the versioned `web-bundle.zip` from the public `ota` branch mirror, verifies SHA-256 and size, verifies every unpacked asset, stages the cache, flushes local edits, creates a timestamped IndexedDB backup, and waits for the apply message before activation. The identical files are attached to the GitHub Release for manual download. The Contents API provides a fresh CORS-enabled manifest, and the raw branch provides immutable versioned ZIP URLs.

Important: existing Electron v0.2.0 and Capacitor v0.2.0 binaries do not contain this web-OTA client. Already-installed native apps require a native installer for native code changes. The OTA-only path is for HTTPS/PWA clients and future clients that include the new OTA worker.

## 8. Recipe: publish a full multi-platform release

Use a normal commit message without `[ota-only]`.

1. Bump the stable version and synchronize Android metadata:

   ```bash
   npm version 0.4.0 --no-git-tag-version --ignore-scripts
   node scripts/prepare-release-version.mjs
   ```

2. Run local verification:

   ```bash
   npm run verify
   PLAYWRIGHT_BROWSERS_PATH="D:/playwright-browsers" npm run test:e2e -- --workers=1
   npm run build:mobile
   npm run package:win -- --publish never
   node scripts/packaged-smoke.mjs
   npm audit --audit-level=high
   ```

3. Commit and push to `main` without the OTA-only marker.
4. GitHub Actions builds and tests Windows, Linux, Android, and web OTA in parallel.
5. The release job publishes all artifacts and `SHA256SUMS` only after every required job passes.

Native Android signing uses GitHub Secrets. Update signing does not use Ed25519, `PATCH_SIGNING_KEY`, custom release-signing secrets, or device binding.

## 9. Troubleshooting

### Electron test profile is locked on Windows

Wait for the process to exit and retry cleanup. Do not convert cleanup failures into skipped assertions. Test-only profiles live under the OS temp directory.

### Public signaling is unavailable

Check `SIGNALING_SERVERS` and STUN connectivity. The PeerJS fallback starts automatically after two seconds. Restrictive NATs may still require a TURN server.

### OTA checksum fails

Rebuild the manifest and ZIP from the same renderer output. Never edit `ota-manifest.json` by hand without regenerating `SHA256SUMS`.

### A room switch loses data

Do not bypass `P2PSyncEngine.configure()`. It stops the provider, drains in-flight envelopes, persists the current room, resets the Yjs docs, and restores the target room's per-room state.

### Rich-text formatting duplicates after concurrent edits

This is a known limitation of serialized HTML in `Y.Text`. Plain-text concurrent edits are safe. A future structured rich-text CRDT model must preserve existing content and pairing compatibility.
