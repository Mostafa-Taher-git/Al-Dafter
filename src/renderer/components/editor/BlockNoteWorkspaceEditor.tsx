import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BlockNoteView, components } from '@blocknote/ariakit';
import { filterSuggestionItems, insertOrUpdateBlockForSlashMenu } from '@blocknote/core';
import { SideMenuExtension } from '@blocknote/core/extensions';
import {
  FormattingToolbarController,
  LinkToolbarController,
  SideMenu,
  SideMenuController,
  SuggestionMenuController,
  getDefaultReactSlashMenuItems,
  useCreateBlockNote,
} from '@blocknote/react';
import type { DefaultReactSuggestionItem } from '@blocknote/react';
import { api } from '../../api';
import { detectFileFormat, inspectFileSignature } from '../../../shared/file-signatures.js';
import { uploadAsset } from '../../assets';
import { hasRegisteredViewer } from './viewers/registry';
import type { BlockKind, BlockRecord, DatabaseViewType, NewBlockInput, PageRecord } from '../../../shared/types.js';
import { alDafterSchema } from './schema.js';
import type { AlDafterEditor } from './schema.js';
import { blocksToBlockNote, blockNoteToBlockRecordEntries, recordSignature } from './blocknote-persistence.js';
import type { BlockNoteRecordEntry } from './blocknote-persistence.js';
import { BLOCK_TURN_INTO, isCurrentBlockType, toListLetters, toListRoman } from './block-transforms.js';
import { EditorUIContext, useEditorUI } from './editor-context.js';
import { WorkspaceDialog, WorkspacePopover } from '../RadixUI';
import { useSubmenuIntent } from '../submenu-intent';
import { IconPicker } from '../IconPicker';
import { isUnicodeEmoji } from '../emoji-search';
import { WorkspaceMoveToPopover } from '../WorkspaceMoveToPopover';
import { WorkspaceRenamePopover } from '../WorkspaceRenamePopover';
import { PageIcon } from '../PageIcon';
import { parseYouTubeId, type LinkPreview } from '../../../shared/link-preview.js';
import { CODE_BLOCK_LANGUAGE_LIST, codeLanguageLabel, normalizeCodeLanguage } from './code-block.js';
import { loomEmbedUrl, videoEmbedUrl } from './embed-urls.js';
import { PageOutlineRail } from './PageOutlineRail';
import { endPageDrag, getActivePageDrag, readPageDrag, startPageDrag } from '../../page-drag';
import { copyImageToClipboard, downloadMediaAsset } from './image-actions.js';
import { shouldAutoFocusInput, useMobileViewport } from '../../viewport';
import {
  AlignLeft, ArrowLeftRight, ArrowUpRight, Baseline, Bookmark, ChevronRight, Columns2, Columns3, Columns4, Copy,
  CornerUpRight, Download, FileCode2, FilePlus, Globe, Heading4, Link, Link2, List, ListTree, Maximize2,
  MessageSquare, Milestone, PanelRight, Pencil, PenTool, RefreshCw, Search, Sigma, Smile, Star, Table2,
  Trash2, Type, Workflow,
} from 'lucide-react';
import { EditorSlashMenu, type EditorSlashItem } from './SlashMenu';
import { EditorFormattingToolbar } from './EditorFormattingToolbar';
import { EditorLinkToolbar, extractInternalPageId, normalizeExternalLinkUrl } from './EditorLinkToolbar';
import { MobileEditorToolbar } from '../mobile/MobileEditorToolbar.js';
import {
  parseRichHtmlToBlocks,
  parseRichMarkdownToBlocks,
  sanitizePasteBlocks,
  shouldUseRichHtmlPaste,
  shouldUseRichMarkdownPaste,
  type ParsedPasteBlock,
} from './markdown-paste.js';
import {
  ALWAYS_LTR_BLOCK_TYPES,
  detectTextDirection,
  hasArabicScript,
  resolveBlockDirection,
  setBlockDirectionRegistry,
  type ResolvedDirection,
  type TextDirection,
} from './bidi.js';
import { getBlockMenuCapabilities } from './block-menu-capabilities.js';

export interface BlockNoteWorkspaceEditorProps {
  pageId: string;
  blocks: BlockRecord[];
  pages: PageRecord[];
  locked: boolean;
  inlineComments: boolean;
  focusBlockId: string | null;
  onFocused: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onSaveBlock: (id: string, content: string, kind?: BlockKind, checked?: boolean, expectedRevision?: number, data?: Record<string, unknown>) => Promise<number>;
  onInsert: (afterId: string | null, kind?: BlockKind, data?: Record<string, unknown>) => Promise<string | null>;
  onInsertBatch?: (blocks: NewBlockInput[]) => Promise<BlockRecord[] | null>;
  onMoveBlock: (id: string, afterId: string | null, options?: { beforeId?: string | null; data?: Record<string, unknown>; expectedRevision?: number }) => Promise<void>;
  onDeleteBlock: (id: string) => Promise<void>;
  onDuplicateBlock?: (id: string) => Promise<void>;
  onRecordEdit: (id: string, before: BlockRecord, after: BlockRecord) => void;
  onOpenPage: (id: string) => void;
  onCreatePage: () => Promise<PageRecord | null>;
  onCreateDatabase: (type?: DatabaseViewType) => Promise<void>;
  onComment: () => void;
  profileName?: string;
  onError: (message: string) => void;
  onNotice?: (message: string) => void;
  /** Refresh the workspace page list after the grip menu mutates a linked page. */
  onRefreshPages?: () => Promise<void> | void;
  onOpenPeek?: (id: string, mode: 'side' | 'center') => void;
  /** Duplicate a linked page without navigating; returns the new page id. */
  onDuplicatePage?: (id: string) => Promise<string | null>;
  /** Sidebar page dropped between editor blocks. */
  onPageDrop?: (pageId: string, afterBlockId: string | null) => void;
  isPageLocked?: (pageId: string) => boolean;
  onRequireUnlockPage?: (pageId: string, onUnlocked: () => void, reason?: string) => boolean;
}

function useColorScheme(): 'light' | 'dark' {
  const read = (): 'light' | 'dark' => {
    const el = document.documentElement;
    return (el.dataset.theme === 'dark' || el.dataset.colorScheme === 'dark' || el.getAttribute('data-color-scheme') === 'dark') ? 'dark' : 'light';
  };
  const [scheme, setScheme] = useState<'light' | 'dark'>(read);
  useEffect(() => {
    const observer = new MutationObserver(() => setScheme(read()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-color-scheme', 'class', 'style'] });
    return () => observer.disconnect();
  }, []);
  return scheme;
}

interface BaselineEntry {
  input: NewBlockInput;
  revision: number;
}

interface CollectedChanges {
  updates: Map<string, { input: NewBlockInput; expectedRevision: number }>;
  inserts: Array<{ bnId: string; afterBnId: string | null; input: NewBlockInput }>;
  deletes: string[];
  order: string[];
}

function useBlockNotePersistence(options: {
  editor: AlDafterEditor;
  pageId: string;
  blocks: BlockRecord[];
  locked: boolean;
  blockDirOverridesRef: React.MutableRefObject<Map<string, TextDirection>>;
  suppressSyncFlushRef?: React.MutableRefObject<boolean>;
  onDirtyChange: (dirty: boolean) => void;
  onSaveBlock: BlockNoteWorkspaceEditorProps['onSaveBlock'];
  onInsert: BlockNoteWorkspaceEditorProps['onInsert'];
  onInsertBatch?: BlockNoteWorkspaceEditorProps['onInsertBatch'];
  onMoveBlock: BlockNoteWorkspaceEditorProps['onMoveBlock'];
  onDeleteBlock: BlockNoteWorkspaceEditorProps['onDeleteBlock'];
  onRecordEdit: BlockNoteWorkspaceEditorProps['onRecordEdit'];
  onError: (message: string) => void;
}): () => void {
  const { editor, pageId, blocks, locked, blockDirOverridesRef, suppressSyncFlushRef, onDirtyChange, onSaveBlock, onInsert, onDeleteBlock, onRecordEdit, onError } = options;
  const latestRef = useRef(options);
  latestRef.current = options;
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  const baselineRef = useRef(new Map<string, BaselineEntry>());
  const idMapRef = useRef(new Map<string, string>());
  const deletedRef = useRef(new Set<string>());
  const inFlightRef = useRef(new Map<string, NewBlockInput>());
  const attemptsRef = useRef(new Map<string, number>());
  const runningRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const flushTimerRef = useRef<number | null>(null);
  const lastTypingNotifyRef = useRef(0);
  const mountedRef = useRef(true);
  const pageIdRef = useRef(pageId);
  pageIdRef.current = pageId;
  const seededRef = useRef(false);
  // True between a keystroke and the moment the save loop drains: remote page
  // detail updates must never overwrite a draft while the user is typing.
  const dirtyRef = useRef(false);
  const pendingExternalRef = useRef(false);

  useEffect(() => {
    const baseline = new Map<string, BaselineEntry>();
    for (const block of blocksRef.current) {
      baseline.set(block.id, {
        input: { kind: block.kind, content: block.content, checked: block.checked, data: block.data },
        revision: block.revision,
      });
    }
    // Adopt the editor's round-trip form as the baseline: stored HTML that
    // differs only by normalization (e.g. plain text vs <p>-wrapped) must not
    // read as "every block changed" on the first keystroke, which would flush
    // a full-document update (and a full reconcile) through the save loop.
    try {
      const dbById = new Map(blocksRef.current.map((block) => [block.id, block]));
      for (const entry of blockNoteToBlockRecordEntries(editor.document as never, pageId)) {
        const db = dbById.get(entry.id);
        if (!db) continue;
        // listFormat has no BlockNote prop, so the round-trip entry never
        // carries it; keep the stored format or every later save/split would
        // treat the run as unformatted and the sibling would lose the style.
        const data = { ...(entry.input.data ?? {}) };
        if (typeof db.data.listFormat === 'string' && db.data.listFormat) data.listFormat = db.data.listFormat;
        if (db.data.textDirection === 'ltr' || db.data.textDirection === 'rtl') data.textDirection = db.data.textDirection;
        baseline.set(db.id, {
          input: { kind: entry.input.kind, content: entry.input.content ?? '', checked: entry.input.checked, data },
          revision: db.revision,
        });
      }
    } catch {
      // Keep the DB-record baseline when the document is not ready yet.
    }
    baselineRef.current = baseline;
    idMapRef.current = new Map();
    deletedRef.current = new Set();
    seededRef.current = false;
    // Baseline resets only when the edited page changes; later PageDetail
    // refreshes from local saves must not overwrite in-flight drafts.
  }, [pageId]);

  // An empty page opens with one empty paragraph in BlockNote. Give it a real
  // BlockRecord immediately so the first keystroke can be flushed
  // synchronously on pagehide/close (inserts are async; updates are not).
  // Never seed a locked page — the vault rightly rejects writes on locked pages.
  useEffect(() => {
    if (locked || seededRef.current || baselineRef.current.size > 0) return;
    const document = editor.document;
    const first = document[0];
    if (!first || document.length > 1 || first.type !== 'paragraph') return;
    if (Array.isArray(first.content) && first.content.some((item) => ((item as { text?: string }).text ?? '').trim())) return;
    seededRef.current = true;
    let cancelled = false;
    void latestRef.current.onInsert(null, 'paragraph').then((created) => {
      if (!created || cancelled) {
        if (!created) seededRef.current = false;
        return;
      }
      idMapRef.current.set(first.id, created);
      baselineRef.current.set(created, { input: { kind: 'paragraph', content: '' }, revision: 1 });
    }).catch(() => { seededRef.current = false; });
    return () => { cancelled = true; };
  }, [editor, locked]);

  // External inserts (templates, the get-started bar, database creation) arrive
  // through the page detail. Mirror them into the editor while the document is
  // still blank; ordinary saves are already in the baseline and are ignored.
  useEffect(() => {
    if (blocks.length === 0) return;
    // Only the true blank state may be replaced: a document that already holds
    // a custom block (EX Table, embed, …) has no text but is not blank.
    if (editor.document.length > 1 || editor.document.some((block) => block.type !== 'paragraph')) return;
    const documentText = editor.document.map((block) => Array.isArray(block.content) ? block.content.map((item: { text?: string }) => item.text ?? '').join('') : '').join('').trim();
    if (documentText) return;
    const baselineOnlyEmpty = [...baselineRef.current.values()].every((entry) => !(entry.input.content ?? '').trim());
    if (!baselineOnlyEmpty) return;
    const liveBlocks = blocks.filter((block) => !deletedRef.current.has(block.id));
    if (liveBlocks.length === 0) return;
    const incoming = liveBlocks.some((block) => !baselineRef.current.has(block.id));
    if (!incoming) return;
    editor.replaceBlocks(editor.document, blocksToBlockNote(liveBlocks) as never);
    baselineRef.current = new Map(liveBlocks.map((block) => [block.id, {
      input: { kind: block.kind, content: block.content, checked: block.checked, data: block.data },
      revision: block.revision,
    }]));
    idMapRef.current = new Map();
    seededRef.current = true;
  }, [blocks, editor]);

  const asyncSaveTest = (): boolean => new URLSearchParams(window.location.search).has('async-save-test');

  const collect = useCallback((): CollectedChanges => {
    const entries: BlockNoteRecordEntry[] = blockNoteToBlockRecordEntries(editor.document as never, pageIdRef.current);
    const updates = new Map<string, { input: NewBlockInput; expectedRevision: number }>();
    const inserts: CollectedChanges['inserts'] = [];
    const order: string[] = [];
    let previousRecord: string | null = null;
    let previousBn: string | null = null;
    // Splitting a list item produces a sibling that carries no listFormat of its
    // own. Notion keeps the run style, so a new list block adopts the format of an
    // adjacent list block of the same kind (durable, not just visual).
    const withInheritedFormat = (index: number, input: NewBlockInput): NewBlockInput => {
      if (input.kind !== 'numbered' && input.kind !== 'bulleted') return input;
      if (input.data?.listFormat) return input;
      const formatOf = (neighbor: BlockNoteRecordEntry | undefined): string => {
        if (!neighbor || neighbor.input.kind !== input.kind) return '';
        // listFormat lives in the vault record, not in BlockNote's schema, so a
        // known neighbour's live input never carries it. Resolve its record id
        // and inherit the stored format instead.
        const recordId = idMapRef.current.get(neighbor.id) ?? (baselineRef.current.has(neighbor.id) ? neighbor.id : '');
        if (!recordId) return '';
        return String(baselineRef.current.get(recordId)?.input.data?.listFormat ?? '');
      };
      const format = formatOf(entries[index - 1]) || formatOf(entries[index + 1]);
      if (!format) return input;
      return { ...input, data: { ...(input.data ?? {}), listFormat: format } };
    };
    for (const [index, entry] of entries.entries()) {
      let recordId = idMapRef.current.get(entry.id);
      if (!recordId && baselineRef.current.has(entry.id)) recordId = entry.id;
      // If ProseMirror undo resurrects a block whose old vault record was already
      // deleted, drop the stale mapping and treat it as a fresh insert so Ctrl+Z
      // cleanly restores deleted blocks without throwing a missing-block error.
      if (recordId && (deletedRef.current.has(recordId) || !baselineRef.current.has(recordId))) {
        if (idMapRef.current.get(entry.id) === recordId) idMapRef.current.delete(entry.id);
        recordId = undefined;
      }
      const overrideDir = blockDirOverridesRef.current.get(entry.id)
        ?? (recordId ? blockDirOverridesRef.current.get(recordId) : undefined);
      if (!recordId) {
        let newInput = withInheritedFormat(index, entry.input);
        if (overrideDir === 'ltr' || overrideDir === 'rtl') {
          newInput = { ...newInput, data: { ...(newInput.data ?? {}), textDirection: overrideDir } };
        }
        inserts.push({ bnId: entry.id, afterBnId: previousBn, input: newInput });
        previousBn = entry.id;
        continue;
      }
      order.push(recordId);
      const baseline = baselineRef.current.get(recordId);
      const inFlight = inFlightRef.current.get(recordId);
      // listFormat has no BlockNote equivalent, so a live input never carries it.
      // Without re-attaching the stored format, saving text would erase it from
      // the baseline and the next split sibling would lose the run style. Only
      // re-attach when the kind is unchanged: after Turn into (e.g. bulleted ->
      // numbered) the stored format belongs to the old kind, so send 'default'
      // instead and let vault normalization drop the stale key.
      const storedFormat = String(baseline?.input.data?.listFormat ?? '');
      const storedDir = baseline?.input.data?.textDirection;
      let input: NewBlockInput = entry.input;
      if (storedFormat && !entry.input.data?.listFormat) {
        if (baseline?.input.kind === entry.input.kind
          && (entry.input.kind === 'numbered' || entry.input.kind === 'bulleted')) {
          input = { ...entry.input, data: { ...(entry.input.data ?? {}), listFormat: storedFormat } };
        } else if (baseline && baseline.input.kind !== entry.input.kind) {
          input = { ...entry.input, data: { ...(entry.input.data ?? {}), listFormat: 'default' } };
        }
      }
      if (overrideDir === 'ltr' || overrideDir === 'rtl') {
        input = { ...input, data: { ...(input.data ?? {}), textDirection: overrideDir } };
      } else if (overrideDir === 'auto') {
        if (input.data?.textDirection) {
          const rest = { ...input.data };
          delete rest.textDirection;
          input = { ...input, data: rest };
        }
      } else if ((storedDir === 'ltr' || storedDir === 'rtl') && !input.data?.textDirection) {
        input = { ...input, data: { ...(input.data ?? {}), textDirection: storedDir } };
      }
      const changed = !baseline || recordSignature(baseline.input) !== recordSignature(input);
      // A save may be in flight with older content while the editor already
      // holds a newer draft that happens to equal the last baseline (e.g. an
      // emptied block). Flush the newer draft too so the in-flight save can
      // never resurrect stale text on dismissal.
      const supersedesInFlight = Boolean(inFlight) && recordSignature(inFlight!) !== recordSignature(input);
      if (changed || supersedesInFlight) {
        updates.set(recordId, { input, expectedRevision: baseline?.revision ?? 0 });
      }
      previousRecord = recordId;
      previousBn = entry.id;
    }
    const present = new Set(order);
    const deletes = [...baselineRef.current.keys()].filter((id) => !present.has(id) && !deletedRef.current.has(id));
    void previousRecord;
    return { updates, inserts, deletes, order };
  }, [editor]);

  // Live external updates (P2P sync, MCP agents, another window): when the page
  // detail changes underneath an idle editor, reconcile the mounted BlockNote
  // document instead of waiting for a page switch. Never runs mid-keystroke.
  const reconcilingRef = useRef(false);
  const reconcileFromDetail = useCallback((): void => {
    if (runningRef.current || dirtyRef.current) { pendingExternalRef.current = true; return; }
    const baseline = baselineRef.current;
    const incoming = new Map<string, BaselineEntry>();
    const liveRecords = blocksRef.current.filter((block) => !deletedRef.current.has(block.id));
    for (const block of liveRecords) {
      const base = baseline.get(block.id);
      // Revisions are monotonic per block: a fetched detail at or below the
      // revision a save already acknowledged is just a normalized echo of our
      // own write (or stale) and must never clobber the mounted document.
      if (base && block.revision <= base.revision) { incoming.set(block.id, base); continue; }
      incoming.set(block.id, {
        input: { kind: block.kind, content: block.content, checked: block.checked, data: block.data },
        revision: block.revision,
      });
    }
    let changed = incoming.size !== baseline.size;
    const changedIds: string[] = [];
    if (!changed) {
      for (const [id, entry] of incoming) {
        const base = baseline.get(id);
        if (!base || recordSignature(base.input) !== recordSignature(entry.input)) { changed = true; changedIds.push(id); }
      }
    }
    if (!changed) return;
    const documentText = editor.document
      .map((block) => Array.isArray(block.content) ? block.content.map((item: { text?: string }) => item.text ?? '').join('') : '')
      .join('').trim();
    // A brand-new blank page is seeded by the insert effect above; never
    // replace its single placeholder paragraph from here.
    if (!documentText && baseline.size === 0) return;
    // Same blocks in the same order: patch only the blocks that actually
    // changed. A full-document replaceBlocks on a multi-thousand-block page
    // freezes the editor for tens of seconds (quadratic rebuild), and a
    // normalization-only signature delta on one block (e.g. stored plain text
    // gaining <p> wrappers after our own save echo) must never trigger it.
    const baselineIds = [...baseline.keys()];
    const incomingIds = [...incoming.keys()];
    const structural = baselineIds.length !== incomingIds.length
      || baselineIds.some((id, index) => incomingIds[index] !== id);
    const dbToBn = new Map<string, string>();
    for (const [bnId, dbId] of idMapRef.current) dbToBn.set(dbId, bnId);
    const canPatchInPlace = !structural && changedIds.length > 0 && changedIds.every((id) => {
      const targetId = dbToBn.get(id) ?? id;
      try { return Boolean(editor.getBlock(targetId)); } catch { return false; }
    });
    let replacedDocument = false;
    reconcilingRef.current = true;
    try {
      if (canPatchInPlace) {
        const byId = new Map(blocksRef.current.map((block) => [block.id, block]));
        for (const id of changedIds) {
          const record = byId.get(id);
          if (!record) continue;
          const targetId = dbToBn.get(id) ?? id;
          const replacement = blocksToBlockNote([record]) as Array<Record<string, unknown>>;
          if (replacement[0]) {
            const patch = { ...replacement[0] };
            delete patch.id;
            editor.updateBlock(targetId, patch as never);
          }
        }
      } else {
        editor.replaceBlocks(editor.document, blocksToBlockNote(liveRecords) as never);
        replacedDocument = true;
      }
    } finally {
      reconcilingRef.current = false;
    }
    // Adopt the editor's exact round-trip so reconciliation never writes back
    // normalization differences the user did not make. listFormat has no
    // BlockNote prop, so carry the stored format over from the baseline /
    // incoming record instead of adopting its absence. When patching in place,
    // keep idMapRef so locally inserted BlockNote IDs still resolve to their
    // real database record IDs.
    const activeIdMap = replacedDocument ? new Map<string, string>() : idMapRef.current;
    const adopted = new Map<string, BaselineEntry>();
    for (const entry of blockNoteToBlockRecordEntries(editor.document as never, pageIdRef.current)) {
      const recordId = activeIdMap.get(entry.id) ?? entry.id;
      // Revisions are monotonic: never adopt a stale fetched revision over the
      // fresher one a save already returned, or the next save would conflict.
      const revision = Math.max(incoming.get(recordId)?.revision ?? 0, baseline.get(recordId)?.revision ?? 0);
      const storedFormat = String(
        baseline.get(recordId)?.input.data?.listFormat
        ?? incoming.get(recordId)?.input.data?.listFormat
        ?? '',
      );
      const storedDir = baseline.get(recordId)?.input.data?.textDirection
        ?? incoming.get(recordId)?.input.data?.textDirection;
      const data = { ...(entry.input.data ?? {}) };
      if (storedFormat && !data.listFormat) data.listFormat = storedFormat;
      if ((storedDir === 'ltr' || storedDir === 'rtl') && !data.textDirection) data.textDirection = storedDir;
      adopted.set(recordId, { input: { ...entry.input, data }, revision });
    }
    baselineRef.current = adopted;
    if (replacedDocument) idMapRef.current = new Map();
    deletedRef.current = new Set();
    seededRef.current = true;
    pendingExternalRef.current = false;
    onDirtyChange(false);
  }, [editor, onDirtyChange]);
  const reconcileRef = useRef(reconcileFromDetail);
  reconcileRef.current = reconcileFromDetail;

  useEffect(() => {
    reconcileRef.current();
  }, [blocks, editor]);

  const flushSync = useCallback((force = false): void => {
    if (latestRef.current.locked || ((!window.alDafter || asyncSaveTest()) && !force)) return;
    const { updates } = collect();
    if (updates.size === 0) return;
    const payload = [...updates.entries()].map(([id, change]) => {
      const inFlight = inFlightRef.current.get(id);
      return {
        id,
        content: change.input.content ?? '',
        kind: change.input.kind,
        checked: change.input.checked,
        data: change.input.data,
        expectedRevision: change.expectedRevision,
        ...(inFlight ? { reconcile: { content: inFlight.content ?? '', kind: inFlight.kind ?? change.input.kind ?? 'paragraph', checked: Boolean(inFlight.checked), data: inFlight.data } } : {}),
      };
    });
    try {
      const result = api.blocks.flush(payload);
      if (!result.ok) return;
      for (const [id, change] of updates) {
        const baseline = baselineRef.current.get(id);
        const revision = result.revisions?.[id];
        baselineRef.current.set(id, { input: change.input, revision: revision ?? (baseline ? baseline.revision + 1 : 1) });
        const before = blocksRef.current.find((block) => block.id === id);
        if (before) {
          latestRef.current.onRecordEdit(id, before, {
            ...before, kind: change.input.kind, content: change.input.content ?? '',
            checked: Boolean(change.input.checked), data: change.input.data ?? before.data,
            revision: revision ?? before.revision + 1, updatedAt: Date.now(),
          });
        }
      }
      document.dispatchEvent(new Event('al-dafter:blocks-flushed'));
    } catch {
      // A synchronous flush is a durability optimisation; the async save loop retries.
    }
  }, [collect]);

  const run = useCallback(async (): Promise<void> => {
    if (latestRef.current.locked || runningRef.current || !mountedRef.current) return;
    runningRef.current = true;
    const { onSaveBlock: save, onInsert: insert, onDeleteBlock: remove } = latestRef.current;
    // A column child may have been collected before its column-list parent got
    // its persisted id. Rewrite the temporary BlockNote id through idMap so
    // multi-column layouts survive a reload.
    const normalizeColumnReference = (input: NewBlockInput): NewBlockInput => {
      const columnListId = input.data?.columnListId;
      if (typeof columnListId !== 'string') return input;
      const mapped = idMapRef.current.get(columnListId) ?? (baselineRef.current.has(columnListId) ? columnListId : null);
      if (!mapped || mapped === columnListId) return input;
      return { ...input, data: { ...input.data, columnListId: mapped } };
    };
    try {
      // A pure reorder carries no content change, so the loop must treat an order
      // mismatch against the baseline as pending work; otherwise the pass that
      // persists position moves is never reached and the reorder is lost.
      const orderDiffers = (order: string[]): boolean => {
        const base = [...baselineRef.current.keys()];
        return order.length > 0 && order.length === base.length && order.some((id, index) => base[index] !== id);
      };
      for (let pass = 0; pass < 20; pass += 1) {
        if (latestRef.current.locked) break;
        const { updates, inserts, deletes, order } = collect();
        if (updates.size === 0 && inserts.length === 0 && deletes.length === 0 && !orderDiffers(order)) break;
        // Never spuriously insert BlockNote's untouched empty placeholder
        // paragraph on visibilitychange/beforeunload when the user did not edit.
        if (
          !dirtyRef.current
          && baselineRef.current.size === 0
          && updates.size === 0
          && deletes.length === 0
          && inserts.length === 1
          && inserts[0]!.input.kind === 'paragraph'
          && !(inserts[0]!.input.content ?? '').trim()
        ) {
          break;
        }
        for (const id of deletes) {
          deletedRef.current.add(id);
          baselineRef.current.delete(id);
          for (const [bnId, mappedId] of idMapRef.current) {
            if (mappedId === id) idMapRef.current.delete(bnId);
          }
          await remove(id);
        }
        let insertFailed = false;
        const insertBatch = latestRef.current.onInsertBatch;
        if (insertBatch && inserts.length > 0) {
          // Group contiguous inserts into batched transactions (up to 150 per IPC call)
          // while flushing whenever a child block references an unpersisted columnListId.
          const pendingBnIds = new Set(inserts.map((entry) => entry.bnId));
          let cursor = 0;
          while (cursor < inserts.length) {
            const first = inserts[cursor]!;
            const firstAfterId = first.afterBnId
              ? idMapRef.current.get(first.afterBnId) ?? (baselineRef.current.has(first.afterBnId) ? first.afterBnId : null)
              : null;
            const group = [first];
            cursor += 1;
            while (cursor < inserts.length) {
              const next = inserts[cursor]!;
              const prev = group[group.length - 1]!;
              if (next.afterBnId !== prev.bnId) break;
              const colRef = next.input.data?.columnListId;
              if (typeof colRef === 'string' && pendingBnIds.has(colRef) && !idMapRef.current.has(colRef)) break;
              group.push(next);
              cursor += 1;
            }
            const normalizedInputs = group.map((entry) => normalizeColumnReference(entry.input));
            const batchPayload: NewBlockInput[] = normalizedInputs.map((input, index) => ({
              ...input,
              afterId: index === 0 ? firstAfterId : '__prev__',
            }));
            const createdBlocks = await insertBatch(batchPayload);
            if (!createdBlocks || createdBlocks.length !== group.length) {
              insertFailed = true;
              break;
            }
            for (let idx = 0; idx < group.length; idx += 1) {
              const entry = group[idx]!;
              const createdRecord = createdBlocks[idx]!;
              idMapRef.current.set(entry.bnId, createdRecord.id);
              pendingBnIds.delete(entry.bnId);
            }
            if (firstAfterId && baselineRef.current.has(firstAfterId)) {
              const nextBaseline = new Map<string, BaselineEntry>();
              for (const [key, value] of baselineRef.current) {
                nextBaseline.set(key, value);
                if (key === firstAfterId) {
                  for (let idx = 0; idx < group.length; idx += 1) {
                    const createdRecord = createdBlocks[idx]!;
                    nextBaseline.set(createdRecord.id, { input: normalizedInputs[idx]!, revision: createdRecord.revision || 1 });
                  }
                }
              }
              baselineRef.current = nextBaseline;
            } else {
              for (let idx = 0; idx < group.length; idx += 1) {
                const createdRecord = createdBlocks[idx]!;
                baselineRef.current.set(createdRecord.id, { input: normalizedInputs[idx]!, revision: createdRecord.revision || 1 });
              }
            }
          }
        } else {
          for (const entry of inserts) {
            // A block below an existing (not newly inserted) block still needs its real anchor.
            const afterId = entry.afterBnId
              ? idMapRef.current.get(entry.afterBnId) ?? (baselineRef.current.has(entry.afterBnId) ? entry.afterBnId : null)
              : null;
            const input = normalizeColumnReference(entry.input);
            const created = await insert(afterId, input.kind, input.data);
            if (!created) { insertFailed = true; break; }
            idMapRef.current.set(entry.bnId, created);
            let revision = 1;
            if (input.content) {
              const savedRevision = await save(created, input.content, input.kind, input.checked, undefined, input.data);
              if (savedRevision > 0) revision = savedRevision;
            }
            if (afterId && baselineRef.current.has(afterId)) {
              const nextBaseline = new Map<string, BaselineEntry>();
              for (const [key, value] of baselineRef.current) {
                nextBaseline.set(key, value);
                if (key === afterId) nextBaseline.set(created, { input, revision });
              }
              baselineRef.current = nextBaseline;
            } else {
              baselineRef.current.set(created, { input, revision });
            }
          }
        }
        if (insertFailed) break;
        let conflictHit = false;
        for (const [id, change] of updates) {
          const baselineBefore = baselineRef.current.get(id);
          const input = normalizeColumnReference(change.input);
          try {
            inFlightRef.current.set(id, input);
            const revision = await save(id, input.content ?? '', input.kind, input.checked, change.expectedRevision || undefined, input.data);
            const current = baselineRef.current.get(id);
            const baselineMoved = current && baselineBefore
              && recordSignature(current.input) !== recordSignature(baselineBefore.input)
              && recordSignature(current.input) !== recordSignature(input);
            if (!baselineMoved) {
              const nextRevision = revision > 0 ? revision : (baselineBefore?.revision ?? 1);
              baselineRef.current.set(id, { input, revision: nextRevision });
            }
            attemptsRef.current.delete(id);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const attempts = (attemptsRef.current.get(id) ?? 0) + 1;
            attemptsRef.current.set(id, attempts);
            if (/in Trash|not found/i.test(message)) {
              attemptsRef.current.delete(id);
              dirtyRef.current = false;
              onDirtyChange(false);
              conflictHit = true;
              break;
            }
            if (message.startsWith('CONFLICT:')) {
              const current = baselineRef.current.get(id);
              const supersededByFlush = Boolean(
                current && baselineBefore
                && (current.revision > baselineBefore.revision || recordSignature(current.input) !== recordSignature(baselineBefore.input)),
              );
              attemptsRef.current.delete(id);
              if (!supersededByFlush) {
                conflictHit = true;
                latestRef.current.onError(message.slice('CONFLICT:'.length).trim());
              }
            } else if (attempts < 3) {
              await new Promise((resolve) => setTimeout(resolve, 500));
            } else {
              attemptsRef.current.delete(id);
              latestRef.current.onError(message);
            }
          } finally {
            if (inFlightRef.current.get(id) === input) inFlightRef.current.delete(id);
          }
        }
        if (conflictHit) break;
        // Persist drag-and-drop and menu reordering one move per pass, then adopt
        // the exact order the vault now stores so the loop cannot bounce the same
        // block forever or stop before the remaining moves land.
        const { order: liveOrder } = collect();
        const baselineOrder = [...baselineRef.current.keys()];
        if (orderDiffers(liveOrder)) {
          const id = liveOrder.find((recordId, index) => baselineOrder[index] !== recordId);
          if (id) {
            const index = liveOrder.indexOf(id);
            // afterId === null appends, so moving a block to the first slot must
            // anchor before the vault's current first block instead.
            const afterId = index === 0 ? null : liveOrder[index - 1] ?? null;
            const beforeId = index === 0 ? baselineOrder.find((recordId) => recordId !== id) ?? null : null;
            await latestRef.current.onMoveBlock(id, afterId, beforeId ? { beforeId } : undefined);
            const persisted = baselineOrder.filter((recordId) => recordId !== id);
            const anchorIndex = beforeId ? 0 : persisted.indexOf(afterId as string) + 1;
            persisted.splice(anchorIndex < 0 ? 0 : anchorIndex, 0, id);
            const reordered = new Map<string, BaselineEntry>();
            for (const recordId of persisted) {
              const entry = baselineRef.current.get(recordId);
              if (entry) reordered.set(recordId, entry);
            }
            baselineRef.current = reordered;
          }
        }
      }
    } finally {
      runningRef.current = false;
      if (mountedRef.current) {
        const { updates, inserts, deletes } = collect();
        const dirty = updates.size > 0 || inserts.length > 0 || deletes.length > 0;
        if (!dirty) {
          dirtyRef.current = false;
          onDirtyChange(false);
          if (pendingExternalRef.current) reconcileRef.current();
        }
      }
    }
  }, [collect, onDirtyChange]);

  const schedule = useCallback((): void => {
    if (reconcilingRef.current || latestRef.current.locked) return;
    dirtyRef.current = true;
    onDirtyChange(true);
    const nowMs = Date.now();
    if (nowMs - lastTypingNotifyRef.current >= 200) {
      lastTypingNotifyRef.current = nowMs;
      window.dispatchEvent(new Event('al-dafter:typing-activity'));
    }
    // Debounce synchronous IPC durability flushes so fast typing/Backspace stays
    // 60fps on the main thread; beforeunload/pagehide/visibilitychange/unmount
    // still flush synchronously with force=true so immediate app close never loses edits.
    if (!suppressSyncFlushRef?.current) {
      if (flushTimerRef.current) window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = window.setTimeout(() => {
        flushTimerRef.current = null;
        if (!suppressSyncFlushRef?.current) flushSync();
      }, 180);
    }
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => void run(), 450);
  }, [flushSync, onDirtyChange, run, suppressSyncFlushRef]);

  // BlockNoteView and the page shell re-render while typing, so the
  // subscription must not depend on callback identity: a re-subscribing effect
  // would clear the pending debounce timer on every keystroke.
  const scheduleRef = useRef(schedule);
  scheduleRef.current = schedule;
  const flushRef = useRef(flushSync);
  flushRef.current = flushSync;
  const runRef = useRef(run);
  runRef.current = run;

  useEffect(() => {
    const unsubscribe = editor.onChange(() => scheduleRef.current());
    return () => unsubscribe();
  }, [editor]);

  useEffect(() => {
    mountedRef.current = true;
    const handler = (): void => {
      if (flushTimerRef.current) { window.clearTimeout(flushTimerRef.current); flushTimerRef.current = null; }
      flushRef.current(true);
      void runRef.current();
    };
    const visibility = (): void => { if (document.visibilityState === 'hidden') handler(); };
    // Mobile / Web IndexedDB mode (no Electron synchronous flushSync IPC):
    // flush committed IME text promptly on compositionend or true editor blur,
    // without interfering with portaled popovers/menus/dialogs.
    const onCompositionEnd = (event: CompositionEvent): void => {
      if (window.alDafter) return;
      const target = event.target as HTMLElement | null;
      if (!target?.closest('.blocknote-workspace')) return;
      scheduleRef.current();
    };
    const onFocusOut = (event: FocusEvent): void => {
      if (window.alDafter || !dirtyRef.current) return;
      const target = event.target as HTMLElement | null;
      const next = event.relatedTarget as HTMLElement | null;
      if (!target?.closest('.blocknote-workspace') || next?.closest('.blocknote-workspace')) return;
      if (next?.closest('[data-radix-popper-content-wrapper], [role="dialog"], [role="menu"], .mobile-editor-toolbar')) return;
      if (timerRef.current) { window.clearTimeout(timerRef.current); timerRef.current = null; }
      void runRef.current();
    };
    window.addEventListener('beforeunload', handler);
    window.addEventListener('pagehide', handler);
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('compositionend', onCompositionEnd, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('al-dafter:flush-blocks', handler);
    document.addEventListener('al-dafter:flush-editors', handler);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('beforeunload', handler);
      window.removeEventListener('pagehide', handler);
      document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('compositionend', onCompositionEnd, true);
      document.removeEventListener('focusout', onFocusOut, true);
      document.removeEventListener('al-dafter:flush-blocks', handler);
      document.removeEventListener('al-dafter:flush-editors', handler);
      if (flushTimerRef.current) { window.clearTimeout(flushTimerRef.current); flushTimerRef.current = null; }
      if (timerRef.current) window.clearTimeout(timerRef.current);
      flushRef.current(true);
    };
  }, [editor]);

  return useCallback(() => scheduleRef.current(), []);
}

/**
 * Desktop block handle menu. BlockNote's default drag-handle menu only offers
 * delete and colors; this mirrors Notion's action menu for the hovered block.
 */
function inlinePlainText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return (content as Array<{ type?: string; text?: string; content?: unknown }>).map((item) => {
    if (item?.type === 'link') return inlinePlainText(item.content);
    if (item?.type === 'text') return item.text ?? '';
    if (item?.type === 'mention' || item?.type === 'pageLink') return '';
    return item?.text ?? '';
  }).join('');
}


