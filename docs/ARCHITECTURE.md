# AL-Dafter Architecture

## 1. System overview

AL-Dafter is a local-first workspace with three runtime surfaces sharing one renderer and one domain model:

| Surface | Shell | Persistent storage | Update path |
| --- | --- | --- | --- |
| Windows / Linux | Electron (see `package.json`) | SQLite v13 (WAL + binary BLOB assets) in `userData` or chosen custom drive | `electron-updater` over GitHub HTTPS |
| Android | Capacitor (see `package.json`) | IndexedDB v4 (incremental delta writes + binary assets) | Native APK release |
| HTTPS / PWA | Browser | IndexedDB v4 (incremental delta writes + binary assets) | SHA-256 verified web OTA ZIP |

The renderer never talks to a custom backend. Electron uses a narrow preload API; browser and Capacitor runtimes use an IndexedDB implementation of the same `ALDafterApi` contract.

```mermaid
flowchart LR
  UI[React renderer] --> API[ALDafterApi]
  API -->|Electron IPC| MAIN[Main process]
  MAIN --> SQLITE[(SQLite userData)]
  API -->|Browser / Capacitor| LOCAL[local-api.ts]
  LOCAL --> IDB[(IndexedDB v4 delta writes)]
  MAIN --> SYNC[P2PSyncEngine - lazy]
  LOCAL --> SYNC
  SYNC --> CRDT[(Y.Doc)]
  SYNC --> CRYPTO[AES-256-GCM binary packets]
  CRYPTO --> WEBRTC[Chunked 16KB WebRTC / PeerJS]
  WEBRTC <--> PEERS[Paired devices]
  MAIN --> UPDATER[electron-updater]
  UI --> SW[Service worker OTA client]
  SW --> CACHE[(versioned Cache Storage)]
```

## 2. Editor and state flow

The editor writes through `ALDafterApi`. The P2P engine observes successful local mutations, polls the current workspace snapshot, converts the diff into Yjs updates, encrypts those updates, and persists the merged result back through the same storage boundary.

```mermaid
sequenceDiagram
  participant U as User
  participant E as Editor.tsx
  participant A as api.ts
  participant S as Vault / local-api
  participant Y as P2PSyncEngine + Y.Doc
  participant P as Paired peer
  U->>E: Type / format / move blocks
  E->>A: blocks.flush / blocks.update / pages.update
  A->>S: Transactional local mutation
  A-->>Y: al-dafter:local-mutation
  Y->>S: snapshot()
  S-->>Y: WorkspaceSnapshot
  Y->>Y: applySnapshotToDoc diff
  Y->>Y: encrypt incremental Yjs update
  Y->>P: WebRTC encrypted envelope
  P-->>Y: Encrypted remote envelope
  Y->>Y: Decrypt + CRDT merge
  Y->>S: apply merged snapshot + save CRDT state
  S-->>UI: changeVersion / p2p-synced refresh
```

Important details:

- `Editor.tsx` debounces edits, flushes on blur/page hide/app shutdown, and preserves optimistic revisions.
- `src/shared/data/vault.ts` wraps SQLite writes in transactions and uses optimistic revision checks.
- `src/renderer/local-api.ts` persists mutations through an `O(changed)` incremental dirty-record delta queue (`PendingDelta`) into IndexedDB v4 with `O(1)` lookup maps, avoiding full-store rewrites and unbounded `localStorage` dumps.
- `src/renderer/api.ts` wraps successful mutations with `al-dafter:local-mutation`; P2P methods are excluded to prevent feedback loops.
- `src/shared/crdt.ts` uses common-prefix/suffix edits for `Y.Text`, nested maps for block metadata and row cells, and ordered arrays for database columns.
- Local polling is serialized ahead of remote envelope application. A snapshot read that began before a remote update cannot resume afterward and delete newly received entities.
- P2P state writes are tracked for update flushing but do not emit local-mutation events, preventing a CRDT persistence feedback loop.
- Settings refreshes discard reads that overlap a newer local settings mutation.
- Home greeting, quick notes, and widget order/visibility travel in the workspace snapshot as a dedicated Yjs map. Other application settings remain local.
- Block and comment HTML is sanitized during snapshot normalization and at the browser storage boundary before it can reach `dangerouslySetInnerHTML`.

## 3. Serverless P2P sync flow

Pairing is local and one-time. The QR/text code contains `ADP2P1.<roomId>.<encryptionKey>`. The room ID selects the sync namespace; the encryption key derives the AES-256-GCM envelope key with PBKDF2-SHA256 at 100,000 iterations.

