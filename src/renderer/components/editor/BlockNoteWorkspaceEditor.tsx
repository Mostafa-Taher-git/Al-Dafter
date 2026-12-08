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
        if (!dirty) onDirtyChange(false);
      }
    }
  }, [collect, onDirtyChange]);

  const schedule = useCallback((): void => {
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
    onCreatePage, onCreateDatabase, onComment, onError,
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
    uploadFile: async (file: File) => uploadAsset(file, { maxDimension: 1920, mime: 'image/webp', quality: 0.86 }),
    resolveFileUrl: async (url: string) => url.startsWith('asset:') ? api.assets.resolve(url.slice('asset:'.length)) : url,
  }, [pageId]);

  useBlockNotePersistence({
    editor, pageId, blocks,
    onDirtyChange, onSaveBlock, onInsert, onMoveBlock, onDeleteBlock, onRecordEdit, onError,
  });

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
        onItemClick: () => insertBlock({ type: 'whiteboard', props: { data: '{"elements":[]}' } }),
      },
      {
        title: 'Callout', group: 'Basic blocks', aliases: ['info', 'note'],
        onItemClick: () => insertBlock({ type: 'callout', props: { icon: '💡', color: 'yellow' } }),
      },
      {
        title: 'Toggle', group: 'Basic blocks', aliases: ['collapse'],
        onItemClick: () => insertBlock({ type: 'toggle' }),
      },
      {
        title: 'Equation', subtext: 'KaTeX formula', group: 'Advanced',
        onItemClick: () => insertBlock({ type: 'equation' }),
      },
      {
        title: 'Bookmark', group: 'Media',
        onItemClick: () => insertBlock({ type: 'bookmark' }),
      },
      {
        title: 'Web embed', group: 'Media',
        onItemClick: () => insertBlock({ type: 'embed' }),
      },
      {
        title: 'Table of contents', group: 'Advanced',
        onItemClick: () => insertBlock({ type: 'toc' }),
      },
      {
        title: 'Synced block', group: 'Advanced',
        onItemClick: () => insertBlock({ type: 'syncedBlock', props: { syncOriginal: true } }),
      },
      {
        title: 'Breadcrumb', group: 'Advanced',
        onItemClick: () => insertBlock({ type: 'breadcrumb' }),
      },
      {
        title: 'Heading 4', group: 'Basic blocks',
        onItemClick: () => insertBlock({ type: 'heading', props: { level: 4 } }),
      },
      {
        title: 'Subpage', subtext: 'Create a child page card', group: 'Advanced',
        onItemClick: () => {
          editor.updateBlock(editor.getTextCursorPosition().block, { content: [] });
          void onCreatePage().then((page) => {
            if (page) insertBlock({ type: 'inlinePage', props: { pageId: page.id } });
          });
        },
      },
      {
        title: 'Inline database', subtext: 'Table view', group: 'Advanced',
        onItemClick: () => { editor.updateBlock(editor.getTextCursorPosition().block, { content: [] }); void onCreateDatabase('table'); },
      },
      {
        title: 'Inline board', subtext: 'Board view', group: 'Advanced',
        onItemClick: () => { editor.updateBlock(editor.getTextCursorPosition().block, { content: [] }); void onCreateDatabase('board'); },
      },
      {
        title: '2 columns', group: 'Advanced',
        onItemClick: () => insertBlock({ type: 'columnList', props: { columns: '2' }, children: [{ type: 'paragraph' }, { type: 'paragraph' }] }),
      },
      {
        title: '3 columns', group: 'Advanced',
        onItemClick: () => insertBlock({ type: 'columnList', props: { columns: '3' }, children: [{ type: 'paragraph' }, { type: 'paragraph' }, { type: 'paragraph' }] }),
      },
      {
        title: '4 columns', group: 'Advanced',
        onItemClick: () => insertBlock({ type: 'columnList', props: { columns: '4' }, children: [{ type: 'paragraph' }, { type: 'paragraph' }, { type: 'paragraph' }, { type: 'paragraph' }] }),
      },
      {
        title: '5 columns', group: 'Advanced',
        onItemClick: () => insertBlock({ type: 'columnList', props: { columns: '5' }, children: [{ type: 'paragraph' }, { type: 'paragraph' }, { type: 'paragraph' }, { type: 'paragraph' }, { type: 'paragraph' }] }),
      },
    ];
    const defaults = getDefaultReactSlashMenuItems(editor).filter((item) => {
      const text = `${item.title} ${item.aliases?.join(' ') ?? ''}`.toLowerCase();
      return !text.includes('ai') || text.includes('plain') || text.includes('caption') || text.includes('mail');
    });
    return [...custom, ...defaults].filter((item) => {
      const haystack = `${item.title} ${item.aliases?.join(' ') ?? ''} ${item.group ?? ''}`.toLowerCase();
      return haystack.includes(query.toLowerCase());
    });
  }, [editor, onCreatePage, onCreateDatabase]);

  return (
    <EditorUIContext.Provider value={ui}>
      <div className="blocknote-workspace" dir="auto" data-page-id={pageId}>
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
      </div>
    </EditorUIContext.Provider>
  );
}
