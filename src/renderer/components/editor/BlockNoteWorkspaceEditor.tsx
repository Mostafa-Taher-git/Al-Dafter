import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BlockNoteView } from '@blocknote/ariakit';
import { filterSuggestionItems, insertOrUpdateBlockForSlashMenu } from '@blocknote/core';
import {
  getDefaultReactSlashMenuItems,
  SuggestionMenuController,
  useCreateBlockNote,
} from '@blocknote/react';
import type { DefaultReactSuggestionItem } from '@blocknote/react';
import { api } from '../../api';
import { uploadAsset } from '../../assets';
import type { BlockKind, BlockRecord, DatabaseViewType, NewBlockInput, PageRecord } from '../../../shared/types.js';
import { alDafterSchema } from './schema.js';
import type { AlDafterEditor } from './schema.js';
import { blocksToBlockNote, blockNoteToBlockRecordEntries, recordSignature } from './blocknote-persistence.js';
import type { BlockNoteRecordEntry } from './blocknote-persistence.js';
import { EditorUIContext } from './editor-context.js';
import { NotionDialog } from '../RadixUI';
import { PageOutlineRail } from './PageOutlineRail';
import { endPageDrag, getActivePageDrag, readPageDrag } from '../../page-drag';
import {
  Bookmark, ChevronRight, Columns2, Columns3, Columns4, FilePlus, Globe, Heading4, ListTree,
  MessageSquare, Milestone, PenTool, RefreshCw, Sigma, Table2,
} from 'lucide-react';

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
  onMoveBlock: (id: string, afterId: string | null, options?: { beforeId?: string | null; data?: Record<string, unknown>; expectedRevision?: number }) => Promise<void>;
  onDeleteBlock: (id: string) => Promise<void>;
  onRecordEdit: (id: string, before: BlockRecord, after: BlockRecord) => void;
  onOpenPage: (id: string) => void;
  onCreatePage: () => Promise<PageRecord | null>;
  onCreateDatabase: (type?: DatabaseViewType) => Promise<void>;
  onComment: () => void;
  onError: (message: string) => void;
  /** Sidebar page dropped between editor blocks. */
  onPageDrop?: (pageId: string, afterBlockId: string | null) => void;
}

