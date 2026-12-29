import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Plus, Search } from 'lucide-react';
import type { DatabaseColumn, DatabaseColumnType, DatabaseRecord, DatabaseRowRecord, PageLayout, PagePatch, PagePropertyLayout, PageRecord } from '../../shared/types.js';
import { normalizePageLayout } from '../../shared/types.js';
import { api } from '../api';
import { WorkspaceSelect } from './WorkspaceSelect';
import { WorkspacePopover } from './RadixUI';
import { PageCoverSurface, PageIcon } from './PageIcon';
import { shouldAutoFocusInput } from '../viewport';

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

const CREATABLE_PROPERTY_TYPES: Array<{ type: DatabaseColumnType; label: string }> = [
  { type: 'text', label: 'Text' },
  { type: 'number', label: 'Number' },
  { type: 'select', label: 'Select' },
  { type: 'multiSelect', label: 'Multi-select' },
  { type: 'date', label: 'Date' },
  { type: 'checkbox', label: 'Checkbox' },
  { type: 'url', label: 'URL' },
  { type: 'filesMedia', label: 'Files & media' },
];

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
  const base = normalizePageLayout(page.layout ?? (database?.viewConfig as Record<string, unknown> | undefined)?.layout);
  const [draft, setDraft] = useState<PageLayout>(base);
  const [fullWidth, setFullWidth] = useState(page.fullWidth);
  const [smallText, setSmallText] = useState(page.smallText);
  const [locked, setLocked] = useState(page.locked);
  const [previewId, setPreviewId] = useState(page.id);
  const [rows, setRows] = useState<DatabaseRowRecord[]>([]);
  const [backlinkCount, setBacklinkCount] = useState<number | null>(null);
  const [applyMode, setApplyMode] = useState<'all' | 'page'>('page');
  const [applyOpen, setApplyOpen] = useState(false);
  const [selected, setSelected] = useState<Section | null>(null);
  const [dragging, setDragging] = useState<Section | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [addQuery, setAddQuery] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewQuery, setPreviewQuery] = useState('');
  const [panelPickerOpen, setPanelPickerOpen] = useState(false);
  const [panelQuery, setPanelQuery] = useState('');
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [createdColumns, setCreatedColumns] = useState<DatabaseColumn[]>([]);
  const [saving, setSaving] = useState(false);
  const previewRow = previewId.startsWith('row:') ? rows.find((row) => row.id === previewId.slice(4)) ?? null : null;
  const previewPage = previewRow?.pageId
    ? (pages.find((item) => item.id === previewRow.pageId) ?? page)
    : (pages.find((item) => item.id === previewId) ?? page);
  // Columns created from the panel picker live in the database immediately but
  // the editor's database prop is a snapshot; merge them for live previews.
  const allColumns = useMemo(() => {
    const base = database?.columns ?? [];
    return [...base, ...createdColumns.filter((column) => !base.some((item) => item.id === column.id))];
  }, [database?.columns, createdColumns]);
  const previewTitle = previewRow ? String(previewRow.cells.title ?? previewRow.cells[allColumns.find((column) => column.type === 'text')?.id ?? 'title'] ?? 'Untitled') : previewPage.title;
  const previewLabel = previewRow ? `${previewTitle || 'Untitled'} (row)` : previewPage.title || 'Untitled';
  const previewOptions = useMemo(() => {
    const needle = previewQuery.trim().toLowerCase();
    const list = [
      ...pages.filter((item) => !item.hiddenInTree).map((item) => ({ id: item.id, label: item.title || 'Untitled', icon: item.icon })),
      ...rows.filter((row) => row.pageId).map((row) => ({
        id: `row:${row.id}`,
        label: `${String(row.cells.title ?? row.cells[allColumns.find((column) => column.type === 'text')?.id ?? 'title'] ?? 'Untitled')} (row)`,
        icon: '🗂️',
      })),
    ];
    return needle ? list.filter((option) => option.label.toLowerCase().includes(needle)) : list;
  }, [allColumns, pages, previewQuery, rows]);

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

  // Escape closes the innermost surface, then the editor itself. Radix menus own
  // their own Escape (they call preventDefault), so already-handled events are skipped.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      if (event.defaultPrevented) return;
      if (selected) { setSelected(null); return; }
      onCancel();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [selected, onCancel]);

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

  /** Add an existing database property to the page or the side panel. */
  const useExistingProperty = (column: DatabaseColumn, target: 'page' | 'panel' = 'panel'): void => {
    setDraft((current) => ({
      ...current,
      properties: current.properties.some((entry) => entry.id === column.id)
        ? current.properties
        : [...current.properties, defaultPropertyEntry(column.id, current.properties.length)],
      sections: target === 'page'
        ? (current.sections.includes('properties') ? current.sections : [...current.sections, 'properties'])
        : current.sections.filter((section) => section !== 'properties'),
      panelSections: target === 'panel'
        ? (current.panelSections.includes('properties') ? current.panelSections : [...current.panelSections, 'properties'])
        : current.panelSections.filter((section) => section !== 'properties'),
    }));
    setPanelPickerOpen(false);
    setAddMenuOpen(false);
  };

  /** Create a real database property, then surface it on the page or side panel. */
  const createProperty = async (type: DatabaseColumnType, label: string, target: 'page' | 'panel' = 'panel'): Promise<void> => {
    if (!database) { onError('Properties can only be created for a database page.'); return; }
    const existing = allColumns;
    let name = label;
    for (let suffix = 2; existing.some((column) => column.name === name); suffix += 1) name = `${label} ${suffix}`;
    const id = `prop_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const column: DatabaseColumn = { id, name, type };
    try {
      await api.databases.updateColumns(database.id, [...existing, column], database.updatedAt);
      setCreatedColumns((current) => [...current, column]);
      setDraft((current) => ({
        ...current,
        properties: [...current.properties, defaultPropertyEntry(id, current.properties.length)],
        sections: target === 'page'
          ? (current.sections.includes('properties') ? current.sections : [...current.sections, 'properties'])
          : current.sections.filter((section) => section !== 'properties'),
        panelSections: target === 'panel'
          ? (current.panelSections.includes('properties') ? current.panelSections : [...current.panelSections, 'properties'])
          : current.panelSections.filter((section) => section !== 'properties'),
      }));
      setPanelPickerOpen(false);
      setAddMenuOpen(false);
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };

  /** Every real database column merged with its saved layout entry, in display order. */
  const orderedProperties = (): Array<{ column: DatabaseColumn; entry: PagePropertyLayout }> => {
    const saved = new Map(draft.properties.map((entry) => [entry.id, entry]));
    return allColumns.map((column, index) => ({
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

  const panelFilter = panelQuery.trim().toLowerCase();
  const matchingPanelSections = PANEL_SECTIONS.filter((section) => SECTION_LABELS[section].toLowerCase().includes(panelFilter));
  const matchingColumns = allColumns.filter((column) => `${column.name} ${column.type}`.toLowerCase().includes(panelFilter));
  const matchingPropertyTypes = CREATABLE_PROPERTY_TYPES.filter((entry) => entry.label.toLowerCase().includes(panelFilter));
  const addFilter = addQuery.trim().toLowerCase();
  const addSections = availableSections.filter((section) => SECTION_LABELS[section].toLowerCase().includes(addFilter));
  const addColumns = allColumns.filter((column) => `${column.name} ${column.type}`.toLowerCase().includes(addFilter) && !draft.properties.some((entry) => entry.id === column.id));
  const addTypes = CREATABLE_PROPERTY_TYPES.filter((entry) => entry.label.toLowerCase().includes(addFilter));
  const canvasSections = draft.sections.filter((section) => section !== 'discussions' || draft.discussions !== 'off');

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
              {draft.showIcon && previewPage.icon && (
                <div className="layout-heading-icon"><PageIcon name={previewPage.icon} size={32} /></div>
              )}
              {draft.backlinks !== 'off' && (
                <span className="layout-muted">{backlinkCount === null ? 'Counting backlinks…' : backlinkCount === 0 ? 'No backlinks' : `${backlinkCount} backlink${backlinkCount === 1 ? '' : 's'}`}</span>
              )}
              <span className="layout-page-title">{previewTitle || 'New page'}</span>
              {draft.structure === 'tabbed' && (
                <div className="layout-wireframe-tabs" aria-hidden="true">
                  <span className="is-active">📄 Content</span>
                  <span>Properties</span>
                  <span>Discussions</span>
                </div>
              )}
            </>
          )}
          {section === 'properties' && (
            <>
              {allColumns.length === 0 && <span className="layout-muted">No properties in this page.</span>}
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
          <label className="layout-field"><span>Inline comments</span>
            <WorkspaceSelect
              aria-label="Inline comments"
              value={draft.inlineCommentsMode ?? (draft.inlineComments ? 'default' : 'off')}
              onChange={(event) => {
                const mode = event.target.value as 'default' | 'minimal' | 'off';
                setDraft((current) => ({ ...current, inlineCommentsMode: mode, inlineComments: mode !== 'off' }));
              }}
            >
              <option value="default">Default</option>
              <option value="minimal">Minimal</option>
              <option value="off">Off</option>
            </WorkspaceSelect>
          </label>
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
              <WorkspaceSelect aria-label="Backlinks" value={draft.backlinks} onChange={(event) => change('backlinks', event.target.value as PageLayout['backlinks'])}>
                <option value="popover">Popover</option>
                <option value="expanded">Expanded</option>
                <option value="off">Off</option>
              </WorkspaceSelect>
            </label>
            <label className="layout-field"><span>Subpages</span>
              <WorkspaceSelect aria-label="Subpages" value={draft.subpages} onChange={(event) => change('subpages', event.target.value as PageLayout['subpages'])}>
                <option value="list">List</option>
                <option value="off">Off</option>
              </WorkspaceSelect>
            </label>
          </>
        )}
        {selected === 'properties' && (
          <>
            <label className="layout-field"><span>Property display</span>
              <WorkspaceSelect aria-label="Property display" value={draft.propertiesMode} onChange={(event) => change('propertiesMode', event.target.value as PageLayout['propertiesMode'])}>
                <option value="list">List</option>
                <option value="pinned">Pinned</option>
                <option value="hidden">Hidden</option>
              </WorkspaceSelect>
            </label>
            <div className="layout-settings-group">Properties</div>
            {allColumns.length === 0 && <p className="layout-muted">No properties in this page.</p>}
            {orderedProperties().map(({ column, entry }, index, list) => (
              <div className="layout-property-row" key={column.id}>
                <span className="layout-property-name">{PROPERTY_GLYPHS[column.type] ?? '◆'} {column.name}</span>
                <WorkspaceSelect aria-label={`Visibility for ${column.name}`} value={entry.visibility} onChange={(event) => updateProperty(column.id, { visibility: event.target.value as PagePropertyLayout['visibility'] })}>
                  <option value="always">Always show</option>
                  <option value="hideWhenEmpty">Hide when empty</option>
                  <option value="alwaysHide">Always hide</option>
                </WorkspaceSelect>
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
              <WorkspaceSelect aria-label="Discussions" value={draft.discussions} onChange={(event) => change('discussions', event.target.value as PageLayout['discussions'])}>
                <option value="expanded">Expanded</option>
                <option value="minimal">Minimal</option>
                <option value="off">Off</option>
              </WorkspaceSelect>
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
        <div className="layout-editor-title-stack">
          <span className="layout-editor-title-line">
            <PageIcon name={page.icon} size={18} />
            <strong className="layout-editor-title">{page.title || 'Untitled'}</strong>
          </span>
          <WorkspacePopover
            open={previewOpen}
            onOpenChange={(open) => { setPreviewOpen(open); if (!open) setPreviewQuery(''); }}
            className="layout-preview-popover"
            role="dialog"
            ariaLabel="Preview page"
            mobileSheet
            trigger={<button type="button" className="layout-preview-trigger" aria-label="Preview page" aria-expanded={previewOpen}><span>Preview:</span> <b>{previewLabel}</b> <ChevronDown size={12} aria-hidden="true" /></button>}
          >
            <div className="layout-preview-search">
              <Search size={13} aria-hidden="true" />
              <input autoFocus={shouldAutoFocusInput()} value={previewQuery} onChange={(event) => setPreviewQuery(event.target.value)} placeholder="Search pages…" aria-label="Search preview pages" />
            </div>
            <div className="layout-preview-list" role="listbox" aria-label="Preview pages">
              {previewOptions.slice(0, 80).map((option) => (
                <button type="button" role="option" aria-selected={option.id === previewId} key={option.id} onClick={() => { setPreviewId(option.id); setPreviewOpen(false); }}>
                  <PageIcon name={option.icon} size={15} />
                  <span>{option.label}</span>
                </button>
              ))}
              {previewOptions.length === 0 && <span className="layout-muted">No matching pages.</span>}
            </div>
          </WorkspacePopover>
        </div>
        <div className="layout-editor-actions">
          <button type="button" onClick={onCancel}>× Cancel</button>
          <div className="layout-apply-wrap">
            <button type="button" className="layout-apply" disabled={saving} onClick={() => void apply()}>
              ✓ {saving ? 'Applying…' : applyMode === 'page' ? 'Apply to this page only' : 'Apply to all pages'}
            </button>
            <WorkspacePopover
              open={applyOpen}
              onOpenChange={setApplyOpen}
              className="layout-apply-menu"
              role="menu"
              ariaLabel="Apply options"
              trigger={<button type="button" className="layout-apply-caret" aria-label="Apply options" aria-expanded={applyOpen}>▾</button>}
            >
              <button type="button" role="menuitem" className={applyMode === 'page' ? 'is-selected' : ''} onClick={() => { setApplyMode('page'); setApplyOpen(false); }}>
                <span>Apply to this page only</span>
                {applyMode === 'page' && <Check size={13} aria-hidden="true" />}
              </button>
              <button type="button" role="menuitem" className={applyMode === 'all' ? 'is-selected' : ''} onClick={() => { setApplyMode('all'); setApplyOpen(false); }}>
                <span>Apply to all pages</span>
                {applyMode === 'all' && <Check size={13} aria-hidden="true" />}
              </button>
            </WorkspacePopover>
          </div>
        </div>
      </header>
      <div className="layout-editor-workspace">
        <div className={`layout-editor-canvas${addMenuOpen ? ' is-drop-preview' : ''}${fullWidth ? ' is-full-width-canvas' : ''}`}>
          {previewPage.cover && draft.showCover && (
            <div className="layout-cover-banner" aria-hidden="true">
              <PageCoverSurface cover={previewPage.cover} coverPosition={previewPage.coverPosition} />
            </div>
          )}
          <div className={`layout-wireframe ${fullWidth ? 'is-full-width' : ''}`}>
            <p className="layout-editor-hint">Drag sections with ⋮⋮ to reorder. Select a section to edit its module.</p>
            {canvasSections.map(renderSection)}
            {addMenuOpen && <div className="layout-drop-slot" aria-hidden="true" />}
            <div className="layout-add-wrap">
              <WorkspacePopover
                open={addMenuOpen}
                onOpenChange={(open) => { setAddMenuOpen(open); if (!open) setAddQuery(''); }}
                className="layout-add-menu layout-panel-menu"
                role="menu"
                ariaLabel="Add a module"
                trigger={<button type="button" className="layout-add-module" aria-label="Add module" aria-haspopup="menu" aria-expanded={addMenuOpen}>+</button>}
              >
                <div className="layout-picker-title">Add to page</div>
                <div className="layout-panel-search">
                  <Search size={13} aria-hidden="true" />
                  <input value={addQuery} onChange={(event) => setAddQuery(event.target.value)} placeholder="Search..." aria-label="Search page items" />
                </div>
                {addSections.length > 0 && (
                  <div className="layout-panel-group" role="group" aria-label="Page modules">
                    <span className="layout-panel-group-label">Page modules</span>
                    {addSections.map((section) => (
                      <button type="button" role="menuitem" key={section} onClick={() => { addSection(section); setAddMenuOpen(false); }}>
                        <span className="layout-property-glyph" aria-hidden="true">{section === 'discussions' ? '💬' : '▤'}</span>
                        <span className="layout-panel-item-stack">
                          <span className="layout-panel-item-name">{SECTION_LABELS[section]}</span>
                          <small>Page module</small>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {database && addColumns.length > 0 && (
                  <div className="layout-panel-group" role="group" aria-label="Use an existing property">
                    <span className="layout-panel-group-label">Use an existing property</span>
                    {addColumns.map((column) => (
                      <button type="button" role="menuitem" key={column.id} onClick={() => useExistingProperty(column, 'page')}>
                        <span className="layout-property-glyph" aria-hidden="true">{PROPERTY_GLYPHS[column.type] ?? '◆'}</span>
                        <span className="layout-panel-item-stack">
                          <span className="layout-panel-item-name">{column.name}</span>
                          <small>{column.type}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {database && addTypes.length > 0 && (
                  <div className="layout-panel-group" role="group" aria-label="Create new property">
                    <span className="layout-panel-group-label">Create new property</span>
                    {addTypes.map((entry) => (
                      <button type="button" role="menuitem" key={entry.type} onClick={() => void createProperty(entry.type, entry.label, 'page')}>
                        <span className="layout-property-glyph" aria-hidden="true">{PROPERTY_GLYPHS[entry.type] ?? '◆'}</span>
                        <span className="layout-panel-item-name">{entry.label}</span>
                        <Plus size={12} aria-hidden="true" className="layout-panel-item-plus" />
                      </button>
                    ))}
                  </div>
                )}
                {addSections.length === 0 && (!database || (addColumns.length === 0 && addTypes.length === 0)) && (
                  <span className="layout-muted" role="status">No matching items.</span>
                )}
              </WorkspacePopover>
            </div>
          </div>
        </div>
        <div className={`layout-add-panel${panelCollapsed ? ' is-collapsed' : ''}${panelPickerOpen ? ' is-drop-preview' : ''}`}
          onDragOver={(event) => event.preventDefault()}
          onDrop={() => { if (dragging === 'properties' || dragging === 'discussions') moveSectionToPanel(dragging); }}
        >
          <button type="button" className="layout-panel-collapse" aria-label={panelCollapsed ? 'Expand side panel' : 'Collapse side panel'}
            aria-expanded={!panelCollapsed} onClick={() => setPanelCollapsed((value) => !value)}>{panelCollapsed ? '«' : '»'}</button>
          <WorkspacePopover
            open={panelPickerOpen}
            onOpenChange={(open) => { setPanelPickerOpen(open); if (!open) setPanelQuery(''); }}
            className="layout-panel-menu"
            role="menu"
            ariaLabel="Add to side panel"
            trigger={<button type="button" className="layout-panel-add" aria-expanded={panelPickerOpen}>+ Add to panel</button>}
          >
            <div className="layout-picker-title">Add to panel</div>
            <div className="layout-panel-search">
              <Search size={13} aria-hidden="true" />
              <input value={panelQuery} onChange={(event) => setPanelQuery(event.target.value)} placeholder="Search..." aria-label="Search panel items" />
            </div>
            {matchingPanelSections.length > 0 && (
              <div className="layout-panel-group" role="group" aria-label="Page modules">
                <span className="layout-panel-group-label">Page modules</span>
                {matchingPanelSections.map((section) => {
                  const inPanel = draft.panelSections.includes(section);
                  const available = draft.sections.includes(section);
                  return (
                    <button type="button" role="menuitem" key={section} disabled={inPanel || !available}
                      onClick={() => { moveSectionToPanel(section); setPanelPickerOpen(false); }}>
                      <span className="layout-property-glyph" aria-hidden="true">{section === 'discussions' ? '💬' : '▤'}</span>
                      <span className="layout-panel-item-stack">
                        <span className="layout-panel-item-name">{SECTION_LABELS[section]}</span>
                        <small>{inPanel ? 'Already in panel' : !available ? 'Not on page' : 'Move to side panel'}</small>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            {database && matchingColumns.length > 0 && (
              <div className="layout-panel-group" role="group" aria-label="Use an existing property">
                <span className="layout-panel-group-label">Use an existing property</span>
                {matchingColumns.map((column) => (
                  <button type="button" role="menuitem" key={column.id} onClick={() => useExistingProperty(column)}>
                    <span className="layout-property-glyph" aria-hidden="true">{PROPERTY_GLYPHS[column.type] ?? '◆'}</span>
                    <span className="layout-panel-item-stack">
                      <span className="layout-panel-item-name">{column.name}</span>
                      <small>{column.type}</small>
                    </span>
                  </button>
                ))}
              </div>
            )}
            {database && matchingPropertyTypes.length > 0 && (
              <div className="layout-panel-group" role="group" aria-label="Create new property">
                <span className="layout-panel-group-label">Create new property</span>
                {matchingPropertyTypes.map((entry) => (
                  <button type="button" role="menuitem" key={entry.type} onClick={() => void createProperty(entry.type, entry.label)}>
                    <span className="layout-property-glyph" aria-hidden="true">{PROPERTY_GLYPHS[entry.type] ?? '◆'}</span>
                    <span className="layout-panel-item-name">{entry.label}</span>
                    <Plus size={12} aria-hidden="true" className="layout-panel-item-plus" />
                  </button>
                ))}
              </div>
            )}
            {matchingPanelSections.length === 0 && (!database || (matchingColumns.length === 0 && matchingPropertyTypes.length === 0)) && (
              <span className="layout-muted" role="status">No matching properties.</span>
            )}
          </WorkspacePopover>
          {panelPickerOpen && <div className="layout-panel-drop-slot" aria-hidden="true" />}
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