/**
 * Notion-style desktop grip menu. BlockNote owns the gutter button; we own the
 * menu so it can be searched, grouped and portaled (never clipped) while the
 * generic BlockNote menu plumbing stays out of the way.
 */
function rectAnchor(rect: DOMRect): { getBoundingClientRect: () => DOMRect } {
  return { getBoundingClientRect: () => rect };
}

const TEXT_COLORS = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'] as const;
const colorLabel = (color: string): string => color === 'default' ? 'Default' : `${color.charAt(0).toUpperCase()}${color.slice(1)}`;

function CodeLanguageMenu({ editor }: { editor: AlDafterEditor }): React.ReactElement {
  const [state, setState] = useState<{ blockId: string; language: string; rect: DOMRect; button?: HTMLButtonElement } | null>(null);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onOpen = (event: Event): void => {
      const detail = (event as CustomEvent<{ blockId?: string; language?: string; rect?: DOMRect; button?: HTMLButtonElement }>).detail;
      if (!detail?.blockId || !detail.rect) return;
      setQuery('');
      setState({
        blockId: detail.blockId,
        language: normalizeCodeLanguage(detail.language),
        rect: detail.rect,
        button: detail.button,
      });
    };
    document.addEventListener('al-dafter:code-language-menu', onOpen);
    return () => document.removeEventListener('al-dafter:code-language-menu', onOpen);
  }, []);

  useEffect(() => {
    if (!state) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, [state]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return CODE_BLOCK_LANGUAGE_LIST;
    return CODE_BLOCK_LANGUAGE_LIST.filter((entry) =>
      entry.name.toLowerCase().includes(needle)
      || entry.id.toLowerCase().includes(needle)
      || (entry.aliases ?? []).some((alias) => alias.toLowerCase().includes(needle)),
    );
  }, [query]);

  const selectLanguage = (languageId: string): void => {
    if (!state) return;
    try {
      editor.updateBlock(state.blockId, { props: { language: languageId } } as never);
      if (state.button && state.button.isConnected) {
        state.button.dataset.language = languageId;
        const label = state.button.querySelector('.code-block-lang-label');
        if (label) label.textContent = codeLanguageLabel(languageId);
      }
    } catch { /* block removed */ }
    setState(null);
  };

  return (
    <WorkspacePopover
      open={Boolean(state)}
      onOpenChange={(next) => { if (!next) setState(null); }}
      anchor={state ? rectAnchor(state.rect) : null}
      className="code-language-popover"
      role="dialog"
      ariaLabel="Code language"
      side="bottom"
      align="start"
      onOpenAutoFocus={(event) => event.preventDefault()}
    >
      <div className="ws-block-menu-search">
        <Search size={13} aria-hidden="true" />
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && filtered[0]) {
              event.preventDefault();
              selectLanguage(filtered[0].id);
            }
          }}
          placeholder="Search language…"
          aria-label="Search code language"
        />
      </div>
      <div className="code-language-list" role="listbox" aria-label="Code languages">
        {filtered.map((entry) => {
          const active = state?.language === entry.id;
          return (
            <button
              type="button"
              role="option"
              aria-selected={active}
              key={entry.id}
              className={`ws-block-menu-item${active ? ' is-selected' : ''}`}
              onClick={() => selectLanguage(entry.id)}
            >
              <span className="ws-turn-check" aria-hidden="true">{active ? '✓' : ''}</span>
              <span>{entry.name}</span>
            </button>
          );
        })}
        {filtered.length === 0 && <span className="ws-block-menu-empty">No matching language.</span>}
      </div>
    </WorkspacePopover>
  );
}

/**
 * Notion-style desktop grip menu. BlockNote owns the gutter button; we own the
 * menu so it can be searched, grouped and portaled (never clipped) while the
 * generic BlockNote menu plumbing stays out of the way.
 */
