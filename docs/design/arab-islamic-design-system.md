# AL-Dafter — Arab-Islamic Design System (v0.5)

Heritage informs the language; function shapes the product. See
`arab-islamic-design-research.md` for references and rationale.

## 1. Preserved identity (unchanged)

- Deep Navy `#0D1F44`, Cream `#FAF7F0`, Antique Gold `#C99738`, Emerald `#1E6B45`, Silver `#C2C7CF`.
- Five tonal surfaces (`surface`, `low`, `mid`, `high`, `highest`) in light and dark.
- Approved Square Kufic logo asset: `src/assets/aldafter-kufi.jpg`.
- Plus Jakarta Sans / Lato / Spline Sans Mono; Noto Kufi Arabic + IBM Plex Sans Arabic.
- Shell dimensions: 44px header, 240px sidebar, 36px tabs, 300px inspector, 28px status strip.
- 4/8px rhythm, 6/8/12/16px radii, 100ms state changes, reduced-motion support.

## 2. Material-inspired surface tokens (new)

| Token | Purpose |
|---|---|
| `--geo-ink` | Pattern ink; defaults to `currentColor` so it follows each theme. |
| `--geo-accent` | Gold for identity moments only. |
| `--surface-courtyard` | Main canvas — brightest/diffused light, the "qa'a". |
| `--surface-iwan` | Peripheral panels (sidebar, inspector) — one tonal step lower. |
| `--surface-threshold` | Dialogs and transitions — elevated but calm. |

No new hues are introduced; these alias the approved palette.

## 3. Pattern library (`src/features/brand/GeometricPattern.tsx`)

| Variant | Construction | Appropriate use |
|---|---|---|
| `rub` | Two superimposed squares at 0°/45°, plus a 22.5° echo and centre circle — an eight-point construction in the rub-el-hizb family | Workspace identity headers, milestones, splash/onboarding |
| `kufic` | Right-angle bands on a square grid (Square Kufic logic) | Section dividers, quiet empty states |
| `rosette` | Circle divided into eight radii with an inscribed octagon | Search/command moments, special cards |

**Rules**
1. Scale: 24–40px for controls/dividers, 80–140px for identity moments. Never tile every card.
2. Density: one unit per region; opacity 0.08–0.16 (light) / 0.10–0.20 (dark); never above text.
3. Continuity: patterns may crop at edges (infinity principle) but must keep construction alignment.
4. RTL: radial and square constructions are direction-neutral; no mirroring needed. Kufic bands mirror with `dir` naturally via logical layout.
5. Contrast: decorative only — never the sole carrier of meaning, never behind small text without the opacity cap.
6. Offline: local SVG only; no CDN fonts/images.

## 4. Spatial and interaction language

- **Courtyard**: `app-main` is the visual focus; `--surface-courtyard` stays clean.
- **Iwans**: sidebar and inspector hold context, not the primary task.
- **Threshold**: Quick Capture, dialogs and module switches open as distinct panels with a clear return path (`Esc`, close button).
- **Mashrabiya**: progressive disclosure — inspector toggle, collapsed sidebar, details in editor tabs; destructive actions require explicit confirmation.
- **Motion**: 100ms state change, 200ms surface entry, none decorative; honour `prefers-reduced-motion`.

## 5. Typography and bilingual rules

- Chrome/titles: Plus Jakarta Sans; Arabic chrome: Noto Kufi Arabic.
- User content: Lato / IBM Plex Sans Arabic; Markdown source: Spline Sans Mono.
- Mixed content stays `dir="auto"`; code, paths, URLs, shortcuts stay `dir="ltr"` with `unicode-bidi: embed`.
- Numbers use `tabular-nums` where present in tabular views.

## 6. Screen mapping

| Surface | Application |
|---|---|
| Header | Logo asset + subtle `kufic` band divider; workspace switcher as threshold. |
| Sidebar / workspace tree | Iwans: quiet tonal surface, active item uses primary tint. System tools live inside Settings, not as a sidebar category. |
| Home dashboard | `rub` pattern in the identity/header panel, workspace accent from `workspaces.color`. |
| Editor | Courtyard canvas; toolbar is a precise thin band; placement banner is the "link" threshold. |
| Inbox / search | Facet bands mirror arcade rhythm; `rosette` only in search identity. |
| Databases / calendar | Tables and grids remain pattern-free; identity headers may use a small unit. |
| Onboarding / empty states | `rub`/`rosette` watermark at low opacity with calm one-sentence guidance. |
| Dialogs / notifications | `--surface-threshold`; no pattern behind form text. |
| RTL screens | Same constructions; logical CSS keeps ordering and alignment correct. |

## 7. Verification checklist

- [x] Logo is the supplied asset, not a redrawn mark.
- [x] Pattern geometry is exact SVG coordinates, no raster wallpaper.
- [x] No sacred text or religious phrases used as decoration.
- [x] Light/dark tokens keep contrast; patterns capped in opacity.
- [x] All assets local; offline build passes.
- [x] Applied to header, home identity panel, onboarding and empty states.
- [ ] Visual screenshot parity (blocked on this Wayland host — see known limitations).
