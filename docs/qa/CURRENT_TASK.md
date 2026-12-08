# CURRENT_TASK.md — User Visual QA Polish Pass A: BlockNote Styling, Sidebar Resizer, Comments, Home & Layout Editor

> **The user tested the packaged app live and provided 21 concrete side-by-side screenshots comparing AL-Dafter to live Notion Desktop.**
> **This is Polish Pass A (Editor, Sidebar Resizer, Comments, Home Page, Layout Editor). Polish Pass B (Notion Board/Table/Gallery/View Settings/Property Visibility parity) will follow immediately after Pass A passes live visual QA.**
> **Stay strictly on `main` — local commits ONLY (NO new branch, NO `git push`). Report directly back to Lead Architect thread `bbf5d9f7-69cb-4f29-b7c0-c32a1e50b553` via `t3_thread_send` when done!**

## 0. Hard Rules & Guardrails
- **Git Rule:** Local commits on **`main`** ONLY. NO new branch, NO `git push`.
- **Exclusions:** ZERO AI features, ZERO auth/accounts, ZERO cloud/team features, ZERO secrets in Git.
- **Keep all locked upgrades intact:** 4 non-erasable core views (`Home | Graph | Library | Meetings`), 40vh cover banner, custom offline sidebar footer, transparent freely resizable Whiteboard, Radix overlays, TanStack Table + `@tanstack/react-virtual` + `@dnd-kit`.
- **No Lint Claim:** There is no lint script in `package.json`.

---

## 1. CRITICAL FIX #1 — BlockNote CSS & Menus Completely Unstyled (BlockNote Look & Feel)

**Root Cause Found:** Neither `BlockNoteWorkspaceEditor.tsx` nor `main.tsx` imports `@blocknote/ariakit/style.css`! As a result, live in the packaged app:
- The `/` Slash menu renders as raw transparent unstyled white text with NO card background, NO border, NO shadow, NO scroll container, overlapping right over the page title, icon, and cover image!
- The block side-menu `+` and `⋮⋮` render as giant ugly browser-default gray square `<button>` boxes sitting awkwardly above the placeholder text and colliding with the `Delete` menu & toggle chevron!

**Required Fix:**
1. Import `@blocknote/ariakit/style.css` cleanly (in `src/renderer/components/editor/BlockNoteWorkspaceEditor.tsx` or `src/renderer/main.tsx`, BEFORE `styles.css` so our Notion token overrides win cleanly).
2. Add crisp, pixel-accurate **Notion dark & light theme overrides** in `src/renderer/styles.css` for ALL BlockNote UI components:
   - **`.bn-suggestion-menu` (`/` slash menu, `@` mention menu, `[[` page link menu):**
     - `background: var(--menu-bg); border: 1px solid var(--menu-border); border-radius: 10px; box-shadow: var(--menu-shadow); padding: 6px; max-height: 340px; width: 310px; overflow-y: auto; z-index: var(--z-menu);`
     - Group headers (`.bn-ak-suggestion-menu-label`, `.bn-suggestion-menu-label`): subtle `11px` uppercase/muted `var(--muted)` with `padding: 6px 8px 4px`, deduplicated group ordering so items are cleanly grouped (`Basic blocks`, `Headings`, `Lists`, `Media`, `Advanced` — NEVER repeating `"Advanced"` / `"Basic blocks"` 4 separate times!).
     - Menu rows (`.bn-suggestion-menu-item`): clean flex row (`height: auto; min-height: 34px; padding: 6px 8px; border-radius: 6px; gap: 10px;`), icon in a subtle `28x28` rounded square (`background: var(--surface-2); border: 1px solid var(--line);`), crisp title (`14px`, `var(--text)`), subtle subtitle (`12px`, `var(--muted)`), right-aligned keyboard badge (`11px`, `var(--faint)`), hover/selected highlight (`background: var(--hover);`).
   - **`.bn-side-menu` (`+` and `⋮⋮` gutter buttons):**
     - **ZERO gray browser button boxes!** Transparent background at rest (`background: transparent; border: 0; color: var(--faint); width: 22px; height: 24px; border-radius: 4px;`), subtle `background: var(--hover); color: var(--text);` on hover, aligned cleanly to the left of the current block line with ZERO vertical gap above text and ZERO overlap with toggles/headings/text!
   - **`.bn-drag-handle-menu` (`⋮⋮` action menu) & `.bn-formatting-toolbar` & `.bn-link-toolbar`:**
     - Styled with exact Notion popover surface (`background: var(--menu-bg); border: 1px solid var(--menu-border); border-radius: 8px; box-shadow: var(--menu-shadow); color: var(--text);`), clean hover rows, zero overlap with the `+`/`⋮⋮` handle buttons!
   - **Placeholder text (`Enter text or type '/' for commands`):** subtle muted `var(--faint)` (NOT harsh bright white!), only shown on the active focused empty block, aligned cleanly flush with the page title left margin!
   - **Toggle / Callout / Code / Quote / Checklist / Headings:** crisp Notion spacing, padding, border radii, and alignment so blocks look indistinguishable from Notion in both Dark and Light mode!