function BlockHandleMenu({
  editor, blocks, pages, profileName, marqueeSelectedIds = [], onClearMarquee, onDuplicate, onDelete, onComment, onListFormat, onError, onRefreshPages, onOpenPeek, onDuplicatePage,
}: {
  editor: AlDafterEditor;
  blocks: BlockRecord[];
  pages: PageRecord[];
  profileName: string;
  marqueeSelectedIds?: string[];
  onClearMarquee?: () => void;
  onDuplicate?: (id: string) => Promise<void>;
  /** Duplicate the page linked by a page block; returns the new page id. */
  onDuplicatePage?: (id: string) => Promise<string | null>;
  onDelete: (id: string) => Promise<void>;
  onComment: () => void;
  onListFormat: (id: string, format: string) => void;
  onError: (message: string) => void;
  /** Refresh the workspace page list after acting on a linked page. */
  onRefreshPages?: () => Promise<void> | void;
  onOpenPeek?: (id: string, mode: 'side' | 'center') => void;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [blockId, setBlockId] = useState<string | null>(null);
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);
  const [flyout, setFlyout] = useState<{ id: 'turn' | 'color' | 'callout' | 'align' | 'listformat' | 'displayas'; rect: DOMRect } | null>(null);
  // Standalone click-to-open "Move page to..." card (never opened on hover).
  const [moveDialog, setMoveDialog] = useState<{ anchor: DOMRect; targetIds: string[]; blockId: string | null; pageTargetId: string | null } | null>(null);
  const pendingMoveRef = useRef(false);
  const ui = useEditorUI();
  const [menuSide, setMenuSide] = useState<'left' | 'right'>('left');
  const selectedBlocks = (() => { try { return editor.getSelection()?.blocks ?? []; } catch { return []; } })();
  const marqueeBlocks = useMemo(() => {
    if (!blockId || marqueeSelectedIds.length < 2 || !marqueeSelectedIds.includes(blockId)) return [];
    const found: AlDafterEditor['document'] = [];
    for (const id of marqueeSelectedIds) {
      try {
        const b = editor.getBlock(id);
        if (b) found.push(b);
      } catch { /* ignore stale id */ }
    }
    return found.length > 1 ? found : [];
  }, [blockId, editor, marqueeSelectedIds]);
  const multiBlocks = marqueeBlocks.length > 1 ? marqueeBlocks : selectedBlocks.length > 1 ? selectedBlocks : [];
  const targetIds = multiBlocks.length > 1 ? multiBlocks.map((item) => item.id) : blockId ? [blockId] : [];
  const isMulti = multiBlocks.length > 1;
  const homogeneous = isMulti && multiBlocks.every((item) => item.type === multiBlocks[0]!.type);
  const [lastColor, setLastColor] = useState<string>(() => {
    try { return window.localStorage.getItem('al-dafter-last-block-color') ?? 'yellow'; } catch { return 'yellow'; }
  });

  useEffect(() => {
    const handler = (event: MouseEvent): void => {
      const target = event.target instanceof Element ? event.target : null;
      // The click may land on the svg itself or on its parent button.
      const grip = target?.closest('[data-test="dragHandle"]')
        ?? target?.closest('.bn-side-menu button')?.querySelector('[data-test="dragHandle"]')
        ?? null;
      if (!grip) return;
      event.preventDefault();
      event.stopPropagation();
      const outer = grip.closest('.bn-block-outer[data-id], .bn-block[data-id]');
      // The gutter is portaled outside the block DOM, so fall back to the store.
      const id = outer?.getAttribute('data-id') ?? editor.getExtension(SideMenuExtension)?.store.state?.block?.id ?? null;
      if (!id) return;
      // Snapshot the HANDLE BUTTON rect: the live gutter element moves as soon
      // as menus open, so a live anchor would re-measure the wrong position.
      const button = grip.closest('button') ?? grip;
      const buttonRect = button.getBoundingClientRect();
      // Notion placement: anchor cleanly to the LEFT of the grip dots (mirrored in RTL),
      // flipping only when the viewport itself lacks room so the menu never clips.
      const isRtl = document.documentElement.dir === 'rtl';
      if (isRtl) {
        setMenuSide(window.innerWidth - buttonRect.right >= 260 ? 'right' : 'left');
      } else {
        setMenuSide(buttonRect.left >= 260 ? 'left' : 'right');
      }
      setAnchorRect(buttonRect);
      setFlyout(null);
      setBlockId(id);
      setOpen(true);
    };
    document.addEventListener('click', handler, true);
    return () => document.removeEventListener('click', handler, true);
  }, [editor]);

  // Highlight target block(s) while grip menu or standalone Move-to card is open.
  // Opaque custom blocks (EX Table, Whiteboard, File, Embed, Bookmark, Callout)
  // get a crisp ::after translucent overlay so the ENTIRE block highlights like Databases.
  const highlightIds = moveDialog ? moveDialog.targetIds : open ? targetIds : [];
  useEffect(() => {
    if (highlightIds.length === 0) return;
    const ids = highlightIds.map((id) => CSS.escape(id));
    const selector = ids.map((id) => `.bn-block-outer[data-id="${id}"] > .bn-block`).join(', ');
    const overlaySelector = ids
      .map((id) => `.bn-block-outer[data-id="${id}"]:has(.text-table-block, .whiteboard-block, .doc-file-card, .doc-viewer, .embed-block, .bookmark-card, .callout-block, .image-block-frame) > .bn-block`)
      .join(', ');
    const overlayAfter = ids
      .map((id) => `.bn-block-outer[data-id="${id}"]:has(.text-table-block, .whiteboard-block, .doc-file-card, .doc-viewer, .embed-block, .bookmark-card, .callout-block, .image-block-frame) > .bn-block::after`)
      .join(', ');
    const style = document.createElement('style');
    style.setAttribute('data-handle-highlight', 'true');
    style.textContent = [
      `${selector} { background: color-mix(in srgb, var(--blue) 14%, transparent); border-radius: 6px; }`,
      `:root[data-theme='light'] ${selector} { background: rgb(35 131 226 / 9%); }`,
      `${overlaySelector} { position: relative; }`,
      `${overlayAfter} { content: ''; position: absolute; inset: 0; z-index: 20; border-radius: 6px; background: color-mix(in srgb, var(--blue) 14%, transparent); box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--blue) 45%, transparent); pointer-events: none; }`,
      `:root[data-theme='light'] ${overlayAfter} { background: rgb(35 131 226 / 10%); box-shadow: inset 0 0 0 1.5px rgb(35 131 226 / 38%); }`,
    ].join('\n');
    document.head.appendChild(style);
    return () => style.remove();
  }, [highlightIds.join(',')]);



  const block = blockId ? editor.getBlock(blockId) : null;

  const stored = blockId ? blocks.find((item) => item.id === blockId) : undefined;
  const text = block ? inlinePlainText(block.content) : '';
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const characters = text.replace(/\u200B/g, '').length;
  // Notion's Page-block menu acts on the LINKED page, never on the block row.
  const pageTarget = block?.type === 'inlinePage'
    ? pages.find((item) => item.id === String((block.props as Record<string, unknown>).pageId ?? ''))
    : undefined;
  const caps = getBlockMenuCapabilities(
    block ? { type: block.type, props: (block.props ?? {}) as Record<string, unknown> } : null,
    multiBlocks.map((item) => ({ type: item.type, props: (item.props ?? {}) as Record<string, unknown> })),
    Boolean(pageTarget),
  );
  const isEmbed = caps.canEmbedActions;
  const isBookmark = caps.canBookmarkActions;
  const isCodeBlock = caps.canCopyCode;
  const bookmarkUrl = isBookmark && block ? String((block.props as Record<string, unknown>).url ?? '').trim() : '';
  const mediaType = caps.canReplaceMedia && block ? block.type : null;
  const isVisualMedia = caps.canAlignMedia;
  const canTurnInto = caps.canTurnInto;
  const canColor = caps.canColor;
  const canTextColor = caps.canTextColor;
  const listKind = caps.listKind;
  const storedListFormat = String(blocks.find((item) => item.id === block?.id)?.data.listFormat ?? 'default');
  // Notion's bulleted set is owner-transcribed (Default/Disc/Circle/Square);
  // numbered and to-do sets still need a Notion desktop transcription.
  const listFormatOptions = listKind === 'bulleted'
    ? [{ value: 'default', label: 'Default' }, { value: 'disc', label: 'Disc' }, { value: 'circle', label: 'Circle' }, { value: 'square', label: 'Square' }]
    : listKind === 'numbered'
      ? [{ value: 'numbers', label: 'Numbers' }, { value: 'letters', label: 'Letters' }, { value: 'roman', label: 'Roman' }]
      : [];
  const applyListFormat = (value: string): void => {
    if (!block) return;
    onListFormat(block.id, value);
    close();
  };
  const mediaProps = (block?.props ?? {}) as Record<string, unknown>;
  const mediaUrl = String(mediaProps.url ?? '');
  const [mediaField, setMediaField] = useState<{ field: 'caption' | 'name'; value: string } | null>(null);
  const [pageRename, setPageRename] = useState<{ value: string; rect: DOMRect } | null>(null);
  const [iconAnchorEl, setIconAnchorEl] = useState<HTMLElement | null>(null);
  const [mediaFullscreen, setMediaFullscreen] = useState<{ url: string; kind: 'image' | 'video' } | null>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const resolveMediaUrl = async (): Promise<string> => mediaUrl.startsWith('asset:') ? api.assets.resolve(mediaUrl.slice('asset:'.length)) : mediaUrl;
  const downloadMediaFile = async (): Promise<void> => {
    const fallbackMime = mediaType === 'image' ? 'image/png' : mediaType === 'video' ? 'video/mp4' : mediaType === 'audio' ? 'audio/mpeg' : 'application/octet-stream';
    const filename = await downloadMediaAsset(mediaUrl, String(mediaProps.name || '').trim(), fallbackMime);
    ui.onNotice?.(`Downloaded "${filename}".`);
  };
  const copyMediaImage = async (): Promise<void> => {
    await copyImageToClipboard(mediaUrl);
    ui.onNotice?.('Image copied.');
  };
  useEffect(() => {
    if (!mediaFullscreen) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setMediaFullscreen(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [mediaFullscreen]);
  const embedUrlValue = isEmbed && block ? String((block.props as Record<string, unknown>).url ?? '') : '';
  // Extract an HTTP(S) URL for any link-bearing block (bookmark, embed, webMention, or link text)
  // so users can freely convert display mode (URL <-> Mention <-> Bookmark <-> Embed) after pasting.
  const linkDisplayTarget = useMemo<{ url: string; currentMode: 'url' | 'mention' | 'bookmark' | 'embed' } | null>(() => {
    if (!block || isMulti) return null;
    if (block.type === 'bookmark' && /^https?:\/\//i.test(bookmarkUrl)) return { url: bookmarkUrl, currentMode: 'bookmark' };
    if (block.type === 'embed' && /^https?:\/\//i.test(embedUrlValue)) return { url: embedUrlValue, currentMode: 'embed' };
    if (Array.isArray(block.content)) {
      for (const item of block.content as Array<Record<string, unknown>>) {
        if (item.type === 'webMention') {
          const url = String(((item.props ?? {}) as Record<string, unknown>).url ?? '').trim();
          if (/^https?:\/\//i.test(url)) return { url, currentMode: 'mention' };
        }
        if (item.type === 'link') {
          const href = String(item.href ?? '').trim();
          if (/^https?:\/\//i.test(href)) return { url: href, currentMode: 'url' };
        }
      }
      const trimmedPlain = text.trim();
      if (/^https?:\/\/\S+$/i.test(trimmedPlain)) return { url: trimmedPlain, currentMode: 'url' };
    }
    return null;
  }, [block, bookmarkUrl, embedUrlValue, isMulti, text]);
  // Owner's Notion reference: video embeds expose Align, web embeds Full screen.
  const isVideoEmbed = isEmbed && Boolean(embedUrlValue) && (Boolean(parseYouTubeId(embedUrlValue)) || /vimeo\.com|loom\.com/i.test(embedUrlValue));
  const embedEvent = (name: string): void => { if (block) document.dispatchEvent(new CustomEvent(name, { detail: { blockId: block.id } })); };
  const flyoutNodesRef = useRef(new Map<string, HTMLDivElement | null>());
  const flyoutRefCallbacks = useMemo(() => {
    const ids = ['turn', 'color', 'callout', 'align', 'listformat', 'displayas'] as const;
    return Object.fromEntries(ids.map((id) => [
      id,
      (node: HTMLDivElement | null) => {
        if (node) flyoutNodesRef.current.set(id, node);
        else flyoutNodesRef.current.delete(id);
      },
    ])) as Record<(typeof ids)[number], (node: HTMLDivElement | null) => void>;
  }, []);
  const close = (): void => { setOpen(false); setFlyout(null); };
  const run = (action: () => void | Promise<void>): void => {
    try {
      const result = action();
      if (result && typeof (result as Promise<void>).catch === 'function') (result as Promise<void>).catch((error) => onError(error instanceof Error ? error.message : String(error)));
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
    onClearMarquee?.();
    close();
  };
  const flyoutIntent = useSubmenuIntent<'turn' | 'color' | 'callout' | 'align' | 'listformat' | 'displayas'>({
    activeId: flyout?.id ?? null,
    getSubmenuElement: () => (flyout ? flyoutNodesRef.current.get(flyout.id) ?? null : null),
    onOpen: (id, triggerEl) => {
      const rect = triggerEl.getBoundingClientRect();
      setFlyout((current) => current?.id === id ? current : { id, rect });
    },
    onClose: () => { setFlyout(null); },
  });
  const turnInto = (entry: { label: string; block: Record<string, unknown> }): void => {
    if (targetIds.length === 0) return;
    run(() => {
      for (const id of targetIds) {
        try {
          const current = editor.getBlock(id);
          const patch = entry.block.type === 'equation'
            ? { type: 'equation', props: { expression: inlinePlainText(current?.content).trim() } }
            : entry.block;
          editor.updateBlock(id, patch as never);
        } catch {
          onError(`This block cannot be turned into ${entry.label}.`);
        }
      }
    });
  };
  const applyColor = (kind: 'text' | 'background', color: string): void => {
    if (targetIds.length === 0) return;
    run(() => {
      for (const id of targetIds) {
        try { editor.updateBlock(id, { props: kind === 'text' ? { textColor: color } : { backgroundColor: color } } as never); }
        catch { onError('This block does not support colors.'); }
      }
      try { window.localStorage.setItem('al-dafter-last-block-color', color); } catch { /* local only */ }
      setLastColor(color);
    });
  };
  const moveToPage = (
    targetPageId: string,
    ctx?: { targetIds: string[]; blockId: string | null; pageTargetId: string | null },
  ): void => {
    const idsToMove = ctx?.targetIds ?? targetIds;
    const activeBlockId = ctx ? ctx.blockId : blockId;
    const linkedPageId = ctx ? ctx.pageTargetId : pageTarget?.id ?? null;
    if (idsToMove.length === 0) return;
    if (ui.onRequireUnlockPage?.(targetPageId, () => moveToPage(targetPageId, ctx), 'Enter the section password before moving items into this page.')) {
      setMoveDialog(null);
      close();
      return;
    }
    if (linkedPageId) {
      if (ui.onRequireUnlockPage?.(linkedPageId, () => moveToPage(targetPageId, ctx), 'Enter the section password before moving this page.')) {
        setMoveDialog(null);
        close();
        return;
      }
      // Page block: "Move to" reparents the LINKED page and relocates its inline link when moving to another page.
      setMoveDialog(null);
      run(async () => {
        await api.pages.move(linkedPageId, targetPageId);
        if (targetPageId !== ui.pageId && activeBlockId) {
          await api.blocks.insert(targetPageId, [{ kind: 'page', content: '', data: { pageId: linkedPageId } }]);
          editor.removeBlocks([activeBlockId]);
          document.dispatchEvent(new CustomEvent('al-dafter:flush-blocks'));
        }
        await onRefreshPages?.();
      });
      return;
    }
    if (targetPageId === ui.pageId) {
      setMoveDialog(null);
      close();
      return;
    }
    // Serialize live mounted blocks first so recent edits are preserved, insert atomically
    // into the destination page, then immediately remove from the live editor so the block
    // disappears in 0ms without waiting for navigation or reload.
    const payloads: NewBlockInput[] = [];
    for (const id of idsToMove) {
      const live = editor.getBlock(id);
      if (live) {
        const serialized = blockNoteToBlockRecordEntries([live as never], ui.pageId);
        if (serialized.length > 0) {
          for (const entry of serialized) payloads.push(entry.input);
          continue;
        }
      }
      const record = blocks.find((item) => item.id === id);
      if (record) payloads.push({ kind: record.kind, content: record.content, checked: record.checked, data: record.data });
    }
    if (payloads.length === 0) {
      setMoveDialog(null);
      close();
      return;
    }
    setMoveDialog(null);
    run(async () => {
      await api.blocks.insert(targetPageId, payloads);
      const removable = idsToMove.filter((id) => Boolean(editor.getBlock(id)));
      if (removable.length > 0) {
        editor.removeBlocks(removable);
        document.dispatchEvent(new CustomEvent('al-dafter:flush-blocks'));
      } else {
        for (const id of idsToMove) await api.blocks.delete(id).catch(() => undefined);
      }
    });
  };
  /** Turn into > Page: create a real child page with the block's text as title and swap cleanly for an inline page block. */
  const convertToPage = (): void => {
    if (!blockId) return;
    const live = editor.getBlock(blockId) as unknown as { id: string; content?: unknown; children?: unknown[] } | undefined;
    if (!live) return;
    const title = inlinePlainText(live.content).trim().slice(0, 500) || 'Untitled';
    const childInputs = Array.isArray(live.children) && live.children.length > 0
      ? blockNoteToBlockRecordEntries(live.children as never, ui.pageId).map((entry) => entry.input)
      : [];
    run(async () => {
      const created = await api.pages.create({ title, parentId: ui.pageId });
      if (childInputs.length > 0) {
        for (let offset = 0; offset < childInputs.length; offset += 150) {
          await api.blocks.insert(created.page.id, childInputs.slice(offset, offset + 150));
        }
      }
      await onRefreshPages?.();
      // Always insert + remove rather than updateBlock when swapping inline text into a `content: 'none'` block
      // so ProseMirror never freezes or carries invalid text nodes onto the atomic inlinePage block.
      if (editor.getBlock(live.id)) {
        editor.insertBlocks([{ type: 'inlinePage', props: { pageId: created.page.id } }] as never, live.id, 'after');
        editor.removeBlocks([live.id]);
        document.dispatchEvent(new CustomEvent('al-dafter:flush-blocks'));
      }
    });
  };
  /** Turn into > 2 columns: keep the block (type + content) in column 1, empty column 2. */
  const convertToTwoColumns = (): void => {
    if (!block) return;
    const source = block as unknown as { id: string; type: string; props: Record<string, unknown>; content?: unknown };
    const first: Record<string, unknown> = { type: source.type, props: { ...source.props } };
    if (Array.isArray(source.content)) first.content = source.content;
    else if (typeof source.content === 'string') first.content = source.content;
    run(() => {
      editor.insertBlocks([{
        type: 'columnList',
        props: { columns: '2' },
        children: [first, { type: 'paragraph' }],
      }] as never, source.id, 'before');
      editor.removeBlocks([source.id]);
    });
  };
  // Order: Page after Heading 4; 2 columns after Toggle heading 4.
  const turnSequence: Array<{ id: string; label: string; entry?: { label: string; block: Record<string, unknown> } }> = [];
  for (const entry of BLOCK_TURN_INTO) {
    turnSequence.push({ id: `entry:${entry.label}`, label: entry.label, entry });
    if (!isMulti && entry.label === 'Heading 4') {
      turnSequence.push({ id: 'page', label: 'Page' });
    }
    if (!isMulti && entry.label === 'Toggle heading 4') turnSequence.push({ id: 'columns', label: '2 columns' });
  }

  const copyLink = (): void => {
    if (!blockId) return;
    run(() => navigator.clipboard.writeText(`${window.location.href.split('#')[0]}#block=${blockId}`));
  };
  // Moving a page block must never reparent the page into its own subtree.
  const moveExcludeIds = (() => {
    const blocked = new Set<string>();
    const linkedId = moveDialog ? moveDialog.pageTargetId : pageTarget?.id ?? null;
    if (linkedId) {
      blocked.add(linkedId);
      let changed = true;
      while (changed) {
        changed = false;
        for (const item of pages) {
          if (item.parentId && blocked.has(item.parentId) && !blocked.has(item.id)) { blocked.add(item.id); changed = true; }
        }
      }
      const linkedRecord = pages.find((item) => item.id === linkedId);
      if (linkedRecord?.parentId === ui.pageId) blocked.add(ui.pageId);
    } else if (stored?.pageId ?? ui.pageId) {
      blocked.add(stored?.pageId ?? ui.pageId);
    }
    return blocked;
  })();

  return (
    <>
      <WorkspacePopover
        open={open}
        onOpenChange={(next) => { setOpen(next); if (!next) setFlyout(null); }}
        anchor={anchorRect ? rectAnchor(anchorRect) : null}
        className="bn-drag-handle-menu ws-block-menu"
        role="menu"
        ariaLabel="Block actions"
        side={menuSide}
        align="start"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={(event) => {
          if (pendingMoveRef.current) {
            event.preventDefault();
            pendingMoveRef.current = false;
          }
        }}
        onMouseMove={flyoutIntent.onMenuMouseMove}
        onMouseLeave={flyoutIntent.onMenuMouseLeave}
        onFocusOutside={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => {
          const target = event.target as HTMLElement | null;
          if (iconAnchorEl || target?.closest('.ws-block-flyout, .icon-picker')) event.preventDefault();
        }}
      >
        <div className="ws-block-menu-type">{caps.typeLabel}</div>

        {canTurnInto && (
          <button type="button" role="menuitem" className="ws-block-menu-item" data-submenu-trigger="turn" aria-expanded={flyout?.id === 'turn'} onMouseEnter={(event) => flyoutIntent.handleTriggerEnter('turn', event)} onClick={(event) => flyoutIntent.openImmediately('turn', event.currentTarget)}>
            <span className="ws-block-menu-glyph" aria-hidden="true"><RefreshCw size={13} /></span><span>Turn into</span><ChevronRight size={13} className="ws-block-menu-chevron" />
          </button>
        )}
        {canColor && (
          <button type="button" role="menuitem" className="ws-block-menu-item" data-submenu-trigger="color" aria-expanded={flyout?.id === 'color'} onMouseEnter={(event) => flyoutIntent.handleTriggerEnter('color', event)} onClick={(event) => flyoutIntent.openImmediately('color', event.currentTarget)}>
            <span className="ws-block-menu-glyph" aria-hidden="true"><Baseline size={13} /></span><span>Color</span><ChevronRight size={13} className="ws-block-menu-chevron" />
          </button>
        )}
        {caps.canCopyCode && (
          <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => run(() => navigator.clipboard.writeText(text))}>
            <span className="ws-block-menu-glyph" aria-hidden="true"><Copy size={13} /></span><span>Copy code</span>
          </button>
        )}
        {isBookmark && /^https?:\/\//i.test(bookmarkUrl) && (
          <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { void api.openExternal(bookmarkUrl); close(); }}>
            <span className="ws-block-menu-glyph" aria-hidden="true"><ArrowUpRight size={13} /></span><span>Open in browser</span>
          </button>
        )}
        {isBookmark && bookmarkUrl && (
          <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => run(() => navigator.clipboard.writeText(bookmarkUrl))}>
            <span className="ws-block-menu-glyph" aria-hidden="true"><Link2 size={13} /></span><span>Copy link to original</span>
          </button>
        )}
        {caps.canEditEquation && (
          <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { embedEvent('al-dafter:equation-edit'); close(); }}>
            <span className="ws-block-menu-glyph" aria-hidden="true"><Sigma size={13} /></span><span>Edit equation</span>
          </button>
        )}
        {caps.canRenameExTable && (
          <>
            <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { embedEvent('al-dafter:ex-table-rename'); close(); }}>
              <span className="ws-block-menu-glyph" aria-hidden="true"><Pencil size={13} /></span><span>Rename</span>
            </button>
            <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { embedEvent('al-dafter:ex-table-edit-icon'); close(); }}>
              <span className="ws-block-menu-glyph" aria-hidden="true"><Smile size={13} /></span><span>Edit icon</span>
            </button>
          </>
        )}
        {caps.canToggleSourcePreview && block && (
          <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => {
            editor.updateBlock(block.id, { props: { preview: (block.props as Record<string, unknown>).preview === false } } as never);
            close();
          }}>
            <span className="ws-block-menu-glyph" aria-hidden="true"><Pencil size={13} /></span><span>{(block.props as Record<string, unknown>).preview === false ? 'Show preview' : 'Edit source'}</span>
          </button>
        )}
        {caps.canManageLinkedPage && pageTarget && (
          <button type="button" role="menuitem" className="ws-block-menu-item" onClick={(event) => {
            const anchor = event.currentTarget;
            if (ui.onRequireUnlockPage?.(pageTarget.id, () => setIconAnchorEl(anchor), 'Enter the section password before editing this page icon.')) {
              close();
              return;
            }
            setIconAnchorEl(anchor);
          }}>
            <span className="ws-block-menu-glyph" aria-hidden="true"><Smile size={13} /></span><span>Edit icon</span>
          </button>
        )}
        {caps.canManageLinkedPage && pageTarget && (
          <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => {
            const toggleFav = (): void => {
              run(async () => {
                await api.pages.update(pageTarget.id, { favorite: !pageTarget.favorite });
                await onRefreshPages?.();
              });
            };
            if (ui.onRequireUnlockPage?.(pageTarget.id, toggleFav, 'Enter the section password before changing favorites on this page.')) {
              close();
              return;
            }
            toggleFav();
          }}><span className="ws-block-menu-glyph" aria-hidden="true"><Star size={13} /></span><span>{pageTarget.favorite ? 'Remove from Favorites' : 'Add to Favorites'}</span></button>
        )}
        {caps.canManageLinkedPage && pageTarget && (
          <button type="button" role="menuitem" className="ws-block-menu-item" onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            if (ui.onRequireUnlockPage?.(pageTarget.id, () => setPageRename({ value: pageTarget.title || 'Untitled', rect }), 'Enter the section password before renaming this page.')) {
              close();
              return;
            }
            setPageRename({ value: pageTarget.title || 'Untitled', rect });
          }}>
            <span className="ws-block-menu-glyph" aria-hidden="true"><Pencil size={13} /></span><span>Rename</span>
          </button>
        )}
        {caps.canManageLinkedPage && pageTarget && (
          <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { close(); ui.onOpenPage(pageTarget.id); }}>
            <span className="ws-block-menu-glyph" aria-hidden="true"><ArrowUpRight size={13} /></span><span>Open in new tab</span>
          </button>
        )}
        {caps.canManageLinkedPage && pageTarget && (
          <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { close(); onOpenPeek?.(pageTarget.id, 'side'); }}>
            <span className="ws-block-menu-glyph" aria-hidden="true"><PanelRight size={13} /></span><span>Open in side peek</span>
          </button>
        )}
        {caps.canManageLinkedPage && pageTarget && (
          <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => run(() => navigator.clipboard.writeText(`${window.location.href.split('#')[0]}#page=${pageTarget.id}`))}>
            <span className="ws-block-menu-glyph" aria-hidden="true"><Link2 size={13} /></span><span>Copy link</span>
          </button>
        )}
        {caps.canEditCalloutIcon && (
          <button type="button" role="menuitem" className="ws-block-menu-item" data-submenu-trigger="callout" aria-expanded={flyout?.id === 'callout'} onMouseEnter={(event) => flyoutIntent.handleTriggerEnter('callout', event)} onClick={(event) => flyoutIntent.openImmediately('callout', event.currentTarget)}>
            <span className="ws-block-menu-glyph" aria-hidden="true"><Smile size={13} /></span><span>Edit icon</span><ChevronRight size={13} className="ws-block-menu-chevron" />
          </button>
        )}
        {caps.canCopyImage && mediaUrl && <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { void copyMediaImage().catch((error) => onError(error instanceof Error ? error.message : String(error))); close(); }}><span className="ws-block-menu-glyph" aria-hidden="true"><Copy size={13} /></span><span>Copy image</span></button>}
        {caps.canReplaceMedia && <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => replaceInputRef.current?.click()}><span className="ws-block-menu-glyph" aria-hidden="true"><ArrowLeftRight size={13} /></span><span>Replace</span></button>}
        {(caps.canDownloadFile || (caps.canDownloadMedia && Boolean(mediaUrl))) && <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { void downloadMediaFile().catch((error) => onError(error instanceof Error ? error.message : String(error))); close(); }}><span className="ws-block-menu-glyph" aria-hidden="true"><Download size={13} /></span><span>Download</span></button>}
        {caps.canEditMediaCaption && <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => setMediaField({ field: 'caption', value: String(mediaProps.caption ?? '') })}><span className="ws-block-menu-glyph" aria-hidden="true"><Type size={13} /></span><span>Caption</span></button>}
        {caps.canAlignMedia && (
          <button type="button" role="menuitem" className="ws-block-menu-item" data-submenu-trigger="align" aria-expanded={flyout?.id === 'align'} onMouseEnter={(event) => flyoutIntent.handleTriggerEnter('align', event)} onClick={(event) => flyoutIntent.openImmediately('align', event.currentTarget)}>
            <span className="ws-block-menu-glyph" aria-hidden="true"><AlignLeft size={13} /></span><span>Align</span><ChevronRight size={13} className="ws-block-menu-chevron" />
          </button>
        )}
        {caps.canFullScreenMedia && <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { void resolveMediaUrl().then((url) => setMediaFullscreen({ url, kind: mediaType === 'image' ? 'image' : 'video' })).catch((error) => onError(error instanceof Error ? error.message : String(error))); close(); }}><span className="ws-block-menu-glyph" aria-hidden="true"><Maximize2 size={13} /></span><span>Full screen</span></button>}
        {mediaType && /^https?:\/\//i.test(mediaUrl) && <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { void api.openExternal(mediaUrl); close(); }}><span className="ws-block-menu-glyph" aria-hidden="true"><ArrowUpRight size={13} /></span><span>Open in browser</span></button>}
        {caps.canRenameFile && <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => setMediaField({ field: 'name', value: String(mediaProps.name ?? '') })}><span className="ws-block-menu-glyph" aria-hidden="true"><Pencil size={13} /></span><span>Rename</span></button>}
        {mediaType && mediaType !== 'file' && mediaUrl && <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { void navigator.clipboard.writeText(mediaUrl); close(); }}><span className="ws-block-menu-glyph" aria-hidden="true"><Link2 size={13} /></span><span>Copy link to original</span></button>}
        {isEmbed && <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { embedEvent('al-dafter:embed-replace'); close(); }}><span className="ws-block-menu-glyph" aria-hidden="true"><ArrowLeftRight size={13} /></span><span>Replace</span></button>}
        {isEmbed && <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { embedEvent('al-dafter:embed-caption'); close(); }}><span className="ws-block-menu-glyph" aria-hidden="true"><Type size={13} /></span><span>Caption</span></button>}
        {isEmbed && !isVideoEmbed && <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { embedEvent('al-dafter:embed-fullscreen'); close(); }}><span className="ws-block-menu-glyph" aria-hidden="true"><Maximize2 size={13} /></span><span>Full screen</span></button>}
        {isEmbed && isVideoEmbed && (
          <button type="button" role="menuitem" className="ws-block-menu-item" data-submenu-trigger="align" aria-expanded={flyout?.id === 'align'} onMouseEnter={(event) => flyoutIntent.handleTriggerEnter('align', event)} onClick={(event) => flyoutIntent.openImmediately('align', event.currentTarget)}>
            <span className="ws-block-menu-glyph" aria-hidden="true"><AlignLeft size={13} /></span><span>Align</span><ChevronRight size={13} className="ws-block-menu-chevron" />
          </button>
        )}
        {isEmbed && <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { if (embedUrlValue) void api.openExternal(embedUrlValue); close(); }}><span className="ws-block-menu-glyph" aria-hidden="true"><ArrowUpRight size={13} /></span><span>Open in browser</span></button>}
        {isEmbed && <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { if (embedUrlValue) void navigator.clipboard.writeText(embedUrlValue); close(); }}><span className="ws-block-menu-glyph" aria-hidden="true"><Link2 size={13} /></span><span>Copy link to original</span></button>}
        {linkDisplayTarget && (
          <button type="button" role="menuitem" className="ws-block-menu-item" data-submenu-trigger="displayas" aria-expanded={flyout?.id === 'displayas'} onMouseEnter={(event) => flyoutIntent.handleTriggerEnter('displayas', event)} onClick={(event) => flyoutIntent.openImmediately('displayas', event.currentTarget)}>
            <span className="ws-block-menu-glyph" aria-hidden="true"><Globe size={13} /></span><span>Display as</span><ChevronRight size={13} className="ws-block-menu-chevron" />
          </button>
        )}
        {listFormatOptions.length > 0 && (!isMulti || homogeneous) && (
          <button type="button" role="menuitem" className="ws-block-menu-item" data-submenu-trigger="listformat" aria-expanded={flyout?.id === 'listformat'} onMouseEnter={(event) => flyoutIntent.handleTriggerEnter('listformat', event)} onClick={(event) => flyoutIntent.openImmediately('listformat', event.currentTarget)}>
            <span className="ws-block-menu-glyph" aria-hidden="true"><List size={13} /></span><span>List format</span><ChevronRight size={13} className="ws-block-menu-chevron" />
          </button>
        )}
        {!caps.canManageLinkedPage && <button type="button" role="menuitem" className="ws-block-menu-item" onClick={copyLink}><span className="ws-block-menu-glyph" aria-hidden="true"><Link2 size={13} /></span><span>Copy link to block</span></button>}
        {caps.canManageLinkedPage && pageTarget && (
          <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => {
            const dup = (): void => {
              run(async () => {
                if (!blockId) return;
                const createdPageId = await onDuplicatePage?.(pageTarget.id);
                if (!createdPageId) return;
                editor.insertBlocks([{ type: 'inlinePage', props: { pageId: createdPageId } }] as never, blockId, 'after');
              });
            };
            if (ui.onRequireUnlockPage?.(pageTarget.id, dup, 'Enter the section password before duplicating this page.')) {
              close();
              return;
            }
            dup();
          }}><span className="ws-block-menu-glyph" aria-hidden="true"><Copy size={13} /></span><span>Duplicate</span></button>
        )}
        {!caps.canManageLinkedPage && onDuplicate && (
          <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => run(async () => {
            for (const id of targetIds) await onDuplicate(id);
          })}><span className="ws-block-menu-glyph" aria-hidden="true"><Copy size={13} /></span><span>Duplicate{isMulti ? ' all' : ''}</span></button>
        )}
        <button
          type="button"
          role="menuitem"
          className="ws-block-menu-item"
          onClick={(event) => {
            const snapshot = {
              anchor: anchorRect ?? event.currentTarget.getBoundingClientRect(),
              targetIds: [...targetIds],
              blockId,
              pageTargetId: pageTarget?.id ?? null,
            };
            pendingMoveRef.current = true;
            close();
            window.requestAnimationFrame(() => setMoveDialog(snapshot));
          }}
        >
          <span className="ws-block-menu-glyph" aria-hidden="true"><CornerUpRight size={13} /></span><span>Move to</span>
        </button>
        {caps.destructiveKind === 'delete' && <button type="button" role="menuitem" className="ws-block-menu-item danger-menu-item is-danger" onClick={() => run(async () => {
          if (isMulti) editor.removeBlocks(targetIds);
          else if (blockId) await onDelete(blockId);
        })}><span className="ws-block-menu-glyph" aria-hidden="true"><Trash2 size={13} /></span><span>Delete{isMulti ? ' all' : ''}</span></button>}
        {caps.destructiveKind === 'trash' && pageTarget && <button type="button" role="menuitem" className="ws-block-menu-item danger-menu-item is-danger" onClick={() => {
          const trashIt = (): void => {
            run(async () => {
              if (!blockId) return;
              await api.pages.trash(pageTarget.id);
              // Remove through the editor so the mounted document drops the block
              // immediately; the persistence bridge deletes the row on the next flush.
              editor.removeBlocks([blockId]);
              await onRefreshPages?.();
            });
          };
          if (ui.onRequireUnlockPage?.(pageTarget.id, trashIt, 'Enter the section password before moving this page to Trash.')) {
            close();
            return;
          }
          trashIt();
        }}><span className="ws-block-menu-glyph" aria-hidden="true"><Trash2 size={13} /></span><span>Move to Trash</span></button>}
        <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { close(); onComment(); }}><span className="ws-block-menu-glyph" aria-hidden="true"><MessageSquare size={13} /></span><span>Comment</span></button>

        {mediaField && (
          <div className="ws-media-field">
            <input
              autoFocus={shouldAutoFocusInput()}
              value={mediaField.value}
              aria-label={mediaField.field === 'caption' ? 'Media caption' : 'Media name'}
              onChange={(event) => setMediaField({ ...mediaField, value: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  const target = block;
                  const field = mediaField.field;
                  const value = mediaField.value;
                  setMediaField(null);
                  if (!target) return;
                  void (async () => {
                    try {
                      // 1) The editor document is the source of truth for props.
                      editor.updateBlock(target.id, { props: { [field]: value } } as never);
                      // 2) Wait for the synchronous persistence flush to land.
                      await new Promise<void>((resolve) => {
                        let settled = false;
                        const finish = (): void => {
                          if (settled) return;
                          settled = true;
                          document.removeEventListener('al-dafter:blocks-flushed', finish);
                          window.clearTimeout(timer);
                          resolve();
                        };
                        const timer = window.setTimeout(finish, 2500);
                        document.addEventListener('al-dafter:blocks-flushed', finish);
                        document.dispatchEvent(new Event('al-dafter:flush-blocks'));
                      });
                      // 3) Re-read FRESH (never the stale menu snapshot) and write atomically.
                      const fresh = await api.blocks.get(target.id);
                      if (fresh.data[field] !== value) await api.blocks.update(target.id, { data: { ...fresh.data, [field]: value } });
                    } catch (error) {
                      onError(error instanceof Error ? error.message : String(error));
                    }
                  })();
                }
                if (event.key === 'Escape') setMediaField(null);
              }}
            />
          </div>
        )}
        <div className="ws-block-menu-footer">
          <span className="ws-block-menu-footer-label">Last edited</span>
          <span className="ws-block-menu-footer-meta">{profileName}{stored ? ` · ${new Date(stored.updatedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}</span>
          {text.trim() && !pageTarget && <span className="ws-block-menu-footer-count">{words} word{words === 1 ? '' : 's'}, {characters} character{characters === 1 ? '' : 's'}</span>}
        </div>
      </WorkspacePopover>
      {pageTarget && (
        <WorkspaceRenamePopover
          open={Boolean(pageRename)}
          onOpenChange={(next) => { if (!next) setPageRename(null); }}
          anchor={pageRename ? rectAnchor(pageRename.rect) : null}
          value={pageTarget.title || 'Untitled'}
          icon={pageTarget.icon || 'file-text'}
          placeholder="Untitled"
          ariaLabel="Page name"
          onCommit={(nextTitle) => {
            const commit = (): void => {
              run(async () => {
                await api.pages.update(pageTarget.id, { title: nextTitle });
                await onRefreshPages?.();
              });
            };
            if (ui.onRequireUnlockPage?.(pageTarget.id, commit, 'Enter the section password before renaming this page.')) {
              setPageRename(null);
              close();
              return;
            }
            commit();
          }}
          onSelectIcon={(icon) => {
            const apply = (): void => {
              void (async () => {
                try { await api.pages.update(pageTarget.id, { icon }); await onRefreshPages?.(); }
                catch (error) { onError(error instanceof Error ? error.message : String(error)); }
              })();
            };
            if (ui.onRequireUnlockPage?.(pageTarget.id, apply, 'Enter the section password before editing this page icon.')) {
              setPageRename(null);
              close();
              return;
            }
            apply();
          }}
          onRemoveIcon={() => {
            void api.pages.update(pageTarget.id, { icon: '' }).then(() => onRefreshPages?.()).catch((error) => onError(error instanceof Error ? error.message : String(error)));
          }}
          onError={onError}
        />
      )}

      <WorkspacePopover
        open={flyout?.id === 'turn'}
        onOpenChange={(next) => { if (!next) setFlyout((current) => current?.id === 'turn' ? null : current); }}
        anchor={flyout?.id === 'turn' ? rectAnchor(flyout.rect) : null}
        contentRef={flyoutRefCallbacks.turn}
        className="bn-drag-handle-submenu ws-block-flyout"
        role="group"
        ariaLabel="Turn into"
        side="right"
        align="start"
        avoidCollisions={false}
        contentStyle={{ maxHeight: `calc(100dvh - ${Math.round(flyout?.rect.top ?? 0)}px - 8px)` }}
        onMouseEnter={flyoutIntent.onSubmenuMouseEnter}
        onMouseLeave={flyoutIntent.onSubmenuMouseLeave}
        onFocusOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => {
          const target = event.target as HTMLElement | null;
          if (target?.closest('.ws-block-menu')) event.preventDefault();
        }}
      >
        {turnSequence.map((item) => {
          if (item.id.startsWith('entry:') && item.entry) {
            const entry = item.entry;
            const active = Boolean(block && isCurrentBlockType(block, entry.block));
            return (
              <button type="button" role="menuitem" key={item.id} className="ws-block-menu-item" aria-current={active ? 'true' : undefined} onClick={() => turnInto(entry)}>
                <span className="ws-turn-check" aria-hidden="true">{active ? '✓' : ''}</span><span>{entry.label}</span>
              </button>
            );
          }
          if (item.id === 'page') {
            return (
              <button type="button" role="menuitem" key={item.id} className="ws-block-menu-item" onClick={convertToPage}>
                <span className="ws-turn-check" aria-hidden="true" /><span>Page</span>
              </button>
            );
          }
          return (
            <button type="button" role="menuitem" key={item.id} className="ws-block-menu-item" onClick={convertToTwoColumns}>
              <span className="ws-turn-check" aria-hidden="true" /><span>2 columns</span>
            </button>
          );
        })}
      </WorkspacePopover>

      <WorkspacePopover
        open={flyout?.id === 'align'}
        onOpenChange={(next) => { if (!next) setFlyout((current) => current?.id === 'align' ? null : current); }}
        anchor={flyout?.id === 'align' ? rectAnchor(flyout.rect) : null}
        contentRef={flyoutRefCallbacks.align}
        className="bn-drag-handle-submenu ws-block-flyout ws-align-flyout"
        role="group"
        ariaLabel="Align"
        side="right"
        align="start"
        avoidCollisions={false}
        onMouseEnter={flyoutIntent.onSubmenuMouseEnter}
        onMouseLeave={flyoutIntent.onSubmenuMouseLeave}
        onFocusOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        {(['left', 'center', 'right'] as const).map((value) => (
          <button type="button" role="menuitem" key={value} className="ws-block-menu-item" onClick={() => {
            if (block) editor.updateBlock(block.id, { props: mediaType ? { textAlignment: value } : { align: value } } as never);
            close();
          }}>
            {value === 'left' ? 'Left' : value === 'center' ? 'Center' : 'Right'}
          </button>
        ))}
      </WorkspacePopover>
      <WorkspacePopover
        open={flyout?.id === 'color'}
        onOpenChange={(next) => { if (!next) setFlyout((current) => current?.id === 'color' ? null : current); }}
        anchor={flyout?.id === 'color' ? rectAnchor(flyout.rect) : null}
        contentRef={flyoutRefCallbacks.color}
        className="bn-drag-handle-submenu ws-block-flyout ws-color-submenu"
        role="group"
        ariaLabel="Color"
        side="right"
        align="start"
        avoidCollisions={false}
        contentStyle={{ maxHeight: `calc(100dvh - ${Math.round(flyout?.rect.top ?? 0)}px - 8px)` }}
        onMouseEnter={flyoutIntent.onSubmenuMouseEnter}
        onMouseLeave={flyoutIntent.onSubmenuMouseLeave}
        onFocusOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <div className="ws-color-heading">Last used</div>
        <button type="button" role="menuitem" className="ws-color-row" onClick={() => applyColor('background', lastColor)}>
          <span className={`ws-color-swatch background-${lastColor}`} aria-hidden="true" />{colorLabel(lastColor)} background
        </button>
        {canTextColor && (
          <>
            <div className="ws-color-heading">Text color</div>
            {TEXT_COLORS.map((color) => (
              <button type="button" role="menuitem" key={`text-${color}`} className="ws-color-row" onClick={() => applyColor('text', color)}>
                <span className={`ws-color-swatch text-${color}`} aria-hidden="true">A</span>{colorLabel(color)} text
              </button>
            ))}
          </>
        )}
        <div className="ws-color-heading">Background color</div>
        {TEXT_COLORS.map((color) => (
          <button type="button" role="menuitem" key={`background-${color}`} className="ws-color-row" onClick={() => applyColor('background', color)}>
            <span className={`ws-color-swatch background-${color}`} aria-hidden="true" />{colorLabel(color)} background
          </button>
        ))}
      </WorkspacePopover>

      <WorkspacePopover
        open={flyout?.id === 'callout'}
        onOpenChange={(next) => { if (!next) setFlyout((current) => current?.id === 'callout' ? null : current); }}
        anchor={flyout?.id === 'callout' ? rectAnchor(flyout.rect) : null}
        contentRef={flyoutRefCallbacks.callout}
        className="bn-drag-handle-submenu ws-block-flyout ws-callout-flyout"
        role="group"
        ariaLabel="Edit icon"
        side="right"
        align="start"
        avoidCollisions={false}
        contentStyle={{ maxHeight: `calc(100dvh - ${Math.round(flyout?.rect.top ?? 0)}px - 8px)` }}
        onMouseEnter={flyoutIntent.onSubmenuMouseEnter}
        onMouseLeave={flyoutIntent.onSubmenuMouseLeave}
        onFocusOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <div className="ws-color-heading">Icon</div>
        <div className="ws-callout-icon-grid">
          {['💡', '📌', '⚠️', '✅', '🔥', '📝', '🎯', '❓', '💬', '🚀', '📚', '⏰'].map((emoji) => (
            <button type="button" role="menuitem" key={emoji} onClick={() => { if (blockId) editor.updateBlock(blockId, { props: { icon: emoji } } as never); setFlyout(null); }}>{emoji}</button>
          ))}
        </div>
        <div className="ws-color-heading">Color</div>
        <div className="ws-callout-color-grid">
          {TEXT_COLORS.map((color) => (
            <button type="button" role="menuitem" key={color} title={color} aria-label={`${color} callout color`} className={`ws-color-swatch background-${color}`} onClick={() => { if (blockId) editor.updateBlock(blockId, { props: { color } } as never); setFlyout(null); }} />
          ))}
        </div>
      </WorkspacePopover>

      <WorkspacePopover
        open={flyout?.id === 'listformat'}
        onOpenChange={(next) => { if (!next) setFlyout((current) => current?.id === 'listformat' ? null : current); }}
        anchor={flyout?.id === 'listformat' ? rectAnchor(flyout.rect) : null}
        contentRef={flyoutRefCallbacks.listformat}
        className="bn-drag-handle-submenu ws-block-flyout ws-listformat-flyout"
        role="group"
        ariaLabel="List format"
        side="right"
        align="start"
        avoidCollisions={false}
        onMouseEnter={flyoutIntent.onSubmenuMouseEnter}
        onMouseLeave={flyoutIntent.onSubmenuMouseLeave}
        onFocusOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        {listFormatOptions.map((option) => (
          <button type="button" role="menuitem" key={option.value} className="ws-block-menu-item" aria-current={storedListFormat === option.value ? 'true' : undefined} onClick={() => applyListFormat(option.value)}>
            <span className="ws-turn-check" aria-hidden="true">{storedListFormat === option.value ? '✓' : ''}</span><span>{option.label}</span>
          </button>
        ))}
      </WorkspacePopover>

      <WorkspacePopover
        open={flyout?.id === 'displayas'}
        onOpenChange={(next) => { if (!next) setFlyout((current) => current?.id === 'displayas' ? null : current); }}
        anchor={flyout?.id === 'displayas' ? rectAnchor(flyout.rect) : null}
        contentRef={flyoutRefCallbacks.displayas}
        className="bn-drag-handle-submenu ws-block-flyout ws-displayas-flyout"
        role="group"
        ariaLabel="Display link as"
        side="right"
        align="start"
        avoidCollisions={false}
        onMouseEnter={flyoutIntent.onSubmenuMouseEnter}
        onMouseLeave={flyoutIntent.onSubmenuMouseLeave}
        onFocusOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        {linkDisplayTarget && block && ([
          { mode: 'url' as const, label: 'URL' },
          { mode: 'mention' as const, label: 'Mention' },
          { mode: 'bookmark' as const, label: 'Bookmark' },
          { mode: 'embed' as const, label: 'Embed' },
        ]).map((opt) => (
          <button
            type="button"
            role="menuitem"
            key={opt.mode}
            className="ws-block-menu-item"
            aria-current={linkDisplayTarget.currentMode === opt.mode ? 'true' : undefined}
            onClick={() => {
              document.dispatchEvent(new CustomEvent('al-dafter:convert-link-display', {
                detail: { blockId: block.id, url: linkDisplayTarget.url, mode: opt.mode },
              }));
              close();
            }}
          >
            <span className="ws-turn-check" aria-hidden="true">{linkDisplayTarget.currentMode === opt.mode ? '✓' : ''}</span>
            <span>{opt.label}</span>
          </button>
        ))}
      </WorkspacePopover>

      <WorkspaceMoveToPopover
        open={Boolean(moveDialog)}
        onOpenChange={(next) => { if (!next) setMoveDialog(null); }}
        anchor={moveDialog ? rectAnchor(moveDialog.anchor) : null}
        side="bottom"
        align="start"
        ariaLabel="Move to"
        pages={pages}
        excludeIds={moveExcludeIds}
        isPageLocked={ui.isPageLocked}
        onRequireUnlockPage={ui.onRequireUnlockPage}
        placeholder="Move page to..."
        onSelect={(targetId) => {
          if (targetId && moveDialog) moveToPage(targetId, moveDialog);
        }}
      />
      {pageTarget && iconAnchorEl && (
        <IconPicker
          value={pageTarget.icon || ''}
          anchor={iconAnchorEl}
          onSelect={(icon) => {
            const apply = (): void => {
              void (async () => {
                try { await api.pages.update(pageTarget.id, { icon }); await onRefreshPages?.(); }
                catch (error) { onError(error instanceof Error ? error.message : String(error)); }
                finally { setIconAnchorEl(null); close(); }
              })();
            };
            if (ui.onRequireUnlockPage?.(pageTarget.id, apply, 'Enter the section password before editing this page icon.')) {
              setIconAnchorEl(null);
              close();
              return;
            }
            apply();
          }}
          onRemove={() => {
            const apply = (): void => {
              void (async () => {
                try { await api.pages.update(pageTarget.id, { icon: '' }); await onRefreshPages?.(); }
                catch (error) { onError(error instanceof Error ? error.message : String(error)); }
                finally { setIconAnchorEl(null); close(); }
              })();
            };
            if (ui.onRequireUnlockPage?.(pageTarget.id, apply, 'Enter the section password before editing this page icon.')) {
              setIconAnchorEl(null);
              close();
              return;
            }
            apply();
          }}
          onClose={() => setIconAnchorEl(null)}
          onError={onError}
        />
      )}
      <input
        ref={replaceInputRef}
        type="file"
        className="visually-hidden"
        aria-label="Replace media file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file || !block) return;
          void uploadAsset(file, file.type.startsWith('image/') && file.type !== 'image/svg+xml' ? { maxDimension: 1920, mime: 'image/webp', quality: 0.86 } : {})
            .then((reference) => editor.updateBlock(block.id, {
              props: block.type === 'file'
                ? { url: reference, name: file.name, fileSize: file.size, fileMime: file.type || '', previewAssetId: '', metaJson: '', lastPage: 1 }
                : { url: reference, name: file.name },
            } as never))
            .catch((error) => onError(error instanceof Error ? error.message : String(error)));
        }}
      />
      {mediaFullscreen && (
        <div className="embed-fullscreen-overlay" role="dialog" aria-modal="true" aria-label="Media full screen" onClick={() => setMediaFullscreen(null)}>
          <button type="button" className="embed-fullscreen-close" aria-label="Exit full screen" onClick={(event) => { event.stopPropagation(); setMediaFullscreen(null); }}>✕ Exit</button>
          {mediaFullscreen.kind === 'image'
            ? <img className="media-fullscreen-content" src={mediaFullscreen.url} alt="" onClick={(event) => event.stopPropagation()} />
            : <video className="media-fullscreen-content" controls autoPlay src={mediaFullscreen.url} onClick={(event) => event.stopPropagation()} />}
        </div>
      )}
    </>
  );
}

export function BlockNoteWorkspaceEditor(props: BlockNoteWorkspaceEditorProps): React.ReactElement {
  const {
    pageId, blocks, pages, locked, inlineComments, focusBlockId, onFocused, onDirtyChange,
    onSaveBlock, onInsert, onInsertBatch, onMoveBlock, onDeleteBlock, onDuplicateBlock, onRecordEdit, onOpenPage,
    onCreatePage, onCreateDatabase, onComment, profileName, onError, onNotice, onPageDrop, onRefreshPages, onOpenPeek, onDuplicatePage, isPageLocked, onRequireUnlockPage,
  } = props;
  const theme = useColorScheme();
  const mobileViewport = useMobileViewport();
  const workspaceRef = useRef<HTMLDivElement>(null);
  const blocksPropRef = useRef(blocks);
  blocksPropRef.current = blocks;
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const blockDirOverridesRef = useRef(new Map<string, TextDirection>());
  const plainTextPasteNextRef = useRef(false);
  const pastingBulkRef = useRef(false);
  const bulkPasteCancelRef = useRef(0);
  const scheduleSaveRef = useRef<() => void>(() => undefined);
  const initialContent = useMemo(() => {
    const converted = blocksToBlockNote(blocks);
    // BlockNote requires a non-empty initial document; an empty page starts
    // with one empty paragraph, exactly like Notion.
    return (converted.length ? converted : [{ type: 'paragraph' }]) as never;
  }, [pageId]);

  useEffect(() => () => {
    bulkPasteCancelRef.current += 1;
    pastingBulkRef.current = false;
  }, [pageId]);

  const insertParsedBlocksAtCursor = useCallback((targetEditor: AlDafterEditor, rawParsedBlocks: ParsedPasteBlock[]): void => {
    const parsedBlocks = sanitizePasteBlocks(rawParsedBlocks);
    if (parsedBlocks.length === 0) return;
    let cursorBlock: (typeof targetEditor.document)[number] | undefined;
    try {
      cursorBlock = targetEditor.getTextCursorPosition().block;
    } catch {
      cursorBlock = targetEditor.document[targetEditor.document.length - 1];
    }
    if (!cursorBlock) return;
    const contentArr = Array.isArray(cursorBlock.content) ? cursorBlock.content : [];
    const isEmptyParagraph = cursorBlock.type === 'paragraph'
      && (contentArr.length === 0
        || (contentArr.length === 1
          && (contentArr[0] as { type?: string; text?: string })?.type === 'text'
          && !String((contentArr[0] as { text?: string }).text ?? '').trim()))
      && (!Array.isArray(cursorBlock.children) || cursorBlock.children.length === 0);

    // Single inline paragraph pasted into a non-empty text block stays inline at the caret.
    if (
      parsedBlocks.length === 1
      && parsedBlocks[0]!.type === 'paragraph'
      && !parsedBlocks[0]!.children?.length
      && Array.isArray(parsedBlocks[0]!.content)
      && !isEmptyParagraph
    ) {
      targetEditor.insertInlineContent(parsedBlocks[0]!.content as never, { updateSelection: true });
      return;
    }

    const insertChunkSafe = (chunk: ParsedPasteBlock[], anchorId: string, replaceAnchor: boolean): string | null => {
      try {
        const inserted = replaceAnchor
          ? targetEditor.replaceBlocks([anchorId], chunk as never).insertedBlocks
          : targetEditor.insertBlocks(chunk as never, anchorId, 'after');
        return inserted[inserted.length - 1]?.id ?? anchorId;
      } catch {
        // One malformed block must never abort the whole chunk: insert item-by-item,
        // falling back to a plain paragraph for any individual rejected block.
        let currentAnchor = anchorId;
        let replaced = false;
        for (const item of chunk) {
          try {
            const res = replaceAnchor && !replaced
              ? targetEditor.replaceBlocks([currentAnchor], [item] as never).insertedBlocks
              : targetEditor.insertBlocks([item] as never, currentAnchor, 'after');
            replaced = true;
            currentAnchor = res[res.length - 1]?.id ?? currentAnchor;
          } catch {
            const fallbackText = inlinePlainText(item.content).trim();
            if (!fallbackText) continue;
            try {
              const fb = { type: 'paragraph', content: [{ type: 'text', text: fallbackText, styles: {} }] };
              const res = replaceAnchor && !replaced
                ? targetEditor.replaceBlocks([currentAnchor], [fb] as never).insertedBlocks
                : targetEditor.insertBlocks([fb] as never, currentAnchor, 'after');
              replaced = true;
              currentAnchor = res[res.length - 1]?.id ?? currentAnchor;
            } catch { /* skip unrecoverable item */ }
          }
        }
        return currentAnchor;
      }
    };

    const CHUNK_SIZE = 40;
    if (parsedBlocks.length <= CHUNK_SIZE) {
      const lastId = insertChunkSafe(parsedBlocks, cursorBlock.id, isEmptyParagraph);
      if (lastId) {
        try { targetEditor.setTextCursorPosition(lastId, 'end'); } catch { /* non-text block */ }
      }
      return;
    }

    // Large full-page paste (Obsidian / Notion 100–2000+ blocks): insert across animation
    // frames while pausing sync-IPC flushes so the UI never freezes or hangs.
    const pasteToken = ++bulkPasteCancelRef.current;
    pastingBulkRef.current = true;
    let offset = 0;
    let anchorId = cursorBlock.id;
    let replaceAnchor = isEmptyParagraph;

    const pump = (): void => {
      if (bulkPasteCancelRef.current !== pasteToken) return;
      const chunk = parsedBlocks.slice(offset, offset + CHUNK_SIZE);
      if (chunk.length === 0) {
        pastingBulkRef.current = false;
        if (anchorId) {
          try { targetEditor.setTextCursorPosition(anchorId, 'end'); } catch { /* non-text block */ }
        }
        scheduleSaveRef.current();
        onNotice?.(`Pasted ${parsedBlocks.length} blocks.`);
        return;
      }
      const nextAnchor = insertChunkSafe(chunk, anchorId, replaceAnchor);
      if (nextAnchor) anchorId = nextAnchor;
      replaceAnchor = false;
      offset += chunk.length;
      if (offset >= parsedBlocks.length) {
        pastingBulkRef.current = false;
        if (anchorId) {
          try { targetEditor.setTextCursorPosition(anchorId, 'end'); } catch { /* non-text block */ }
        }
        scheduleSaveRef.current();
        onNotice?.(`Pasted ${parsedBlocks.length} blocks.`);
        return;
      }
      window.requestAnimationFrame(pump);
    };
    pump();
  }, [onNotice]);

  const editor = useCreateBlockNote({
    schema: alDafterSchema,
    initialContent,
    trailingBlock: true,
    domAttributes: { blockContent: { dir: 'auto' } },
    pasteHandler: ({ event, editor: activeEditor, defaultPasteHandler }) => {
      if (!activeEditor.isEditable) return true;
      const clipboard = event.clipboardData;
      if (!clipboard) return defaultPasteHandler();

      // Inside a code block, always paste literal plain text.
      try {
        const activeBlock = activeEditor.getTextCursorPosition().block;
        if (activeBlock.type === 'codeBlock') {
          const rawCode = clipboard.getData('text/plain');
          if (rawCode) {
            activeEditor.pasteText(rawCode);
            return true;
          }
        }
      } catch { /* fall through */ }

      const plainText = clipboard.getData('text/plain') ?? '';
      const htmlText = clipboard.getData('text/html') ?? '';
      const markdownText = clipboard.getData('text/markdown') ?? '';

      // Explicit "Paste as plain text" (Ctrl+Shift+V or context menu).
      // Insert literal text via ProseMirror transaction / plain paragraphs so
      // TipTap's markPasteRule (e.g. **bold**) cannot rewrite literal markers.
      if (plainTextPasteNextRef.current) {
        plainTextPasteNextRef.current = false;
        if (plainText) {
          const normalizedPlain = plainText.replace(/\r\n?/g, '\n');
          if (!normalizedPlain.includes('\n')) {
            const view = activeEditor.prosemirrorView;
            if (view) {
              view.dispatch(view.state.tr.insertText(normalizedPlain).scrollIntoView());
            } else {
              activeEditor.insertInlineContent([{ type: 'text', text: normalizedPlain, styles: {} }] as never, { updateSelection: true });
            }
          } else {
            const plainBlocks: ParsedPasteBlock[] = normalizedPlain.split('\n').map((line) => ({
              type: 'paragraph',
              content: line ? [{ type: 'text', text: line, styles: {} }] : [],
            }));
            insertParsedBlocksAtCursor(activeEditor as unknown as AlDafterEditor, plainBlocks);
          }
          return true;
        }
      }

      // Preserve lossless internal AL-Dafter block copy/paste.
      if (clipboard.types.includes('blocknote/html')) {
        try { return defaultPasteHandler(); } catch { /* fall through to markdown */ }
      }

      // If the user copied one or more `.md`/`.markdown` files from the OS file manager,
      // read and paste their Markdown content directly instead of uploading raw attachments.
      const files = Array.from(clipboard.files ?? []);
      if (files.length > 0 && !plainText && !htmlText && files.every((file) => /\.(md|markdown)$/i.test(file.name) || file.type === 'text/markdown')) {
        void (async () => {
          try {
            const texts = await Promise.all(files.map((file) => file.text()));
            const combined = texts.join('\n\n');
            const parsed = parseRichMarkdownToBlocks(combined, pagesRef.current);
            if (parsed.blocks.length > 0) {
              insertParsedBlocksAtCursor(activeEditor as unknown as AlDafterEditor, parsed.blocks);
            }
          } catch (err) {
            onError(err instanceof Error ? err.message : String(err));
          }
        })();
        return true;
      }

      // Route explicit Notion clipboard HTML through our faithful Notion/rich HTML
      // block parser so headings, callouts, toggles, checklists, tables, and nested
      // lists never flatten into plain text or lose structure.
      const isExplicitNotionHtml = /data-block-id|notion-page-content|notion-selectable/i.test(htmlText);
      if (isExplicitNotionHtml) {
        try {
          const parsedHtml = parseRichHtmlToBlocks(htmlText);
          if (parsedHtml.blocks.length > 0) {
            insertParsedBlocksAtCursor(activeEditor as unknown as AlDafterEditor, parsedHtml.blocks);
            return true;
          }
        } catch {
          // Fall through to Markdown / plain-text parser below.
        }
      }

      // Route Obsidian / multi-line Markdown through our crash-proof Obsidian parser
      // (supports frontmatter, callouts, ==highlight==, [[wikilinks]], mermaid, math, tables, and any code fence language).
      const candidateMarkdown = markdownText || plainText;
      if (markdownText || shouldUseRichMarkdownPaste(plainText, htmlText)) {
        try {
          const parsed = parseRichMarkdownToBlocks(candidateMarkdown, pagesRef.current);
          if (parsed.blocks.length > 0) {
            insertParsedBlocksAtCursor(activeEditor as unknown as AlDafterEditor, parsed.blocks);
            return true;
          }
        } catch {
          // Fall back cleanly below rather than silently swallowing the paste.
        }
      }

      // Route structured multi-block HTML (headings, callouts, toggles, lists, tables,
      // blockquotes, code blocks) so pasting H1/lists into a non-empty paragraph creates
      // real structured blocks instead of flattening into inline text.
      if (shouldUseRichHtmlPaste(htmlText)) {
        try {
          const parsedHtml = parseRichHtmlToBlocks(htmlText);
          if (parsedHtml.blocks.length > 0) {
            insertParsedBlocksAtCursor(activeEditor as unknown as AlDafterEditor, parsedHtml.blocks);
            return true;
          }
        } catch {
          // Fall through cleanly to default/plain fallback.
        }
      }

      // Default BlockNote paste (inline plain text, standalone URLs, rich HTML, images),
      // guarded so an unexpected HTML/language error can never swallow the user's clipboard.
      try {
        return defaultPasteHandler();
      } catch {
        if (plainText) {
          const parsed = parseRichMarkdownToBlocks(plainText, pagesRef.current);
          if (parsed.blocks.length > 0) {
            insertParsedBlocksAtCursor(activeEditor as unknown as AlDafterEditor, parsed.blocks);
          } else {
            activeEditor.pasteText(plainText);
          }
        }
        return true;
      }
    },
    uploadFile: async (file: File) => uploadAsset(file, file.type.startsWith('image/')
      ? { maxDimension: 1920, mime: 'image/webp', quality: 0.86 }
      : { mime: file.type || 'application/octet-stream' }),
    resolveFileUrl: async (url: string) => url.startsWith('asset:') ? api.assets.resolve(url.slice('asset:'.length)) : url,
  }, [pageId]);

  const scheduleSave = useBlockNotePersistence({
    editor, pageId, blocks, locked, blockDirOverridesRef, suppressSyncFlushRef: pastingBulkRef,
    onDirtyChange, onSaveBlock, onInsert, onInsertBatch, onMoveBlock, onDeleteBlock, onRecordEdit, onError,
  });
  scheduleSaveRef.current = scheduleSave;

  // Delegate Topbar Undo/Redo buttons directly to BlockNote's native ProseMirror
  // history stack and keep Topbar disabled states in sync with ProseMirror depth.
  const lastHistoryStateRef = useRef<{ canUndo: boolean; canRedo: boolean } | null>(null);
  const emitHistoryState = useCallback((force = false): void => {
    let canUndo = false;
    let canRedo = false;
    try {
      const state = editor.prosemirrorState ?? editor.prosemirrorView?.state;
      const yUndoExt = editor.getExtension('yUndo' as never) as {
        undoCommand?: (s: unknown) => boolean;
        redoCommand?: (s: unknown) => boolean;
      } | undefined;
      const histExt = editor.getExtension('history' as never) as {
        undoCommand?: (s: unknown) => boolean;
        redoCommand?: (s: unknown) => boolean;
      } | undefined;
      const activeHist = yUndoExt ?? histExt;
      if (state && activeHist?.undoCommand && activeHist?.redoCommand) {
        canUndo = Boolean(activeHist.undoCommand(state));
        canRedo = Boolean(activeHist.redoCommand(state));
      }
    } catch { /* editor unmounting */ }
    const prev = lastHistoryStateRef.current;
    if (!force && prev && prev.canUndo === canUndo && prev.canRedo === canRedo) return;
    lastHistoryStateRef.current = { canUndo, canRedo };
    document.dispatchEvent(new CustomEvent('al-dafter:editor-history-state', { detail: { canUndo, canRedo } }));
  }, [editor]);

  useEffect(() => {
    emitHistoryState(true);
    const unsubscribe = editor.onChange(() => { emitHistoryState(); });
    const onUndo = (): void => {
      if (locked) return;
      editor.undo();
      scheduleSave();
      emitHistoryState(true);
    };
    const onRedo = (): void => {
      if (locked) return;
      editor.redo();
      scheduleSave();
      emitHistoryState(true);
    };
    document.addEventListener('al-dafter:editor-undo', onUndo);
    document.addEventListener('al-dafter:editor-redo', onRedo);
    return () => {
      unsubscribe();
      document.removeEventListener('al-dafter:editor-undo', onUndo);
      document.removeEventListener('al-dafter:editor-redo', onRedo);
      lastHistoryStateRef.current = null;
      document.dispatchEvent(new CustomEvent('al-dafter:editor-history-state', { detail: { canUndo: false, canRedo: false } }));
    };
  }, [editor, emitHistoryState, locked, pageId, scheduleSave]);

  // Receive multi-line Obsidian Markdown pasted while focus was on an empty page title.
  useEffect(() => {
    const onPasteBlocks = (event: Event): void => {
      const detail = (event as CustomEvent<{ pageId?: string; blocks?: ParsedPasteBlock[] }>).detail;
      if (!detail || detail.pageId !== pageId || !Array.isArray(detail.blocks) || detail.blocks.length === 0 || locked) return;
      insertParsedBlocksAtCursor(editor, detail.blocks);
    };
    const onPastePlain = (): void => { plainTextPasteNextRef.current = true; };
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'v') {
        plainTextPasteNextRef.current = true;
        window.setTimeout(() => { plainTextPasteNextRef.current = false; }, 250);
      }
    };
    document.addEventListener('al-dafter:paste-blocks', onPasteBlocks);
    document.addEventListener('al-dafter:paste-plain', onPastePlain);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('al-dafter:paste-blocks', onPasteBlocks);
      document.removeEventListener('al-dafter:paste-plain', onPastePlain);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [editor, insertParsedBlocksAtCursor, locked, pageId]);

  // Per-block Obsidian-grade BiDi (mixed Arabic + English) direction engine.
  // Injects scoped CSS rules keyed by `[data-id]` (identical to list markers)
  // rather than mutating ProseMirror-owned DOM attributes, so ProseMirror's
  // DOMObserver can never wipe direction rules or disrupt mobile/desktop IME.
  const composingRef = useRef(false);
  const lastBidiCssRef = useRef('');
  useEffect(() => {
    blockDirOverridesRef.current.clear();
    lastBidiCssRef.current = '';
  }, [pageId]);
  const syncBlockDirections = useCallback((): void => {
    const root = workspaceRef.current;
    if (!root || composingRef.current) return;
    const uiDir: ResolvedDirection = document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr';
    const storedDirs = new Map<string, TextDirection>();
    for (const item of blocksPropRef.current) {
      const dir = item.data?.textDirection;
      if (dir === 'ltr' || dir === 'rtl') storedDirs.set(item.id, dir);
    }
    const effectiveExplicit = new Map<string, TextDirection>(storedDirs);
    for (const [id, dir] of blockDirOverridesRef.current) {
      if (dir === 'auto') effectiveExplicit.delete(id);
      else effectiveExplicit.set(id, dir);
    }
    setBlockDirectionRegistry(effectiveExplicit);

    const scope = `.blocknote-workspace[data-page-id="${CSS.escape(pageId)}"]`;
    const rules: string[] = [];
    for (const outer of Array.from(root.querySelectorAll<HTMLElement>('.bn-block-outer[data-id]'))) {
      const id = outer.getAttribute('data-id') ?? '';
      if (!id) continue;
      // Headings in BlockNote 0.57 may wrap `.bn-block-content` inside `.bn-toggle-frame > .bn-toggle-slot`.
      const content = Array.from(outer.querySelectorAll<HTMLElement>('.bn-block-content[data-content-type]'))
        .find((el) => el.closest('.bn-block-outer[data-id]') === outer) ?? null;
      if (!content) continue;
      const type = content.getAttribute('data-content-type') ?? '';
      const sel = `${scope} .bn-block-outer[data-id="${CSS.escape(id)}"]`;

      if (ALWAYS_LTR_BLOCK_TYPES.has(type)) {
        rules.push(`${sel} > .bn-block{direction:ltr;}`);
        continue;
      }

      if (type === 'table') {
        const rows = Array.from(content.querySelectorAll<HTMLTableRowElement>('tr'));
        rows.forEach((row, rIdx) => {
          const cells = Array.from(row.children).filter((child): child is HTMLTableCellElement => child.tagName === 'TD' || child.tagName === 'TH');
          cells.forEach((cell, cIdx) => {
            const cellDir = detectTextDirection(cell.textContent ?? '') ?? uiDir;
            const cellSel = `${sel} table tr:nth-child(${rIdx + 1}) > :nth-child(${cIdx + 1})`;
            if (cellDir === 'rtl') {
              rules.push(`${cellSel}{direction:rtl;}${cellSel}:not([style*="text-align: center"]){text-align:right !important;}`);
            } else {
              rules.push(`${cellSel}{direction:ltr;}${cellSel}:not([style*="text-align: center"]):not([style*="text-align: right"]){text-align:left !important;}`);
            }
          });
        });
        continue;
      }

      const explicit = effectiveExplicit.get(id);
      const textHost = content.querySelector<HTMLElement>('.bn-inline-content, .callout-content, .toggle-header, blockquote') ?? content;
      const text = textHost.textContent ?? '';
      const resolved = resolveBlockDirection(text, explicit, uiDir);
      const arabic = hasArabicScript(text);

      rules.push(`${sel} > .bn-block{direction:${resolved};}`);
      if (resolved === 'rtl') {
        rules.push(`${sel} > .bn-block > .bn-block-content .toggle-block.is-collapsed .toggle-arrow svg{transform:scaleX(-1);}`);
      }
      if (explicit === 'rtl') {
        rules.push(`${sel} > .bn-block .bn-inline-content{direction:rtl;unicode-bidi:embed;text-align:right;}`);
      } else if (explicit === 'ltr') {
        rules.push(`${sel} > .bn-block .bn-inline-content{direction:ltr;unicode-bidi:embed;text-align:left;}`);
      }
      if (arabic) {
        const lh = type === 'heading' ? '1.42' : '1.72';
        rules.push(`${sel} > .bn-block > .bn-block-content .bn-inline-content,${sel} > .bn-block > .bn-toggle-frame > .bn-toggle-slot > .bn-block-content .bn-inline-content{line-height:${lh};}`);
      }
    }

    const cssText = rules.join('\n');
    const styleId = `al-bidi-styles-${pageId}`;
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (cssText === lastBidiCssRef.current && (!cssText || styleEl)) return;
    lastBidiCssRef.current = cssText;
    if (!cssText) {
      styleEl?.remove();
      return;
    }
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = cssText;
  }, [pageId]);

  useEffect(() => () => {
    document.getElementById(`al-bidi-styles-${pageId}`)?.remove();
  }, [pageId]);

  useEffect(() => {
    syncBlockDirections();
    const timer = window.setTimeout(syncBlockDirections, 80);
    return () => window.clearTimeout(timer);
  }, [blocks, pageId, syncBlockDirections]);

  useEffect(() => {
    let frame = 0;
    const scheduleSync = (): void => {
      syncBlockDirections();
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        syncBlockDirections();
      });
    };
    const unsubscribe = editor.onChange(scheduleSync);
    const root = workspaceRef.current;
    const onCompositionStart = (): void => { composingRef.current = true; };
    const onCompositionEnd = (): void => { composingRef.current = false; scheduleSync(); };
    root?.addEventListener('compositionstart', onCompositionStart, true);
    root?.addEventListener('compositionend', onCompositionEnd, true);
    const dirObserver = new MutationObserver(scheduleSync);
    dirObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['dir'] });
    const onSetBlockDir = (event: Event): void => {
      const detail = (event as CustomEvent<{ blockId?: string; dir?: TextDirection }>).detail;
      if (!detail?.blockId || !detail.dir || locked) return;
      blockDirOverridesRef.current.set(detail.blockId, detail.dir);
      syncBlockDirections();
      scheduleSave();
    };
    document.addEventListener('al-dafter:set-block-dir', onSetBlockDir);
    return () => {
      unsubscribe();
      if (frame) window.cancelAnimationFrame(frame);
      root?.removeEventListener('compositionstart', onCompositionStart, true);
      root?.removeEventListener('compositionend', onCompositionEnd, true);
      dirObserver.disconnect();
      document.removeEventListener('al-dafter:set-block-dir', onSetBlockDir);
    };
  }, [editor, locked, scheduleSave, syncBlockDirections]);

  // Promote /video blocks given a YouTube/Vimeo/Loom share URL to an embed
  // block so they play in a real iframe instead of rendering a dead <video>.
  useEffect(() => editor.onChange(() => {
    const promote = (items: Array<{ id: string; type: string; props: Record<string, unknown>; children?: unknown[] }>): void => {
      for (const item of items) {
        if (item.type === 'video') {
          const url = String(item.props.url ?? '').trim();
          if (url && (videoEmbedUrl(url) || loomEmbedUrl(url))) {
            const align = item.props.textAlignment === 'center' || item.props.textAlignment === 'right' ? item.props.textAlignment : 'left';
            editor.updateBlock(item.id, { type: 'embed', props: { url, caption: String(item.props.caption ?? ''), align } } as never);
            return;
          }
        }
        if (Array.isArray(item.children) && item.children.length) promote(item.children as never[]);
      }
    };
    promote(editor.document as never[]);
  }), [editor]);

  // Notion list markers: scoped rules for persisted + optimistic listFormat.
  const listOverridesRef = useRef(new Map<string, string>());
  const renderListMarkers = useCallback((items: BlockRecord[]) => {
    document.getElementById('al-list-format-styles')?.remove();
    const overrides = listOverridesRef.current;
    const storedFormats = new Map<string, string>();
    for (const item of items) {
      if (item.kind === 'numbered' || item.kind === 'bulleted') storedFormats.set(item.id, String(item.data.listFormat ?? ''));
    }
    const bulletGlyphs: Record<string, string> = { disc: '•', circle: '◦', square: '▪' };
    const rules: string[] = [];
    // Walk the live document: a split sibling or a freshly typed item still
    // carries a temporary BlockNote id, so markers follow DOM order. A split
    // item can land before OR after the block it came from, so a run of
    // consecutive same-type list blocks fills its missing style from the nearest
    // explicit one on either side.
    interface ListEntry { id: string; type: 'numberedListItem' | 'bulletListItem'; content: HTMLElement | null; chosen: string; known: boolean }
    const runs: ListEntry[][] = [];
    let current: ListEntry[] = [];
    let currentType = '';
    for (const outer of Array.from(document.querySelectorAll<HTMLElement>('.bn-block-outer[data-id]'))) {
      const content = outer.querySelector<HTMLElement>(':scope > .bn-block > .bn-block-content[data-content-type]');
      const type = content?.getAttribute('data-content-type') ?? '';
      if (type !== 'numberedListItem' && type !== 'bulletListItem') {
        if (current.length) runs.push(current);
        current = [];
        currentType = '';
        continue;
      }
      if (type !== currentType) {
        if (current.length) runs.push(current);
        current = [];
        currentType = type;
      }
      const id = outer.getAttribute('data-id') ?? '';
      if (!id) continue;
      const stored = storedFormats.get(id) ?? '';
      if (overrides.get(id) === stored) overrides.delete(id);
      current.push({ id, type: type as ListEntry['type'], content, chosen: overrides.get(id) ?? stored, known: storedFormats.has(id) });
    }
    if (current.length) runs.push(current);
    for (const run of runs) {
      // Only blocks with no stored record yet (a split sibling or a freshly
      // typed item) inherit; a persisted block without a format is an explicit
      // default and must keep rendering as one.
      const forward: string[] = [];
      let previous = '';
      for (const entry of run) {
        forward.push(entry.chosen || previous);
        if (entry.chosen) previous = entry.chosen;
      }
      const nextChosen = run.find((entry) => entry.chosen)?.chosen ?? '';
      run.forEach((entry, index) => {
        if (entry.known && !entry.chosen) return;
        const format = entry.chosen || forward[index] || nextChosen;
        if (!format) return;
        if (entry.type === 'bulletListItem') {
          const glyph = bulletGlyphs[format];
          if (glyph) rules.push(`.bn-block-outer[data-id="${CSS.escape(entry.id)}"] .bn-block-content[data-content-type="bulletListItem"]{--bn-bullet-marker:"${glyph}";}`);
          return;
        }
        if (format === 'numbers' || format === 'default') return;
        const numberedIndex = Number(entry.content?.getAttribute('data-index') ?? '0');
        if (!numberedIndex) return;
        const label = format === 'letters' ? toListLetters(numberedIndex) : toListRoman(numberedIndex);
        rules.push(`.bn-block-outer[data-id="${CSS.escape(entry.id)}"] .bn-block-content[data-content-type="numberedListItem"]:before{content:"${label}." !important;}`);
      });
    }
    if (rules.length === 0) return;
    const element = document.createElement('style');
    element.id = 'al-list-format-styles';
    element.textContent = rules.join(' ');
    document.head.appendChild(element);
  }, []);
  useEffect(() => {
    renderListMarkers(blocks);
    // The editor DOM mounts a tick after this effect: re-apply once it exists.
    const timer = window.setTimeout(() => renderListMarkers(blocks), 300);
    return () => { window.clearTimeout(timer); document.getElementById('al-list-format-styles')?.remove(); };
  }, [blocks, renderListMarkers]);
  useEffect(() => {
    let timer = 0;
    const unsubscribe = editor.onChange(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => renderListMarkers(blocksPropRef.current), 120);
    });
    return () => { unsubscribe(); window.clearTimeout(timer); };
  }, [editor, renderListMarkers]);
  const applyListFormatOptimistic = useCallback((id: string, format: string): void => {
    listOverridesRef.current.set(id, format);
    renderListMarkers(blocksPropRef.current);
    void (async () => {
      try {
        const fresh = await api.blocks.get(id);
        // Persist the chosen format verbatim (including Numbers/Default) so an
        // explicit choice is distinguishable from an inherited split sibling.
        await api.blocks.update(id, { data: { ...fresh.data, listFormat: format } });
      } catch (error) {
        onError(error instanceof Error ? error.message : String(error));
      }
    })();
  }, [onError, renderListMarkers]);


  // BlockNote owns the gutter buttons; its generic drag menu is left empty and
  // BlockHandleMenu renders the real (portaled, searchable) menu.
  const dragHandleMenu = useMemo(() => function EmptyDragHandleMenu() { return null; }, []);
  const sideMenu = useMemo(() => function WorkspaceSideMenu() { return <SideMenu dragHandleMenu={dragHandleMenu} />; }, [dragHandleMenu]);
  // Align the + and ⋮⋮ gutter controls dead-center on the hovered block's actual
  // first text line (replacing BlockNote's hardcoded heading offsets that assume
  // BlockNote's default padding-top instead of our Notion margin-top).
  const sideMenuFloatingOptions = useMemo(() => ({
    useFloatingOptions: {
      middleware: [{
        name: 'alDafterAlignFirstLine',
        fn(state: { x: number; y: number; rects: { reference: { y: number; height: number }; floating: { height: number } }; elements: { reference: unknown } }) {
          const hoveredId = editor.getExtension(SideMenuExtension)?.store.state?.block?.id ?? null;
          const refEl = (state.elements.reference instanceof HTMLElement ? state.elements.reference : null)
            ?? (hoveredId ? workspaceRef.current?.querySelector<HTMLElement>(`.bn-block-outer[data-id="${CSS.escape(hoveredId)}"]`) ?? null : null);
          const floatingH = state.rects.floating.height || 24;
          if (!refEl) return { x: state.x, y: state.y };
          const refRect = refEl.getBoundingClientRect();
          const content = refEl.matches('.bn-block-content[data-content-type]')
            ? refEl
            : refEl.querySelector<HTMLElement>('.bn-block-content[data-content-type]');
          const type = content?.getAttribute('data-content-type') ?? '';
          const contentRect = content?.getBoundingClientRect();
          let targetCenterY: number | null = null;
          if (type === 'heading' || type === 'paragraph' || type === 'bulletListItem' || type === 'numberedListItem' || type === 'checkListItem' || type === 'quote' || type === 'toggle') {
            const inline = content?.querySelector<HTMLElement>('.bn-inline-content, .toggle-header, blockquote') ?? content;
            if (inline) {
              const inlineRect = inline.getBoundingClientRect();
              const cs = getComputedStyle(inline);
              const fontSize = Number.parseFloat(cs.fontSize) || 16;
              const rawLh = Number.parseFloat(cs.lineHeight);
              const firstLineH = Number.isFinite(rawLh) ? rawLh : fontSize * 1.4;
              targetCenterY = inlineRect.top + firstLineH / 2;
            }
          } else if (type === 'callout') {
            const inline = content?.querySelector<HTMLElement>('.callout-content .bn-inline-content, .callout-icon') ?? content;
            if (inline) {
              const inlineRect = inline.getBoundingClientRect();
              const cs = getComputedStyle(inline);
              const rawLh = Number.parseFloat(cs.lineHeight);
              const firstLineH = Number.isFinite(rawLh) ? rawLh : 24;
              targetCenterY = inlineRect.top + firstLineH / 2;
            }
          } else if (type === 'textTable') {
            const bar = content?.querySelector<HTMLElement>('.ex-table-toolbar, .text-table-toolbar');
            if (bar) {
              const r = bar.getBoundingClientRect();
              targetCenterY = r.top + r.height / 2;
            }
          } else if (type === 'codeBlock') {
            const codeEl = content?.querySelector<HTMLElement>('pre code, pre');
            if (codeEl) {
              const r = codeEl.getBoundingClientRect();
              const cs = getComputedStyle(codeEl);
              const padTop = Number.parseFloat(cs.paddingTop) || 0;
              const fontSize = Number.parseFloat(cs.fontSize) || 14;
              const rawLh = Number.parseFloat(cs.lineHeight);
              const firstLineH = Number.isFinite(rawLh) ? rawLh : fontSize * 1.5;
              targetCenterY = r.top + padTop + firstLineH / 2;
            } else {
              const header = content?.querySelector<HTMLElement>('.code-block-header');
              if (header) {
                const r = header.getBoundingClientRect();
                targetCenterY = r.top + r.height / 2;
              }
            }
          } else if (type === 'table') {
            const firstRow = content?.querySelector<HTMLElement>('tr');
            if (firstRow) {
              const r = firstRow.getBoundingClientRect();
              targetCenterY = r.top + r.height / 2;
            }
          } else if (type === 'divider' && contentRect) {
            targetCenterY = contentRect.top + contentRect.height / 2;
          } else if (contentRect) {
            targetCenterY = contentRect.top + Math.min(contentRect.height / 2, 16);
          }
          if (targetCenterY === null) return { x: state.x, y: state.y };
          const dy = targetCenterY - refRect.top - floatingH / 2;
          return { x: state.x, y: state.y + Math.round(dy) };
        },
      }],
    },
  }), [editor]);

  // --- Notion "Paste as" menu for standalone URLs -------------------------
  const [pasteMenu, setPasteMenu] = useState<{ url: string; blockId: string; top: number; left: number } | null>(null);
  const [pasteIndex, setPasteIndex] = useState(0);
  const [pastePreview, setPastePreview] = useState<LinkPreview | null>(null);
  const isVideoLink = useCallback((url: string): boolean => Boolean(parseYouTubeId(url))
    || /vimeo\.com|loom\.com/i.test(url)
    || /\.(mp4|webm|ogg|mov)(\?|$)/i.test(url), []);
  const pasteOptions = useMemo(() => pasteMenu ? [
    { id: 'mention' as const, label: 'Mention', hint: 'Inline chip with hover preview' },
    { id: 'embed' as const, label: isVideoLink(pasteMenu.url) ? 'Embed video' : 'Embed', hint: 'Rich embedded player' },
    { id: 'bookmark' as const, label: 'Bookmark', hint: 'Visual link card' },
    { id: 'url' as const, label: 'URL', hint: 'Keep as a plain link' },
  ] : [], [isVideoLink, pasteMenu]);

  useEffect(() => {
    const onPaste = (event: ClipboardEvent): void => {
      const text = event.clipboardData?.getData('text/plain')?.trim() ?? '';
      if (!/^https?:\/\/\S+$/i.test(text)) return;
      const blockId = editor.getTextCursorPosition().block.id;
      // Let the native paste commit, then confirm the block is exactly the URL.
      window.setTimeout(() => {
        const block = editor.getBlock(blockId);
        const textOf = (items: Array<{ type?: string; text?: string; content?: unknown }>): string => items
          .map((item) => item.type === 'link' && Array.isArray(item.content)
            ? textOf(item.content as Array<{ type?: string; text?: string; content?: unknown }>)
            : item.text ?? '')
          .join('');
        const plain = block && Array.isArray(block.content)
          ? textOf(block.content as Array<{ type?: string; text?: string; content?: unknown }>).trim()
          : '';
        if (plain !== text) return;
        const element = document.querySelector<HTMLElement>(`[data-id="${CSS.escape(blockId)}"] .bn-block-content`);
        const rect = element?.getBoundingClientRect();
        setPasteMenu({
          url: text,
          blockId,
          top: (rect?.bottom ?? 120) + 6,
          left: Math.max(12, Math.min(window.innerWidth - 312, rect?.left ?? 120)),
        });
        setPasteIndex(0);
        setPastePreview(null);
        void api.linkPreview(text).then((preview) => setPastePreview(preview)).catch(() => undefined);
      }, 0);
    };
    document.addEventListener('paste', onPaste, true);
    return () => document.removeEventListener('paste', onPaste, true);
  }, [editor]);

  const convertLinkBlockDisplay = useCallback((
    targetBlockId: string,
    url: string,
    option: 'mention' | 'embed' | 'bookmark' | 'url',
    cachedPreview: LinkPreview | null = null,
  ): void => {
    if (!targetBlockId || !/^https?:\/\//i.test(url)) return;
    const target = editor.getBlock(targetBlockId);
    if (!target) return;

    const fallbackSite = (() => {
      try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
    })();

    const replaceBlock = (id: string, nextBlock: Record<string, unknown>): string => {
      try {
        editor.updateBlock(id, nextBlock as never);
        return id;
      } catch {
        const inserted = editor.insertBlocks([nextBlock] as never, id, 'after');
        editor.removeBlocks([id]);
        return (inserted?.[0] as { id?: string } | undefined)?.id ?? id;
      }
    };

    // Instant 0ms synchronous conversion — never block UI waiting on a remote linkPreview fetch.
    if (option === 'url') {
      replaceBlock(targetBlockId, {
        type: 'paragraph',
        content: [{ type: 'link', href: url, content: [{ type: 'text', text: url, styles: {} }] }],
      });
      return;
    }
    if (option === 'embed') {
      replaceBlock(targetBlockId, { type: 'embed', props: { url } });
      return;
    }

    const initialSite = cachedPreview?.site || fallbackSite;
    let activeId = targetBlockId;
    if (option === 'mention') {
      activeId = replaceBlock(targetBlockId, {
        type: 'paragraph',
        content: [{
          type: 'webMention',
          props: {
            url,
            title: cachedPreview?.title || url,
            site: initialSite,
            author: cachedPreview?.author ?? '',
            icon: cachedPreview?.icon ?? '',
            image: cachedPreview?.image ?? '',
            provider: cachedPreview?.provider ?? 'web',
          },
        }],
      });
    } else {
      activeId = replaceBlock(targetBlockId, {
        type: 'bookmark',
        props: {
          url,
          title: cachedPreview?.title ?? '',
          description: cachedPreview?.description ?? '',
          image: cachedPreview?.image ?? '',
        },
      });
    }

    // If preview metadata was not yet cached, enrich asynchronously in the background without blocking.
    if (!cachedPreview) {
      void api.linkPreview(url).then((preview) => {
        if (!preview) return;
        let live: ReturnType<typeof editor.getBlock> | undefined;
        try { live = editor.getBlock(activeId); } catch { return; }
        if (!live) return;
        const site = preview.site || fallbackSite;
        if (option === 'mention') {
          const content = Array.isArray(live.content) ? live.content as Array<Record<string, unknown>> : [];
          const hasMatchingMention = content.some((item) => item.type === 'webMention' && ((item.props as Record<string, unknown> | undefined)?.url === url));
          if (!hasMatchingMention) return;
          try {
            editor.updateBlock(activeId, {
              type: 'paragraph',
              content: [{
                type: 'webMention',
                props: {
                  url,
                  title: preview.title || url,
                  site,
                  author: preview.author ?? '',
                  icon: preview.icon ?? '',
                  image: preview.image ?? '',
                  provider: preview.provider ?? 'web',
                },
              }],
            } as never);
          } catch { /* block changed while fetching */ }
        } else if (option === 'bookmark' && live.type === 'bookmark' && String((live.props as Record<string, unknown>).url ?? '') === url) {
          try {
            editor.updateBlock(activeId, {
              props: {
                title: preview.title ?? '',
                description: preview.description ?? '',
                image: preview.image ?? '',
              },
            } as never);
          } catch { /* block changed while fetching */ }
        }
      }).catch(() => undefined);
    }
  }, [editor]);

  const applyPasteAs = useCallback((option: 'mention' | 'embed' | 'bookmark' | 'url'): void => {
    if (!pasteMenu) return;
    const menu = pasteMenu;
    setPasteMenu(null);
    convertLinkBlockDisplay(menu.blockId, menu.url, option, pastePreview);
  }, [convertLinkBlockDisplay, pasteMenu, pastePreview]);

  // Listen for post-paste "Display as" conversions (from grip menu, context menu,
  // bookmark/embed hover controls) and live inlinePage removals on database drop.
  useEffect(() => {
    const onConvertLink = (event: Event): void => {
      const detail = (event as CustomEvent<{ blockId?: string; url?: string; mode?: 'mention' | 'embed' | 'bookmark' | 'url' }>).detail;
      if (!detail?.blockId || !detail.url || !detail.mode || locked) return;
      convertLinkBlockDisplay(detail.blockId, detail.url, detail.mode);
    };
    const onRemoveBlock = (event: Event): void => {
      const detail = (event as CustomEvent<{ blockId?: string; pageId?: string; sourcePageId?: string; handled?: boolean }>).detail;
      if (!detail || locked) return;
      if (detail.sourcePageId && detail.sourcePageId !== pageId) return;
      try {
        const matchIds = new Set<string>();
        if (detail.blockId && editor.getBlock(detail.blockId)) matchIds.add(detail.blockId);
        if (detail.pageId) {
          const walk = (list: typeof editor.document): void => {
            for (const item of list) {
              if (item.type === 'inlinePage' && String((item.props as Record<string, unknown> | undefined)?.pageId ?? '') === detail.pageId) {
                matchIds.add(item.id);
              }
              if (Array.isArray(item.children) && item.children.length > 0) walk(item.children as typeof editor.document);
            }
          };
          walk(editor.document);
        }
        const ids = Array.from(matchIds);
        if (ids.length === 0) return;
        // If this drop originated from BlockNote's ⋮⋮ side-menu grip handle, cleanly
        // end the side-menu drag state before mutating the document so ProseMirror
        // never keeps a stale drag preview or frozen side-menu state.
        try {
          (editor.getExtension(SideMenuExtension) as { blockDragEnd?: () => void } | undefined)?.blockDragEnd?.();
        } catch { /* ignore */ }
        // Never remove every root block from BlockNote (can leave ProseMirror wedged);
        // swap with a fresh empty paragraph when removing the sole remaining root block.
        const rootIds = new Set(editor.document.map((b) => b.id));
        const removesAllRoots = editor.document.length > 0 && editor.document.every((b) => matchIds.has(b.id));
        if (removesAllRoots && rootIds.size === ids.length) {
          editor.replaceBlocks(ids, [{ type: 'paragraph', content: '' }] as never);
        } else {
          editor.removeBlocks(ids);
        }
        detail.handled = true;
        document.dispatchEvent(new CustomEvent('al-dafter:flush-blocks'));
      } catch { /* block not on this page */ }
    };
    document.addEventListener('al-dafter:convert-link-display', onConvertLink);
    document.addEventListener('al-dafter:remove-editor-block', onRemoveBlock);
    return () => {
      document.removeEventListener('al-dafter:convert-link-display', onConvertLink);
      document.removeEventListener('al-dafter:remove-editor-block', onRemoveBlock);
    };
  }, [convertLinkBlockDisplay, editor, locked, pageId]);

  // Notion-style marquee / rubber-band multi-block selection state, highlight, and keyboard actions.
  const [marqueeSelectedIds, setMarqueeSelectedIds] = useState<string[]>([]);
  useEffect(() => { setMarqueeSelectedIds([]); }, [pageId]);

  useEffect(() => {
    const onMarquee = (event: Event): void => {
      const detail = (event as CustomEvent<{ pageId?: string; blockIds?: string[] }>).detail;
      if (!detail || detail.pageId !== pageId) return;
      setMarqueeSelectedIds(Array.isArray(detail.blockIds) ? detail.blockIds : []);
    };
    document.addEventListener('al-dafter:marquee-select', onMarquee);
    return () => document.removeEventListener('al-dafter:marquee-select', onMarquee);
  }, [pageId]);

  useEffect(() => {
    if (marqueeSelectedIds.length === 0) return;
    const ids = marqueeSelectedIds.map((id) => CSS.escape(id));
    const selector = ids.map((id) => `.bn-block-outer[data-id="${id}"] > .bn-block`).join(', ');
    const overlaySelector = ids
      .map((id) => `.bn-block-outer[data-id="${id}"]:has(.text-table-block, .whiteboard-block, .doc-file-card, .doc-viewer, .embed-block, .bookmark-card, .callout-block, .image-block-frame) > .bn-block`)
      .join(', ');
    const overlayAfter = ids
      .map((id) => `.bn-block-outer[data-id="${id}"]:has(.text-table-block, .whiteboard-block, .doc-file-card, .doc-viewer, .embed-block, .bookmark-card, .callout-block, .image-block-frame) > .bn-block::after`)
      .join(', ');
    const style = document.createElement('style');
    style.setAttribute('data-marquee-highlight', 'true');
    style.textContent = [
      `${selector} { background: color-mix(in srgb, var(--blue) 14%, transparent); border-radius: 6px; }`,
      `:root[data-theme='light'] ${selector} { background: rgb(35 131 226 / 9%); }`,
      `${overlaySelector} { position: relative; }`,
      `${overlayAfter} { content: ''; position: absolute; inset: 0; z-index: 20; border-radius: 6px; background: color-mix(in srgb, var(--blue) 14%, transparent); box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--blue) 45%, transparent); pointer-events: none; }`,
      `:root[data-theme='light'] ${overlayAfter} { background: rgb(35 131 226 / 10%); box-shadow: inset 0 0 0 1.5px rgb(35 131 226 / 38%); }`,
    ].join('\n');
    document.head.appendChild(style);

    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setMarqueeSelectedIds([]);
        return;
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && !locked) {
        event.preventDefault();
        event.stopPropagation();
        const valid = marqueeSelectedIds.filter((id) => { try { return Boolean(editor.getBlock(id)); } catch { return false; } });
        if (valid.length > 0) editor.removeBlocks(valid);
        setMarqueeSelectedIds([]);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') {
        const lines: string[] = [];
        for (const id of marqueeSelectedIds) {
          try {
            const b = editor.getBlock(id);
            if (b) lines.push(inlinePlainText(b.content));
          } catch { /* ignore */ }
        }
        const joined = lines.filter(Boolean).join('\n');
        if (joined) {
          event.preventDefault();
          void navigator.clipboard.writeText(joined).catch(() => undefined);
        }
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd' && !locked) {
        event.preventDefault();
        event.stopPropagation();
        const copies = marqueeSelectedIds
          .map((id) => { try { return editor.getBlock(id); } catch { return null; } })
          .filter((b): b is NonNullable<typeof b> => Boolean(b))
          .map((b) => ({ type: b.type, props: { ...b.props }, content: b.content, children: b.children }));
        const lastId = marqueeSelectedIds[marqueeSelectedIds.length - 1];
        if (copies.length > 0 && lastId) {
          editor.insertBlocks(copies as never, lastId, 'after');
        }
        setMarqueeSelectedIds([]);
      }
    };
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-test="dragHandle"], .bn-side-menu, .ws-block-menu, .ws-block-flyout, .ws-move-popover')) return;
      setMarqueeSelectedIds([]);
    };
    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      style.remove();
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [editor, locked, marqueeSelectedIds]);

  const pasteIndexRef = useRef(pasteIndex);
  pasteIndexRef.current = pasteIndex;
  const applyPasteAsRef = useRef(applyPasteAs);
  applyPasteAsRef.current = applyPasteAs;
  const pasteMenuOpen = Boolean(pasteMenu);

  useLayoutEffect(() => {
    if (!pasteMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') { event.preventDefault(); setPasteMenu(null); return; }
      if (event.key === 'ArrowDown') { event.preventDefault(); setPasteIndex((index) => (index + 1) % 4); return; }
      if (event.key === 'ArrowUp') { event.preventDefault(); setPasteIndex((index) => (index + 3) % 4); return; }
      if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        applyPasteAsRef.current((['mention', 'embed', 'bookmark', 'url'] as const)[pasteIndexRef.current] ?? 'url');
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    const onPointerDown = (event: PointerEvent): void => {
      if (!(event.target as HTMLElement | null)?.closest('.paste-as-menu')) setPasteMenu(null);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [pasteMenuOpen]);

  // Page-level editor shortcuts (help lists Ctrl+D duplicate, Ctrl+Alt+T
  // expand/collapse all toggles and Ctrl+Enter check to-do) restored on top of
  // BlockNote, plus the Ctrl+K link flow requested by the app shell.
  const [linkRequest, setLinkRequest] = useState<{ range: Range; text: string } | null>(null);
  const [pagePicker, setPagePicker] = useState<null | { mode: 'link' | 'mention' }>(null);
  const [pagePickerQuery, setPagePickerQuery] = useState('');
  const [inlineIconPicker, setInlineIconPicker] = useState<{ tab: 'emoji' | 'icons'; anchor: { getBoundingClientRect: () => DOMRect } | null } | null>(null);
  const openInlineIconPicker = useCallback((tab: 'emoji' | 'icons'): void => {
    let rect: DOMRect | null = null;
    try {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const candidate = sel.getRangeAt(0).getBoundingClientRect();
        if (candidate.width > 0 || candidate.height > 0 || candidate.top > 0 || candidate.left > 0) rect = candidate;
      }
    } catch { /* fall back to workspace rect */ }
    if (!rect && workspaceRef.current) {
      const box = workspaceRef.current.getBoundingClientRect();
      rect = new DOMRect(box.left + 24, Math.max(90, Math.min(box.top + 48, window.innerHeight * 0.4)), 1, 20);
    }
    const anchor = rect ? { getBoundingClientRect: () => rect! } : null;
    setInlineIconPicker({ tab, anchor });
  }, []);
  const pagePickerInputRef = useRef<HTMLInputElement>(null);
  const [linkUrl, setLinkUrl] = useState('');
  const linkInputRef = useRef<HTMLInputElement>(null);
  // Pass D: a page dragged out of the sidebar can be dropped between blocks.
  const [pageDropLine, setPageDropLine] = useState<number | null>(null);
  const pageDropAfterRef = useRef<string | null>(null);
  const pageDropSlot = (event: React.DragEvent<HTMLDivElement>): { afterId: string | null; top: number } => {
    const container = event.currentTarget;
    const containerRect = container.getBoundingClientRect();
    const blockElements = Array.from(container.querySelectorAll<HTMLElement>('.bn-block-outer[data-id]'));
    if (blockElements.length === 0) return { afterId: null, top: 0 };
    let afterId: string | null = null;
    let top = blockElements[0]!.getBoundingClientRect().top - containerRect.top;
    for (const element of blockElements) {
      const rect = element.getBoundingClientRect();
      if (event.clientY <= rect.top + rect.height / 2) break;
      afterId = element.getAttribute('data-id');
      top = rect.bottom - containerRect.top;
    }
    return { afterId, top };
  };
  const requestLink = useCallback((): void => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
    setLinkRequest({ range: selection.getRangeAt(0).cloneRange(), text: selection.toString() });
    setLinkUrl('');
  }, []);

  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target?.closest('.blocknote-workspace')) return;
      // Never intercept keys typed inside custom block form fields (EX Table cells,
      // formula bar, embed/code inputs, etc.); otherwise Backspace on block #0
      // steals focus to `.editor-title`.
      if (target.closest('input, textarea, select')) return;
      const mod = event.ctrlKey || event.metaKey;
      // Capture phase: ProseMirror collapses the selection on Ctrl+K, so the
      // link request must be recorded before its keymap runs.
      if (mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
        const selection = window.getSelection();
        if (selection && !selection.isCollapsed) {
          event.preventDefault();
          event.stopPropagation();
          requestLink();
          return;
        }
      }
      if (event.defaultPrevented) return;
      if (mod && event.altKey && event.key.toLowerCase() === 't') {
        event.preventDefault();
        const toggles: Array<{ id: string; props: { collapsed?: boolean } }> = [];
        const walk = (items: Array<{ type: string; id: string; props: { collapsed?: boolean }; children?: unknown[] }>): void => {
          for (const item of items) {
            if (item.type === 'toggle') toggles.push(item);
            if (Array.isArray(item.children)) walk(item.children as never[]);
          }
        };
        walk(editor.document as never[]);
        if (toggles.length === 0) return;
        const collapse = toggles.some((item) => !item.props.collapsed);
        for (const item of toggles) editor.updateBlock(item.id, { props: { collapsed: collapse } } as never);
        return;
      }
      if (mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        const block = editor.getTextCursorPosition().block;
        const partial = { type: block.type, props: { ...block.props }, content: block.content, children: block.children };
        editor.insertBlocks([partial] as never[], block.id, 'after');
        return;
      }
      if (mod && !event.altKey && event.key === 'Enter') {
        const block = editor.getTextCursorPosition().block;
        if (block.type !== 'checkListItem') return;
        event.preventDefault();
        editor.updateBlock(block, { props: { checked: !block.props.checked } } as never);
        return;
      }
      // Backspace at the very start of the first empty text block returns the caret
      // to the page title, exactly like Notion. Never trigger for custom `content: 'none'`
      // blocks (EX Table, Whiteboard, media, etc.) whose `block.content` is undefined.
      if (event.key === 'Backspace' && !mod && !event.altKey) {
        const block = editor.getTextCursorPosition().block;
        if (editor.document[0]?.id !== block.id) return;
        if (!Array.isArray(block.content)) return;
        const text = Array.isArray(block.content)
          ? block.content.map((item: { text?: string }) => item.text ?? '').join('')
          : String(block.content ?? '');
        if (text) return;
        const selection = window.getSelection();
        if (!selection || !selection.isCollapsed || selection.anchorOffset !== 0) return;
        event.preventDefault();
        document.querySelector<HTMLInputElement | HTMLElement>('.editor-title')?.focus();
      }
    };
    document.addEventListener('keydown', handler, true);
    return () => document.removeEventListener('keydown', handler, true);
  }, [editor, requestLink]);

  useEffect(() => {
    document.addEventListener('al-dafter:request-link', requestLink);
    return () => document.removeEventListener('al-dafter:request-link', requestLink);
  }, [requestLink]);

  const applyLink = (): void => {
    const url = linkUrl.trim();
    if (!linkRequest || !/^https?:\/\//i.test(url)) return;
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(linkRequest.range);
    editor.focus();
    editor.createLink(url);
    setLinkRequest(null);
  };

  useEffect(() => {
    if (!focusBlockId) return;
    if (!editor.getBlock(focusBlockId)) return;
    editor.setTextCursorPosition(focusBlockId, 'end');
    editor.focus();
    document.querySelector<HTMLElement>(`[data-id="${CSS.escape(focusBlockId)}"]`)?.scrollIntoView({ block: 'center' });
    onFocused();
  }, [focusBlockId, editor, onFocused]);

  const ui = useMemo(() => ({
    pageId, pages, locked, inlineComments, onOpenPage, onCreatePage, onComment, onError, onNotice, onCreateDatabase, isPageLocked, onRequireUnlockPage,
  }), [pageId, pages, locked, inlineComments, onOpenPage, onCreatePage, onComment, onError, onNotice, onCreateDatabase, isPageLocked, onRequireUnlockPage]);

  // Dragging an inline subpage via its ⋮⋮ block grip handle must also publish the
  // page-drag payload so dropping onto an embedded Database (Table/Board/List/Gallery)
  // or Sidebar attaches the page cleanly without breaking normal editor block reordering.
  useEffect(() => {
    const onDragStartCapture = (event: DragEvent): void => {
      const target = event.target instanceof Element ? event.target : null;
      const grip = target?.closest('[data-test="dragHandle"], .bn-side-menu');
      if (!grip) return;
      const sideBlock = editor.getExtension(SideMenuExtension)?.store.state?.block ?? null;
      const fallbackId = grip.closest('.bn-block-outer[data-id], .bn-block[data-id]')?.getAttribute('data-id') ?? null;
      const draggedBlock = sideBlock ?? (fallbackId ? editor.getBlock(fallbackId) : null);
      if (!draggedBlock || draggedBlock.type !== 'inlinePage') return;
      const subpageId = String((draggedBlock.props as { pageId?: unknown } | undefined)?.pageId ?? '');
      if (!subpageId) return;
      startPageDrag(event, {
        pageId: subpageId,
        source: 'editor',
        sourcePageId: pageId,
        sourceBlockId: draggedBlock.id,
      }, { skipPlainText: true });
    };
    const onDragEndCapture = (): void => {
      if (getActivePageDrag()?.source === 'editor') endPageDrag();
    };
    document.addEventListener('dragstart', onDragStartCapture, true);
    window.addEventListener('dragend', onDragEndCapture, true);
    return () => {
      document.removeEventListener('dragstart', onDragStartCapture, true);
      window.removeEventListener('dragend', onDragEndCapture, true);
    };
  }, [editor, pageId]);

  // Mobile IME: BlockNote's formatting toolbar may only appear for real,
  // non-empty text selections - never for a collapsed cursor - and the active
  // caret must stay above the soft keyboard.
  useEffect(() => {
    const update = (): void => {
      const workspace = workspaceRef.current;
      const selection = window.getSelection();
      const anchor = selection?.anchorNode;
      const inside = Boolean(workspace && anchor && workspace.contains(anchor));
      const hasRange = Boolean(selection && !selection.isCollapsed && selection.toString().trim());
      workspace?.classList.toggle('has-text-selection', inside && hasRange);
    };
    document.addEventListener('selectionchange', update);
    update();
    return () => document.removeEventListener('selectionchange', update);
  }, []);

  // No active-block marker bar: the owner removed it (2026-12-14) on desktop
  // and mobile alike. Do not re-add a caret-block accent line.

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const onResize = (): void => {
      const active = document.activeElement as HTMLElement | null;
      if (!active) return;
      if (!active.closest('.blocknote-workspace') && !active.classList.contains('editor-title')) return;
      window.setTimeout(() => active.scrollIntoView({ block: 'nearest' }), 80);
    };
    viewport.addEventListener('resize', onResize);
    return () => viewport.removeEventListener('resize', onResize);
  }, []);

  const pageItems = useCallback((query: string): PageRecord[] => pages
    .filter((page) => !page.hiddenInTree && !page.trashedAt && !isPageLocked?.(page.id) && (page.title || 'Untitled').toLowerCase().includes(query.toLowerCase()))
    .slice(0, 8), [isPageLocked, pages]);

  const mentionItems = useCallback(async (query: string): Promise<DefaultReactSuggestionItem[]> => [
    {
      title: 'Add new sub-page',
      subtext: 'Create and link a page',
      group: 'Pages',
      onItemClick: () => { void onCreatePage().then((page) => {
        if (!page) return;
        editor.insertInlineContent([{ type: 'mention', props: { pageId: page.id, title: page.title || 'Untitled', icon: page.icon } }]);
      }); },
    },
    ...pageItems(query).map((page) => ({
      title: page.title || 'Untitled',
      subtext: page.parentId ? 'Linked page' : undefined,
      group: 'Pages',
      onItemClick: () => editor.insertInlineContent([{ type: 'mention', props: { pageId: page.id, title: page.title || 'Untitled', icon: page.icon } }]),
    })),
  ], [editor, onCreatePage, pageItems]);

  const pageLinkItems = useCallback(async (query: string): Promise<DefaultReactSuggestionItem[]> => pageItems(query).map((page) => ({
    title: page.title || 'Untitled',
    group: 'Link to page',
    onItemClick: () => editor.insertInlineContent([{ type: 'pageLink', props: { pageId: page.id, title: page.title || 'Untitled', icon: page.icon } }]),
  })), [editor, pageItems]);

  const slashItems = useCallback((query: string): EditorSlashItem[] => {
    const close = (): void => { (editor.getExtension('suggestionMenu') as { closeMenu?: () => void } | undefined)?.closeMenu?.(); };
    const current = (): ReturnType<typeof editor.getTextCursorPosition>['block'] => editor.getTextCursorPosition().block;
    const insert = (block: Record<string, unknown>): void => { insertOrUpdateBlockForSlashMenu(editor, block as never); close(); };
    const replace = (block: Record<string, unknown>): void => {
      try { editor.updateBlock(current(), block as never); } catch { insert(block); }
      close();
    };
    const glyph = (text: string): React.ReactElement => <span className="slash-glyph" aria-hidden="true">{text}</span>;
    const item = (title: string, group: string, icon: React.ReactElement, onItemClick: () => void, extra: Partial<EditorSlashItem> = {}): EditorSlashItem => ({ title, group, icon, onItemClick, ...extra });
    const createPageBlock = (): void => {
      editor.updateBlock(current(), { content: [] } as never);
      void onCreatePage().then((page) => { if (page) insert({ type: 'inlinePage', props: { pageId: page.id } }); });
    };
    const emptyTable = (rows = 3, columns = 3): Record<string, unknown> => ({
      type: 'table',
      content: {
        type: 'tableContent',
        rows: Array.from({ length: rows }, () => ({
          cells: Array.from({ length: columns }, () => ({ type: 'tableCell', content: [], props: { textColor: 'default', backgroundColor: 'default', textAlignment: 'left' } })),
        })),
      },
    });
    const columnBlock = (count: number): Record<string, unknown> => ({
      type: 'columnList', props: { columns: String(count) }, children: Array.from({ length: count }, () => ({ type: 'paragraph' })),
    });
    const today = new Date().toISOString().slice(0, 10);

    const basic: EditorSlashItem[] = [
      item('Text', 'Basic blocks', glyph('T'), () => replace({ type: 'paragraph' }), { aliases: ['paragraph', 'plain'], caption: 'Start writing with plain text.' }),
      ...[1, 2, 3, 4].flatMap((level) => [
        item(`Heading ${level}`, 'Basic blocks', glyph(`H${level}`), () => replace({ type: 'heading', props: { level } }), { aliases: [`heading ${level}`, `h${level}`, 'title'], shortcut: '#'.repeat(level), caption: `Big section heading, level ${level}.` }),
      ]),
      item('Bulleted list', 'Basic blocks', glyph('•'), () => replace({ type: 'bulletListItem' }), { aliases: ['bullet', 'unordered list'], shortcut: '-', caption: 'Create a simple bulleted list.' }),
      item('Numbered list', 'Basic blocks', glyph('1.'), () => replace({ type: 'numberedListItem' }), { aliases: ['ordered list', 'number'], shortcut: '1.', caption: 'Create a list with numbering.' }),
      item('To-do list', 'Basic blocks', glyph('☑'), () => replace({ type: 'checkListItem' }), { aliases: ['todo', 'checkbox', 'task'], shortcut: '[]', caption: 'Track tasks with a to-do list.' }),
      item('Toggle list', 'Basic blocks', <ChevronRight size={16} />, () => replace({ type: 'toggle' }), { aliases: ['toggle', 'collapse', 'details'], shortcut: '>', caption: 'Hide and show content inside a toggle.' }),
      item('Page', 'Basic blocks', <FilePlus size={16} />, createPageBlock, { aliases: ['subpage', 'child page'], caption: 'Create a new page inside this page.' }),
      item('Callout', 'Basic blocks', <MessageSquare size={16} />, () => insert({ type: 'callout', props: { icon: '💡', color: 'yellow' } }), { aliases: ['info', 'note', 'tip'], caption: 'Make writing stand out with an icon and color.' }),
      item('Quote', 'Basic blocks', glyph('❝'), () => replace({ type: 'quote' }), { aliases: ['blockquote'], shortcut: '"', caption: 'Capture a quote.' }),
      item('Table', 'Basic blocks', <Table2 size={16} />, () => insert(emptyTable()), { aliases: ['grid', 'sheet'], caption: 'Add a simple table with rows and columns.' }),
      item('EX Table', 'Basic blocks', <Table2 size={16} />, () => insert({ type: 'textTable' }), { aliases: ['ex table', 'text table', 'excel', 'sheet', 'table', 'spreadsheet', 'plain table'], caption: 'Multi-sheet Excel-style table with formulas, AutoSum, and typed columns — creates no pages.' }),
      item('Divider', 'Basic blocks', glyph('—'), () => insert({ type: 'divider' }), { aliases: ['line', 'separator', 'hr'], shortcut: '---', caption: 'Visually divide blocks.' }),
      item('Link to page', 'Basic blocks', <Link size={16} />, () => setPagePicker({ mode: 'link' }), { aliases: ['link', 'mention', 'reference'], caption: 'Link to an existing page in this workspace.' }),
    ];

    const media: EditorSlashItem[] = [
      item('Image', 'Media', glyph('▨'), () => insert({ type: 'image', props: { url: '' } }), { aliases: ['picture', 'photo'], caption: 'Upload or embed an image.' }),
      item('Video', 'Media', glyph('▶'), () => insert({ type: 'video', props: { url: '' } }), { aliases: ['movie', 'clip'], caption: 'Upload or embed a video.' }),
      item('Audio', 'Media', glyph('♫'), () => insert({ type: 'audio', props: { url: '' } }), { aliases: ['sound', 'music'], caption: 'Upload or embed audio.' }),
      item('Code', 'Media', glyph('</>'), () => replace({ type: 'codeBlock' }), { aliases: ['snippet', 'code block'], shortcut: '```', caption: 'Capture a code snippet with syntax colors.' }),
      item('File', 'Media', glyph('📎'), () => insert({ type: 'file', props: { url: '' } }), { aliases: ['attachment', 'upload', 'pdf', 'document', 'word', 'docx', 'excel', 'xlsx', 'powerpoint', 'pptx', 'psd', 'photoshop', 'ai', 'illustrator', 'adobe'], caption: 'Attach & preview PDF, Office, Adobe, or any local file.' }),
      item('PDF', 'Media', glyph('📕'), () => insert({ type: 'file', props: { url: '' } }), { aliases: ['pdf', 'book', 'document', 'reader'], caption: 'Embed and read a local PDF with search and text selection.' }),
      item('Web bookmark', 'Media', <Bookmark size={16} />, () => insert({ type: 'bookmark' }), { aliases: ['bookmark', 'link preview'], caption: 'Save a link as a visual bookmark.' }),
    ];

    const createDb = (viewType: DatabaseViewType): void => {
      close();
      try {
        const cur = current();
        const isEmptyParagraph = cur.type === 'paragraph'
          && (!Array.isArray(cur.content) || cur.content.length === 0 || cur.content.every((c) => typeof c === 'object' && c && 'text' in c && !String((c as { text?: unknown }).text ?? '').trim()));
        if (isEmptyParagraph && editor.document.length > 1) {
          editor.removeBlocks([cur.id]);
        }
      } catch { /* ignore */ }
      document.dispatchEvent(new Event('al-dafter:flush-blocks'));
      void onCreateDatabase(viewType);
    };

    const database: EditorSlashItem[] = [
      item('Table view', 'Database', glyph('▦'), () => createDb('table'), { aliases: ['database', 'table'], caption: 'Open a database as a table.' }),
      item('EX Table', 'Database', glyph('▦'), () => insert({ type: 'textTable' }), { aliases: ['ex table', 'table', 'text table', 'excel', 'spreadsheet'], caption: 'Multi-sheet Excel-style table with formulas — creates no pages.' }),
      item('Board view', 'Database', <Columns3 size={16} />, () => createDb('board'), { aliases: ['kanban', 'board'], caption: 'Group rows into kanban columns.' }),
      item('Gallery view', 'Database', glyph('▤'), () => createDb('gallery'), { aliases: ['cards', 'gallery'], caption: 'Show rows as a card gallery.' }),
      item('List view', 'Database', glyph('≡'), () => createDb('list'), { aliases: ['list'], caption: 'Show rows as a simple list.' }),
      item('Feed view', 'Database', glyph('☰'), () => createDb('feed'), { aliases: ['feed', 'updates'], caption: 'Show rows as a feed of updates.' }),
      item('Calendar view', 'Database', glyph('▥'), () => createDb('calendar'), { aliases: ['calendar', 'dates'], caption: 'Place rows on a calendar by date.' }),
      item('Timeline view', 'Database', glyph('↔'), () => createDb('timeline'), { aliases: ['timeline', 'gantt'], caption: 'Arrange rows along a timeline.' }),
      item('Database - Inline', 'Database', glyph('▦'), () => createDb('table'), { aliases: ['inline database'], caption: 'Add a database inside this page.' }),
      item('Database - Full page', 'Database', glyph('▩'), () => createDb('table'), { aliases: ['full page database'], caption: 'Add a database view to this page.' }),
    ];

    const advanced: EditorSlashItem[] = [
      item('Table of contents', 'Advanced blocks', <ListTree size={16} />, () => insert({ type: 'toc' }), { aliases: ['toc', 'outline'], caption: 'List every heading on this page.' }),
      item('Block equation', 'Advanced blocks', <Sigma size={16} />, () => insert({ type: 'equation' }), { aliases: ['equation', 'math', 'latex'], caption: 'Display a standalone KaTeX formula.' }),
      item('Whiteboard', 'Advanced blocks', <PenTool size={16} />, () => insert({ type: 'whiteboard', props: { data: '{"elements":[]}' } }), { aliases: ['canvas', 'draw', 'sketch'], caption: 'Draw on a transparent, resizable canvas.' }),
      item('Breadcrumb', 'Advanced blocks', <Milestone size={16} />, () => insert({ type: 'breadcrumb' }), { aliases: ['path', 'parents'], caption: 'Show this page’s place in the hierarchy.' }),
      item('Synced block', 'Advanced blocks', <RefreshCw size={16} />, () => {
        insert({ type: 'syncedBlock', props: { syncOriginal: true, syncSourceId: '' } });
      }, { aliases: ['synced', 'mirror', 'reuse'], caption: 'Reuse the same content in many places.' }),
      ...[1, 2, 3, 4].map((level) => item(`Toggle heading ${level}`, 'Advanced blocks', glyph(`H${level}›`), () => replace({ type: 'toggle', props: { headingLevel: level } }), { aliases: [`toggle heading ${level}`, `collapsible heading ${level}`], shortcut: `${'#'.repeat(level)} >`, caption: `A collapsible heading, level ${level}.` })),
      ...[2, 3, 4, 5].map((count) => item(`${count} columns`, 'Advanced blocks', <Columns3 size={16} />, () => insert(columnBlock(count)), { aliases: [`${count} column`, 'columns', 'layout'], ...(count === 2 ? { shortcut: 'Alt+Shift+L' } : {}), caption: `Arrange content in ${count} side-by-side columns.` })),
      item('Code - Mermaid', 'Advanced blocks', <Workflow size={16} />, () => insert({ type: 'mermaid' }), { aliases: ['mermaid', 'diagram', 'flowchart'], caption: 'Render a Mermaid flowchart offline.' }),
      item('Tabs', 'Advanced blocks', glyph('⊞'), () => insert({ type: 'tabs' }), { aliases: ['tab', 'tabbed'], caption: 'Organize content into switchable tabs.' }),
    ];

    const inline: EditorSlashItem[] = [
      item('Mention a page', 'Inline', glyph('@'), () => setPagePicker({ mode: 'mention' }), { aliases: ['mention', 'person', 'user', 'tag'], caption: 'Mention an existing page inline.' }),
      item('Date or reminder', 'Inline', glyph('📅'), () => { editor.insertInlineContent([{ type: 'dateReminder', props: { date: today, label: '', reminder: '' } }] as never); close(); }, { aliases: ['date', 'reminder', 'calendar'], caption: 'Insert a date chip with an optional reminder.' }),
      item('Emoji', 'Inline', glyph('🙂'), () => openInlineIconPicker('emoji'), { aliases: ['smiley', 'reaction'], caption: 'Insert an emoji or custom emoji at the cursor.' }),
      item('Icon', 'Inline', <Smile size={16} />, () => openInlineIconPicker('icons'), { aliases: ['icon', 'symbol', 'vector', 'emoji', 'custom icon'], caption: 'Insert a workspace icon, emoji, or uploaded image inline.' }),
      item('Inline equation', 'Inline', glyph('∑'), () => { editor.insertInlineContent([{ type: 'inlineEquation', props: { expression: 'x^2' } }] as never); close(); }, { aliases: ['math', 'latex', 'formula'], caption: 'Insert an inline KaTeX formula.' }),
    ];

    const embeds: EditorSlashItem[] = [
      item('Embed', 'Embeds', <Globe size={16} />, () => insert({ type: 'embed' }), { aliases: ['web embed', 'iframe', 'youtube', 'vimeo', 'loom', 'figma', 'codepen'], caption: 'Embed YouTube, Vimeo, Loom, Maps, Miro, Typeform, CodePen, Figma or any https page.' }),
      item('HTML', 'Embeds', <FileCode2 size={16} />, () => insert({ type: 'htmlEmbed' }), { aliases: ['html snippet', 'code', 'sandbox'], caption: 'Run a local HTML snippet in a sandboxed frame.' }),
    ];

    const turnInto: Array<[string, Record<string, unknown>]> = [
      ['Text', { type: 'paragraph' }],
      ['Heading 1', { type: 'heading', props: { level: 1 } }],
      ['Heading 2', { type: 'heading', props: { level: 2 } }],
      ['Heading 3', { type: 'heading', props: { level: 3 } }],
      ['Heading 4', { type: 'heading', props: { level: 4 } }],
      ['Bulleted list', { type: 'bulletListItem' }],
      ['Numbered list', { type: 'numberedListItem' }],
      ['To-do list', { type: 'checkListItem' }],
      ['Toggle list', { type: 'toggle' }],
      ['Code', { type: 'codeBlock' }],
      ['Quote', { type: 'quote' }],
      ['Callout', { type: 'callout' }],
      ['Block equation', { type: 'equation' }],
      ['Synced block', { type: 'syncedBlock' }],
      ['Toggle heading 1', { type: 'toggle', props: { headingLevel: 1 } }],
      ['Toggle heading 2', { type: 'toggle', props: { headingLevel: 2 } }],
      ['Toggle heading 3', { type: 'toggle', props: { headingLevel: 3 } }],
      ['Toggle heading 4', { type: 'toggle', props: { headingLevel: 4 } }],
      ['2 columns', columnBlock(2)],
      ['3 columns', columnBlock(3)],
      ['4 columns', columnBlock(4)],
      ['5 columns', columnBlock(5)],
    ];
    const turnIntoItems = turnInto.map(([title, block]) => item(title, 'Turn into', glyph('↻'), () => replace(block), { aliases: ['turn into', 'convert', 'change type'], caption: `Convert the current block into ${title}.` }));

    const actions: EditorSlashItem[] = [
      item('Copy link to block', 'Actions', glyph('🔗'), () => { void navigator.clipboard.writeText(`${window.location.href.split('#')[0]}#block=${current().id}`).catch(() => undefined); close(); }, { aliases: ['copy link', 'anchor'], caption: 'Copy a link that jumps to this block.' }),
      item('Duplicate', 'Actions', glyph('⧉'), () => {
        const block = current();
        const partial = { type: block.type, props: { ...block.props }, content: block.content, children: block.children };
        editor.insertBlocks([partial] as never, block.id, 'after');
        close();
      }, { aliases: ['copy block', 'clone'], shortcut: 'Ctrl+D', caption: 'Duplicate this block right below it.' }),
      item('Delete', 'Actions', glyph('🗑'), () => { editor.removeBlocks([current()]); close(); }, { aliases: ['remove', 'trash'], shortcut: 'Del', caption: 'Delete this block.' }),
    ];

    const colors = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];
    const colorLabel = (color: string): string => color === 'default' ? 'Default' : `${color.charAt(0).toUpperCase()}${color.slice(1)}`;
    const textColors = colors.map((color) => item(colorLabel(color), 'Text color', <span className={`slash-color-dot text-${color}`} />, () => {
      try { editor.updateBlock(current(), { props: { textColor: color } } as never); } catch { /* block has no text color prop */ }
      close();
    }, { aliases: ['text color', 'font color', color], preview: <div className={`slash-color-preview text-${color}`}>Aa</div>, caption: `Set the text color to ${colorLabel(color)}.` }));
    const backgroundColors = colors.map((color) => item(colorLabel(color), 'Background color', <span className={`slash-color-dot background-${color}`} />, () => {
      try { editor.updateBlock(current(), { props: { backgroundColor: color } } as never); } catch { /* block has no background prop */ }
      close();
    }, { aliases: ['background color', 'highlight', color], preview: <div className={`slash-color-preview background-${color}`}>Aa</div>, caption: `Set the background color to ${colorLabel(color)}.` }));

    const all = [...basic, ...media, ...database, ...advanced, ...inline, ...embeds, ...turnIntoItems, ...actions, ...textColors, ...backgroundColors];
    const groupOrder = ['Basic blocks', 'Media', 'Database', 'Advanced blocks', 'Inline', 'Embeds', 'Turn into', 'Actions', 'Text color', 'Background color'];
    const needle = query.trim().toLowerCase();
    return all
      .filter((entry) => !needle || `${entry.title} ${(entry.aliases ?? []).join(' ')} ${entry.group ?? ''}`.toLowerCase().includes(needle))
      .map((entry, index) => ({ entry, index }))
      .sort((left, right) => groupOrder.indexOf(left.entry.group ?? '') - groupOrder.indexOf(right.entry.group ?? '') || left.index - right.index)
      .map(({ entry }) => entry);
  }, [editor, onCreatePage, onCreateDatabase]);


  return (
    <EditorUIContext.Provider value={ui}>
      <div
        ref={workspaceRef}
        className={`blocknote-workspace${pasteMenu ? ' is-paste-menu-open' : ''}`}
        data-page-id={pageId}
        data-marquee-ids={marqueeSelectedIds.length > 0 ? marqueeSelectedIds.join(',') : undefined}
        onClick={(event) => {
          if (event.defaultPrevented || event.button !== 0 || event.altKey) return;
          const target = event.target as HTMLElement | null;
          const anchor = target?.closest<HTMLAnchorElement>('.bn-editor a[href]');
          if (!anchor) return;
          // Custom blocks and toolbars own their own click handlers.
          if (anchor.closest('.inline-page-block, .bookmark-card, .embed-block, .doc-file-card, .doc-viewer, .bn-toolbar, .bn-link-toolbar, .paste-as-menu')) return;
          // Never hijack text drag-selections spanning a link.
          const sel = window.getSelection();
          if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;
          const rawHref = (anchor.getAttribute('href') ?? '').trim();
          if (!rawHref) return;
          const internalPageId = extractInternalPageId(rawHref);
          if (internalPageId) {
            event.preventDefault();
            event.stopPropagation();
            onOpenPage(internalPageId);
            return;
          }
          const externalHref = normalizeExternalLinkUrl(rawHref);
          if (externalHref) {
            event.preventDefault();
            event.stopPropagation();
            void api.openExternal(externalHref).catch((error) => {
              onError(error instanceof Error ? error.message : String(error));
            });
          }
        }}
        onDragOverCapture={(event) => {
          if (locked) return;
          const payload = getActivePageDrag();
          if (!payload || payload.source !== 'sidebar' || payload.pageId === pageId) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          const slot = pageDropSlot(event);
          pageDropAfterRef.current = slot.afterId;
          setPageDropLine((current) => current !== null && Math.abs(current - slot.top) < 1 ? current : slot.top);
        }}
        onDragLeaveCapture={(event) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
          setPageDropLine(null);
          pageDropAfterRef.current = null;
        }}
        onDropCapture={(event) => {
          const payload = readPageDrag(event);
          if (payload && payload.source === 'sidebar') {
            event.preventDefault();
            event.stopPropagation();
            const afterId = pageDropAfterRef.current;
            setPageDropLine(null);
            pageDropAfterRef.current = null;
            endPageDrag();
            if (locked) {
              onError('This page is locked. Unlock it before editing.');
              return;
            }
            onPageDrop?.(payload.pageId, afterId);
            return;
          }
          // Intercept OS drops of documents/Office/Adobe files onto the editor canvas
          // (outside an empty file dropzone) so they create fully enriched Pro File blocks.
          const files = event.dataTransfer?.files;
          const targetEl = event.target as HTMLElement | null;
          if (!locked && files && files.length > 0 && !targetEl?.closest('.doc-file-empty')) {
            const docFiles = Array.from(files).filter((f) => {
              const t = (f.type || '').toLowerCase();
              const isMedia = t.startsWith('image/') && !/svg|photoshop|vnd\.adobe/i.test(t) && !/\.(psd|psb|ai|eps|svg)$/i.test(f.name);
              const isAv = t.startsWith('audio/') || t.startsWith('video/');
              return !isMedia && !isAv;
            });
            if (docFiles.length > 0) {
              event.preventDefault();
              event.stopPropagation();
              void (async () => {
                for (const file of docFiles) {
                  try {
                    const headBuf = new Uint8Array(await file.slice(0, 64).arrayBuffer());
                    const detected = detectFileFormat(file.name, file.type, headBuf);
                    const sig = inspectFileSignature(headBuf);
                    const initialMeta = sig.psdHeader
                      ? { width: sig.psdHeader.width, height: sig.psdHeader.height, colorMode: sig.psdHeader.colorMode, depth: sig.psdHeader.depth }
                      : null;
                    const assetRef = await uploadAsset(file);
                    const defaultMode = mobileViewport
                      ? detected.defaultMobileMode
                      : (detected.defaultDesktopMode === 'inline' && hasRegisteredViewer(detected.family) ? 'inline' : detected.defaultDesktopMode === 'inline' ? 'card' : detected.defaultDesktopMode);
                    const anchor = editor.getTextCursorPosition().block ?? editor.document[editor.document.length - 1];
                    if (anchor) {
                      editor.insertBlocks([{
                        type: 'file',
                        props: {
                          url: assetRef,
                          name: file.name,
                          fileSize: file.size,
                          fileMime: file.type || '',
                          displayMode: defaultMode,
                          lastPage: 1,
                          metaJson: initialMeta ? JSON.stringify(initialMeta) : '',
                        },
                      } as never], anchor, 'after');
                    }
                  } catch (err) {
                    onError(err instanceof Error ? err.message : String(err));
                  }
                }
              })();
            }
          }
        }}
      >
        {pageDropLine !== null && <div className="editor-page-drop-line" style={{ top: pageDropLine }} aria-hidden="true" />}
        {/* Sticky rail lives before the editor so it stays pinned while scrolling. */}
        <PageOutlineRail editor={editor} />
        <BlockNoteView
          editor={editor}
          theme={theme}
          editable={!locked}
          sideMenu={false}
          slashMenu={false}
          emojiPicker
          formattingToolbar={false}
          linkToolbar={false}
          tableHandles
          filePanel
          comments={false}
        >
          <FormattingToolbarController formattingToolbar={EditorFormattingToolbar} />
          <LinkToolbarController linkToolbar={EditorLinkToolbar} />
          <SideMenuController sideMenu={sideMenu} floatingUIOptions={sideMenuFloatingOptions as never} />
          {!mobileViewport && (
            <BlockHandleMenu editor={editor} blocks={blocks} pages={pages} profileName={profileName ?? 'Local user'} marqueeSelectedIds={marqueeSelectedIds} onClearMarquee={() => setMarqueeSelectedIds([])} onDuplicate={onDuplicateBlock} onDelete={onDeleteBlock} onComment={onComment} onListFormat={applyListFormatOptimistic} onError={onError} onRefreshPages={onRefreshPages} onOpenPeek={onOpenPeek} onDuplicatePage={onDuplicatePage} />
          )}
          <CodeLanguageMenu editor={editor} />
          {!mobileViewport && (
            <SuggestionMenuController
              triggerCharacter="/"
              getItems={async (query) => filterSuggestionItems(slashItems(query), query)}
              suggestionMenuComponent={EditorSlashMenu as never}
            />
          )}
          <SuggestionMenuController triggerCharacter="@" getItems={async (query) => filterSuggestionItems(await mentionItems(query), query)} />
          <SuggestionMenuController triggerCharacter="[[" getItems={async (query) => filterSuggestionItems(await pageLinkItems(query), query)} />
        </BlockNoteView>
        {!locked && (
          <MobileEditorToolbar
            editor={editor}
            profileName={profileName ?? 'Local user'}
            onComment={onComment}
            onCreatePage={onCreatePage}
            onCreateDatabase={onCreateDatabase}
          />
        )}
        {pasteMenu && (
          <div className="paste-as-menu" style={{ top: pasteMenu.top, left: pasteMenu.left }} role="listbox" aria-label="Paste as">
            <div className="paste-as-header">Paste as</div>
            {pasteOptions.map((option, index) => (
              <button
                type="button"
                key={option.id}
                role="option"
                aria-selected={index === pasteIndex}
                className={`paste-as-option ${index === pasteIndex ? 'is-active' : ''}`}
                onMouseEnter={() => setPasteIndex(index)}
                onClick={() => applyPasteAs(option.id)}
              >
                <span className="paste-as-icon" aria-hidden="true">{option.id === 'mention' ? '@' : option.id === 'embed' ? '▶' : option.id === 'bookmark' ? '▤' : '🔗'}</span>
                <span className="paste-as-label">{option.label}</span>
                <span className="paste-as-hint">{option.hint}</span>
              </button>
            ))}
            {pastePreview && (
              <div className="paste-as-preview">
                <strong dir="auto">{pastePreview.title}</strong>
                <span dir="auto">{pastePreview.site}{pastePreview.author ? ` · ${pastePreview.author}` : ''}</span>
              </div>
            )}
          </div>
        )}
        <WorkspaceDialog
          open={Boolean(linkRequest)}
          onOpenChange={(open) => { if (!open) setLinkRequest(null); }}
          className="link-dialog"
          ariaLabel="Add link"
          title="Add link"
          initialFocusRef={shouldAutoFocusInput() ? linkInputRef : undefined}
        >
          <div className="link-dialog-body">
            <label htmlFor="blocknote-link-url">Page link URL</label>
            <input
              ref={linkInputRef}
              id="blocknote-link-url"
              aria-label="Page link URL"
              value={linkUrl}
              dir="ltr"
              placeholder="https://…"
              onChange={(event) => setLinkUrl(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); applyLink(); } }}
            />
            {linkRequest?.text ? <p className="link-dialog-text" dir="auto">{linkRequest.text}</p> : null}
            <div className="link-dialog-actions">
              <button type="button" className="secondary-button" onClick={() => setLinkRequest(null)}>Cancel</button>
              <button type="button" className="primary-button" onClick={applyLink} disabled={!/^https?:\/\//i.test(linkUrl.trim())}>Apply link</button>
            </div>
          </div>
        </WorkspaceDialog>
        <WorkspaceDialog
          open={Boolean(pagePicker)}
          onOpenChange={(open) => { if (!open) { setPagePicker(null); setPagePickerQuery(''); } }}
          className="page-picker-dialog"
          ariaLabel={pagePicker?.mode === 'mention' ? 'Mention a page' : 'Link to page'}
          title={pagePicker?.mode === 'mention' ? 'Mention a page' : 'Link to page'}
          initialFocusRef={shouldAutoFocusInput() ? pagePickerInputRef : undefined}
        >
          <div className="page-picker-body">
            <input
              ref={pagePickerInputRef}
              value={pagePickerQuery}
              onChange={(event) => setPagePickerQuery(event.target.value)}
              placeholder="Search pages…"
              aria-label="Search pages to link"
            />
            <div className="page-picker-list" role="listbox" aria-label="Pages">
              {pages
                .filter((page) => !page.trashedAt && !page.hiddenInTree && !isPageLocked?.(page.id) && (page.title || 'Untitled').toLowerCase().includes(pagePickerQuery.trim().toLowerCase()))
                .slice(0, 50)
                .map((page) => (
                  <button
                    type="button" key={page.id} role="option" aria-selected={false}
                    onClick={() => {
                      editor.insertInlineContent([{
                        type: pagePicker?.mode === 'mention' ? 'mention' : 'pageLink',
                        props: { pageId: page.id, title: page.title || 'Untitled', icon: page.icon },
                      }] as never);
                      setPagePicker(null);
                      setPagePickerQuery('');
                    }}
                  >
                    <PageIcon name={page.icon} size={16} />
                    <span dir="auto">{page.title || 'Untitled'}</span>
                  </button>
                ))}
            </div>
          </div>
        </WorkspaceDialog>
        {inlineIconPicker && (
          <IconPicker
            value=""
            anchor={inlineIconPicker.anchor}
            initialTab={inlineIconPicker.tab}
            showRemove={false}
            ariaLabel={inlineIconPicker.tab === 'icons' ? 'Insert an icon' : 'Insert an emoji'}
            onSelect={(picked) => {
              if (isUnicodeEmoji(picked)) {
                editor.insertInlineContent([{ type: 'text', text: picked, styles: {} }] as never);
              } else {
                editor.insertInlineContent([{ type: 'inlineIcon', props: { icon: picked } }] as never);
              }
              setInlineIconPicker(null);
            }}
            onRemove={() => setInlineIconPicker(null)}
            onClose={() => setInlineIconPicker(null)}
            onError={onError}
          />
        )}
      </div>
    </EditorUIContext.Provider>
  );
}
