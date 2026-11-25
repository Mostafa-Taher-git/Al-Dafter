# Specification: Sync Protocol — v0.1.0 (ADR-0006, Part 31 POC-002)

See `docs/architecture/p2p-architecture.md` for the Phase 0 proposal.

## Proposal highlights

- libp2p Rust; direct QUIC + TCP fallback; mDNS + manual IP discovery.
- QR pairing, manual pair code, encrypted direct communication, disconnection handling, no relay.
- Phase 9: manual sync + conflict resolution.

## Phase 0 deliverables

- P2P architecture doc + risk register (see `docs/architecture/p2p-architecture.md`, `docs/testing/known-limitations.md`).
