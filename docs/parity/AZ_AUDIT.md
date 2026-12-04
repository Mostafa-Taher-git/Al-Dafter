# A→Z Feature Audit — notion.com/product/all-features (326 features)

Reference corpus: `.parity/site/all-features-az/entries-raw.json` (326 {name, href, description} captured A→Z from the live page) + `entries-classified.json` (auto class).
Statuses are filled per letter as the sweep proceeds: SHIPPED (implemented + tested) / SHIPPED-LOCAL (local equivalent) / GAP (built this batch) / BLOCKED (missing reference — see QUESTIONS) / EXCLUDED-AI / EXTERNAL / ENTERPRISE / OWNER / IMPORT.

## Page-media conflict (documented, do not guess)

Our fetch of the all-features page returns **`thumbnail: null` for all 326 features**, zero ctfassets media URLs, zero `<video>/<iframe>` nodes, and the network log shows only sentry + etClient — **no screenshots and no video are served to us** (experiment flag `marketing_all_features_dollywood` present). web_search found no dedicated A→Z video. Per-feature screenshots therefore come from each entry's linked **help page** (capture pipeline: `.parity/capture-help-text.mjs`); if the user has the video URL, log it in QUESTIONS A-Q1.

## Letter A (38 features) — status

| # | Feature | Class | Status | Evidence / note |
|---|---------|-------|--------|-----------------|
| 1 | [Account settings](https://www.notion.com/help/account-settings) | CORE_CANDIDATE | SHIPPED-B8 | Profile photo, Use-system setting, Start-week-Monday, preferred name; cloud account items excluded by local design |
| 2 | [Action item extraction](https://www.notion.com/product/notetaker) | CORE_CANDIDATE | EXCLUDED-AI | Notetaker AI |
| 3 | [Add page](https://www.notion.com/help/create-your-first-page#create-a-page) | CORE_CANDIDATE | SHIPPED | Sidebar New page (e2e) |
| 4 | [Advanced filters](https://www.notion.com/help/guides/using-advanced-database-filters) | CORE_CANDIDATE | SHIPPED | Nested AND/OR filters (database.spec) |
| 5 | [Agent connected-app actions](https://www.notion.com/help/category/notion-ai-connectors) | AI | EXCLUDED-AI | AI feature |
| 6 | [Agent instructions](https://www.notion.com/help/instructions-for-notion-agent) | AI | EXCLUDED-AI | AI feature |
| 7 | [Agent knowledge](https://www.notion.com/help/custom-agents-sharing-and-permissions#what-your-custom-agent-can-access) | AI | EXCLUDED-AI | AI feature |
| 8 | [Agent MCP tools](https://www.notion.com/help/connect-mcp-servers-to-your-notion-agent) | AI | EXCLUDED-AI | AI feature |
| 9 | [Agent Orchestration](https://www.notion.com/help/use-claude-agents-in-notion) | AI | EXCLUDED-AI | AI feature |
| 10 | [Agent permissions](https://www.notion.com/help/custom-agents-sharing-and-permissions) | AI | EXCLUDED-AI | AI feature |
| 11 | [Agent run history](https://www.notion.com/help/audit-log#filter-your-audit-log) | AI | EXCLUDED-AI | AI feature |
| 12 | [Agent sharing and templates](https://www.notion.com/help/custom-agents-sharing-and-permissions#duplicate-a-custom-agent) | AI | EXCLUDED-AI | AI feature |
| 13 | [Agent templates](https://www.notion.com/custom-agent-templates) | AI | EXCLUDED-AI | AI feature |
| 14 | [Agent triggers](https://www.notion.com/help/custom-agents) | AI | EXCLUDED-AI | AI feature |
| 15 | [AI Autofill](https://www.notion.com/help/database-automations) | AI | EXCLUDED-AI | AI feature |
| 16 | [AI chat history](https://www.notion.com/help/notion-agent#chat-history) | AI | EXCLUDED-AI | AI feature |
| 17 | [AI connectors](https://www.notion.com/help/notion-ai-connectors) | AI | EXCLUDED-AI | AI feature |
| 18 | [AI custom instructions](https://www.notion.com/help/instructions-for-notion-agent) | AI | EXCLUDED-AI | AI feature |
| 19 | [AI editing](https://www.notion.com/help/notion-ai-faqs) | AI | EXCLUDED-AI | AI feature |
| 20 | [AI image generation/editing](https://www.notion.com/help/create-and-edit-images-with-notion-ai) | AI | EXCLUDED-AI | AI feature |
| 21 | [AI meeting summaries](https://www.notion.com/help/ai-meeting-notes) | AI | EXCLUDED-AI | AI feature |
| 22 | [AI memory and personalization](https://www.notion.com/help/notion-agent#personalize-your-agent) | AI | EXCLUDED-AI | AI feature |
| 23 | [AI model selection](https://www.notion.com/help/notion-agent#how-to-work-with-your-agent) | AI | EXCLUDED-AI | AI feature |
| 24 | [AI properties](https://www.notion.com/help/autofill#autofill) | AI | EXCLUDED-AI | AI feature |
| 25 | [AI Q&A](https://www.notion.com/help/enterprise-search) | AI | EXCLUDED-AI | AI feature |
| 26 | [AI translation](https://www.notion.com/help/notion-ai-faqs#notion-ai-inline) | AI | EXCLUDED-AI | AI feature |
| 27 | [AI web search](https://www.notion.com/help/notion-ai-faqs#notion-ai-settings) | AI | EXCLUDED-AI | AI feature |
| 28 | [AI writing](https://www.notion.com/help/guides/notion-ai-for-docs) | AI | EXCLUDED-AI | AI feature |
| 29 | [Anonymous and named responses](https://www.notion.com/help/forms#share-your-form) | PRODUCT_AREA | OWNER | Forms need hosting — cloud feature |
| 30 | [API](https://www.notion.com/help/guides/connect-tools-to-notion-api) | API_DEV | SHIPPED-LOCAL | Local API + MCP window.alDafter (cloud public API = external) |
| 31 | [API rate limits](https://developers.notion.com/reference/request-limits) | API_DEV | EXTERNAL | Cloud API |
| 32 | [API webhooks](https://developers.notion.com/reference/webhooks) | API_DEV | EXTERNAL | Cloud API |
| 33 | [Archive pages](https://www.notion.com/help/archive-pages) | CORE_CANDIDATE | SHIPPED | Trash + restore (e2e) |
| 34 | [Asana importer](https://www.notion.com/help/guides/import-projects-asana-connected-work) | IMPORT_EXPORT | IMPORT | Importer scope — see B4 import work; Asana-specific mapping not built |
| 35 | [Audit log](https://www.notion.com/help/audit-log) | ENTERPRISE_ADMIN | ENTERPRISE | Workspace admin console |
| 36 | [Automation conditions](https://www.notion.com/help/database-automations#database-automation-triggers) | AI | OWNER | Database automations engine — scope decision needed |
| 37 | [Availability sharing](https://www.notion.com/help/availability-blocking-and-time-zones) | PRODUCT_AREA | EXTERNAL | Notion Calendar / Cal.com |

Letter A count in corpus: 37.

## Letters B–Z (pending)

Process per letter: (1) capture each feature's help page text+images; (2) curate status against the app; (3) implement quick TEXT-backed gaps + e2e; (4) contact sheet of letter help screenshots presented to the user; (5) fold into the next batch package.

| Feature | Class | Status | Evidence / note |
|---------|-------|--------|-----------------|
| Backlinks | CORE_CANDIDATE | — | |
| Backups | IMPORT_EXPORT | — | |
| Bar charts | PRODUCT_AREA | — | |
| Basic blocks | CORE_CANDIDATE | — | |
| Block action | CORE_CANDIDATE | — | |
| Block drag and drop | CORE_CANDIDATE | — | |
| Block styling | CORE_CANDIDATE | — | |
| Board view | CORE_CANDIDATE | — | |
| Booking links | PRODUCT_AREA | — | |
| Breadcrumb | CORE_CANDIDATE | — | |
| Bulk Editor | CORE_CANDIDATE | — | |
| Button actions | PRODUCT_AREA | — | |
| Button block | PRODUCT_AREA | — | |
| Button property | CORE_CANDIDATE | — | |
| Button trigger | PRODUCT_AREA | — | |
| Calculations | CORE_CANDIDATE | — | |
| Calendar command menu | EXTERNAL_CALENDAR | — | |
| Calendar mobile apps | EXTERNAL_CALENDAR | — | |
| Calendar view | CORE_CANDIDATE | — | |
| Chart axes and colors | PRODUCT_AREA | — | |
| Chart view | PRODUCT_AREA | — | |
| Closed access | ENTERPRISE_ADMIN | — | |
| Code blocks | CORE_CANDIDATE | — | |
| Column | CORE_CANDIDATE | — | |
| Column-based permissions | CORE_CANDIDATE | — | |
| Comment resolution | CORE_CANDIDATE | — | |
| Comments | CORE_CANDIDATE | — | |
| Conditional color | CORE_CANDIDATE | — | |
| Conditional form logic | PRODUCT_AREA | — | |
| Confluence importer | IMPORT_EXPORT | — | |
| Connection allowlist | ENTERPRISE_ADMIN | — | |
| Connections | PRODUCT_AREA | — | |
| Connections management | CORE_CANDIDATE | — | |
| Consultants | PRODUCT_AREA | — | |
| Content ownership transfer | ENTERPRISE_ADMIN | — | |
| Contrast support | CORE_CANDIDATE | — | |
| Copy link to block | CORE_CANDIDATE | — | |
| Creation controls | ENTERPRISE_ADMIN | — | |
| Credit management | AI | — | |
| CSV importer | IMPORT_EXPORT | — | |
| Custom Agents | AI | — | |
| Custom domains | EXTERNAL_SITES | — | |
| Custom emoji uploads | CORE_CANDIDATE | — | |
| Custom HTML block | CORE_CANDIDATE | — | |
| Dark mode and themes | CORE_CANDIDATE | — | |
| Dashboard view | PRODUCT_AREA | — | |
| Dashboard widgets | PRODUCT_AREA | — | |
| Data loss prevention | ENTERPRISE_ADMIN | — | |
| Data residency | ENTERPRISE_ADMIN | — | |
| Data retention | ENTERPRISE_ADMIN | — | |
| Database automations | CORE_CANDIDATE | — | |
| Database events | EXTERNAL_CALENDAR | — | |
| Database export to CSV | IMPORT_EXPORT | — | |
| Database performance optimization | CORE_CANDIDATE | — | |
| Database properties | CORE_CANDIDATE | — | |
| Database search | CORE_CANDIDATE | — | |
| Database sync | CORE_CANDIDATE | — | |
| Database tables | CORE_CANDIDATE | — | |
| Database templates | CORE_CANDIDATE | — | |
| Database view operators | CORE_CANDIDATE | — | |
| Default enrollment | ENTERPRISE_ADMIN | — | |
| Define variables | CORE_CANDIDATE | — | |
| Dependencies | CORE_CANDIDATE | — | |
| Desktop apps | EXTERNAL_DESKTOP | — | |
| Desktop tabs | EXTERNAL_DESKTOP | — | |
| Developer Mode | CORE_CANDIDATE | — | |
| Domain management | EXTERNAL_SITES | — | |
| Donut charts | PRODUCT_AREA | — | |
| Duplicate page | CORE_CANDIDATE | — | |
| Duplicate public pages | CORE_CANDIDATE | — | |
| Duplicate view | CORE_CANDIDATE | — | |
| Edit pages | CORE_CANDIDATE | — | |
| Edit property | AI | — | |
| Email notifications | CORE_CANDIDATE | — | |
| Embeds | CORE_CANDIDATE | — | |
| Emoji reactions | CORE_CANDIDATE | — | |
| Enterprise key management | ENTERPRISE_ADMIN | — | |
| Enterprise search | AI | — | |
| Equation block | CORE_CANDIDATE | — | |
| Event notifications | EXTERNAL_CALENDAR | — | |
| Evernote importer | IMPORT_EXPORT | — | |
| Export restrictions | IMPORT_EXPORT | — | |
| Favorites | CORE_CANDIDATE | — | |
| Feed view | CORE_CANDIDATE | — | |
| Figma embed | CORE_CANDIDATE | — | |
| File and image chat | AI | — | |
| File uploads | CORE_CANDIDATE | — | |
| Find in page | CORE_CANDIDATE | — | |
| Form builder | PRODUCT_AREA | — | |
| Form customization | PRODUCT_AREA | — | |
| Form notifications | CORE_CANDIDATE | — | |
| Form questions | PRODUCT_AREA | — | |
| Forms on sites | PRODUCT_AREA | — | |
| Formula | PRODUCT_AREA | — | |
| Formula editor | PRODUCT_AREA | — | |
| Freeze columns | CORE_CANDIDATE | — | |
| Full-page database | CORE_CANDIDATE | — | |
| Full-width pages | CORE_CANDIDATE | — | |
| Gallery view | CORE_CANDIDATE | — | |
| Generic embed block | CORE_CANDIDATE | — | |
| Google Docs importer | IMPORT_EXPORT | — | |
| Google Drive embed | CORE_CANDIDATE | — | |
| Guest | CORE_CANDIDATE | — | |
| Guest invites | CORE_CANDIDATE | — | |
| Guest management controls | CORE_CANDIDATE | — | |
| Help | CORE_CANDIDATE | — | |
| HIPAA compliance | ENTERPRISE_ADMIN | — | |
| HTML import | IMPORT_EXPORT | — | |
| Icon picker | CORE_CANDIDATE | — | |
| Image editing and captions | CORE_CANDIDATE | — | |
| Inbox | CORE_CANDIDATE | — | |
| Inbox management with Notion Agent | AI | — | |
| Inline comments | CORE_CANDIDATE | — | |
| Inline database | CORE_CANDIDATE | — | |
| Insert blocks | CORE_CANDIDATE | — | |
| Integration directory | PRODUCT_AREA | — | |
| Internal integrations | API_DEV | — | |
| Invite controls | ENTERPRISE_ADMIN | — | |
| IP address restrictions | CORE_CANDIDATE | — | |
| Keyboard shortcuts | CORE_CANDIDATE | — | |
| Legal hold | CORE_CANDIDATE | — | |
| Library | CORE_CANDIDATE | — | |
| Line charts | PRODUCT_AREA | — | |
| Link previews | CORE_CANDIDATE | — | |
| Link to page block | CORE_CANDIDATE | — | |
| Linked view of data source | CORE_CANDIDATE | — | |
| List view | CORE_CANDIDATE | — | |
| Live collaboration | CORE_CANDIDATE | — | |
| Live database data | CORE_CANDIDATE | — | |
| Localization | CORE_CANDIDATE | — | |
| Locked views | CORE_CANDIDATE | — | |
| Locking | CORE_CANDIDATE | — | |
| Login methods | CORE_CANDIDATE | — | |
| Loom embed | CORE_CANDIDATE | — | |
| Map embed | CORE_CANDIDATE | — | |
| Map view | CORE_CANDIDATE | — | |
| Markdown import | IMPORT_EXPORT | — | |
| Markdown shortcuts | CORE_CANDIDATE | — | |
| MCP | CORE_CANDIDATE | — | |
| MCP connections | API_DEV | — | |
| Media blocks | CORE_CANDIDATE | — | |
| Meeting audio recording | CORE_CANDIDATE | — | |
| Meeting detection notifications | CORE_CANDIDATE | — | |
| Meeting transcription | AI | — | |
| Members | CORE_CANDIDATE | — | |
| Mentions | CORE_CANDIDATE | — | |
| Mermaid | CORE_CANDIDATE | — | |
| MFA enforcement | CORE_CANDIDATE | — | |
| Miro embed | CORE_CANDIDATE | — | |
| Mobile apps | CORE_CANDIDATE | — | |
| Mobile push notifications | CORE_CANDIDATE | — | |
| Mobile share extension | CORE_CANDIDATE | — | |
| Mobile widgets | CORE_CANDIDATE | — | |
| Monday.com importer | IMPORT_EXPORT | — | |
| Move page | CORE_CANDIDATE | — | |
| Multi-block selection | CORE_CANDIDATE | — | |
| Multi-source databases | CORE_CANDIDATE | — | |
| Multiple calendars | CORE_CANDIDATE | — | |
| Navigation | CORE_CANDIDATE | — | |
| Nested pages | CORE_CANDIDATE | — | |
| Network control | CORE_CANDIDATE | — | |
| No training on your data | AI | — | |
| Notification settings | CORE_CANDIDATE | — | |
| Notifications | CORE_CANDIDATE | — | |
| Notion Agent | AI | — | |
| Notion Agents app | AI | — | |
| Notion Calendar | EXTERNAL_CALENDAR | — | |
| Notion CLI | CORE_CANDIDATE | — | |
| Notion Sites | EXTERNAL_SITES | — | |
| Number charts | PRODUCT_AREA | — | |
| Number format options | CORE_CANDIDATE | — | |
| OAuth for public integrations | API_DEV | — | |
| Offline access | CORE_CANDIDATE | — | |
| Open access | CORE_CANDIDATE | — | |
| Open page, form, or URL | PRODUCT_AREA | — | |
| Open pages in preview mode | CORE_CANDIDATE | — | |
| Owners | ENTERPRISE_ADMIN | — | |
| Page added trigger | AI | — | |
| Page analytics | CORE_CANDIDATE | — | |
| Page cover | CORE_CANDIDATE | — | |
| Page export | IMPORT_EXPORT | — | |
| Page font options | CORE_CANDIDATE | — | |
| Page icons and covers customization | CORE_CANDIDATE | — | |
| Page layout | CORE_CANDIDATE | — | |
| Page links | CORE_CANDIDATE | — | |
| Page management | ENTERPRISE_ADMIN | — | |
| Page permission defaults | CORE_CANDIDATE | — | |
| Page verification | CORE_CANDIDATE | — | |
| Participant identification | CORE_CANDIDATE | — | |
| Permissions | CORE_CANDIDATE | — | |
| Presence indicators | CORE_CANDIDATE | — | |
| Presentation mode | CORE_CANDIDATE | — | |
| Private access | ENTERPRISE_ADMIN | — | |
| Profile | CORE_CANDIDATE | — | |
| Property defaults | CORE_CANDIDATE | — | |
| Property edited trigger | AI | — | |
| Property visibility | CORE_CANDIDATE | — | |
| Public integrations | API_DEV | — | |
| Public page publishing | CORE_CANDIDATE | — | |
| Public sharing restrictions | CORE_CANDIDATE | — | |
| Quick capture | CORE_CANDIDATE | — | |
| Quick filters | CORE_CANDIDATE | — | |
| Quick find | CORE_CANDIDATE | — | |
| Quip importer | IMPORT_EXPORT | — | |
| Recent pages | CORE_CANDIDATE | — | |
| Recurring templates | CORE_CANDIDATE | — | |
| Relation | CORE_CANDIDATE | — | |
| Reminders | CORE_CANDIDATE | — | |
| Remove Notion branding | CORE_CANDIDATE | — | |
| Request access | CORE_CANDIDATE | — | |
| Required questions | PRODUCT_AREA | — | |
| Response database | CORE_CANDIDATE | — | |
| Restricted member | CORE_CANDIDATE | — | |
| Rich text formatting | CORE_CANDIDATE | — | |
| Role-based access | ENTERPRISE_ADMIN | — | |
| Rollup | CORE_CANDIDATE | — | |
| Row page templates | CORE_CANDIDATE | — | |
| SAML SSO | ENTERPRISE_ADMIN | — | |
| Scheduled trigger | AI | — | |
| Scheduling | PRODUCT_AREA | — | |
| SCIM API | ENTERPRISE_ADMIN | — | |
| SDK | API_DEV | — | |
| Search engine indexing | CORE_CANDIDATE | — | |
| Search filters | CORE_CANDIDATE | — | |
| Searchable meeting notes | AI | — | |
| Seat and billing management | CORE_CANDIDATE | — | |
| Security and compliance | ENTERPRISE_ADMIN | — | |
| Send email | AI | — | |
| Send notification | AI | — | |
| Send Slack notification | AI | — | |
| SEO settings | CORE_CANDIDATE | — | |
| Session and device management | CORE_CANDIDATE | — | |
| Share links | CORE_CANDIDATE | — | |
| Shareable forms | PRODUCT_AREA | — | |
| Sharing permissions | ENTERPRISE_ADMIN | — | |
| Show confirmation | CORE_CANDIDATE | — | |
| Sidebar | CORE_CANDIDATE | — | |
| Sidebar edit controls | ENTERPRISE_ADMIN | — | |
| Sidebar sections | CORE_CANDIDATE | — | |
| Site analytics | CORE_CANDIDATE | — | |
| Site themes and styling | CORE_CANDIDATE | — | |
| Skill templates | CORE_CANDIDATE | — | |
| Skills | CORE_CANDIDATE | — | |
| Slash commands | CORE_CANDIDATE | — | |
| Small text | CORE_CANDIDATE | — | |
| Sprints | CORE_CANDIDATE | — | |
| Stacked and grouped charts | PRODUCT_AREA | — | |
| Sub-grouping | CORE_CANDIDATE | — | |
| Sub-items | CORE_CANDIDATE | — | |
| Suggested edits | CORE_CANDIDATE | — | |
| Synced block updates | CORE_CANDIDATE | — | |
| Synced blocks | CORE_CANDIDATE | — | |
| Tabbed view | CORE_CANDIDATE | — | |
| Table | CORE_CANDIDATE | — | |
| Table of contents | CORE_CANDIDATE | — | |
| Table view | CORE_CANDIDATE | — | |
| Tabs | CORE_CANDIDATE | — | |
| Teamspaces | ENTERPRISE_ADMIN | — | |
| Template buttons | PRODUCT_AREA | — | |
| Template gallery | CORE_CANDIDATE | — | |
| Template marketplace | CORE_CANDIDATE | — | |
| Templates | CORE_CANDIDATE | — | |
| Time zone support | CORE_CANDIDATE | — | |
| Timeline view | CORE_CANDIDATE | — | |
| Transcription summary | AI | — | |
| Trash and restore | CORE_CANDIDATE | — | |
| Trello importer | IMPORT_EXPORT | — | |
| Turn into | CORE_CANDIDATE | — | |
| Two-step verification | CORE_CANDIDATE | — | |
| Two-way relations | CORE_CANDIDATE | — | |
| Typeform embed | CORE_CANDIDATE | — | |
| User Group | CORE_CANDIDATE | — | |
| Version history | CORE_CANDIDATE | — | |
| Video meeting join | CORE_CANDIDATE | — | |
| View controls | CORE_CANDIDATE | — | |
| Web bookmark | CORE_CANDIDATE | — | |
| Web Clipper | CORE_CANDIDATE | — | |
| Webhook actions | CORE_CANDIDATE | — | |
| Wiki | CORE_CANDIDATE | — | |
| Word importer | IMPORT_EXPORT | — | |
| Workers | CORE_CANDIDATE | — | |
| Workspace analytics | CORE_CANDIDATE | — | |
| Workspace directory | CORE_CANDIDATE | — | |
| Workspace export | IMPORT_EXPORT | — | |
| Workspace search | CORE_CANDIDATE | — | |
| Workspace settings | CORE_CANDIDATE | — | |
| Workspace switcher | CORE_CANDIDATE | — | |
| Wrap cell content | CORE_CANDIDATE | — | |
| ZIP/universal importer | IMPORT_EXPORT | — | |

Remaining features: 289. Total: 326.

## Letter B (15 features) — status (batch 9)

Backlinks/Backups/Basic blocks/Block action/Block drag&drop/Block styling/Board view/Breadcrumb = SHIPPED (existing e2e). Bulk Editor = GAP CLOSED (checkbox multi-select + property bar, e2e bulk-edit.spec). Bar charts + Button family = OWNER questions B-Q1/B-Q2. Booking links = EXTERNAL.

## Letter C (29 features) — status (batch 10)

SHIPPED: Calculations, Calendar view, Code blocks, Column, Comment resolution, Comments, Copy link to block, CSV importer, Custom emoji uploads (+ Connections management SHIPPED-LOCAL). GAP CLOSED: Conditional color (View settings → rules → row/property tint from measured palette, e2e). BLOCKED: Contrast (A-Q2). OWNER: charts (B-Q1), forms logic, Custom HTML block (C-Q1). EXTERNAL/ENTERPRISE/IMPORT/AI: as tabled.

## Letter D (27 features) — status (batch 11)

SHIPPED: dark mode/themes, database properties/search/tables/templates/view operators/performance-local, duplicate page. GAP CLOSED: Database export to CSV, Developer Mode, Duplicate view (batch 11); **Dependencies + sub-items (batch 13)** — More → Sub-items (turn on/off, Display options nested/flattened/card, Filter options parents/both/sub-items, Advanced: Property + Show nesting toggle on title, parent count badge, cascade delete) and More → Dependencies (automatic date shifting: overlap/maintain/never + Avoid weekends, add/remove dependency from row, automatic shifts on date edits). Evidence: `tests/e2e/dependencies.spec.ts` 3/3 + `tests/subitems.test.ts` 12/12. QUESTION: Define variables (D-Q1 formula engine). OWNER: dashboards ×2, automations, donut (B-Q1 family). EXTERNAL/ENTERPRISE: as tabled.

## Letter E (11 features) — status (batch 12)

| # | Feature | Status | Notes |
|---|---|---|---|
| E1 | Emoji reactions | GAP-CLOSED (Batch 12) | `.parity/site/help-comments/` (text + 8 CDN images downloaded to image-search/az-help/letter-e). Comment: hover → 🙂 → 12-emoji picker → chips, toggle, per-user. Inline: select text → toolbar 🙂 → chips under block (quote title). Schema v10: `comments.reactions` JSON + block `data.reactions` whitelisted in `normalizeBlockData` (B10 appliedColor-class bug: vault stripped unknown keys). IPC `comments:toggle-reaction` + preload; local-api mirror; `Reactions.tsx`. Picker set: 👍❤️😄🎉🚀👀✅🙏😂😮😢🔥 (Notion's published list not captured — documented). E2E reactions.spec 2/2. |
| E2 | Email notifications | EXCLUDED (local-only) | Cloud. |
| E3 | Embeds | SHIPPED (B6) | `editor.spec.ts` Web embed URL. |
| E4 | Enterprise key management | ENTERPRISE | |
| E5 | Enterprise search | EXCLUDED (AI/cloud) | |
| E6 | Equation block | SHIPPED (B5) | `editor.spec.ts` Equation expression. |
| E7 | Event notifications | EXTERNAL | Notion Calendar. |
| E8 | Evernote importer | IMPORT | Next importer. |
| E9 | Edit pages | SHIPPED (B9) | Bulk Editor. |
| E10 | Edit property | EXCLUDED (AI) | Automation action. |
| E11 | Export restrictions | ENTERPRISE | |

## Letter F (16 features) — status (batch 14)

| # | Feature | Status | Notes |
|---|---|---|---|
| F1 | Favorites | SHIPPED | Sidebar Favorites section + page menu "Add/Remove from Favorites"; e2e `editor-save.spec`, `shell.spec:345`. |
| F2 | Feed view | GAP-CLOSED (Batch 14) | New `feed` view type (help/feeds): Add view → Feed renders linear stacked cards (icon, title, visible properties); View settings → **Property visibility** checkboxes (per-view `visibleColumns`); wired through types/CRDT/vault/MCP enums. e2e `letter-f.spec` 3/3. |
| F3 | Figma embed | SHIPPED (generic embed) | Embed block accepts any URL incl. Figma (help/writing-and-editing-basics#types-of-content); `editor.spec` Web embed URL. |
| F4 | File and image chat | EXCLUDED (AI) | Notion Agent. |
| F5 | File uploads | SHIPPED | Image/audio/file blocks + filesMedia column; `editor.spec` image caption/align/size. |
| F6 | Find in page | GAP-CLOSED (Batch 14) | help/search: cmd/ctrl+F opens the find window; query input + `N/M` count (aria-live) + Previous/Next match + Escape closes; matches painted via CSS Custom Highlight API (no DOM mutation), current match scrolled into view. e2e `letter-f.spec`. |
| F7 | Form builder | OWNER F-Q1 | help-forms captured; local forms family = product-area scope (with C-Q1 conditional logic). |
| F8 | Form customization | OWNER F-Q1 | |
| F9 | Form notifications | OWNER F-Q1 | Response alerts also touch the excluded cloud-notification family (E2). |
| F10 | Form questions | OWNER F-Q1 | |
| F11 | Forms on sites | EXTERNAL + F-Q1 | Public hosting = Notion Sites family (EXTERNAL). |
| F12 | Formula | QUESTION (D-Q1 restated) | Formula column exists but `readOnlyCellValue` still shows the `options[0]` placeholder. D-Q1 (formula engine scope: Formulas 2.0 `let`/`lets`, dot notation, prop(), rich outputs — help/formulas captured) remains open; not implemented this batch (same handling as charts/buttons OWNER family). |
| F13 | Formula editor | QUESTION (D-Q1) | Autocomplete/function help follows the engine decision. |
| F14 | Freeze columns | GAP-CLOSED (Batch 14) | help/views-filters-and-sorts#freeze-column: column name → **Freeze up to column** / **Unfreeze column** (table views); frozen prefix sticks to the left edge while scrolling (`position: sticky`, per-column left offsets from live widths, row/conditional tint preserved under frozen cells). e2e `letter-f.spec`. |
| F15 | Full-page database | SHIPPED | Database pages render the full DatabaseView as the page body (App.tsx). |
| F16 | Full-width pages | SHIPPED | Appearance menu → Full width switch; `editor.spec:197`. |

## Letter G (7 features) — status (batch 15)

| # | Feature | Status | Notes |
|---|---|---|---|
| G1 | Gallery view | SHIPPED | Card grid + center peek geometry; `gallery-parity.spec.ts` (B2), spec `docs/parity/specs/gallery-view.md`. |
| G2 | Generic embed block | SHIPPED | Embed block accepts any URL; `editor.spec.ts` embed + Web embed URL. |
| G3 | Google Docs importer | IMPORT | Import family (Settings → Import: txt/md/html/csv/tsv today; .doc/.docx/pdf explicitly "not available in local mode yet") — queued with Evernote (E8) toward the Z universal/ZIP importer. |
| G4 | Google Drive embed | SHIPPED (generic embed) | Google Docs/Sheets/Slides URLs embed through the generic embed block (same as Figma, F3). |
| G5 | Guest | EXCLUDED (cloud) | Guest = cloud workspace membership; local single-user app has no guests. |
| G6 | Guest invites | EXCLUDED (cloud) | |
| G7 | Guest management controls | EXCLUDED (cloud) | Workspace admin controls. |

## Letter H (3 features) — status (batch 16)

| # | Feature | Status | Notes |
|---|---|---|---|
| H1 | Help | SHIPPED | Sidebar "Help and shortcuts" menu (CircleHelp → docs/shortcuts menu); `shell.spec.ts:165,208`. |
| H2 | HIPAA compliance | ENTERPRISE | Workspace admin compliance configuration. |
| H3 | HTML import | SHIPPED | Settings → Import accepts .html/.htm → `htmlToPageBlocks` page import; e2e `settings.spec` "imports HTML files as pages" (batch 16). |

## Letter I (11 features) — status (batch 17)

| # | Feature | Status | Notes |
|---|---|---|---|
| I1 | Icon picker | SHIPPED | `IconPicker.tsx`; editor.spec:97-127; v050:125 (pre-existing, reconfirmed). |
| I2 | Image editing and captions | SHIPPED | help/images-files-and-media: ••• menu = Crop image / Alt text / Download image + Mask row (None/Circle/Rounded); crop = drag rect → Save (canvas bake, schema keeps full asset); Alt text → hover ALT badge (`data-alt` + `img[alt]`); caption input; align/size toolbar. **Implementation note:** Notion nests Mask inside the Crop dialog (shapes icon top-left + Save) — Al-Dafter exposes Mask as a menu row with immediate apply (same three outcomes: none/circle/rounded); recorded as a UX difference, not a spec gap. e2e `letter-i.spec.ts` "crop, alt text, and circle mask persist". |
| I3 | Inbox | SHIPPED-LOCAL | help/updates-and-notifications#inbox: page-update toasts ("Page duplicated." etc.) now also push into a sidebar Inbox popover (`.inbox-popover`) — filter Unread only / Archived / All, mark read/unread, archive + Restore, bulk Archive read/all, unread badge (`.inbox-unread-count`), Escape closes; cap 100 items in `AppSettings.inboxItems`; grouped per help = page/thread (item carries pageId). Desktop push timing + Notion Agent row = EXCLUDED-AI. e2e `letter-i.spec.ts` "the sidebar Inbox collects page-update toasts…". |
| I4 | Inbox management with Notion Agent | EXCLUDED-AI | Notion Agent = AI product surface. |
| I5 | Inline comments | SHIPPED | Format toolbar Comment (selection → anchor `{blockId, text}`) + Ctrl+Shift+M; anchor_json column (schema v11) threads through api → preload → main → vault (200/2000 caps); quoted passage painted with CSS Custom Highlight `::highlight(al-dafter-comment)` (no DOM spans — BlockEditor writes innerHTML back); click highlighted text → flash + scroll-to thread; ZWSP hardened (findAnchorRange skips `\u200B`; capture strips at both sites); replies one level deep (pre-existing). e2e `letter-i.spec.ts` "comments anchor to a selection…". |
| I6 | Inline database | SHIPPED | `.database-view.is-embedded` (DatabaseView.tsx:798); get-started "Database" shortcut + existing inline conversion (pre-existing, reconfirmed via e2e). |
| I7 | Insert blocks | OWNER | help/category/automations — get-started shortcuts (New page → Templates / Database) are the local stand-in; automation-class insert flows = OWNER product area. e2e `letter-i.spec.ts` "get-started shortcuts insert a template…". |
| I8 | Integration directory | EXCLUDED | notion.com/connections = cloud directory of third-party integrations. |
| I9 | Internal integrations | SHIPPED-LOCAL | Local API-key connections surface (pre-existing; API surface documented in batch-12). |
| I10 | Invite controls | ENTERPRISE | help/workspace-settings#workspace-security — cloud workspace member invites. |
| I11 | IP address restrictions | ENTERPRISE | Workspace/network admin policy. |

## Letter J (0 features) — status (batch 18)

No entries in the 326-feature all-features list begin with **J** (checked
`.parity/site/all-features-az/entries-classified.json`, derived from `name[0]`).
Nothing to build, exclude, or defer — batch 18 is a docs-only merge step.

## Letter K (1 feature) — status (batch 19)

**K = Keyboard shortcuts** (`.parity/site/all-features-az/entries-classified.json`,
filter `name[0]`, K index 1 of 1). Reference: `.parity/site/help-shortcuts/`
(help/keyboard-shortcuts full text + full.png). Status: **SHIPPED** — local
implementation of the help text as an Electron/Chromium desktop binding set.

| Help /keyboard-shortcuts item | Status | Where |
| --- | --- | --- |
| Search / Quick Find (cmd+K, cmd+P) | SHIPPED (prior) | App keydown; cmd/ctrl+K over a **selection** now opens the link dialog instead (context split) |
| Find in page (cmd+F) | SHIPPED (prior) | FindInPage |
| Copy page URL (cmd+L) | **SHIPPED (19)** | App keydown → `copyPageLink` |
| Back / forward (cmd+[ / cmd+]) | SHIPPED (prior) | App history |
| Database peek previous/next page | **SHIPPED-LOCAL (19)** | ctrl+K (prev) / ctrl+J (next) — Windows help binding; gated **before** search only while a database peek with row order is open. Help also lists ctrl+K as prev page AND search — resolved context-first (peek wins when open). Mac ctrl+shift+K/J accepted too |
| Dark/light mode (cmd+shift+L) | SHIPPED (prior) | App keydown |
| New page (cmd+N), reopen tab (cmd+shift+T) | SHIPPED (prior) | App keydown |
| New tab (cmd+T) | SHIPPED-LOCAL (prior) | local binding = create page (no blank start tab; D8-adjacent — documented) |
| New window (cmd+shift+N, option+shift+click) | EXCLUDED | single-window app |
| Ctrl+click internal links open in tabs | SHIPPED (prior) | tab strip (batch 3) |
| Emoji `:name` + OS picker | SHIPPED-LOCAL / EXCLUDED | `:name` menu shipped (prior); OS system picker = EXTERNAL |
| Markdown shortcuts (inline, lists, headings, quote, divider) | SHIPPED (prior) | applyInlineMarkdown |
| Enter / shift+enter | SHIPPED (prior) | keydown |
| Comment (cmd+shift+M) | SHIPPED (prior) | Editor |
| Bold/italic/underline/strikethrough/inline code (cmd+B/I/U, cmd+shift+S, cmd+E) | SHIPPED (prior) | shortcutFormat |
| Add link over selected text (cmd+K) | **SHIPPED (19)** | link dialog (replaced broken `window.prompt`, which never worked — no polyfill in the sandbox) + toolbar Add-link button fixed + paste-URL-over-selection creates a link |
| Tab / shift+tab indent | SHIPPED (prior) | keydown |
| /turn, /color menus | SHIPPED (prior batch) | BlockMenu submenus (`/color` = block tint; text/highlight colors live in the selection toolbar palette — local split, same names) |
| Block types ctrl+shift+0–9 | SHIPPED (prior) | 0–8; **9 (page)** excluded — no page-block kind |
| Zoom (cmd+/-, ctrl+/-) | **SHIPPED (19)** | preload `webFrame` (runtime-only, not persisted) |
| Up one level (cmd+shift+U) | **SHIPPED (19)** | App keydown → parent page |
| Esc select/clear block; ctrl+A once = block; arrows / shift+arrows | SHIPPED (prior) | interactions |
| Space opens selected image full-screen | **SHIPPED (19)** | media wrapper focus + Space / ctrl+enter → lightbox (image + embed) |
| cmd/shift+click & alt/shift+click block select; shift+click range | **SHIPPED (19)** | wrapper click — single-range model (Chromium Selection holds ONE range): plain shift = span range, alt/cmd+shift = edge shrink/extend toggle, pointerdown snapshot; middle-of-range removal not representable (engine limit, no-op) |
| Backspace deletes selection | SHIPPED (prior) | delete-selection |
| Duplicate block (cmd+D) | **SHIPPED (19)** | keydown → `onDuplicateBlock` (selected editors, else current) |
| Enter edits block | SHIPPED (prior) | keydown |
| Block menu (cmd+/) | **SHIPPED (19)** | keydown → `setMenuFor` (menu + auto-focused search box = help's text box) |
| Move block (ctrl+shift+arrows) | SHIPPED (prior) | moveBy |
| Expand/collapse all toggles (ctrl+option+T) | **SHIPPED (19)** | dispatcher + per-toggle listeners |
| Last color (cmd+shift+H) | SHIPPED (prior) | interactions |
| Modify: check to-do / toggle open / full-screen (cmd+enter) | **SHIPPED (19)** | keydown (checklist flip, toggle collapse, image/embed lightbox); "open a page" variant excluded — no page-in-page block (subpages are tree children) |
| / menu items (h1…, mention, date, image, duplicate, move to, delete, toc, button, math) | SHIPPED (prior) | slashItems; @date/@remind → Letter R; /button → prior batch |
| + commands (create-first) / [[ (link-first) | **SHIPPED (19)** `+` / prior `[[` | mentionTriggerAtCaret |
| Internationalization note | N/A | app is EN + AR content, no locale switcher (OWNER) |

**Excluded with reasons:** new window (single-window); OS emoji picker (EXTERNAL);
zoom persistence (runtime only); ctrl+shift+9/page kind (no page block);
"Add new page in…" destination picker (OWNER); OS-level browser tab strip
(D8-adjacent, untouched); @person mentions (single-user app).

## Letter L (14 features) — status (batch 20)

**L = Legal hold → Loom embed** (`.parity/site/all-features-az/entries-classified.json`,
filter `name[0]`, L index 1–14 of 14).

| # | Feature | Status | Notes |
| --- | --- | --- | --- |
| L1 | Legal hold | EXCLUDED | cloud/admin retention policy — local vault has no legal-hold concept (D-class) |
| L2 | Library | **SHIPPED (20)** | new sidebar special view (`openSpecial('library')`): every non-trashed page in one list with client-side title search, page rows open the editor; joins Home/Graph/Meetings in `.sidebar-nav` |
| L3 | Line charts | OWNER | charts family = open question B-Q1 (no chart engine) |
| L4 | Link previews | SHIPPED-LOCAL (prior) + **SHIPPED (20)** | Web embed block: any http(s) URL renders a preview card (prior); Loom share links now render as inline `loom.com/embed` iframes (20) |
| L5 | Link to page block | SHIPPED (prior) | inline page block + `#page=` mentions (`Link to page` slash item) |
| L6 | Linked view of data source | OWNER | single-source local databases (documented D-design); cross-page linked views would need multi-source plumbing |
| L7 | List view | SHIPPED (prior) | database view type `list` + Library page rows |
| L8 | Live collaboration | EXCLUDED | multi-user (D-class, zero-login vault) |
| L9 | Live database data | SHIPPED (prior) | row mutations stream to every open view of the same database (live query invalidation) |
| L10 | Localization | OWNER | UI copy is EN; app is fully AR/RTL-capable (v050 RTL suite) but a second UI locale is a product decision |
| L11 | Locked views | **SHIPPED (20)** | per-view `locked` flag persisted in viewConfig: Filter/Sort/Group popovers show “This view is locked.” with an Unlock action, `updateFilters`/`updateSorts`/`updateConfig` guard with a toast, lock toggle in the Add-view menu, lock badge on the view tab |
| L12 | Locking | SHIPPED (prior) | page-level lock (page menu + Topbar switch) |
| L13 | Login methods | EXCLUDED | zero-login local vault (D-class) |
| L14 | Loom embed | **SHIPPED (20)** | `loomEmbedUrl()` parses `loom.com/share/{id}` / `loom.com/embed/{id}` → `<iframe src="https://www.loom.com/embed/{id}">`; non-Loom URLs keep the generic preview |

## Letter M (24 features) — status (batch 21)

**M = Map embed → Multiple calendars** (`.parity/site/all-features-az/entries-classified.json`,
filter `name[0]`, M index 1–24 of 24).

| # | Feature | Status | Notes |
| --- | --- | --- | --- |
| M1 | Map embed | **SHIPPED (21)** | Web embed: Google Maps links (search/place/`@lat,lng`/`?q=`) render as a `maps.google.com/maps?q=…&output=embed` iframe |
| M2 | Map view | OWNER | database map view needs a map/tile engine — open question, B-Q1-adjacent |
| M3 | Markdown import | SHIPPED (prior) | Settings → Import → Text & Markdown (`.md` via `markdownToBlocks`, e2e settings.spec) + Markdown export (`pageToMarkdown` download) |
| M4 | Markdown shortcuts | SHIPPED (prior) | `applyInlineMarkdown` + line shortcuts; typing-parity suite |
| M5 | MCP | SHIPPED-LOCAL | local MCP server (`src/mcp/server.ts`, `npm run build:mcp`) — runs on-device, no cloud |
| M6 | MCP connections | EXTERNAL | Notion-style cloud MCP connection registry — external service |
| M7 | Media blocks | SHIPPED (prior) | image / audio / video / code / file / bookmark / embed kinds |
| M8 | Meeting audio recording | EXCLUDED | Meetings is an offline calendar + note pages; no mic capture pipeline |
| M9 | Meeting detection notifications | EXCLUDED | needs cloud calendar/attendee detection + notification service |
| M10 | Meeting transcription | EXCLUDED | AI class (D) |
| M11 | Members | EXCLUDED | multi-user (D, zero-login vault) |
| M12 | Mentions | SHIPPED-LOCAL | `@`/`[[` page mentions + inline page blocks; @person excluded (D) |
| M13 | Mermaid | OWNER | no offline diagram engine in the bundle — open question (add `mermaid` lib?) |
| M14 | MFA enforcement | EXCLUDED | zero-login vault (D) |
| M15 | Miro embed | **SHIPPED (21)** | Web embed: `miro.com/board/{id}` → `https://miro.com/app/live-embed/{id}` iframe |
| M16 | Mobile apps | EXTERNAL | companion native apps |
| M17 | Mobile push notifications | EXTERNAL | APNs/FCM service |
| M18 | Mobile share extension | EXTERNAL | OS-level share sheet |
| M19 | Mobile widgets | EXTERNAL | OS home-screen widgets |
| M20 | Monday.com importer | IMPORT | importer family — queued with the Z ZIP importer |
| M21 | Move page | SHIPPED (prior) | MovePageDialog (sidebar page menu) |
| M22 | Multi-block selection | SHIPPED-LOCAL | Letter K single-range shift+click model (engine limitation documented) |
| M23 | Multi-source databases | OWNER | single-source design (same call as L6 Linked view) |
| M24 | Multiple calendars | OWNER | one local calendar by design; multi-account calendars = external accounts |

## Letter N (13 features) — status (batch 22)

**N = Navigation → Number format options** (`.parity/site/all-features-az/entries-classified.json`,
filter `name[0]`, N index 1–13 of 13).

| # | Feature | Status | Notes |
| --- | --- | --- | --- |
| N1 | Navigation | EXTERNAL | the help page is Notion **Sites** header links (edit-and-customize-your-notion-sites); internal navigation (tree, tabs, breadcrumbs, peek, back/forward) = SHIPPED prior |
| N2 | Nested pages | SHIPPED (prior) | `parentId` tree + subpage blocks + breadcrumbs |
| N3 | Network control | ENTERPRISE | managed-network access policy for workspaces — admin/cloud class |
| N4 | No training on your data | SHIPPED-LOCAL | zero cloud/AI pipeline — there is nothing to train on; vault is local + E2E-encrypted P2P |
| N5 | Notification settings | SHIPPED (prior) | Settings → Notifications (in-app notice toggles, `notificationsEnabled`) |
| N6 | Notifications | SHIPPED (prior) | Inbox feed (help/updates-and-notifications#inbox) + toasts for save/import/sync/errors |
| N7 | Notion Agent | EXCLUDED | AI class (D) |
| N8 | Notion Agents app | EXCLUDED | AI class (D) |
| N9 | Notion Calendar | EXTERNAL | calendar app/service — local Meetings calendar is the shipped equivalent |
| N10 | Notion CLI | EXTERNAL | cloud CLI — local MCP server (`src/mcp/server.ts`) is the shipped equivalent |
| N11 | Notion Sites | EXTERNAL | site publishing service |
| N12 | Number charts | OWNER | charts family = B-Q1 |
| N13 | Number format options | **SHIPPED (22)** | per-number-property Format select (Number / Percent / Currency USD) in Property settings; formatted display (`1234.5%`, `$1,234.5`) when idle, raw numeric editing on focus; `format` persisted through `normalizeDatabaseColumns` |

## Letter O (6 features) — status (batch 23)

**O = OAuth for public integrations → Owners** (`.parity/site/all-features-az/entries-classified.json`,
filter `name[0]`, O index 1–6 of 6).

| # | Feature | Status | Notes |
| --- | --- | --- | --- |
| O1 | OAuth for public integrations | EXTERNAL | authorize apps on a user's behalf — cloud integration registry (API class) |
| O2 | Offline access | SHIPPED-LOCAL | the vault **is** the offline copy: pages, databases, media, and settings are local files; editing needs no network; P2P sync is optional |
| O3 | Open access | ENTERPRISE | “let anyone in the workspace join a teamspace” — multi-user sharing policy (D-class) |
| O4 | Open page, form, or URL | SHIPPED-LOCAL | internal `#page=` navigation everywhere + `api.openExternal` for http(s) URLs (embed Open button, links) — no cloud “forms” product |
| O5 | Open pages in preview mode | SHIPPED (prior) | side peek / center peek / full page (peek-parity suite) |
| O6 | Owners | ENTERPRISE | teamspace owner lists — admin/cloud class |

## Letter P (23 features) — status (batch 24)

**P = Page added trigger → Public sharing restrictions** (`.parity/site/all-features-az/entries-classified.json`,
filter `name[0]`, P index 1–23 of 23).

| # | Feature | Status | Notes |
| --- | --- | --- | --- |
| P1 | Page added trigger | EXCLUDED | automation/AI trigger class (D) |
| P2 | Page analytics | EXCLUDED | no telemetry by design — privacy stance of a local vault |
| P3 | Page cover | SHIPPED (prior) | PageAppearanceMenu cover picker |
| P4 | Page export | SHIPPED (prior) | ShareDialog: Markdown copy + PDF export (page export suite) |
| P5 | Page font options | SHIPPED (prior) | font-style tiles (`font-${fontStyle}`), small text, full width |
| P6 | Page icons and covers customization | SHIPPED (prior) | PageIcon + PageAppearanceMenu |
| P7 | Page layout | SHIPPED (prior) | full width / small text layout switches |
| P8 | Page links | SHIPPED (prior) | backlinks panel + `#page=` links + wiki-link slash items |
| P9 | Page management | ENTERPRISE | workspace-admin bulk page administration |
| P10 | Page permission defaults | ENTERPRISE | workspace default-permission policy |
| P11 | Page verification | EXCLUDED | cloud trust/verification service |
| P12 | Participant identification | EXCLUDED | multi-user (D) |
| P13 | Permissions | EXCLUDED | multi-user (D) — local page lock covers the private-vault need |
| P14 | Presence indicators | EXCLUDED | multi-user editing presence (D) — SyncStatusPill shows paired peers |
| P15 | Presentation mode | OWNER | fullscreen block presenter — product decision (open) |
| P16 | Private access | SHIPPED-LOCAL | vault is private by default; Topbar private badge |
| P17 | Profile | SHIPPED (prior) | Settings → Profile & local (display name, avatar) |
| P18 | Property defaults | **SHIPPED (24)** | per-property Default value in Property settings; new rows prefilled (template still wins); `default` round-trips the vault column sanitizer |
| P19 | Property edited trigger | EXCLUDED | automation/AI trigger class (D) |
| P20 | Property visibility | **SHIPPED (24)** | table views: “Hide property in this view” in Property settings; hidden columns removed from colgroup/header/cells/footer; unhide from View settings → Hidden properties (feed view already had `visibleColumns`) |
| P21 | Public integrations | EXTERNAL | integration platform (API class) |
| P22 | Public page publishing | EXTERNAL | publish-to-web service |
| P23 | Public sharing restrictions | ENTERPRISE | admin policy on public sharing |

## Letter Q (4 features) — status (batch 25)

**Q = Quick capture → Quip importer** (`.parity/site/all-features-az/entries-classified.json`,
filter `name[0]`, Q index 1–4 of 4).

| # | Feature | Status | Notes |
| --- | --- | --- | --- |
| Q1 | Quick capture | SHIPPED-LOCAL | fast note entry = Ctrl/Cmd+N new page + Inbox feed + slash/task blocks (help/guides/quick-notes equivalent); no cloud capture inbox |
| Q2 | Quick filters | OWNER | one-click saved filter chips above a view (help/views-filters-and-sorts) — open design (filter popover + Hide-completed ship today; per-view saved chips would follow the P20 visibility pattern) |
| Q3 | Quick find | SHIPPED (prior) | Search / Quick Find (cmd+K/cmd+P) — Letter K audit |
| Q4 | Quip importer | IMPORT | importer family — queued with the Z ZIP importer |

## Letter R (13 features) — status (batch 26)

**R = Recent pages → Row page templates** (`.parity/site/all-features-az/entries-classified.json`,
filter `name[0]`, R index 1–13 of 13).

| # | Feature | Status | Notes |
| --- | --- | --- | --- |
| R1 | Recent pages | **SHIPPED (26)** | sidebar “Recents” section: MRU list of the last opened pages (localStorage-persisted, top 5, deduped, trashed filtered), click to open |
| R2 | Recurring templates | EXCLUDED | needs a background scheduler — automation class (D), like the trigger features |
| R3 | Relation | OWNER | relation column type exists (enum + glyph) but cross-database linking needs the relation engine — same single-source call as L6/M23 |
| R4 | Reminders | EXCLUDED | no background scheduler; date properties + Meetings calendar are the local equivalents |
| R5 | Remove Notion branding | SHIPPED-LOCAL | independent AL-Dafter branding by construction — zero Notion marks anywhere in the app |
| R6 | Request access | EXCLUDED | cloud access-request workflow (zero-login vault) |
| R7 | Required questions | EXTERNAL | Notion Forms product (configure-and-preview-your-form) |
| R8 | Response database | EXTERNAL | Forms → database routing (forms product) |
| R9 | Restricted member | ENTERPRISE | workspace member role |
| R10 | Rich text formatting | SHIPPED (prior) | bold/italic/underline/strike/code + inline markdown (Letter K audit) |
| R11 | Role-based access | ENTERPRISE | RBAC policy |
| R12 | Rollup | OWNER | rollup type exists (read-only cell) but summarizing related records depends on the relation engine (R3) |
| R13 | Row page templates | SHIPPED (prior) | “Save first row as template” / New from template (view `config.template`) |

## Letter S (35 features) — status (batch 27)

**S = SAML SSO → Synced blocks** (`.parity/site/all-features-az/entries-classified.json`,
filter `name[0]`, S index 1–35 of 35).

| # | Feature | Status | Notes |
| --- | --- | --- | --- |
| S1 | SAML SSO | ENTERPRISE | identity-provider federation |
| S2 | Scheduled trigger | EXCLUDED | automation/AI class (D) |
| S3 | Scheduling | EXTERNAL | availability/blocking/time-zones booking (calendar product); local Meetings calendar ships without booking |
| S4 | SCIM API | ENTERPRISE | user provisioning |
| S5 | SDK | EXTERNAL | official client SDKs (local MCP server is the shipped integration surface) |
| S6 | Search engine indexing | EXTERNAL | robots/indexing for published Sites |
| S7 | Search filters | SHIPPED-LOCAL | Search dialog filterbar: Title only / Favorites toggles + provenance chips (source/person/date narrowing beyond local content = cloud) |
| S8 | Searchable meeting notes | EXCLUDED | AI semantic search (D); plain full-text search over note pages ships |
| S9 | Seat and billing management | ENTERPRISE | billing |
| S10 | Security and compliance | ENTERPRISE | admin compliance tooling |
| S11 | Send email | EXCLUDED | automation action (D) |
| S12 | Send notification | EXCLUDED | automation action (D) — in-app notifications ship (N6) |
| S13 | Send Slack notification | EXCLUDED | automation action (D) |
| S14 | SEO settings | EXTERNAL | Sites SEO (meta/robots) |
| S15 | Session and device management | EXCLUDED | “end active sessions” presupposes logins — zero-login vault (D); P2P pairing is the device story |
| S16 | Share links | EXCLUDED | access-level link sharing needs hosting + accounts (D); local equivalents = copy page URL (Letter K) + P2P pairing links |
| S17 | Shareable forms | EXTERNAL | Notion Forms product |
| S18 | Sharing permissions | ENTERPRISE | permission policy |
| S19 | Show confirmation | EXCLUDED | the help page is an **automation** confirm-step (automatically-generate-blocks-pages-with); destructive-action confirmations (trash/delete) ship as UI |
| S20 | Sidebar | SHIPPED (prior) | the app shell sidebar |
| S21 | Sidebar edit controls | ENTERPRISE | who may edit the teamspace sidebar |
| S22 | Sidebar sections | SHIPPED (prior) | Favorites / Recents / groups / Private + Settings→Sidebar toggles |
| S23 | Site analytics | EXTERNAL | Sites traffic analytics |
| S24 | Site themes and styling | EXTERNAL | Sites theme product |
| S25 | Skill templates | EXCLUDED | agent skills (AI class) |
| S26 | Skills | EXCLUDED | agent skills (AI class) |
| S27 | Slash commands | SHIPPED (prior) | `/` command menu (all block types, /turn, /color) |
| S28 | Small text | SHIPPED (prior) | PageAppearanceMenu small-text switch |
| S29 | Sprints | OWNER | sprint cycles in task databases — open product decision |
| S30 | Stacked and grouped charts | OWNER | charts family = B-Q1 |
| S31 | Sub-grouping | OWNER | group-within-group rendering — open design (single groupBy ships) |
| S32 | Sub-items | SHIPPED (prior) | sub-items module: nesting, counts, collapse, tree depth |
| S33 | Suggested edits | EXCLUDED | suggestion flow needs collaborators (D) |
| S34 | Synced block updates | SHIPPED (prior) | vault propagates edits to every reference (cycle-safe root resolution, `tests/vault.test.ts`) |
| S35 | Synced blocks | SHIPPED (prior) | `syncedBlock` kind: original + “Copy reference” instances, “Synced content” status, detach-on-source-delete |

## Letter T (19 features) — status (batch 28)

**T = Tabbed view → Typeform embed** (`.parity/site/all-features-az/entries-classified.json`,
filter `name[0]`, T index 1–19 of 19).

| # | Feature | Status | Notes |
| --- | --- | --- | --- |
| T1 | Tabbed view | SHIPPED (prior) | database view tabs (switch table/board/gallery/…) |
| T2 | Table | SHIPPED (prior) | table block (simple grid) |
| T3 | Table of contents | SHIPPED (prior) | `toc` block (Advanced slash group) |
| T4 | Table view | SHIPPED (prior) | database table view |
| T5 | Tabs | OWNER | page-content tabbed sections (tabs block) — open design |
| T6 | Teamspaces | ENTERPRISE | shared team containers with permissions |
| T7 | Template buttons | OWNER | button blocks that insert reusable block sets — open design (db button column type exists, read-only) |
| T8 | Template gallery | SHIPPED-LOCAL | built-in new-page template picker (TEMPLATES); cloud install gallery = T9/EXTERNAL |
| T9 | Template marketplace | EXTERNAL | marketplace of pre-built solutions/experts |
| T10 | Templates | SHIPPED (prior) | page templates + database row templates (config.template) |
| T11 | Time zone support | SHIPPED-LOCAL | everything schedules in the device time zone; multi-timezone display is open |
| T12 | Timeline view | SHIPPED (prior) | database timeline view |
| T13 | Transcription summary | EXCLUDED | AI class (D) |
| T14 | Trash and restore | SHIPPED (prior) | Trash view, restore, empty-trash with confirm |
| T15 | Trello importer | IMPORT | importer family — queued with the Z ZIP importer |
| T16 | Turn into | SHIPPED (prior) | `/turn` menu (convert block types) |
| T17 | Two-step verification | EXCLUDED | zero-login vault (D) — consistent with L13/S15 |
| T18 | Two-way relations | OWNER | depends on the relation engine (R3/R12) |
| T19 | Typeform embed | **SHIPPED (28)** | Web embed: `form.typeform.com/to/{id}` renders as an inline iframe; other URLs keep the generic preview |

## Letter U (1 feature) — status (batch 29)

**U = User Group** (`.parity/site/all-features-az/entries-classified.json`,
filter `name[0]`, U index 1 of 1).

| # | Feature | Status | Notes |
| --- | --- | --- | --- |
| U1 | User Group | ENTERPRISE | groups of users for permissions and mentions — multi-user directory (D-class) |

## Letter V (3 features) — status (batch 30)

**V = Version history → View controls** (`.parity/site/all-features-az/entries-classified.json`,
filter `name[0]`, V index 1–3 of 3).

| # | Feature | Status | Notes |
| --- | --- | --- | --- |
| V1 | Version history | OWNER | block/page revisions exist (optimistic revisions) but there is no snapshot timeline UI — open design (snapshot engine + compare/restore) |
| V2 | Video meeting join | EXTERNAL | one-click join needs a meeting provider (Meet/Zoom/Teams); local Meetings events store notes only |
| V3 | View controls | SHIPPED (prior) | per-view filters, sorts, grouping, layout type, peek mode, properties, aggregations — the whole view toolbar |

## Letter W (13 features) — status (batch 31)

**W = Web bookmark → Wrap cell content** (`.parity/site/all-features-az/entries-classified.json`,
filter `name[0]`, W index 1–13 of 13).

| # | Feature | Status | Notes |
| --- | --- | --- | --- |
| W1 | Web bookmark | SHIPPED-LOCAL | bookmark block: paste URL → visual card (title/domain); no cloud unfurl service |
| W2 | Web Clipper | EXTERNAL | browser extension clipping to a hosted workspace |
| W3 | Webhook actions | EXCLUDED | automation HTTP actions (D) |
| W4 | Wiki | SHIPPED-LOCAL | the notebook itself is the wiki: tree, backlinks, full-text search; “verified docs database” product = cloud concept |
| W5 | Word importer | IMPORT | `.docx` import — importer family (txt/md/html/csv/zip ship; PDF/Word explicitly “not available yet” in local mode) |
| W6 | Workers | EXCLUDED | background user-code runtime (cloud functions class, D) |
| W7 | Workspace analytics | EXCLUDED | no telemetry by design (= P2) |
| W8 | Workspace directory | ENTERPRISE | teamspaces owner/member directory |
| W9 | Workspace export | OWNER | single-page Markdown/PDF export ships; workspace-wide export = open (needs a zip writer) |
| W10 | Workspace search | SHIPPED-LOCAL | Ctrl+K full-text search over pages + block content with Title-only/Favorites filters; database/comment-scoped search not separately indexed |
| W11 | Workspace settings | SHIPPED (prior) | the whole Settings app (profile, preferences, sidebar, import, MCP, emoji, sync, updates, notifications) |
| W12 | Workspace switcher | EXCLUDED | one local workspace per vault by design; the workspace menu opens settings |
| W13 | Wrap cell content | OWNER | table cells are single-line inputs — a wrap display mode needs a cell-render redesign |

## Letter X (0 features) — status (batch 32)

**X = (none)** — `.parity/site/all-features-az/entries-classified.json` has no
entries starting with X. Nothing to audit; sweep continues at Y.

## Letter Y (0 features) — status (batch 32)

**Y = (none)** — no entries starting with Y. Nothing to audit; sweep continues at Z.

## Letter Z (1 feature) — status (batch 33)

**Z = ZIP/universal importer** (`.parity/site/all-features-az/entries-classified.json`,
filter `name[0]`, Z index 1 of 1).

| # | Feature | Status | Notes |
| --- | --- | --- | --- |
| Z1 | ZIP/universal importer | **SHIPPED (33)** | Settings → Import accepts `.zip`: `readZipEntries` parses central-directory archives in the renderer (stored + deflate-raw via `DecompressionStream`, no archive library), skips directories/`__MACOSX`/dotfiles, and imports every `.md`/`.markdown`/`.txt`/`.html`/`.htm` entry as a page (filename title, `markdownToBlocks`/`htmlToPageBlocks`); 50 MB limit; CSV entries inside zips are skipped (CSV import ships standalone) |
