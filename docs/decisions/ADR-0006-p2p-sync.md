# ADR-0006 — P2P sync: direct, no cloud/relay (Phase 9)

**Status:** ACCEPTED (Phase 0 — skeleton, full in Phase 9)

## Context

Synchronization is only between paired personal devices (Part 2.5, 2.3). No cloud, no relay, no server. Part 31 POC-002: Linux↔Windows, QR/manual pairing, mDNS, IP fallback, encrypted direct communication, disconnection handling.

## Decision

- P2P engine: **Rust libp2p** (no relay since 2025; libp2p may change — revisit).
- Direct (quic) transport with optional TCP fallback; manual IP + mDNS discovery.
- Device identity + pair codes stored locally (never synced).
- Sync is **manual** (user-triggered), with automatic opportunistic sync while both devices are online (Part 2.3 allows listening peers; user owns the scope).

## Consequences

- No infrastructure cost; all sync traffic stays on-device.
- Pairing UX: QR or manual code; require user confirmation on the receiving side.

See `docs/architecture/p2p-architecture.md` (Phase 0 draft) and `docs/specifications/sync-protocol.md`.