```mermaid
sequenceDiagram
  participant A as Device A
  participant QR as QR / pairing code
  participant B as Device B
  participant SIG as Public signaling
  participant RTC as WebRTC data channel
  A->>A: Generate 16-byte room ID + 32-byte key
  A->>QR: ADP2P1.roomId.encryptionKey
  B->>QR: Scan / paste code
  B->>B: Derive room key
  A->>SIG: Join password-protected room
  B->>SIG: Join password-protected room
  SIG-->>A: Peer candidates
  SIG-->>B: Peer candidates
  A->>RTC: ICE / DTLS connection
  B->>RTC: ICE / DTLS connection
  A->>RTC: AES-GCM encrypted Yjs update
  RTC->>B: AES-GCM encrypted Yjs update
  B->>B: Decrypt, merge, materialize
```

Transport behavior:

- Primary: native `RTCPeerConnection` + `RTCDataChannel` mesh (`src/renderer/webrtc-transport.ts`) with 16 KB binary chunking (`src/renderer/p2p-framing.ts`) and `bufferedAmount` backpressure so large sync payloads never trip WebRTC's 256 KB SCTP message ceiling.
- Protocol: encrypted state-vector handshake (`HELLO_SV` → incremental `DELTA`) prevents full-snapshot wire bloat and catches up all offline edits across disconnects/reconnects; `MSG_PEER_INFO` (`0x03`) exchanges allowlisted coarse `{ kind, platform }` metadata inside AES-256-GCM encryption so Connected Devices displays per-peer cards without exposing hostnames, IPs, or hardware IDs.
- Fallback & relay configuration: PeerJS public cloud starts after two seconds without direct WebRTC peers (sharing the same 16 KB framing); users may optionally configure local-device custom Signaling WebSocket URLs and STUN/TURN servers in **Settings → Sync & devices**.
- Lazy initialization: `p2p-sync.ts` and `vendor-sync` are dynamically imported only when a room is paired; adaptive typing debouncing (900 ms connected / 5000 ms offline) prevents mid-typing freezes.
- Local mutations that complete during remote decryption are rebased from a pre-remote Yjs baseline captured before `decryptP2PPacket` awaits.

## 4. Dual-layer update flow

Native installers and web renderer bundles are separate update layers. Neither layer uses custom signing keys.

### Native desktop updates

```mermaid
flowchart LR
  APP[Packaged Electron app] -->|HTTPS GET latest.yml| GH[GitHub Releases]
  GH -->|version + SHA-512 + size| APP
  APP -->|HTTPS GET installer / blockmap| GH
  APP --> VERIFY[electron-updater verifies metadata]
  VERIFY --> FLUSH[Renderer flush + mutation acknowledgment]
  FLUSH --> BACKUP[Vault.backup in userData/backups]
  BACKUP --> INSTALL[quitAndInstall]
```

- `electron-builder.yml` pins the GitHub provider and `protocol: https`.
- `src/main/update-manager.ts` disables `autoInstallOnAppQuit`; explicit install first asks the renderer to flush editors and queued mutations, waits for acknowledgment, and only then awaits the SQLite backup. Concurrent install requests share one locked operation.
- Windows uses NSIS plus `.blockmap`; Linux publishes AppImage/deb and `latest-linux.yml`.
- Existing native v0.2.0 installations do not contain the new web-OTA client. Native shell/renderer changes still require a native installer for those installations.

### Lightweight web OTA

```mermaid
flowchart TD
  CLIENT[HTTPS / PWA client] -->|HTTPS GET manifest| API[GitHub Contents API]
  API --> MANIFEST[Schema 2 manifest]
  MANIFEST -->|HTTPS GET web-bundle.zip| RAW[Public ota branch mirror]
  RAW --> ZIP[ZIP bundle]
  ZIP --> HASH[Verify bundle SHA-256 + size]
  HASH --> UNPACK[Unpack stored/deflate entries]
  UNPACK --> ASSETS[Verify every asset SHA-256 + size]
  ASSETS --> STAGE[Stage versioned cache]
  STAGE --> READY[AL_DAFTER_OTA_READY]
  READY --> FLUSH[Flush edits + backup]
  FLUSH --> APPLY[AL_DAFTER_OTA_APPLY]
  APPLY --> ACTIVE[Activate cache + keep previous]
  ACTIVE --> RELOAD[Reload when document hidden]
```

- Schema 1 remains supported for same-origin development and local tests.
- Schema 2 fetches the current manifest from the public GitHub Contents API, then downloads `https://raw.githubusercontent.com/Mostafa-Taher-git/Al-Dafter/ota/ota/v<version>/web-bundle.zip`. The same CI-generated files are published as GitHub Release assets; the API/mirror path exists because release-asset downloads lack browser CORS headers and raw branch URLs are CDN-cached.
- Remote requests use `credentials: 'omit'` and `referrerPolicy: 'no-referrer'`.
- A staged bundle is not served until the apply message arrives.
- The previous cache is retained for one rollback. Repeated rollback cannot delete the active cache.
- Capacitor native apps skip service-worker OTA. Android changes ship in the APK.

