import { useState } from 'react';
import { Check, ChevronRight, Plus, Trash2, X } from 'lucide-react';
import type { DatabaseColumn, DatabaseDetail, DatabaseViewType } from '../../../shared/types.js';
import type { SavedDatabaseView } from '../database-shared';
import { FILTER_OPERATOR_LABELS, VIEW_ICONS, filterOperators } from '../database-shared';
import type { ConditionalColorRule } from '../database-shared';
import { TEXT_BACKGROUNDS, currentThemeHex } from '../text-colors';
import { NotionSelect } from '../NotionSelect';
import { PropertyVisibilityPanel } from './PropertyVisibilityPanel';

const LAYOUT_TYPES: Array<{ type: DatabaseViewType; label: string }> = [
  { type: 'table', label: 'Table' },
  { type: 'board', label: 'Board' },
  { type: 'timeline', label: 'Timeline' },
  { type: 'calendar', label: 'Calendar' },
  { type: 'list', label: 'List' },
  { type: 'gallery', label: 'Gallery' },
  { type: 'feed', label: 'Feed' },
];

export interface ViewSettingsPanelProps {
  view: SavedDatabaseView;
  database: DatabaseDetail['database'];
  hiddenColumnIds: ReadonlySet<string>;
  orderedColumns: DatabaseColumn[];
  conditionalColors: ConditionalColorRule[];
  feedVisibleColumns: DatabaseColumn[];
  onClose: () => void;
  onRenameView: (name: string) => void;
  onUpdateView: (patch: Partial<SavedDatabaseView>) => void;
  onUpdateConfig: (patch: Record<string, unknown>) => void;
  onUpdateConditionalColors: (next: ConditionalColorRule[]) => void;
  onAddConditionalColor: () => void;
  onToggleHiddenColumn: (columnId: string, hidden: boolean) => void;
  onHideAllColumns: () => void;
  onShowAllColumns: () => void;
  onReorderColumns: (activeId: string, overId: string) => void;
  initialPanel?: 'main' | 'properties';
}

function ToggleRow({
  label, checked, onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}): React.ReactElement {
  return (
    <label className="view-settings-toggle">
      <span>{label}</span>
      <input type="checkbox" role="switch" aria-label={label} checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span className="view-settings-switch" aria-hidden="true" />
    </label>
  );
}

/**
 * Notion `View settings` panel: view name, layout switcher, per-view toggles,
 * grouping/peek/card options, property visibility and conditional color.
 * Rendered as a wide Radix popover so it never blocks the database.
 */
