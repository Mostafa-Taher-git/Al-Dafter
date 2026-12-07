import { useEffect, useRef, useState } from 'react';
import type { DatabaseColumn, DatabaseRecord, DatabaseRowRecord, PageLayout, PagePatch, PagePropertyLayout, PageRecord } from '../../shared/types.js';
import { normalizePageLayout } from '../../shared/types.js';
import { api } from '../api';
import { NotionSelect } from './NotionSelect';

type Section = PageLayout['sections'][number];
type PanelSection = PageLayout['panelSections'][number];

interface Props {
  page: PageRecord;
  database: DatabaseRecord | null;
  pages: PageRecord[];
  onCancel: () => void;
  onApply: (patch: PagePatch, viewConfig?: Record<string, unknown>) => Promise<void>;
  onError: (message: string) => void;
}

const PROPERTY_GLYPHS: Record<string, string> = {
  text: 'T', number: '#', status: '●', select: '▾', multiSelect: '☰', date: '▦', checkbox: '☑',
  person: '👤', url: '↗', email: '✉', phone: '☎', filesMedia: '▣', relation: '↔', rollup: 'Σ',
  formula: 'ƒ', createdTime: '◷', lastEditedTime: '◷', createdBy: '👤', lastEditedBy: '👤',
};

const SECTION_LABELS: Record<Section, string> = {
  heading: 'Heading',
  properties: 'Property group',
  discussions: 'Page discussions',
  content: 'Content',
};

const ALL_SECTIONS: Section[] = ['heading', 'properties', 'discussions', 'content'];
const OPTIONAL_SECTIONS: Section[] = ['properties', 'discussions'];
const PANEL_SECTIONS: PanelSection[] = ['properties', 'discussions'];
const isPanelSection = (section: Section): section is PanelSection => section === 'properties' || section === 'discussions';

const defaultPropertyEntry = (id: string, order: number): PagePropertyLayout => ({
  id, mode: 'list', visibility: 'always', pinned: false, order,
});

function cellText(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'Empty';
  if (typeof value === 'boolean') return value ? '✓' : 'Empty';
  return String(value);
}

