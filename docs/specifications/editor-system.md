# Specification: Editor System — v0.1.0 (Part 13, ADR-0005, POC-001)

## Content model

- Markdown-based document model (Part 13.3), with Tiptap/ProseMirror evaluation (Phase 1, ADR-0002).
- Block types (Part 13.2): paragraphs, headings, lists, task lists, code blocks, tables, quotes, media (Phase 4).
- Source mode: raw Markdown editor (Phase 4).
- Bidirectional conversion; round-trip integrity must pass POC-001 (unknown content preserved).

## Status

- Phase 4. POC-001 before commit.

## Tests

Unit: Markdown round-trip integrity (POC-001), block handling (Phase 4).
