import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { DatabaseRecord, PageLayout, PagePatch, PagePropertyLayout, PageRecord, PageFontStyle, PropertyDisplayMode, PropertyVisibility } from '../../shared/types.js';
import { normalizePageLayout } from '../../shared/types.js';

interface Props {
  page: PageRecord;
  database: DatabaseRecord | null;
  style: React.CSSProperties;
  onClose: () => void;
  onPageChange: (patch: PagePatch) => Promise<void>;
  onDatabaseChange: (viewConfig: Record<string, unknown>) => Promise<void>;
}

const FONTS: Array<{ id: PageFontStyle; label: string }> = [
  { id: 'default', label: 'Default' }, { id: 'serif', label: 'Serif' }, { id: 'mono', label: 'Mono' },
];
const MODES: Array<{ id: PropertyDisplayMode; label: string }> = [
  { id: 'list', label: 'List' }, { id: 'pinned', label: 'Pinned to top' }, { id: 'hidden', label: 'Hidden' },
];
const VISIBILITIES: Array<{ id: PropertyVisibility; label: string }> = [
  { id: 'always', label: 'Always show' }, { id: 'hideWhenEmpty', label: 'Hide when empty' }, { id: 'alwaysHide', label: 'Always hide' },
];

/** Notion-style Customize layout sheet, local-first: pages in SQLite, database
 *  layout in the database viewConfig so every row inherits the same settings. */
