# System Architecture — P2P (Phase 0 draft)

> Direct peer-to-peer only. No cloud, no relay, no server. Linux ↔ Windows from Part 31 POC-002.

## 1. Goals

- Pair two personal devices (Linux, Windows, macOS/mobile later) via:
  - QR code pair, or
  - Manual pair code.
- Discover peers via mDNS (multicast DNS) + manual IP fallback.
- Establish direct encrypted communication (Part 31: "Encrypted Direct Communication").
- Sync is manual-triggered; optionally opportunistic when both apps are active (within Part 2.3 limits).
- Handle disconnection gracefully (Part 31: "Disconnection Handling").

## 2. Candidate stack

| Component | Choice | Notes |
|---|---|---|
| P2P library | Rust libp2p | Part 3 approved candidate; re-evaluate 2027+ |
| Transport | QUIC (primary), TCP fallback | libp2p defaults; allow manual IP |
| Encryption | libp2p + noise protocol | Outbound authenticated; inbound requires accepted pair |
| Discovery | mDNS + manual IP | See Part 9 (QR Pairing, Manual IP) |
| File transfer | Chunked, resumable | Part 9 (Resumable Transfers) |

## 3. Process model (Phase 9)

```
Pairing (user-initiated) → Trust store (trusted devices) → Transfer
```

## 4. Risk register (Phase 0)

| ID | Risk | Owner |
|---|---|---|
| P2P-R1 | libp2p fails cross-OS in dev (qemu/network) | Phase 9 POC |
| P2P-R2 | MDC discovery unavailable in some networks | manual IP fallback (Part 9) |
| P2P-R3 | Firewall blocks peer ports | Part 2.3: app listens while active (documented) |
