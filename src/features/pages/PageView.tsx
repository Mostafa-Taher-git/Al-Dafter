import { api, errorMessage } from '@/lib/api';
import { displayTitle } from '@/lib/format';
import { PlusIcon, StarIcon, TrashIcon } from '@/lib/icons';
import type { ObjectRecord, PageBlock, PageNode, Space } from '@/lib/types';
import { WhiteboardCanvas } from './WhiteboardCanvas';
import { useEffect, useState } from 'react';

const BLOCK_KINDS = [
  'paragraph', 'heading1', 'heading2', 'heading3', 'bulleted', 'numbered', 'checklist',
  'quote', 'callout', 'divider', 'code', 'subpage', 'database', 'whiteboard',
] as const;

interface Props {
  pageId: string;
  spaceId: string | null;
  spaces: Space[];
  onOpenPage: (id: string) => void;
  onOpenObject: (id: string) => void;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
}

export function PageView({ pageId, spaceId, spaces, onOpenPage, onOpenObject, onError, onNotice }: Props): React.ReactElement {
  const [page, setPage] = useState<ObjectRecord | null>(null);
  const [crumbs, setCrumbs] = useState<ObjectRecord[]>([]);
  const [blocks, setBlocks] = useState<PageBlock[]>([]);
  const [children, setChildren] = useState<PageNode[]>([]);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [title, setTitle] = useState('');

  const load = async (): Promise<void> => {
    try {
      const [detail, breadcrumbs, pageBlocks, childPages] = await Promise.all([
        api.objects.get(pageId), api.pages.breadcrumbs(pageId), api.blocks.list(pageId), api.pages.children(pageId),
      ]);
      setPage(detail.object);
      setTitle(detail.object.title);
      setCrumbs(breadcrumbs);
      setBlocks(pageBlocks);
      setChildren(childPages);
    } catch (cause) { onError(errorMessage(cause)); }
  };

  useEffect(() => { void load(); }, [pageId]);

  const insertBlock = async (kind: string, position?: number): Promise<void> => {
    try {
      const block = await api.blocks.insert(pageId, kind, '', {}, position);
      setBlocks((cur) => [...cur, block].sort((a, b) => a.position - b.position));
      setMenuFor(null);
      onNotice(`Block added: ${kind}`);
    } catch (cause) { onError(errorMessage(cause)); }
  };

  const updateBlock = async (block: PageBlock, content: string): Promise<void> => {
    setBlocks((cur) => cur.map((b) => b.id === block.id ? { ...b, content } : b));
    try { await api.blocks.update(block.id, content, block.data); }
    catch (cause) { onError(errorMessage(cause)); }
  };

  const removeBlock = async (id: string): Promise<void> => {
    setBlocks((cur) => cur.filter((b) => b.id !== id));
    try { await api.blocks.remove(id); onNotice('Block removed.'); }
    catch (cause) { onError(errorMessage(cause)); }
  };

  const createSubpage = async (): Promise<void> => {
    if (!spaceId) return;
    try {
      const created = await api.pages.create(spaceId, pageId, 'Untitled page');
      setChildren((cur) => [...cur, {
        object: created.object, parentId: pageId, childCount: 0, depth: 0,
      }]);
      await insertBlock('subpage');
      const block = blocks.find((b) => b.kind === 'subpage' && String(b.data.objectId ?? '') === created.object.id);
      if (block) await api.blocks.update(block.id, created.object.title, { ...block.data, objectId: created.object.id });
      onOpenPage(created.object.id);
      onNotice('Subpage created.');
    } catch (cause) { onError(errorMessage(cause)); }
  };

  const createWhiteboard = async (block: PageBlock): Promise<void> => {
    if (!spaceId) return;
    try {
      const wb = await api.whiteboards.create(spaceId, 'Whiteboard');
      const updated = await api.blocks.update(block.id, wb.objectId, { ...block.data, objectId: wb.objectId });
      setBlocks((cur) => cur.map((b) => b.id === block.id ? updated : b));
      onNotice('Whiteboard embedded.');
    } catch (cause) { onError(errorMessage(cause)); }
  };

  if (!page) return <div className="space-view"><p className="muted">Loading page…</p></div>;

  return (
    <section className="space-view page-view">
      <nav className="page-breadcrumbs" aria-label="Page breadcrumbs">
        {crumbs.map((crumb, i) => (
          <span key={crumb.id}>
            {i > 0 && <span className="header-sep"> / </span>}
            <button className="link-button" onClick={() => onOpenPage(crumb.id)}>{displayTitle(crumb.title, null)}</button>
          </span>
        ))}
      </nav>

      <header className="page-header identity-panel">
        <div className="page-icon" aria-hidden="true">◈</div>
        <div className="grow">
          <input className="page-title" value={title} onChange={(e) => setTitle(e.target.value)}
            onBlur={() => { if (title.trim() && title !== page.title) void api.objects.update(pageId, { title: title.trim() }).then((d) => { setPage(d.object); onNotice('Page title saved.'); }).catch((c) => onError(errorMessage(c))); }}
            dir="auto" aria-label="Page title" />
          <p className="muted small">Page · {blocks.length} block(s) · {children.length} subpage(s)</p>
        </div>
        <button className="icon-button" title="Add to favorites" onClick={() => void api.favorites.set(pageId, true).then(() => onNotice('Added to favorites.')).catch((c) => onError(errorMessage(c)))}>
          <StarIcon size={18} />
        </button>
      </header>

      <div className="page-properties">
        <span className="pill">{page.typeName}</span>
        <span className="muted small">Space: {spaces.find((s) => s.id === spaceId)?.name ?? '—'}</span>
        <span className="muted small">Updated {new Date(page.updatedAt).toLocaleString()}</span>
      </div>

      <div className="page-blocks">
        {blocks.map((block, index) => (
          <div key={block.id} className={`page-block block-${block.kind}`}>
            <div className="block-gutter">
              <button className="icon-button small-icon" title="Add block" onClick={() => setMenuFor(menuFor === block.id ? null : block.id)}><PlusIcon size={14} /></button>
              <button className="icon-button small-icon" title="Move up" disabled={index === 0} onClick={() => void api.blocks.move(block.id, block.position - 1).then(load).catch((c) => onError(errorMessage(c)))}>↑</button>
              <button className="icon-button small-icon" title="Delete block" onClick={() => void removeBlock(block.id)}><TrashIcon size={13} /></button>
            </div>
            <div className="block-content">
              {block.kind === 'divider' ? <hr /> : block.kind === 'subpage' ? (
                <div className="subpage-block">
                  {children.map((child) => (
                    <button key={child.object.id} className="subpage-link" onClick={() => onOpenPage(child.object.id)}>
                      ◈ <span dir="auto">{displayTitle(child.object.title, null)}</span>
                    </button>
                  ))}
                  <button className="link-button" onClick={() => void createSubpage()}>+ New subpage</button>
                </div>
              ) : block.kind === 'database' ? (
                <div className="inline-database">
                  <p className="muted small">Inline database · {block.content || 'all objects'}</p>
                  <button className="button" onClick={() => onNotice('Open the full Databases workspace from the sidebar.')}>Open full database</button>
                </div>
              ) : block.kind === 'whiteboard' ? (
                <WhiteboardCanvas objectId={String(block.data.objectId ?? '')} onError={onError} onNotice={onNotice}
                  expanded={block.data.expanded === true}
                  onToggleExpanded={() => void api.blocks.update(block.id, block.content, { ...block.data, expanded: !(block.data.expanded === true) }).then((b) => setBlocks((cur) => cur.map((x) => x.id === b.id ? b : x))).catch((c) => onError(errorMessage(c)))} />
              ) : block.kind === 'code' ? (
                <textarea dir="ltr" className="textarea" value={block.content} onChange={(e) => void updateBlock(block, e.target.value)} placeholder="Code" />
              ) : (
                <input className={`block-input block-${block.kind}`} value={block.content}
                  onChange={(e) => void updateBlock(block, e.target.value)}
                  placeholder={block.kind === 'checklist' ? 'Checklist item' : `Type ${block.kind}…`} dir="auto" />
              )}
              {block.kind === 'whiteboard' && !block.data.objectId && (
                <button className="button" onClick={() => void createWhiteboard(block)}>+ Insert whiteboard</button>
              )}
            </div>
            {menuFor === block.id && (
              <div className="slash-menu" role="menu">
                {BLOCK_KINDS.map((kind) => (
                  <button key={kind} type="button" role="menuitem" onClick={() => void insertBlock(kind, block.position + 0.5)}>{kind}</button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="page-add-block">
        <button className="button" onClick={() => setMenuFor(menuFor === 'end' ? null : 'end')}><PlusIcon size={14} /> Add block</button>
        {menuFor === 'end' && (
          <div className="slash-menu" role="menu">
            {BLOCK_KINDS.map((kind) => (
              <button key={kind} type="button" role="menuitem" onClick={() => void insertBlock(kind)}>{kind}</button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