---

## 2. CRITICAL FIX #2 — Sidebar Resize Line Too Thick & Covering Footer/Topbar

**Root Cause Found (`src/renderer/styles.css:235-236`):**
`.sidebar-resizer` has `width: 12px` and `:hover` sets `background: rgb(127 127 127 / 22%)` on the ENTIRE 12px bar from `top: 0` to `bottom: 0`, creating a giant thick vertical gray slab that visibly covers the sidebar footer and topbar seam!

**Required Fix:**
- Keep `.sidebar-resizer` itself **100% `background: transparent !important`** at rest, hover, focus, and while dragging!
- Position the invisible hit target (`width: 8px`) centered strictly on the sidebar border edge (`right: -4px` in LTR, `left: -4px` in RTL; `z-index` kept cleanly so it never paints over footer buttons or modals).
- Draw ONLY a razor-thin **`1px` hairline** (max `2px` while actively dragging) via `.sidebar-resizer::after` (`position: absolute; top: 0; bottom: 0; left: 50%; width: 1px; transform: translateX(-50%); background: transparent; transition: background 120ms ease;`), turning subtle neutral (`rgb(127 127 127 / 24%)` on hover, `rgb(127 127 127 / 38%)` while resizing). Just like Notion — barely noticeable, ultra-refined, zero thick slab!

---

## 3. CRITICAL FIX #3 — Clean Notion Comments UI + Fix Broken Topbar Comment Button on ALL Pages

**User Feedback:**
- Notion's comment bar under the title is ultra-clean: circular user avatar + borderless `"Add a comment..."` input + subtle right-side icons (`📎` attach, `@` mention, circular `↑` send button) + subtle `1px` bottom divider (`border-bottom: 1px solid var(--line)`).
- In AL-Dafter, the comments box looks clunky/messy AND clicking the topbar Comment button (`💬`) does NOTHING on some pages (e.g. `move Api keys` or pages with an embedded database / `pageDiscussions: false` / `layout.discussions === 'off'`).

**Required Fix:**
1. **Fix Topbar Comment Button (`src/renderer/App.tsx` + `src/renderer/components/Editor.tsx`):**
   - Look at `App.tsx:1397`: `if (!detail || !detail.page.pageDiscussions) return;` — remove the silent refusal when `pageDiscussions` is `false` or `layout.discussions === 'off'`! When the user explicitly clicks the topbar `💬` Comment button on ANY page (normal page, page with embedded database, database row page), ALWAYS open and focus the inline comment bar (if `pageDiscussions` was `false` or `layout.discussions === 'off'`, enable/show it cleanly so clicking `💬` NEVER silently fails!).
   - Also wire topbar `💬` cleanly for full-page database views if `database.pageId` exists (or hide/disable cleanly only on non-page views like Home/Graph/Library/Meetings/Settings).
2. **Redesign `PageComments.tsx` + CSS to Match Notion's Clean Inline Bar:**
   - Single sleek horizontal composer row directly beneath the page title (separated from body by a clean `1px solid var(--line)` bottom divider):
     - Left: 24px circular `ProfileAvatar`
     - Center: borderless single-line auto-growing input (`placeholder="Add a comment..."`, `background: transparent; border: 0; outline: none; resize: none; font-size: 14px; color: var(--text);`)
     - Right: compact icon buttons (`@` mention page/person, circular `↑` send button — muted when empty, Notion blue `#2383e2` when text is entered, plus subtle dismiss `×` when opened on an empty page with 0 comments)
   - Existing comments render cleanly above/below in minimal Notion thread style (avatar + author + relative time + clean hover actions `Resolve ✓`, `Reply`, `•••`, NO heavy outer card box or harsh borders!).
   - Keep empty-bar dismiss on `Escape`, `×`, or click-away (existing E2E invariant!).

---

## 4. CRITICAL FIX #4 — Home Page Greeting Box (`<textarea>`) & Clickable Changeable Emoji (+ Global Textarea Audit)