## 5. Storage model

### Electron SQLite

`Vault.open(dataDir)` opens `al-dafter.sqlite` (automatically migrating legacy `al-dafter-notion.sqlite` via `VACUUM INTO` + integrity check + safety backup) with foreign keys, WAL, and schema **v13** (binary BLOB `asset_chunks`, hot-path indexes, and `sync_docs`). Active directory resolution follows `AL_DAFTER_DATA_DIR` > `storage-location.json` (`customDataDir`) > OS default so both Electron and the local MCP server share custom-drive vaults seamlessly:

```sql
CREATE TABLE IF NOT EXISTS sync_docs (
  room_id TEXT PRIMARY KEY,
  state BLOB NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  chunks_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS asset_chunks (
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (asset_id, chunk_index)
);
```

Core tables: `pages`, `blocks`, `databases`, `database_rows`, `comments`, `settings`, `app_meta`, `sync_docs`, `assets`, `asset_chunks`.

Asset IDs are SHA-256 content hashes. Attachments up to 100 MiB are stored locally in binary chunks; assets `<= 16 MiB` auto-sync over P2P while `> 16 MiB` local-only files are preserved across snapshots and included in full `.zip` workspace backups.

Per-room initialization uses `p2p_initialized_<roomId>` in `app_meta`, preventing a newly paired room from inheriting another room's initialization state.

### Browser / Capacitor IndexedDB

Database: `al-dafter-local-v1` (version **4**).

Stores: `pages`, `blocks`, `databases`, `databaseRows`, `comments`, `settings`, `meta`, `syncDocs`, `backups`, `assets`, `assetMeta`, `assetChunks`.

Incremental edits write only dirty records (`PendingDelta`) in a minimal IndexedDB transaction (`O(changed)`), flushing immediately on `beforeunload`/`pagehide`/`visibilitychange`. Full workspace `.zip` backups (`src/renderer/workspace-backup.ts`) and local snapshot restores always create a mandatory pre-restore safety backup first. Android manifest backup rules (`backup_rules.xml`, `data_extraction_rules.xml`) strictly block Google Drive cloud backup while permitting direct local cable device-to-device transfer.

## 6. Codebase map