/** Notion-style full-page layout editor. Draft changes stay local until Apply. */
export function LayoutEditor({ page, database, pages, onCancel, onApply, onError }: Props): React.ReactElement {
  const base = normalizePageLayout((database?.viewConfig as Record<string, unknown> | undefined)?.layout ?? page.layout);
  const [draft, setDraft] = useState<PageLayout>(base);
  const [fullWidth, setFullWidth] = useState(page.fullWidth);
  const [smallText, setSmallText] = useState(page.smallText);
  const [locked, setLocked] = useState(page.locked);
  const [previewId, setPreviewId] = useState(page.id);
  const [rows, setRows] = useState<DatabaseRowRecord[]>([]);
  const [backlinkCount, setBacklinkCount] = useState<number | null>(null);
  const [applyMode, setApplyMode] = useState<'all' | 'page'>('all');
  const [applyOpen, setApplyOpen] = useState(false);
  const [selected, setSelected] = useState<Section | null>(null);
  const [dragging, setDragging] = useState<Section | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [panelPickerOpen, setPanelPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const applyWrapRef = useRef<HTMLDivElement>(null);
  const addWrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const previewRow = previewId.startsWith('row:') ? rows.find((row) => row.id === previewId.slice(4)) ?? null : null;
  const previewPage = previewRow?.pageId
    ? (pages.find((item) => item.id === previewRow.pageId) ?? page)
    : (pages.find((item) => item.id === previewId) ?? page);
  const previewTitle = previewRow ? String(previewRow.cells.title ?? previewRow.cells[database?.columns.find((column) => column.type === 'text')?.id ?? 'title'] ?? 'Untitled') : previewPage.title;

  // Real database rows for live property previews.
  useEffect(() => {
    if (!database) { setRows([]); return; }
    let cancelled = false;
    void api.databases.get(database.id)
      .then((detail) => { if (!cancelled) setRows(detail.rows); })
      .catch((error) => { if (!cancelled) onError(error instanceof Error ? error.message : String(error)); });
    return () => { cancelled = true; };
  }, [database?.id, onError]);

  // Open on a real row so the property group shows live values immediately.
  const autoPreviewedRef = useRef(false);
  useEffect(() => {
    if (autoPreviewedRef.current || !database || rows.length === 0) return;
    autoPreviewedRef.current = true;
    setPreviewId(`row:${rows[0]!.id}`);
  }, [database, rows]);

  // Real backlink count for the previewed page.
  useEffect(() => {
    let cancelled = false;
    setBacklinkCount(null);
    void api.backlinks(previewPage.id)
      .then((links) => { if (!cancelled) setBacklinkCount(links.length); })
      .catch(() => { if (!cancelled) setBacklinkCount(null); });
    return () => { cancelled = true; };
  }, [previewPage.id]);

  // Click-away for the apply menu, add-module menu and panel picker.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node;
      if (applyOpen && !applyWrapRef.current?.contains(target)) setApplyOpen(false);
      if (addMenuOpen && !addWrapRef.current?.contains(target)) setAddMenuOpen(false);
      if (panelPickerOpen && !panelRef.current?.contains(target)) setPanelPickerOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [applyOpen, addMenuOpen, panelPickerOpen]);

  // Escape closes the innermost surface, then the editor itself.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      // A Radix Select already handled this Escape (and unmounted its menu).
      if (event.defaultPrevented) return;
      if (applyOpen) { setApplyOpen(false); return; }
      if (addMenuOpen) { setAddMenuOpen(false); return; }
      if (panelPickerOpen) { setPanelPickerOpen(false); return; }
      if (selected) { setSelected(null); return; }
      onCancel();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [applyOpen, addMenuOpen, panelPickerOpen, selected, onCancel]);

  const change = <K extends keyof PageLayout>(key: K, value: PageLayout[K]): void => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const apply = async (): Promise<void> => {
    if (saving) return;
    setSaving(true);
    try {
      const patch: PagePatch = {
        fullWidth,
        smallText,
        locked,
        pageDiscussions: draft.discussions !== 'off',
        layoutPatch: draft,
      };
      const viewConfig = database && applyMode === 'all'
        ? { ...database.viewConfig, layout: draft }
        : undefined;
      await onApply(patch, viewConfig);
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
      setSaving(false);
    }
  };

  const moveSection = (target: Section): void => {
    if (!dragging || dragging === target) return;
    const next = [...draft.sections];
    const from = next.indexOf(dragging), to = next.indexOf(target);
    if (from < 0 || to < 0) return;
    next.splice(from, 1);
    next.splice(to, 0, dragging);
    change('sections', next);
    setDragging(null);
  };

  const moveSectionToPanel = (section: PanelSection): void => {
    if (!draft.sections.includes(section)) return;
    change('sections', draft.sections.filter((item) => item !== section));
    if (!draft.panelSections.includes(section)) change('panelSections', [...draft.panelSections, section]);
    setDragging(null);
  };
  const moveFromPanel = (section: PanelSection): void => {
    change('panelSections', draft.panelSections.filter((item) => item !== section));
    if (!draft.sections.includes(section)) change('sections', [...draft.sections, section]);
  };
  const removeSection = (section: Section): void => {
    if (!OPTIONAL_SECTIONS.includes(section)) return;
    change('sections', draft.sections.filter((item) => item !== section));
    change('panelSections', draft.panelSections.filter((item) => item !== section));
    setSelected((current) => current === section ? null : current);
  };
  const addSection = (section: Section): void => {
    if (!draft.sections.includes(section) && !(isPanelSection(section) && draft.panelSections.includes(section))) {
      change('sections', [...draft.sections, section]);
    }
  };

  /** Every real database column merged with its saved layout entry, in display order. */
  const orderedProperties = (): Array<{ column: DatabaseColumn; entry: PagePropertyLayout }> => {
    const saved = new Map(draft.properties.map((entry) => [entry.id, entry]));
    return (database?.columns ?? []).map((column, index) => ({
      column,
      entry: saved.get(column.id) ?? defaultPropertyEntry(column.id, index),
    })).sort((a, b) => a.entry.order - b.entry.order);
  };
  const applyProperties = (updater: (list: Array<{ column: DatabaseColumn; entry: PagePropertyLayout }>) => Array<{ column: DatabaseColumn; entry: PagePropertyLayout }>): void => {
    change('properties', updater(orderedProperties()).map(({ entry }, index) => ({ ...entry, order: index })));
  };
  const updateProperty = (id: string, patch: Partial<PagePropertyLayout>): void => {
    applyProperties((list) => list.map((item) => item.column.id === id ? { ...item, entry: { ...item.entry, ...patch } } : item));
  };
  const moveProperty = (id: string, direction: -1 | 1): void => {
    applyProperties((list) => {
      const index = list.findIndex((item) => item.column.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= list.length) return list;
      const next = [...list];
      [next[index], next[target]] = [next[target]!, next[index]!];
      return next;
    });
  };

  const availableSections = ALL_SECTIONS.filter((section) => !draft.sections.includes(section) && !(isPanelSection(section) && draft.panelSections.includes(section)));

  const optionToggle = (label: string, checked: boolean, onChange: () => void): React.ReactElement => (
    <label className="layout-option" key={label}>
      <span>{label}</span>
      <input type="checkbox" checked={checked} aria-label={label} onChange={onChange} />
      <span className={`appearance-switch ${checked ? 'is-on' : ''}`} aria-hidden="true"><span /></span>
    </label>
  );

  const renderSection = (section: Section): React.ReactElement => {
    const pinned = section === 'heading';
    return (
      <div
        key={section}
        className={`layout-section${selected === section ? ' is-selected' : ''}`}
        draggable={!pinned}
        onDragStart={() => { if (!pinned) setDragging(section); }}
        onDragOver={(event) => event.preventDefault()}
        onDrop={() => moveSection(section)}
        onClick={() => setSelected(section)}
      >
        <div className="layout-section-head">
          <span className="layout-drag-handle" aria-hidden="true">{pinned ? '·' : '⋮⋮'}</span>
          <strong>{SECTION_LABELS[section]}</strong>
          {pinned && <span className="layout-muted">Always first</span>}
          {OPTIONAL_SECTIONS.includes(section) && (
            <button type="button" className="layout-section-remove" aria-label={`Remove ${SECTION_LABELS[section]}`} title="Remove module"
              onClick={(event) => { event.stopPropagation(); removeSection(section); }}>×</button>
          )}
        </div>
        <div className="layout-section-body">
          {section === 'heading' && (
            <>
              <span className="layout-muted">{backlinkCount === null ? 'Counting backlinks…' : backlinkCount === 0 ? 'No backlinks' : `${backlinkCount} backlink${backlinkCount === 1 ? '' : 's'}`}</span>
              <span className="layout-page-title">{previewTitle || 'New page'}</span>
            </>
          )}
          {section === 'properties' && (
            <>
              {(database?.columns ?? []).length === 0 && <span className="layout-muted">No properties in this page.</span>}
              {orderedProperties().map(({ column, entry }) => (
                <div className="layout-property-line" key={column.id} data-property-id={column.id}>
                  <span>{draft.propertyIcons ? PROPERTY_GLYPHS[column.type] ?? '◆' : '·'} {column.name}</span>
                  <span className="layout-muted">{entry.visibility === 'alwaysHide' ? 'Hidden' : cellText(previewRow?.cells[column.id])}</span>
                </div>
              ))}
            </>
          )}
          {section === 'discussions' && <span className="layout-muted">💬 Add a comment…</span>}
          {section === 'content' && <span className="layout-muted">Empty</span>}
        </div>
      </div>
    );
  };

  const inspector = (): React.ReactElement => {
    if (!selected) {
      return (
        <aside className="layout-settings" aria-label="Page settings">
          <strong>Page settings</strong>
          <div className="layout-settings-group">Structure</div>
          <div className="layout-structure-cards" role="group" aria-label="Structure">
            {(['simple', 'tabbed'] as const).map((structure) => (
              <button key={structure} type="button" className={`layout-structure-card${draft.structure === structure ? ' is-selected' : ''}`}
                aria-pressed={draft.structure === structure} onClick={() => change('structure', structure)}>
                <span className={`layout-structure-glyph ${structure}`} aria-hidden="true"><i /><i /><i /></span>
                <small>{structure === 'simple' ? 'Simple' : 'Tabbed'}</small>
              </button>
            ))}
          </div>
          <div className="layout-settings-group">Options</div>
          {optionToggle('Inline comments', draft.inlineComments, () => change('inlineComments', !draft.inlineComments))}
          {optionToggle('Page discussions', draft.discussions !== 'off', () => change('discussions', draft.discussions !== 'off' ? 'off' : 'expanded'))}
          {optionToggle('Property icons', draft.propertyIcons, () => change('propertyIcons', !draft.propertyIcons))}
          {optionToggle('Full width', fullWidth, () => setFullWidth(!fullWidth))}
          {optionToggle('Database templates', draft.databaseTemplates, () => change('databaseTemplates', !draft.databaseTemplates))}
        </aside>
      );
    }
    return (
      <aside className="layout-settings" aria-label={`${SECTION_LABELS[selected]} settings`}>
        <button type="button" className="layout-settings-back" onClick={() => setSelected(null)}>← Page settings</button>
        <strong>{SECTION_LABELS[selected]}</strong>
        {selected === 'heading' && (
          <>
            <div className="layout-settings-group">Page</div>
            {optionToggle('Page icon', draft.showIcon, () => change('showIcon', !draft.showIcon))}
            {optionToggle('Page cover', draft.showCover, () => change('showCover', !draft.showCover))}
            {optionToggle('Page description', draft.showDescription, () => change('showDescription', !draft.showDescription))}
            <div className="layout-settings-group">Modules</div>
            <label className="layout-field"><span>Backlinks</span>
              <NotionSelect aria-label="Backlinks" value={draft.backlinks} onChange={(event) => change('backlinks', event.target.value as PageLayout['backlinks'])}>
                <option value="popover">Popover</option>
                <option value="expanded">Expanded</option>
                <option value="off">Off</option>
              </NotionSelect>
            </label>
            <label className="layout-field"><span>Subpages</span>
              <NotionSelect aria-label="Subpages" value={draft.subpages} onChange={(event) => change('subpages', event.target.value as PageLayout['subpages'])}>
                <option value="list">List</option>
                <option value="off">Off</option>
              </NotionSelect>
            </label>
          </>
        )}
        {selected === 'properties' && (
          <>
            <label className="layout-field"><span>Property display</span>
              <NotionSelect aria-label="Property display" value={draft.propertiesMode} onChange={(event) => change('propertiesMode', event.target.value as PageLayout['propertiesMode'])}>
                <option value="list">List</option>
                <option value="pinned">Pinned</option>
                <option value="hidden">Hidden</option>
              </NotionSelect>
            </label>
            <div className="layout-settings-group">Properties</div>
            {(database?.columns ?? []).length === 0 && <p className="layout-muted">No properties in this page.</p>}
            {orderedProperties().map(({ column, entry }, index, list) => (
              <div className="layout-property-row" key={column.id}>
                <span className="layout-property-name">{PROPERTY_GLYPHS[column.type] ?? '◆'} {column.name}</span>
                <NotionSelect aria-label={`Visibility for ${column.name}`} value={entry.visibility} onChange={(event) => updateProperty(column.id, { visibility: event.target.value as PagePropertyLayout['visibility'] })}>
                  <option value="always">Always show</option>
                  <option value="hideWhenEmpty">Hide when empty</option>
                  <option value="alwaysHide">Always hide</option>
                </NotionSelect>
                <button type="button" className={`layout-pin${entry.pinned ? ' is-active' : ''}`} aria-label={`${entry.pinned ? 'Unpin' : 'Pin'} ${column.name}`} aria-pressed={entry.pinned} title={entry.pinned ? 'Unpin from heading' : 'Pin to heading'} onClick={() => updateProperty(column.id, { pinned: !entry.pinned, mode: entry.pinned ? 'list' : 'pinned' })}>⚲</button>
                <button type="button" aria-label={`Move ${column.name} up`} disabled={index === 0} onClick={() => moveProperty(column.id, -1)}>↑</button>
                <button type="button" aria-label={`Move ${column.name} down`} disabled={index === list.length - 1} onClick={() => moveProperty(column.id, 1)}>↓</button>
              </div>
            ))}
            <button type="button" className="layout-panel-move" onClick={() => moveSectionToPanel('properties')} disabled={draft.panelSections.includes('properties')}>Move to side panel</button>
          </>
        )}
        {selected === 'discussions' && (
          <>
            <label className="layout-field"><span>Discussions</span>
              <NotionSelect aria-label="Discussions" value={draft.discussions} onChange={(event) => change('discussions', event.target.value as PageLayout['discussions'])}>
                <option value="expanded">Expanded</option>
                <option value="minimal">Minimal</option>
                <option value="off">Off</option>
              </NotionSelect>
            </label>
            <button type="button" className="layout-panel-move" onClick={() => moveSectionToPanel('discussions')} disabled={draft.panelSections.includes('discussions')}>Move to side panel</button>
          </>
        )}
        {selected === 'content' && (
          <>
            <div className="layout-settings-group">Page</div>
            {optionToggle('Full width', fullWidth, () => setFullWidth(!fullWidth))}
            {optionToggle('Small text', smallText, () => setSmallText(!smallText))}
            {optionToggle('Lock page', locked, () => setLocked(!locked))}
          </>
        )}
      </aside>
    );
  };

  return (
    <div className="layout-editor" role="dialog" aria-label="Layout editor">
      <header className="layout-editor-topbar">
        <strong className="layout-editor-title">{page.title || 'Untitled'}</strong>
        <label className="layout-preview-select">
          <span>Preview:</span>
          <NotionSelect value={previewId} aria-label="Preview page" onChange={(event) => setPreviewId(event.target.value)}>
            {pages.filter((item) => !item.hiddenInTree).slice(0, 100).map((item) => (
              <option key={item.id} value={item.id}>{item.title || 'Untitled'}</option>
            ))}
            {rows.filter((row) => row.pageId).slice(0, 100).map((row) => {
              const label = String(row.cells.title ?? row.cells[database?.columns.find((column) => column.type === 'text')?.id ?? 'title'] ?? 'Untitled');
              return <option key={`row-${row.id}`} value={`row:${row.id}`}>{`${label} (row)`}</option>;
            })}
          </NotionSelect>
        </label>
        <div className="layout-editor-actions">
          <button type="button" onClick={onCancel}>× Cancel</button>
          <div className="layout-apply-wrap" ref={applyWrapRef}>
            <button type="button" className="layout-apply" disabled={saving} onClick={() => void apply()}>
              ✓ {saving ? 'Applying…' : `Apply to ${applyMode === 'all' ? 'all pages' : 'this page'}`}
            </button>
            <button type="button" className="layout-apply-caret" aria-label="Apply options" aria-expanded={applyOpen} onClick={() => setApplyOpen((open) => !open)}>▾</button>
            {applyOpen && (
              <div className="layout-apply-menu" role="menu" aria-label="Apply options">
                <button type="button" role="menuitem" onClick={() => { setApplyMode('all'); setApplyOpen(false); }}>Apply to all pages</button>
                <button type="button" role="menuitem" onClick={() => { setApplyMode('page'); setApplyOpen(false); }}>Apply to this page</button>
              </div>
            )}
          </div>
        </div>
      </header>
      <div className="layout-editor-workspace">
        <div className="layout-editor-canvas">
          <p className="layout-editor-hint">Drag sections with ⋮⋮ to reorder. Select a section to edit its module.</p>
          {draft.sections.map(renderSection)}
          <div className="layout-add-wrap" ref={addWrapRef}>
            <button type="button" className="layout-add-module" aria-label="Add module" aria-haspopup="menu" aria-expanded={addMenuOpen}
              onClick={() => setAddMenuOpen((open) => !open)}>+</button>
            {addMenuOpen && (
              <div className="layout-add-menu" role="menu" aria-label="Add a module">
                {availableSections.length === 0
                  ? <span className="layout-muted" role="status">All modules added</span>
                  : availableSections.map((section) => (
                    <button type="button" role="menuitem" key={section} onClick={() => { addSection(section); setAddMenuOpen(false); }}>{SECTION_LABELS[section]}</button>
                  ))}
              </div>
            )}
          </div>
        </div>
        <div className="layout-add-panel" ref={panelRef}
          onDragOver={(event) => event.preventDefault()}
          onDrop={() => { if (dragging === 'properties' || dragging === 'discussions') moveSectionToPanel(dragging); }}
        >
          <button type="button" aria-expanded={panelPickerOpen} onClick={() => setPanelPickerOpen((open) => !open)}>+ Add to panel</button>
          {panelPickerOpen && (
            <div className="layout-panel-menu" role="menu" aria-label="Add to side panel">
              {PANEL_SECTIONS.map((section) => {
                const inPanel = draft.panelSections.includes(section);
                const available = draft.sections.includes(section);
                return (
                  <button type="button" role="menuitem" key={section} disabled={inPanel || !available}
                    onClick={() => { moveSectionToPanel(section); setPanelPickerOpen(false); }}>
                    {SECTION_LABELS[section]}{inPanel ? ' · already in panel' : !available ? ' · not on page' : ''}
                  </button>
                );
              })}
            </div>
          )}
          <p className="layout-muted">Drop a property group or discussion section here to place it in the side panel.</p>
          {draft.panelSections.map((section) => (
            <div className="layout-panel-item" key={section}>
              <span>{SECTION_LABELS[section]}</span>
              <button type="button" aria-label={`Move ${SECTION_LABELS[section]} back to the page`} title="Move back to the page" onClick={() => moveFromPanel(section)}>↩</button>
            </div>
          ))}
        </div>
        {inspector()}
      </div>
    </div>
  );
}