function useColorScheme(): 'light' | 'dark' {
  const read = (): 'light' | 'dark' => (document.documentElement.dataset.colorScheme === 'dark' || document.documentElement.getAttribute('data-color-scheme') === 'dark') ? 'dark' : 'light';
  const [scheme, setScheme] = useState<'light' | 'dark'>(read);
  useEffect(() => {
    const observer = new MutationObserver(() => setScheme(read()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-color-scheme', 'class', 'style'] });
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
  onDirtyChange: (dirty: boolean) => void;
  onSaveBlock: BlockNoteWorkspaceEditorProps['onSaveBlock'];
  onInsert: BlockNoteWorkspaceEditorProps['onInsert'];
  onMoveBlock: BlockNoteWorkspaceEditorProps['onMoveBlock'];
  onDeleteBlock: BlockNoteWorkspaceEditorProps['onDeleteBlock'];
  onRecordEdit: BlockNoteWorkspaceEditorProps['onRecordEdit'];
  onError: (message: string) => void;
}): void {
  const { editor, pageId, blocks, onDirtyChange, onSaveBlock, onInsert, onDeleteBlock, onRecordEdit, onError } = options;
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
  useEffect(() => {
    if (seededRef.current || baselineRef.current.size > 0) return;
    const document = editor.document;
    const first = document[0];
    if (!first || document.length > 1 || first.type !== 'paragraph') return;
    if (Array.isArray(first.content) && first.content.some((item) => ((item as { text?: string }).text ?? '').trim())) return;
    seededRef.current = true;
    let cancelled = false;
    void latestRef.current.onInsert(null, 'paragraph').then((created) => {
      if (!created || cancelled) return;
      idMapRef.current.set(first.id, created);
      baselineRef.current.set(created, { input: { kind: 'paragraph', content: '' }, revision: 1 });
    }).catch(() => { seededRef.current = false; });
    return () => { cancelled = true; };
  }, [editor]);

  // External inserts (templates, the get-started bar, database creation) arrive
  // through the page detail. Mirror them into the editor while the document is
  // still blank; ordinary saves are already in the baseline and are ignored.
  useEffect(() => {
    if (blocks.length === 0) return;
    const documentText = editor.document.map((block) => Array.isArray(block.content) ? block.content.map((item: { text?: string }) => item.text ?? '').join('') : '').join('').trim();
    if (documentText) return;
    const baselineOnlyEmpty = [...baselineRef.current.values()].every((entry) => !(entry.input.content ?? '').trim());
    if (!baselineOnlyEmpty) return;
    const incoming = blocks.some((block) => !baselineRef.current.has(block.id));
    if (!incoming) return;
    editor.replaceBlocks(editor.document, blocksToBlockNote(blocks) as never);
    baselineRef.current = new Map(blocks.map((block) => [block.id, {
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
    for (const entry of entries) {
      let recordId = idMapRef.current.get(entry.id);
      if (!recordId && baselineRef.current.has(entry.id)) recordId = entry.id;
      if (!recordId) {
        inserts.push({ bnId: entry.id, afterBnId: previousBn, input: entry.input });
        previousBn = entry.id;
        continue;
      }
      order.push(recordId);
      const baseline = baselineRef.current.get(recordId);
      const inFlight = inFlightRef.current.get(recordId);
      const changed = !baseline || recordSignature(baseline.input) !== recordSignature(entry.input);
      // A save may be in flight with older content while the editor already
      // holds a newer draft that happens to equal the last baseline (e.g. an
      // emptied block). Flush the newer draft too so the in-flight save can
      // never resurrect stale text on dismissal.
      const supersedesInFlight = Boolean(inFlight) && recordSignature(inFlight!) !== recordSignature(entry.input);
      if (changed || supersedesInFlight) {
        updates.set(recordId, { input: entry.input, expectedRevision: baseline?.revision ?? 0 });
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
    for (const block of blocksRef.current) {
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
    if (!changed) {
      for (const [id, entry] of incoming) {
        const base = baseline.get(id);
        if (!base || recordSignature(base.input) !== recordSignature(entry.input)) { changed = true; break; }
      }
    }
    if (!changed) return;
    const documentText = editor.document
      .map((block) => Array.isArray(block.content) ? block.content.map((item: { text?: string }) => item.text ?? '').join('') : '')
      .join('').trim();
    // A brand-new blank page is seeded by the insert effect above; never
    // replace its single placeholder paragraph from here.
    if (!documentText && baseline.size === 0) return;
    reconcilingRef.current = true;
    try {
      editor.replaceBlocks(editor.document, blocksToBlockNote(blocksRef.current) as never);
    } finally {
      reconcilingRef.current = false;
    }
    // Adopt the editor's exact round-trip so reconciliation never writes back
    // normalization differences the user did not make.
    const adopted = new Map<string, BaselineEntry>();
    for (const entry of blockNoteToBlockRecordEntries(editor.document as never, pageIdRef.current)) {
      // Revisions are monotonic: never adopt a stale fetched revision over the
      // fresher one a save already returned, or the next save would conflict.
      const revision = Math.max(incoming.get(entry.id)?.revision ?? 0, baseline.get(entry.id)?.revision ?? 0);
      adopted.set(entry.id, { input: entry.input, revision });
    }
    baselineRef.current = adopted;
    idMapRef.current = new Map();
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
    if (!window.alDafter || (asyncSaveTest() && !force)) return;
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
    if (runningRef.current || !mountedRef.current) return;
    runningRef.current = true;
    const { onSaveBlock: save, onInsert: insert, onDeleteBlock: remove } = latestRef.current;
    try {
      for (let pass = 0; pass < 20; pass += 1) {
        const { updates, inserts, deletes } = collect();
        if (updates.size === 0 && inserts.length === 0 && deletes.length === 0) break;
        for (const id of deletes) {
          deletedRef.current.add(id);
          baselineRef.current.delete(id);
          await remove(id);
        }
        for (const entry of inserts) {
          const afterId = entry.afterBnId ? idMapRef.current.get(entry.afterBnId) ?? null : null;
          const created = await insert(afterId, entry.input.kind, entry.input.data);
          if (!created) continue;
          idMapRef.current.set(entry.bnId, created);
          if (entry.input.content) await save(created, entry.input.content, entry.input.kind, entry.input.checked, undefined, entry.input.data);
          baselineRef.current.set(created, { input: entry.input, revision: 1 });
        }
        for (const [id, change] of updates) {
          const baselineBefore = baselineRef.current.get(id);
          try {
            inFlightRef.current.set(id, change.input);
            const revision = await save(id, change.input.content ?? '', change.input.kind, change.input.checked, change.expectedRevision || undefined, change.input.data);
            const current = baselineRef.current.get(id);
            const baselineMoved = current && baselineBefore
              && recordSignature(current.input) !== recordSignature(baselineBefore.input)
              && recordSignature(current.input) !== recordSignature(change.input);
            if (!baselineMoved) baselineRef.current.set(id, { input: change.input, revision });
            attemptsRef.current.delete(id);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const attempts = (attemptsRef.current.get(id) ?? 0) + 1;
            attemptsRef.current.set(id, attempts);
            if (message.startsWith('CONFLICT:')) {
              latestRef.current.onError(message.slice('CONFLICT:'.length).trim());
              attemptsRef.current.delete(id);
            } else if (attempts < 3) {
              await new Promise((resolve) => setTimeout(resolve, 500));
            } else {
              attemptsRef.current.delete(id);
              latestRef.current.onError(message);
            }
          } finally {
            if (inFlightRef.current.get(id) === change.input) inFlightRef.current.delete(id);
          }
        }
        // Persist drag-and-drop reordering one move per pass, then adopt the
        // requested order so the loop cannot bounce the same block forever.
        const { order } = collect();
        const baselineOrder = [...baselineRef.current.keys()];
        if (order.length > 0 && order.length === baselineOrder.length && order.some((id, index) => baselineOrder[index] !== id)) {
          const id = order.find((recordId, index) => baselineOrder[index] !== recordId);
          if (id) {
            const index = order.indexOf(id);
            const afterId = index === 0 ? null : order[index - 1] ?? null;
            await latestRef.current.onMoveBlock(id, afterId);
            const reordered = new Map<string, BaselineEntry>();
            for (const recordId of order) {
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
    if (reconcilingRef.current) return;
    dirtyRef.current = true;
    onDirtyChange(true);
    flushSync();
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => void run(), 400);
  }, [flushSync, onDirtyChange, run]);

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
    const handler = (): void => { flushRef.current(true); void runRef.current(); };
    const visibility = (): void => { if (document.visibilityState === 'hidden') handler(); };
    window.addEventListener('beforeunload', handler);
    window.addEventListener('pagehide', handler);
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('al-dafter:flush-blocks', handler);
    document.addEventListener('al-dafter:flush-editors', handler);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('beforeunload', handler);
      window.removeEventListener('pagehide', handler);
      document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('al-dafter:flush-blocks', handler);
      document.removeEventListener('al-dafter:flush-editors', handler);
      if (timerRef.current) window.clearTimeout(timerRef.current);
      flushRef.current();
    };
  }, [editor]);
}

export function BlockNoteWorkspaceEditor(props: BlockNoteWorkspaceEditorProps): React.ReactElement {
  const {
    pageId, blocks, pages, locked, inlineComments, focusBlockId, onFocused, onDirtyChange,
    onSaveBlock, onInsert, onMoveBlock, onDeleteBlock, onRecordEdit, onOpenPage,
    onCreatePage, onCreateDatabase, onComment, onError, onPageDrop,
  } = props;
  const theme = useColorScheme();
  const initialContent = useMemo(() => {
    const converted = blocksToBlockNote(blocks);
    // BlockNote requires a non-empty initial document; an empty page starts
    // with one empty paragraph, exactly like Notion.
    return (converted.length ? converted : [{ type: 'paragraph' }]) as never;
  }, [pageId]);
  const editor = useCreateBlockNote({
    schema: alDafterSchema,
    initialContent,
    trailingBlock: true,
    domAttributes: { blockContent: { dir: 'auto' } },
    uploadFile: async (file: File) => uploadAsset(file, { maxDimension: 1920, mime: 'image/webp', quality: 0.86 }),
    resolveFileUrl: async (url: string) => url.startsWith('asset:') ? api.assets.resolve(url.slice('asset:'.length)) : url,
  }, [pageId]);

  useBlockNotePersistence({
    editor, pageId, blocks,
    onDirtyChange, onSaveBlock, onInsert, onMoveBlock, onDeleteBlock, onRecordEdit, onError,
  });

  // Page-level editor shortcuts (help lists Ctrl+D duplicate, Ctrl+Alt+T
  // expand/collapse all toggles and Ctrl+Enter check to-do) restored on top of
  // BlockNote, plus the Ctrl+K link flow requested by the app shell.
  const [linkRequest, setLinkRequest] = useState<{ range: Range; text: string } | null>(null);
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
      // Backspace at the very start of the first empty block returns the caret
      // to the page title, exactly like Notion.
      if (event.key === 'Backspace' && !mod && !event.altKey) {
        const block = editor.getTextCursorPosition().block;
        if (editor.document[0]?.id !== block.id) return;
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
    pageId, pages, locked, inlineComments, onOpenPage, onCreatePage, onComment, onError, onCreateDatabase,
  }), [pageId, pages, locked, inlineComments, onOpenPage, onCreatePage, onComment, onError, onCreateDatabase]);

  const pageItems = useCallback((query: string): PageRecord[] => pages
    .filter((page) => !page.hiddenInTree && !page.trashedAt && (page.title || 'Untitled').toLowerCase().includes(query.toLowerCase()))
    .slice(0, 8), [pages]);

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

  const slashItems = useCallback((query: string): DefaultReactSuggestionItem[] => {
    const insertBlock = (block: Record<string, unknown>): void => {
      insertOrUpdateBlockForSlashMenu(editor, block as never);
      (editor.getExtension('suggestionMenu') as { closeMenu?: () => void } | undefined)?.closeMenu?.();
    };
    const custom: DefaultReactSuggestionItem[] = [
      {
        title: 'Whiteboard', subtext: 'Transparent, resizable canvas', group: 'Advanced', aliases: ['canvas', 'draw'],
        icon: <PenTool size={16} />,
        onItemClick: () => insertBlock({ type: 'whiteboard', props: { data: '{"elements":[]}' } }),
      },
      {
        title: 'Callout', group: 'Basic blocks', aliases: ['info', 'note'],
        icon: <MessageSquare size={16} />,
        onItemClick: () => insertBlock({ type: 'callout', props: { icon: '💡', color: 'yellow' } }),
      },
      {
        title: 'Toggle', group: 'Basic blocks', aliases: ['collapse'],
        icon: <ChevronRight size={16} />,
        onItemClick: () => insertBlock({ type: 'toggle' }),
      },
      {
        title: 'Equation', subtext: 'KaTeX formula', group: 'Advanced',
        icon: <Sigma size={16} />,
        onItemClick: () => insertBlock({ type: 'equation' }),
      },
      {
        title: 'Bookmark', group: 'Media',
        icon: <Bookmark size={16} />,
        onItemClick: () => insertBlock({ type: 'bookmark' }),
      },
      {
        title: 'Web embed', group: 'Media',
        icon: <Globe size={16} />,
        onItemClick: () => insertBlock({ type: 'embed' }),
      },
      {
        title: 'Table of contents', group: 'Advanced',
        icon: <ListTree size={16} />,
        onItemClick: () => insertBlock({ type: 'toc' }),
      },
      {
        title: 'Synced block', group: 'Advanced',
        icon: <RefreshCw size={16} />,
        onItemClick: () => {
          insertBlock({ type: 'syncedBlock', props: { syncOriginal: true } });
          // The source id is the block's own id so duplicated copies can point
          // back at it and the whole sync group propagates edits.
          const created = editor.getTextCursorPosition().block;
          if (created.type === 'syncedBlock' && !created.props.syncSourceId) {
            editor.updateBlock(created, { props: { syncSourceId: created.id } });
          }
        },
      },
      {
        title: 'Breadcrumb', group: 'Advanced',
        icon: <Milestone size={16} />,
        onItemClick: () => insertBlock({ type: 'breadcrumb' }),
      },
      {
        title: 'Heading 4', group: 'Basic blocks',
        icon: <Heading4 size={16} />,
        onItemClick: () => insertBlock({ type: 'heading', props: { level: 4 } }),
      },
      {
        title: 'Subpage', subtext: 'Create a child page card', group: 'Advanced',
        icon: <FilePlus size={16} />,
        onItemClick: () => {
          editor.updateBlock(editor.getTextCursorPosition().block, { content: [] });
          void onCreatePage().then((page) => {
            if (page) insertBlock({ type: 'inlinePage', props: { pageId: page.id } });
          });
        },
      },
      {
        title: 'Inline database', subtext: 'Table view', group: 'Advanced',
        icon: <Table2 size={16} />,
        onItemClick: () => { editor.updateBlock(editor.getTextCursorPosition().block, { content: [] }); void onCreateDatabase('table'); },
      },
      {
        title: 'Inline board', subtext: 'Board view', group: 'Advanced',
        icon: <Columns3 size={16} />,
        onItemClick: () => { editor.updateBlock(editor.getTextCursorPosition().block, { content: [] }); void onCreateDatabase('board'); },
      },
      {
        title: '2 columns', group: 'Advanced',
        icon: <Columns2 size={16} />,
        onItemClick: () => insertBlock({ type: 'columnList', props: { columns: '2' }, children: [{ type: 'paragraph' }, { type: 'paragraph' }] }),
      },
      {
        title: '3 columns', group: 'Advanced',
        icon: <Columns3 size={16} />,
        onItemClick: () => insertBlock({ type: 'columnList', props: { columns: '3' }, children: [{ type: 'paragraph' }, { type: 'paragraph' }, { type: 'paragraph' }] }),
      },
      {
        title: '4 columns', group: 'Advanced',
        icon: <Columns4 size={16} />,
        onItemClick: () => insertBlock({ type: 'columnList', props: { columns: '4' }, children: [{ type: 'paragraph' }, { type: 'paragraph' }, { type: 'paragraph' }, { type: 'paragraph' }] }),
      },
      {
        title: '5 columns', group: 'Advanced',
        icon: <Columns4 size={16} />,
        onItemClick: () => insertBlock({ type: 'columnList', props: { columns: '5' }, children: [{ type: 'paragraph' }, { type: 'paragraph' }, { type: 'paragraph' }, { type: 'paragraph' }, { type: 'paragraph' }] }),
      },
    ];
    const defaults = getDefaultReactSlashMenuItems(editor).filter((item) => {
      const text = `${item.title} ${item.aliases?.join(' ') ?? ''}`.toLowerCase();
      return !text.includes('ai') || text.includes('plain') || text.includes('caption') || text.includes('mail');
    });
    const matching = [...custom, ...defaults].filter((item) => {
      const haystack = `${item.title} ${item.aliases?.join(' ') ?? ''} ${item.group ?? ''}`.toLowerCase();
      return haystack.includes(query.toLowerCase());
    });
    // Group labels render whenever consecutive items change group. Sort by a
    // canonical Notion order so every group appears once instead of repeating
    // "Advanced" / "Basic blocks" between interleaved custom and default items.
    const groupOrder = ['Basic blocks', 'Headings', 'Lists', 'Media', 'Advanced'];
    const rank = (group?: string): number => {
      const index = groupOrder.indexOf(group ?? '');
      return index === -1 ? groupOrder.length : index;
    };
    return matching
      .map((item, index) => ({ item, index }))
      .sort((first, second) => rank(first.item.group) - rank(second.item.group) || first.index - second.index)
      .map(({ item }) => item);
  }, [editor, onCreatePage, onCreateDatabase]);

  return (
    <EditorUIContext.Provider value={ui}>
      <div
        className="blocknote-workspace"
        dir="auto"
        data-page-id={pageId}
        onDragOverCapture={(event) => {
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
          if (!payload || payload.source !== 'sidebar') return;
          event.preventDefault();
          event.stopPropagation();
          const afterId = pageDropAfterRef.current;
          setPageDropLine(null);
          pageDropAfterRef.current = null;
          endPageDrag();
          onPageDrop?.(payload.pageId, afterId);
        }}
      >
        {pageDropLine !== null && <div className="editor-page-drop-line" style={{ top: pageDropLine }} aria-hidden="true" />}
        {/* Sticky rail lives before the editor so it stays pinned while scrolling. */}
        <PageOutlineRail editor={editor} />
        <BlockNoteView
          editor={editor}
          theme={theme}
          editable={!locked}
          slashMenu={false}
          emojiPicker
          formattingToolbar
          linkToolbar
          sideMenu
          tableHandles
          filePanel
          comments={false}
        >
          <SuggestionMenuController
            triggerCharacter="/"
            getItems={async (query) => filterSuggestionItems(slashItems(query), query)}
          />
          <SuggestionMenuController triggerCharacter="@" getItems={async (query) => filterSuggestionItems(await mentionItems(query), query)} />
          <SuggestionMenuController triggerCharacter="[[" getItems={async (query) => filterSuggestionItems(await pageLinkItems(query), query)} />
        </BlockNoteView>
        <NotionDialog
          open={Boolean(linkRequest)}
          onOpenChange={(open) => { if (!open) setLinkRequest(null); }}
          className="link-dialog"
          ariaLabel="Add link"
          title="Add link"
          initialFocusRef={linkInputRef}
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
        </NotionDialog>
      </div>
    </EditorUIContext.Provider>
  );
}