| If you want to change… | Open… | Key symbols / notes |
| --- | --- | --- |
| App shell, tabs, navigation, sidebar state | `src/renderer/App.tsx` | `App`, `toggleSidebar`, `updateSettings`, `Topbar` props |
| Sidebar tree, footer, popovers | `src/renderer/components/Sidebar.tsx` | `Sidebar`, `PageTree`, `SidebarFooter` |
| Top bar, breadcrumbs, collapsed logo toggle | `src/renderer/components/Topbar.tsx` | `Topbar`, `WorkspaceTabs`, `showSidebarToggle` |
| Global styling / themes / responsive rules | `src/renderer/styles.css` | CSS variables, `.sidebar-*`, `.topbar-*`, media queries |
| Page cover, icon, title, block canvas | `src/renderer/components/Editor.tsx` | `Editor`, block renderer, `flush`, `onKeyDown`, `onPaste` |
| Slash commands and block registry | `src/renderer/components/Editor.tsx`, `src/shared/types.ts`, `src/shared/content.ts` | `BLOCK_KINDS`, `BLOCK_LABELS`, content sanitization |
| Clipboard and undo/redo | `src/renderer/clipboard.ts`, `src/renderer/history.ts` | Serialization, `OperationHistory` |
| Databases and views | `src/renderer/components/DatabaseView.tsx`, `src/shared/database-query.ts` | `DatabaseView`, `DatabaseCell`, filters/sorts/grouping/aggregations |
| Settings and sync pairing UI | `src/renderer/components/SettingsView.tsx`, `src/renderer/components/P2PSyncPanel.tsx` | `P2PSyncPanel`, QR/text/camera pairing |
| Live Home dashboard | `src/renderer/components/HomeView.tsx` | Editable greeting, quick notes, recent pages, tasks, favorites, widget ordering |
| Three-tab icon picker | `src/renderer/components/IconPicker.tsx` | Emoji, vector icons/colors, custom upload/link |
| Chunked upload pipeline | `src/renderer/assets.tsx` | `uploadAsset`, `useAssetUrl`, `AssetImage` |
| Asset API/storage | `src/shared/api.ts`, `src/shared/data/vault.ts`, `src/renderer/local-api.ts`, `src/shared/crdt.ts` | `assets.putChunk/get/resolve/delete`, `asset:<sha256>` references |
| Zero-leak release guard | `scripts/security-audit.mjs` | Tracked-file, full-history, large-file chunk, ZIP/APK, and artifact scanning; unsupported methods fail closed |
| Shared API contract | `src/shared/api.ts` | `ALDafterApi` |
| Renderer API selection/mutation events | `src/renderer/api.ts` | `prepareRuntimeApi`, `wrapMutations` |
| Browser/mobile persistence | `src/renderer/local-api.ts` | `localApi`, `persist`, `initializeLocalApi` |
| Electron IPC bridge | `src/preload/index.ts` | Narrow `window.alDafter` API |
| Electron main process | `src/main/index.ts` | `createWindow`, `registerIpc`, userData setup |
| SQLite paths | `src/shared/data/paths.ts` | `getDataDir`, `getDatabasePath`, `getBackupDir` |
| SQLite implementation | `src/shared/data/vault.ts` | `Vault`, transactions, `backup`, `applyWorkspaceSnapshot` |
| Initial demo workspace | `src/shared/data/seed.ts` | Seed pages/databases |
| Yjs mapping | `src/shared/crdt.ts` | `applySnapshotToDoc`, `snapshotFromDoc` |
| Pairing code format | `src/shared/p2p.ts` | `generateP2PRoom`, `credentialsToPairingCode` |
| P2P encryption | `src/shared/p2p-crypto.ts` | `deriveP2PRoomKey`, `encryptP2PUpdate`, `decryptP2PUpdate` |
| Sync orchestration | `src/renderer/p2p-sync.ts` | `P2PSyncEngine`, room lifecycle, queued local merge |
| PeerJS fallback | `src/renderer/peerjs-transport.ts` | `PeerJsRoomTransport`, host relay |
| MCP agent surface | `src/mcp/server.ts`, `bin/al-dafter-mcp.js` | Local stdio MCP server |
| Native updater | `src/main/update-manager.ts`, `src/main/index.ts` | `UpdateManager`, renderer flush acknowledgment, install lock, pre-install backup |
| Web OTA client | `src/renderer/ota.ts`, `src/renderer/pwa.ts` | `registerOtaClient`, apply handshake |
| Web OTA worker | `src/renderer/public/sw.js` | Manifest validation, ZIP verification, staging/apply/rollback |
| OTA manifest builder | `scripts/build-ota.mjs` | `buildManifest`, `verifyManifest` |
| OTA ZIP packager | `scripts/package-ota.mjs` | `createZip`, `packageOta`, `verifyRemoteManifest` |
| Release version/tag guard | `scripts/prepare-release-version.mjs` | Version sync, `publish`, `ota_only` |
| CI/CD | `.github/workflows/build.yml` | Native matrix, OTA-only mode, full/OTA release jobs, public `ota` branch mirroring |
| Packaged smoke | `scripts/packaged-smoke.mjs` | MCP, GUI, updater, P2P initialization |

## 7. Security boundaries

- Renderer → main: trusted-origin IPC sender checks (`assertTrustedSender`), validated payloads, context isolation, sandbox, default-deny Electron permission handlers, and no Node integration.
- Embeds & PDF print: anti-framing header stripping is restricted to allowlisted embed hosts only; embed `<iframe>`s are sandboxed; hidden PDF print windows run with `javascript: false`.
- Link previews: single-lookup DNS resolution with Node `net.BlockList` + full IPv6/IPv4-mapped hex validation + pinned-IP HTTP/HTTPS requests prevent SSRF and DNS rebinding.
- Local MCP server: password-locked sidebar sections are enforced across all 24 MCP tools (blocking listing, search, reading, and mutation of locked pages, subpages, blocks, databases, rows, and comments).
- Local storage → sync: snapshots normalized and HTML-sanitized before entering Yjs.
- Asset reference → bytes: SHA-256 verified after chunk assembly; hostile chunk indexes and oversized maps are rejected before allocation.
- Pairing secret → wire: AES-256-GCM authenticated binary encryption; wrong-key rooms cannot decrypt packets; portable `.zip` backups strip device pairing credentials.
- GitHub → updater: HTTPS release metadata, checksum/size validation, no custom signing keys.
- GitHub → web OTA: HTTPS allowlisted hosts, ZIP and per-asset SHA-256 validation, staged activation.
- Update / restore → user data: SQLite / IndexedDB safety backup must succeed before native install or workspace restore.

## 8. Known limitations

- Serialized block HTML is modeled as `Y.Text`. Concurrent plain-text edits merge, but simultaneous rich-text formatting changes to the same HTML block can duplicate visible content.
- Web OTA applies to HTTPS/PWA clients. Electron v0.2.0 and Capacitor v0.2.0 do not contain a renderer-hot-update client, so already-installed native builds require a native update for native code changes.
- Public signaling/STUN availability is outside the repository's control. PeerJS is a fallback, not a guarantee of connectivity through restrictive NATs.
