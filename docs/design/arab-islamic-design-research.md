# Arab-Islamic Design Research for AL-Dafter (v0.5)

Research synthesis for a contemporary desktop workspace. Scope: cultural/visual principles
that improve hierarchy, calm, proportion and identity — not historical imitation, not
religious symbolism. No sacred text, no generic "Middle Eastern" ornament.

## 1. References consulted

**Graphic / geometry**
- Met Museum, *Geometric Design in Islamic Art* — circle + line as generators; repetition
  from a single unit on a regular tessellation; symmetry by mirroring; illusion of
  infinity where the frame is a window onto a continuing pattern.
- E. H. Hankin / later scholarship on the polygon-in-contact method; reviewed in
  *Application-based principles of Islamic geometric patterns* (npj Heritage Science, 2023)
  — proportion, modularity, four-fold/five-fold/six-fold families, symmetry groups,
  two-level (self-similar) patterns.
- Square Kufic / Banna'i: straight lines, right angles, equal line/space on a regular grid;
  originally architectural epigraphy (see *Principles of Square Kufic Calligraphy*, 2004;
  analysis of Hawqalah inscriptions, 2026). Relevant because AL-Dafter's approved logo is
  a Square Kufic diamond.

**Architecture / interior (Egyptian focus, where context is understood)**
- Cairene courtyard house studies (METU JFA; *Traditional Residential Architecture in Cairo
  from a Green Architecture Perspective*, 2014): the `qa'a`/`durqa'a` as an inward-facing
  heart; bent `dihliz` entrance protecting privacy; `iwan` recesses; `maq'ad`/`takhtabush`
  transitional loggia; `shokhshekha` skylight; graduated light.
- Mashrabiya research (Abiya; Fathy via secondary sources): lattice as controlled
  visibility — fine at eye level, open above; light diffusion, privacy, airflow; the
  screen is both functional and beautiful.
- Behrens-Abouseif, *Islamic Architecture in Cairo* — Fatimid → Mamluk continuity, the
  cruciform courtyard-with-four-iwans madrasa developed in Egypt.

## 2. Principles selected for AL-Dafter

| Principle | Source discipline | Software translation |
|---|---|---|
| **Inward hierarchy / qa'a** | Architecture | Work content is the courtyard; navigation and inspector are peripheral iwans. Main canvas stays the brightest, calmest surface. |
| **Threshold / bent entrance** | Architecture | Dialogs and module changes are explicit transitions: a clear entrance (button/shortcut), a distinct panel, a return path. No surprise navigation. |
| **Mashrabiya / controlled visibility** | Architecture + interior | Progressive disclosure: collapsed sidebar, optional inspector, details on demand. Sensitive or destructive actions are veiled until invoked (confirm steps), not hidden arbitrarily. |
| **Graduated light** | Interior | Five tonal surfaces already in the design system; main canvas lightest in light theme, deepest contrast kept for focus states. No heavy shadows; ambient, diffused depth. |
| **Regular tessellation + one repeat unit** | Graphic | A small family of geometric units derived from squares/45° rotations, used sparingly and continuously — never wallpaper. |
| **Circle/line construction & proportion** | Graphic | 8px rhythm, 6/8/12/16 radii, fixed shell dimensions retained; patterns built on exact SVG coordinates, not traced art. |
| **Square Kufic grid** | Graphic | The supplied logo is the only calligraphic mark; UI geometry echoes its 45° diamond and right-angle grid without re-drawing the word. |
| **Modularity / self-similarity** | Product + graphic | One component vocabulary reused across screens; small pattern at control scale, larger at identity scale. |
| **Craft over trend** | Product | Restrained motion, durable tokens, consistent hit areas, readable contrast — beauty in precision, not decoration. |

## 3. Deliberate exclusions

- No Quranic verses or religious phrases as UI texture.
- No muqarnas/dome imitation, no generic arabesque swirls pasted on cards.
- No change to the approved palette, typography, shell dimensions or logo.
- No remote fonts/images: patterns are local SVG/CSS so the app stays offline.

## 4. How the four disciplines shaped the result

- **Architecture** → spatial hierarchy (canvas / peripheral panels), deliberate thresholds.
- **Interior** → tonal surface layering, warm cream/charcoal atmosphere, focal points via accent.
- **Graphic** → the geometric pattern library (rub-el-hizb octagram, square-kufic grid, radial rosette) and bilingual typography rules.
- **Product** → reusable components, precise proportions, calm interaction feedback.

Full token/component guidance: `docs/design/arab-islamic-design-system.md`.
Screen mapping and verification: same document, sections 6–7.
