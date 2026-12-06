import { useState } from 'react';
import type { DatabaseRecord, PageLayout, PagePatch, PageRecord } from '../../shared/types.js';
import { normalizePageLayout } from '../../shared/types.js';
import { NotionSelect } from './NotionSelect';

type Section = PageLayout['sections'][number];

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

/** Notion-style full-page layout editor. Draft changes stay local until Apply. */
export function LayoutEditor({ page, database, pages, onCancel, onApply, onError }: Props): React.ReactElement {
  const base = normalizePageLayout((database?.viewConfig as Record<string, unknown> | undefined)?.layout ?? page.layout);
  const [draft, setDraft] = useState<PageLayout>(base);
  const [fullWidth, setFullWidth] = useState(page.fullWidth);
  const [previewId, setPreviewId] = useState(page.id);
  const [applyMode, setApplyMode] = useState<'all' | 'page'>('all');
  const [applyOpen, setApplyOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [selected, setSelected] = useState<Section | null>(null);
  const [dragging, setDragging] = useState<Section | null>(null);
  const [saving, setSaving] = useState(false);
  const previewPage = pages.find((item) => item.id === previewId) ?? page;

  const change = <K extends keyof PageLayout>(key: K, value: PageLayout[K]): void => {
    setDraft((current) => ({ ...current, [key]: value }));
  };
  const toggle = (key: 'inlineComments' | 'propertyIcons' | 'databaseTemplates'): void => {
    change(key, !draft[key]);
  };

  const apply = async (): Promise<void> => {
    if (saving) return;
    setSaving(true);
    try {
      const patch: PagePatch = {
        fullWidth,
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

  const moveToPanel = (): void => {
    if (!dragging || (dragging !== 'properties' && dragging !== 'discussions')) return;
    const section = dragging;
    change('sections', draft.sections.filter((item) => item !== section));
    if (!draft.panelSections.includes(section)) change('panelSections', [...draft.panelSections, section]);
    setDragging(null);
  };
  const moveFromPanel = (section: 'properties' | 'discussions'): void => {
    change('panelSections', draft.panelSections.filter((item) => item !== section));
    if (!draft.sections.includes(section)) change('sections', [...draft.sections, section]);
  };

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
      </div>
      <div className="layout-section-body">
        {section === 'heading' && <><span className="layout-muted">No backlinks</span><span className="layout-page-title">{previewPage.title || 'New page'}</span></>}
        {section === 'properties' && (
          <>
            {(database?.columns ?? []).length === 0 && <span className="layout-muted">No properties in this page.</span>}
            {(database?.columns ?? []).map((column) => (
              <div className="layout-property-line" key={column.id}>
                <span>{draft.propertyIcons ? PROPERTY_GLYPHS[column.type] ?? '◆' : '·'} {column.name}</span>
                <span className="layout-muted">Empty</span>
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
          </NotionSelect>
        </label>
        <div className="layout-editor-actions">
          <button type="button" onClick={onCancel}>× Cancel</button>
          <div className="layout-apply-wrap">
            <button type="button" className="layout-apply" disabled={saving} onClick={() => void apply()}>
              ✓ {saving ? 'Applying…' : `Apply to ${applyMode === 'all' ? 'all pages' : 'this page'}`}
            </button>
            <button type="button" className="layout-apply-caret" aria-label="Apply options" aria-expanded={applyOpen} onClick={() => setApplyOpen((open) => !open)}>▾</button>
            {applyOpen && (
              <div className="layout-apply-menu" role="menu">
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
          <button type="button" className="layout-add-module" aria-label="Add module" title="Add module" onClick={() => {
            const missing = (['heading', 'properties', 'discussions', 'content'] as Section[]).find((item) => !draft.sections.includes(item));
            if (missing) change('sections', [...draft.sections, missing]);
          }}>+</button>
        </div>
        <div className={`layout-add-panel${panelOpen ? ' is-open' : ''}`}
          onDragOver={(event) => event.preventDefault()}
          onDrop={() => moveToPanel()}
        >
          <button type="button" onClick={() => setPanelOpen((open) => !open)}>+ Add to panel</button>
          {panelOpen && (
            <>
              <p className="layout-muted">Drop a property group or discussion section here to place it in the side panel.</p>
              {draft.panelSections.map((section) => (
                <div className="layout-panel-item" key={section}>
                  <span>{SECTION_LABELS[section]}</span>
                  <button type="button" aria-label={`Move ${SECTION_LABELS[section]} back to the page`} title="Move back to the page" onClick={() => moveFromPanel(section)}>↩</button>
                </div>
              ))}
            </>
          )}
        </div>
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
          {([
            ['inlineComments', 'Inline comments'],
            ['pageDiscussions', 'Page discussions'],
            ['propertyIcons', 'Property icons'],
            ['fullWidth', 'Full width'],
            ['databaseTemplates', 'Database templates'],
          ] as Array<['inlineComments' | 'pageDiscussions' | 'propertyIcons' | 'fullWidth' | 'databaseTemplates', string]>).map(([key, label]) => {
            const checked = key === 'pageDiscussions' ? draft.discussions !== 'off'
              : key === 'fullWidth' ? fullWidth
                : Boolean(draft[key]);
            return (
              <label className="layout-option" key={label}>
                <span>{label}</span>
                <input type="checkbox" checked={checked} aria-label={label} onChange={() => {
                  if (key === 'pageDiscussions') change('discussions', checked ? 'off' : 'expanded');
                  else if (key === 'fullWidth') setFullWidth(!checked);
                  else toggle(key);
                }} />
                <span className={`appearance-switch ${checked ? 'is-on' : ''}`} aria-hidden="true"><span /></span>
              </label>
            );
          })}
        </aside>
      </div>
    </div>
  );
}