**User Feedback:**
- On the Home page, `"Welcome back,"` renders inside an ugly bordered resizable `<textarea>` with a gray border and diagonal resize handle (`///`) in the bottom-right corner!
- User wants: *"in home page make block like all and dont make the texet like this way any ware and make the emjo can change like any page"*.

**Required Fix:**
1. **Home Greeting (`src/renderer/components/HomeView.tsx` + `styles.css`):**
   - Style the Home greeting cleanly as a seamless, borderless Notion heading block (`border: 0; background: transparent; outline: none; resize: none; overflow: hidden; font-size: 30px; font-weight: 700; line-height: 1.25; color: var(--text); width: 100%;`), auto-sized to its content height with ZERO box border, ZERO focus box, and ZERO resize grip!
   - Also style Home `Quick notes` `<textarea>` cleanly with `resize: none;` (clean subtle Notion surface, zero browser resize grip!).
2. **Changeable Home Emoji (`HomeView.tsx` + `src/shared/types.ts` + `src/shared/crdt.ts`):**
   - Add optional `icon?: string` (default `'👋'`) to `HomeSettings` in `src/shared/types.ts` and preserve/sync it through `normalizeHomeSettings` & Yjs in `src/shared/crdt.ts`!
   - Render the Home emoji as a clickable button (`aria-label="Change home icon"`) using `<PageIcon name={home.icon || '👋'} size={40} />` that opens our **Radix `IconPicker` popover** (same Emojis / Icons / Upload picker as any page!) and saves the selected icon via `saveHome({ icon })`!
3. **Global `<textarea>` Audit (`src/renderer/styles.css` + all components):**
   - Audit EVERY `<textarea>` in `src/renderer/` and ensure `resize: none;` is set globally (`textarea { resize: none; }`) and no text field anywhere displays an ugly raw browser-default gray border or resize grip!

---

## 5. CRITICAL FIX #5 — Customize Layout (`LayoutEditor.tsx`) Notion Polish

Match Notion's exact Customize Layout visual polish:
- Clean dark/light wireframe cards (`Heading`, `Property group`, `Page discussions`, `Content`) with subtle blue top header strip (`rgba(35, 131, 226, 0.14)` fill, `#4ea1f3` label text, `1px solid rgba(35, 131, 226, 0.35)` border, `8px` radius, `⋮⋮` drag handle).
- Centered circular `+` add-section button between wireframe sections.
- Clean vertical divider between canvas and optional side panel with `»` collapse toggle; `+ Add to panel` blue pill opens a **searchable Radix popover** (`Search...` input, `Use an existing property` list with property icons/types, `Create new property` list).
- Right `Page settings` sidebar with crisp visual wireframe thumbnails for `Structure` (`Simple` / `Tabbed`) and clean aligned switches under `Options` (`Inline comments`, `Page discussions`, `Property icons`, `Full width`, `Database templates`).
- Preserve 100% of existing `LayoutEditor` E2E selectors (`Preview:` row labels, Escape closing dropdown only, `Apply` / `Cancel`, drag-to-panel).

---

## 6. Pass A Verification Requirements

1. Run `npm run typecheck` (0 errors).
2. Run `npm test` (100% pass; add/update unit test for `HomeSettings.icon` persistence/CRDT sync).
3. Run `npm run build` (clean).
4. Run targeted Playwright E2E specs covering all modified areas (with **0 `console.error`, 0 `pageerror`, 0 UI error banners**):
   - `tests/e2e/blocknote-whiteboard.spec.ts` (add assertions verifying `.bn-suggestion-menu` has non-transparent solid background + bounded height/scroll + deduplicated group labels, and `.bn-side-menu` buttons have transparent rest background!)
   - `tests/e2e/page-chrome.spec.ts`
   - `tests/e2e/radix-parity.spec.ts`
   - `tests/e2e/notion-parity.spec.ts`
   - `tests/e2e/shell.spec.ts`
   - `tests/e2e/ui-upgrade.spec.ts`
   - Add E2E assertions verifying:
     - Home greeting has `resize: none` and `borderWidth: 0px`, and Home emoji opens `IconPicker` and persists a new emoji across reload!
     - Sidebar resizer itself has `backgroundColor: rgba(0, 0, 0, 0)` on hover (only `::after` draws the 1px hairline).
     - Clicking topbar `Comments` button opens and focuses the comment bar even on a database/embedded-database page!
5. Run `npm run security:audit` (pass).
6. Commit cleanly on `main` (NO branch, NO push) and send your report directly to Lead Architect thread `bbf5d9f7-69cb-4f29-b7c0-c32a1e50b553` via `t3_thread_send`!