export function ViewSettingsPanel(props: ViewSettingsPanelProps): React.ReactElement {
  const {
    view, database, hiddenColumnIds, orderedColumns, conditionalColors, feedVisibleColumns,
    onClose, onRenameView, onUpdateView, onUpdateConfig, onUpdateConditionalColors, onAddConditionalColor,
    onToggleHiddenColumn, onHideAllColumns, onShowAllColumns, onReorderColumns, initialPanel = 'main',
  } = props;
  const [panel, setPanel] = useState<'main' | 'properties'>(initialPanel);
  const config = view.config as {
    groupBy?: string; peekMode?: string; cardPreview?: string; cardSize?: string; showPageIcon?: boolean;
    wrapContent?: boolean; colorColumns?: boolean; visibleColumns?: string[];
  };
  const titleColumn = database.columns.find((column) => column.id === 'title') ?? database.columns[0];

  return (
    <div className="view-settings-panel">
      {panel === 'properties' ? (
        <PropertyVisibilityPanel
          columns={database.columns}
          titleColumnId={titleColumn?.id}
          hiddenColumnIds={hiddenColumnIds}
          orderedColumns={orderedColumns}
          onToggleColumn={onToggleHiddenColumn}
          onHideAll={onHideAllColumns}
          onShowAll={onShowAllColumns}
          onReorderColumns={onReorderColumns}
          onBack={() => setPanel('main')}
          onClose={onClose}
        />
      ) : (
        <>
          <div className="view-settings-header">
            <strong>View settings</strong>
            <button type="button" className="icon-button small" aria-label="Close view settings" onClick={onClose}><X size={14} /></button>
          </div>
          <input
            key={`name-${view.id}`}
            className="view-settings-name"
            defaultValue={view.name}
            aria-label="View name"
            onBlur={(event) => { const next = event.target.value.trim(); if (next && next !== view.name) onRenameView(next); }}
            onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
          />
          <div className="view-settings-heading">Layout</div>
          <div className="view-settings-layouts" role="group" aria-label="Layout">
            {LAYOUT_TYPES.map(({ type, label }) => (
              <button
                key={type}
                type="button"
                className={`view-settings-layout${view.type === type ? ' is-active' : ''}`}
                aria-pressed={view.type === type}
                onClick={() => onUpdateView({ type })}
              >
                {VIEW_ICONS[type]}<span>{label}</span>
              </button>
            ))}
          </div>
          <div className="view-settings-toggles">
            <ToggleRow label="Show page icon" checked={config.showPageIcon !== false} onChange={(next) => onUpdateConfig({ showPageIcon: next })} />
            <ToggleRow label="Wrap all content" checked={config.wrapContent === true} onChange={(next) => onUpdateConfig({ wrapContent: next })} />
            <ToggleRow label="Color columns" checked={config.colorColumns !== false} onChange={(next) => onUpdateConfig({ colorColumns: next })} />
          </div>
          <div className="view-settings-rows">
            <label className="view-settings-row">
              <span>Group by</span>
              <NotionSelect aria-label="Group by" value={config.groupBy ?? ''} onChange={(event) => {
                const column = database.columns.find((item) => item.id === event.target.value);
                onUpdateConfig({ groupBy: event.target.value || undefined, boardColumns: column?.options ?? [] });
              }}>
                <option value="">None</option>
                {database.columns.map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
              </NotionSelect>
            </label>
            <label className="view-settings-row">
              <span>Open pages in</span>
              <NotionSelect aria-label="Open pages in" value={config.peekMode ?? 'side'} onChange={(event) => onUpdateConfig({ peekMode: event.target.value })}>
                <option value="side">Side peek</option>
                <option value="center">Center peek</option>
                <option value="full">Full page</option>
              </NotionSelect>
            </label>
            <label className="view-settings-row">
              <span>Card preview</span>
              <NotionSelect aria-label="Card preview" value={config.cardPreview ?? 'cover'} onChange={(event) => onUpdateConfig({ cardPreview: event.target.value })}>
                <option value="cover">Page cover</option>
                <option value="content">Page content</option>
                <option value="none">None</option>
              </NotionSelect>
            </label>
            <label className="view-settings-row">
              <span>Card size</span>
              <NotionSelect aria-label="Card size" value={config.cardSize ?? 'medium'} onChange={(event) => onUpdateConfig({ cardSize: event.target.value })}>
                <option value="small">Small</option>
                <option value="medium">Medium</option>
                <option value="large">Large</option>
              </NotionSelect>
            </label>
          </div>

          <div className="menu-separator" />
          <div className="color-popover-heading">Property visibility</div>
          <button type="button" className="view-settings-link" onClick={() => setPanel('properties')}>
            <span>Show or hide properties</span><ChevronRight size={13} />
          </button>
          {view.type === 'feed' && (
            <div className="view-settings-feed-visibility">
              {database.columns.filter((column) => column.id !== titleColumn?.id).map((column) => (
                <label key={column.id} className="popover-check">
                  <input
                    type="checkbox"
                    aria-label={`Show property ${column.name}`}
                    checked={feedVisibleColumns.some((item) => item.id === column.id)}
                    onChange={(event) => {
                      const visible = event.target.checked
                        ? [...(Array.isArray(config.visibleColumns) ? config.visibleColumns : database.columns.map((item) => item.id)), column.id]
                        : (Array.isArray(config.visibleColumns) ? config.visibleColumns : database.columns.map((item) => item.id)).filter((id) => id !== column.id);
                      onUpdateConfig({ visibleColumns: visible });
                    }}
                  />
                  {column.name}
                </label>
              ))}
            </div>
          )}

          {orderedColumns.length < database.columns.length && (
            <>
              <div className="color-popover-heading">Hidden properties</div>
              {database.columns.filter((column) => hiddenColumnIds.has(column.id)).map((column) => (
                <button type="button" key={column.id} onClick={() => onToggleHiddenColumn(column.id, false)}>
                  <span className="filter-checkbox is-checked"><Check size={11} /></span>{column.name}
                </button>
              ))}
            </>
          )}

          <div className="menu-separator" />
          <div className="color-popover-heading">Conditional color</div>
          <button type="button" className="view-menu-secondary" onClick={onAddConditionalColor}><Plus size={14} />New color setting</button>
          {conditionalColors.map((rule, index) => {
            const column = database.columns.find((item) => item.id === rule.columnId);
            const operators = filterOperators(column);
            const patch = (changes: Partial<ConditionalColorRule>): void => onUpdateConditionalColors(conditionalColors.map((item) => item.id === rule.id ? { ...item, ...changes } : item));
            return (
              <div className="color-rule" key={rule.id}>
                <NotionSelect aria-label={`Color by property ${index + 1}`} value={rule.columnId} onChange={(event) => {
                  const nextColumn = database.columns.find((item) => item.id === event.target.value);
                  const nextOperators = filterOperators(nextColumn);
                  patch({ columnId: event.target.value, operator: nextOperators.includes(rule.operator) ? rule.operator : nextOperators[0] ?? 'is' });
                }}>
                  {database.columns.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </NotionSelect>
                <NotionSelect aria-label={`Color rule ${index + 1}`} value={rule.operator} onChange={(event) => patch({ operator: event.target.value as ConditionalColorRule['operator'] })}>
                  {operators.map((operator) => <option key={operator} value={operator}>{FILTER_OPERATOR_LABELS[operator]}</option>)}
                </NotionSelect>
                {!['isEmpty', 'isNotEmpty'].includes(rule.operator) && (
                  <input aria-label={`Color rule value ${index + 1}`} value={rule.value} placeholder="Value" onChange={(event) => patch({ value: event.target.value })} />
                )}
                <div className="color-swatches" role="group" aria-label={`Page background color ${index + 1}`}>
                  {TEXT_BACKGROUNDS.map((color) => (
                    <button key={color.name} type="button" className={`color-swatch ${rule.color === color.name ? 'is-active' : ''}`} aria-label={color.name} title={color.name} style={{ background: currentThemeHex(color) }} onClick={() => patch({ color: color.name })} />
                  ))}
                </div>
                {view.type === 'table' && (
                  <NotionSelect aria-label={`Apply to ${index + 1}`} value={rule.apply} onChange={(event) => patch({ apply: event.target.value as ConditionalColorRule['apply'] })}>
                    <option value="row">Row</option>
                    <option value="property">Property</option>
                  </NotionSelect>
                )}
                <button type="button" className="icon-button small" aria-label="Delete color setting" onClick={() => onUpdateConditionalColors(conditionalColors.filter((item) => item.id !== rule.id))}><Trash2 size={13} /></button>
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}