export function CustomizeLayoutPanel({ page, database, style, onClose, onPageChange, onDatabaseChange }: Props): React.ReactElement {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const enqueue = (operation: () => Promise<void>): void => {
    queueRef.current = queueRef.current.then(operation, () => operation());
  };
  const pageLayout = normalizePageLayout(page.layout);
  const databaseLayout = normalizePageLayout((database?.viewConfig as Record<string, unknown> | undefined)?.layout);
  const activeLayout = database ? databaseLayout : pageLayout;

  useEffect(() => {
    const onPointerDown = (event: PointerEvent): void => {
      if (!panelRef.current?.contains(event.target as Node)) closeRef.current();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') { event.preventDefault(); closeRef.current(); }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const savePage = (patch: Partial<PageLayout>, extra: Partial<PagePatch> = {}): void => {
    enqueue(() => onPageChange({ ...extra, layoutPatch: patch }));
  };
  const saveDatabase = (patch: Partial<PageLayout>): void => {
    if (!database) return;
    enqueue(() => onDatabaseChange({ ...database.viewConfig, layout: { ...databaseLayout, ...patch } }));
  };
  const saveBoth = (patch: Partial<PageLayout>, extra: Partial<PagePatch> = {}): void => {
    savePage(patch, extra);
    if (database) saveDatabase(patch);
  };

  const propertyRules = (): PagePropertyLayout[] => {
    const rules = new Map(activeLayout.properties.map((item) => [item.id, item]));
    return (database?.columns ?? []).map((column, index) => rules.get(column.id) ?? {
      id: column.id, mode: 'list', visibility: 'always', pinned: false, order: index,
    });
  };
  const saveProperties = (properties: PagePropertyLayout[]): void => {
    saveBoth({ properties });
  };

  const toggleRow = (label: string, checked: boolean, onChange: () => void, testId: string): React.ReactElement => (
    <button type="button" key={testId} className="appearance-row" role="switch" aria-checked={checked} aria-label={label} onClick={onChange}>
      <span>{label}</span><span className={`appearance-switch ${checked ? 'is-on' : ''}`}><span /></span>
    </button>
  );
  const selectRow = (label: string, value: string, options: Array<{ id: string; label: string }>, onChange: (value: string) => void): React.ReactElement => (
    <label className="layout-select-row" key={label}>
      <span>{label}</span>
      <select value={value} aria-label={label} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
      </select>
    </label>
  );

  return createPortal(
    <div ref={panelRef} className="customize-layout-panel" style={style} role="dialog" aria-label="Customize layout">
      <div className="customize-layout-title"><strong>Customize layout</strong><button type="button" aria-label="Close customize layout" onClick={onClose}>×</button></div>
      <div className="customize-layout-scroll">
        <div className="appearance-section-title">Page header &amp; typography</div>
        <div className="font-style-grid" role="group" aria-label="Font style">
          {FONTS.map((font) => (
            <button type="button" key={font.id} className={`font-style-tile font-${font.id} ${page.fontStyle === font.id ? 'is-selected' : ''}`}
              aria-pressed={page.fontStyle === font.id} onClick={() => enqueue(() => onPageChange({ fontStyle: font.id }))}>
              <span>Ag</span><small>{font.label}</small>
            </button>
          ))}
        </div>
        {toggleRow('Full width', page.fullWidth, () => void onPageChange({ fullWidth: !page.fullWidth }), 'fullWidth')}
        {toggleRow('Small text', page.smallText, () => void onPageChange({ smallText: !page.smallText }), 'smallText')}
        {toggleRow('Page lock', page.locked, () => void onPageChange({ locked: !page.locked }), 'locked')}
        {toggleRow('Icon', pageLayout.showIcon, () => savePage({ showIcon: !pageLayout.showIcon }), 'showIcon')}
        {toggleRow('Cover', pageLayout.showCover, () => savePage({ showCover: !pageLayout.showCover }), 'showCover')}
        {toggleRow('Description', pageLayout.showDescription, () => savePage({ showDescription: !pageLayout.showDescription }), 'showDescription')}

        <div className="appearance-section-title">Properties</div>
        {selectRow('Display', activeLayout.propertiesMode, MODES, (value) => saveBoth({ propertiesMode: value as PropertyDisplayMode }))}
        {database ? (
          <>
            <p className="layout-note">These rules apply to every item in this database.</p>
            {propertyRules().map((rule, index) => (
              <div className="layout-property-row" key={rule.id} data-property-id={rule.id}>
                <span className="layout-property-name">{database.columns.find((column) => column.id === rule.id)?.name ?? rule.id}</span>
                <select value={rule.visibility} aria-label={`${rule.id} visibility`} onChange={(event) => {
                  const properties = propertyRules().map((item) => item.id === rule.id
                    ? { ...item, visibility: event.target.value as PropertyVisibility } : item);
                  saveProperties(properties);
                }}>
                  {VISIBILITIES.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                </select>
                <button type="button" aria-label={`Pin ${rule.id}`} aria-pressed={rule.pinned === true}
                  className={rule.pinned ? 'is-active' : ''} onClick={() => saveProperties(propertyRules().map((item) => item.id === rule.id ? { ...item, pinned: !item.pinned } : item))}>⌖</button>
                <button type="button" aria-label={`Move ${rule.id} up`} disabled={index === 0} onClick={() => {
                  const properties = propertyRules();
                  const previous = properties[index - 1]!;
                  properties[index - 1] = { ...rule, order: previous.order };
                  properties[index] = { ...previous, order: rule.order };
                  saveProperties(properties);
                }}>↑</button>
                <button type="button" aria-label={`Move ${rule.id} down`} disabled={index === propertyRules().length - 1} onClick={() => {
                  const properties = propertyRules();
                  const next = properties[index + 1]!;
                  properties[index + 1] = { ...rule, order: next.order };
                  properties[index] = { ...next, order: rule.order };
                  saveProperties(properties);
                }}>↓</button>
              </div>
            ))}
          </>
        ) : <p className="layout-note">Add a database to this page to configure property rules.</p>}

        <div className="appearance-section-title">Page modules</div>
        {selectRow('Page discussions', activeLayout.discussions, [
          { id: 'expanded', label: 'Expanded' }, { id: 'minimal', label: 'Minimal' }, { id: 'off', label: 'Off' },
        ], (value) => saveBoth({ discussions: value as PageLayout['discussions'] }, { pageDiscussions: value !== 'off' }))}
        {selectRow('Backlinks', activeLayout.backlinks, [
          { id: 'popover', label: 'Show in popover' }, { id: 'expanded', label: 'Expanded' }, { id: 'off', label: 'Off' },
        ], (value) => saveBoth({ backlinks: value as PageLayout['backlinks'] }, { showBacklinks: value !== 'off' }))}
        {selectRow('Subpages', activeLayout.subpages, [
          { id: 'list', label: 'Show list' }, { id: 'off', label: 'Off' },
        ], (value) => savePage({ subpages: value as PageLayout['subpages'] }))}
      </div>
    </div>,
    document.body,
  );
}
