import { api, errorMessage } from '@/lib/api';
import { displayTitle, formatDate, typeLabel } from '@/lib/format';
import { BoltIcon, FolderIcon, LinkIcon, TrashIcon } from '@/lib/icons';
import type { ObjectListItem, Space, Tag } from '@/lib/types';
import { useEffect, useMemo, useState } from 'react';

interface InboxViewProps {
  objects: ObjectListItem[];
  spaces: Space[];
  onOpenObject: (id: string) => void;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
  onMutated: () => void;
}

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'unclassified', label: 'Unclassified' },
  { id: 'note', label: 'Notes' },
  { id: 'task', label: 'Tasks' },
  { id: 'resource', label: 'Resources' },
] as const;

export function InboxView({ objects, spaces, onOpenObject, onError, onNotice, onMutated }: InboxViewProps): React.ReactElement {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [typeName, setTypeName] = useState('task');
  const [spaceId, setSpaceId] = useState('');
  const [tagName, setTagName] = useState('');
  const [tags, setTags] = useState<Tag[]>([]);

  useEffect(() => {
    void api.tags.list().then(setTags).catch((cause) => onError(errorMessage(cause)));
  }, []);

  const visible = useMemo(() => objects.filter((item) => {
    if (filter === 'all') return true;
    if (filter === 'unclassified') return !item.object.title || item.object.title.trim() === '';
    return item.object.typeName === filter;
  }), [objects, filter]);

  const toggle = (id: string): void => {
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const act = async (fn: () => Promise<unknown>, message: string): Promise<void> => {
    try { await fn(); onNotice(message); onMutated(); setSelected(new Set()); }
    catch (cause) { onError(errorMessage(cause)); }
  };

  const applyTriage = async (): Promise<void> => {
    for (const id of selected) {
      try {
        await api.objects.setType(id, typeName);
        if (spaceId) await api.objects.moveHome(id, spaceId, null);
        if (tagName.trim()) {
          const tag = tags.find((t) => t.name.toLowerCase() === tagName.trim().toLowerCase())
            ?? await api.tags.create(tagName.trim(), null, null);
          await api.tags.attachObject(id, tag.id);
        }
        await api.objects.archive(id);
      } catch (cause) { onError(errorMessage(cause)); }
    }
    onNotice('Triage applied.');
    onMutated();
    setSelected(new Set());
  };

  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const first = selected.values().next().value as string | undefined;
      if (!first) return;
      if (event.key.toLowerCase() === 'e') void act(() => api.objects.archive(first), 'Archived from Inbox.');
      if (event.key === 'Delete') void act(() => api.objects.trash(first), 'Moved to Trash.');
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  });

  const selectedCount = selected.size;

  return (
    <section className="space-view">
      <header className="space-header">
        <div><h2 className="headline-lg">Inbox</h2><p className="muted small">Capture first, organize when ready. Convert items into structured objects or assign placements.</p></div>
        <button type="button" className="button" onClick={() => setSelected(new Set(visible.map((v) => v.object.id)))}>Select all</button>
      </header>

      <div className="inbox-filters" role="tablist">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" role="tab" aria-selected={filter === f.id}
            className={filter === f.id ? 'filter-tab is-active' : 'filter-tab'}
            onClick={() => setFilter(f.id)}>
            {f.label} ({f.id === 'all' ? visible.length : objects.filter((o) => f.id === 'unclassified' ? !o.object.title : o.object.typeName === f.id).length})
          </button>
        ))}
      </div>

      <ul className="inbox-list">
        {visible.map((item) => (
          <li key={item.placementId} className={selected.has(item.object.id) ? 'inbox-item is-selected' : 'inbox-item'}>
            <input type="checkbox" checked={selected.has(item.object.id)} onChange={() => toggle(item.object.id)} aria-label="Select item" />
            <div className="inbox-item-main">
              <div className="inbox-item-title">
                <span className="type-badge">{typeLabel(item.object.typeName)}</span>
                <button type="button" className="link-button" onClick={() => onOpenObject(item.object.id)} dir="auto">
                  {displayTitle(item.object.title, item.alias)}
                </button>
              </div>
              <p className="muted small">Updated {formatDate(item.object.updatedAt)}</p>
            </div>
            <div className="inbox-actions">
              <button type="button" className="button" onClick={() => void act(() => api.objects.setType(item.object.id, 'task'), 'Converted to task.')}>Convert to Task</button>
              <button type="button" className="button" onClick={() => void act(() => api.placements.add(item.object.id, spaces[1]?.id ?? spaces[0]?.id ?? ''), 'Placement added.')} disabled={spaces.length < 2}>Add Placement</button>
              <button type="button" className="button" onClick={() => void act(() => api.objects.moveHome(item.object.id, spaces[0]?.id ?? ''), 'Moved to space.')} disabled={!spaces.length}>Move to Space</button>
            </div>
          </li>
        ))}
        {visible.length === 0 && <div className="empty"><BoltIcon size={26} /><h3>Inbox is clear</h3><p className="muted small">Use quick capture to add something new.</p></div>}
      </ul>

      <aside className="triage-panel" aria-label="Inbox item triage">
        <div className="triage-head"><strong>Triage selected</strong><span className="mono">{selectedCount} selected</span></div>
        <div className="triage-grid">
          <label className="field"><span>Convert object type</span>
            <select className="select" value={typeName} onChange={(e) => setTypeName(e.target.value)}>
              {['task', 'note', 'resource', 'project', 'idea'].map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}
            </select>
          </label>
          <label className="field"><span>Assign space</span>
            <select className="select" value={spaceId} onChange={(e) => setSpaceId(e.target.value)}>
              <option value="">Keep current</option>
              {spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label className="field"><span>Tags</span>
            <input className="input" value={tagName} onChange={(e) => setTagName(e.target.value)} placeholder="Tag name" dir="auto" />
          </label>
        </div>
        <div className="triage-actions">
          <button type="button" className="button primary" disabled={!selectedCount} onClick={() => void applyTriage()}>Apply & archive from Inbox</button>
          <button type="button" className="button danger" disabled={!selectedCount}
            onClick={() => { const first = selected.values().next().value as string | undefined; if (first) void act(() => api.objects.trash(first), 'Moved to Trash.'); }}>
            <TrashIcon size={14} /> Move to Trash
          </button>
        </div>
        <p className="muted small">Keyboard triage: E archive · Del trash · L link</p>
      </aside>
    </section>
  );
}
