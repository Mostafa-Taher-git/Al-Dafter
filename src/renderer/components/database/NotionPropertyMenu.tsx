import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown, ArrowLeftToLine, ArrowRightToLine, ArrowUp, ArrowUpDown, Check, ChevronDown, ChevronRight,
  Copy, EyeOff, GripVertical, Info, LayoutGrid, ListFilter, Pin, Plus, RefreshCw, Search, Sigma,
  SlidersHorizontal, Trash2, WrapText, X,
} from 'lucide-react';
import type {
  CellValue,
  DatabaseColumnType,
  DatabaseDateFormat,
  DatabaseNumberFormat,
  DatabaseNumberShowAs,
  DatabaseOptionSort,
  DatabaseTimeFormat,
  NotionOptionColor,
} from '../../../shared/types.js';
import {
  DATE_FORMAT_OPTIONS,
  NOTION_BAR_COLORS,
  NOTION_OPTION_COLORS,
  NUMBER_FORMAT_OPTIONS,
  normalizeNumberFormat,
  numberFormatLabel,
  optionColorCssVar,
  resolveOptionToneClass,
  sortColumnOptions,
} from '../../../shared/property-format.js';
import { COLUMN_TYPE_ICONS, PROPERTY_TYPE_LABELS, READ_ONLY_PROPERTY_TYPES, TITLE_COLUMN_ICON } from '../database-shared';
import { ConfirmDialog } from '../ConfirmDialog';
import { NotionPopover } from '../RadixUI';
import { useSubmenuIntent } from '../submenu-intent';
import { shouldAutoFocusInput, useMobilePlatform } from '../../viewport';
import { PropertyIconGlyph, PropertyIconPicker } from './PropertyIconPicker';

/** Unified column shape accepted by NotionPropertyMenu (DatabaseColumn or ExTableColumn adapter). */
export interface UnifiedPropertyColumn {
  id: string;
  name: string;
  type: string;
  isTitle?: boolean;
  icon?: string;
  description?: string;
  options?: string[];
  optionColors?: Record<string, NotionOptionColor>;
  optionSort?: DatabaseOptionSort;
  width?: number;
  format?: DatabaseNumberFormat;
  decimalPlaces?: number;
  showAs?: DatabaseNumberShowAs;
  barColor?: NotionOptionColor;
  barDivideBy?: number;
  barShowNumber?: boolean;
  dateFormat?: DatabaseDateFormat;
  timeFormat?: DatabaseTimeFormat;
  wrap?: boolean;
  default?: CellValue;
}

export interface PropertyTypeChoice {
  type: string;
  label: string;
  icon: React.ReactNode;
}

export interface PropertyCalculateChoice {
  value: string;
  label: string;
}

export interface NotionPropertyMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchor: Element | { getBoundingClientRect: () => DOMRect } | null;
  /** 'edit' opens the full Notion column header menu; 'add' opens the quick Add Property picker. */
  mode: 'edit' | 'add';
  column: UnifiedPropertyColumn;
  availableTypes: readonly PropertyTypeChoice[];
  /** Current sort direction on this column (null if not sorted by this column). */
  sortDirection?: 'asc' | 'desc' | null;
  /** Whether the view is currently grouped by this column. */
  isGrouped?: boolean;
  /** Current aggregation value on this column ('' if none). */
  currentCalculation?: string;
  /** Available calculate options for this column. */
  calculateOptions?: readonly PropertyCalculateChoice[];
  /** Whether this column is frozen. */
  isFrozen?: boolean;
  /** Whether this column is currently hidden. */
  isHidden?: boolean;
  canDelete?: boolean;
  /** Database / table display name for delete confirmation. */
  containerName?: string;
  /** Show default value editor (Database only). */
  supportsDefaultValue?: boolean;
  /** Confirm before deleting (true for Database, false for EX Table instant delete). */
  confirmDelete?: boolean;
  onPatch: (patch: Partial<UnifiedPropertyColumn>) => void;
  onRenameOption?: (oldName: string, newName: string) => void;
  onCreateColumn?: (name: string, type: string) => void;
  onFilter?: () => void;
  onSort?: (direction: 'asc' | 'desc' | null) => void;
  onGroup?: () => void;
  onCalculate?: (value: string) => void;
  onToggleFreeze?: () => void;
  onToggleHide?: () => void;
  onInsertLeft?: () => void;
  onInsertRight?: () => void;
  onDuplicate?: () => void;
  onDelete?: () => void;
}

function defaultIconForType(type: string, isTitle?: boolean): React.ReactNode {
  if (isTitle) return TITLE_COLUMN_ICON;
  if (type === 'currency' || type === 'percent') return COLUMN_TYPE_ICONS.number;
  return COLUMN_TYPE_ICONS[type as DatabaseColumnType] ?? COLUMN_TYPE_ICONS.text;
}

function isNumericType(type: string): boolean {
  return type === 'number' || type === 'currency' || type === 'percent';
}

function isOptionType(type: string): boolean {
  return type === 'select' || type === 'multiSelect' || type === 'status';
}

function rectAnchor(rect: DOMRect): { getBoundingClientRect: () => DOMRect } {
  return { getBoundingClientRect: () => rect };
}

/**
 * 1:1 Notion Column Header Property Menu — shared across BOTH Database Table Views
 * and EX Tables. Supports inline rename, custom Property Icon Picker, description (`i`),
 * context-aware `Edit property >` flyout (Select/Status options + sort + 10 colors + drag reorder;
 * Number format + decimal places + Number/Bar/Ring visual cards; Date format),
 * `Change type >` flyout, Filter, Sort >, Group, Calculate >, Freeze, Hide, Wrap content,
 * Insert left/right, Duplicate property, and Delete property — with ZERO AI or permission items.
 */
export function NotionPropertyMenu(props: NotionPropertyMenuProps): React.ReactElement {
  const {
    open, onOpenChange, anchor, mode, column, availableTypes,
    sortDirection = null, isGrouped = false, currentCalculation = '', calculateOptions,
    isFrozen = false, isHidden = false, canDelete = true, containerName,
    supportsDefaultValue = false, confirmDelete = true,
    onPatch, onRenameOption, onCreateColumn,
    onFilter, onSort, onGroup, onCalculate, onToggleFreeze, onToggleHide,
    onInsertLeft, onInsertRight, onDuplicate, onDelete,
  } = props;

  const isMobile = useMobilePlatform();
  const [nameDraft, setNameDraft] = useState(column.name);
  const [descOpen, setDescOpen] = useState(Boolean(column.description));
  const [descDraft, setDescDraft] = useState(column.description ?? '');
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [typeSearch, setTypeSearch] = useState('');
  const [newPropName, setNewPropName] = useState('');
  const [newPropType, setNewPropType] = useState<string>(availableTypes[0]?.type ?? 'text');

  // Flyout state on Desktop; inline collapsible section on Mobile.
  type FlyoutId = 'edit' | 'type' | 'sort' | 'calc';
  const [flyout, setFlyout] = useState<{ id: FlyoutId; rect: DOMRect } | null>(null);
  const [mobileSection, setMobileSection] = useState<FlyoutId | null>(null);

  // Nested sub-menus inside `Edit property`
  const [optionDraft, setOptionDraft] = useState('');
  const [optionSortOpen, setOptionSortOpen] = useState(false);
  const [editingOption, setEditingOption] = useState<string | null>(null);
  const [editingOptionDraft, setEditingOptionDraft] = useState('');
  const [dragOption, setDragOption] = useState<string | null>(null);
  const [numFormatOpen, setNumFormatOpen] = useState(false);
  const [decimalsOpen, setDecimalsOpen] = useState(false);
  const [dateFormatOpen, setDateFormatOpen] = useState(false);

  const iconBtnRef = useRef<HTMLButtonElement>(null);
  const flyoutNodesRef = useRef(new Map<string, HTMLDivElement | null>());

  useEffect(() => {
    setNameDraft(column.name);
    setDescDraft(column.description ?? '');
    setDescOpen(Boolean(column.description));
  }, [column.id, column.name, column.description]);

  useEffect(() => {
    if (!open) {
      setFlyout(null);
      setMobileSection(null);
      setIconPickerOpen(false);
      setEditingOption(null);
      setOptionSortOpen(false);
      setNumFormatOpen(false);
      setDecimalsOpen(false);
      setDateFormatOpen(false);
      setTypeSearch('');
      setNewPropName('');
      setNewPropType(availableTypes[0]?.type ?? 'text');
    }
  }, [open, column.id]);

  const flyoutRefCallbacks = useMemo(() => {
    const ids: readonly FlyoutId[] = ['edit', 'type', 'sort', 'calc'];
    return Object.fromEntries(ids.map((id) => [
      id,
      (node: HTMLDivElement | null) => {
        if (node) flyoutNodesRef.current.set(id, node);
        else flyoutNodesRef.current.delete(id);
      },
    ])) as Record<FlyoutId, (node: HTMLDivElement | null) => void>;
  }, []);

  const flyoutIntent = useSubmenuIntent<FlyoutId>({
    activeId: flyout?.id ?? null,
    getSubmenuElement: () => (flyout ? flyoutNodesRef.current.get(flyout.id) ?? null : null),
    onOpen: (id, triggerEl) => {
      const rect = triggerEl.getBoundingClientRect();
      setEditingOption(null);
      setOptionSortOpen(false);
      setNumFormatOpen(false);
      setDecimalsOpen(false);
      setFlyout((curr) => (curr?.id === id ? curr : { id, rect }));
    },
    onClose: () => setFlyout(null),
  });

  const commitName = (): void => {
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== column.name) onPatch({ name: trimmed });
    else if (!trimmed) setNameDraft(column.name);
  };

  const commitDescription = (): void => {
    const trimmed = descDraft.trim();
    if (trimmed !== (column.description ?? '')) onPatch({ description: trimmed || undefined });
  };

  const closeAll = (): void => {
    setFlyout(null);
    setMobileSection(null);
    setIconPickerOpen(false);
    onOpenChange(false);
  };

  // --- Add Property quick picker mode ----------------------------------------
  if (mode === 'add') {
    const filteredTypes = availableTypes.filter((item) =>
      !typeSearch.trim() || item.label.toLowerCase().includes(typeSearch.trim().toLowerCase()),
    );
    const submitNew = (chosenType?: string): void => {
      const type = chosenType ?? newPropType;
      const fallbackLabel = availableTypes.find((t) => t.type === type)?.label ?? PROPERTY_TYPE_LABELS[type as DatabaseColumnType] ?? 'Property';
      const finalName = newPropName.trim() || fallbackLabel;
      onCreateColumn?.(finalName, type);
      closeAll();
    };
    return (
      <NotionPopover
        open={open}
        onOpenChange={onOpenChange}
        anchor={anchor ?? undefined}
        className="property-editor notion-prop-add-popover"
        role="dialog"
        ariaLabel="Property settings"
        side="bottom"
        align="end"
        mobileSheet
      >
        <div className="property-editor-header">
          <strong className="property-editor-title">New property</strong>
          <button type="button" className="icon-button small property-editor-close" aria-label="Close property settings" onClick={closeAll}>
            <X size={14} />
          </button>
        </div>
        <div className="property-picker-name">
          <span className="property-picker-name-icon" aria-hidden="true">
            {availableTypes.find((t) => t.type === newPropType)?.icon ?? defaultIconForType(newPropType)}
          </span>
          <input
            autoFocus={shouldAutoFocusInput()}
            value={newPropName}
            placeholder="Type property name..."
            aria-label="Property name"
            onChange={(event) => setNewPropName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                submitNew();
              }
            }}
          />
        </div>
        <div className="property-type-heading">Select type</div>
        <div className="property-type-search">
          <Search size={13} aria-hidden="true" />
          <input
            value={typeSearch}
            onChange={(event) => setTypeSearch(event.target.value)}
            placeholder="Search types"
            aria-label="Filter types"
          />
        </div>
        <div className="property-type-grid" role="group" aria-label="Type choices">
          {filteredTypes.map((item) => (
            <button
              key={item.type}
              type="button"
              className={`property-type-item${newPropType === item.type ? ' is-active' : ''}`}
              aria-pressed={newPropType === item.type}
              onClick={() => {
                setNewPropType(item.type);
                submitNew(item.type);
              }}
            >
              {item.icon}<span>{item.label}</span>
            </button>
          ))}
        </div>
      </NotionPopover>
    );
  }

  // --- Edit Property submenu content (shared by Desktop flyout & Mobile inline) ---
  const sortedOptions = sortColumnOptions(column.options ?? [], column.optionSort);
  const currentNumFormat: DatabaseNumberFormat = column.format
    ? normalizeNumberFormat(column.format)
    : column.type === 'currency'
      ? 'usd'
      : column.type === 'percent'
        ? 'percent'
        : 'number';
  const currentShowAs: DatabaseNumberShowAs = column.showAs ?? 'number';
  const currentBarColor: NotionOptionColor = column.barColor ?? 'green';
  const currentDivideBy = column.barDivideBy ?? 100;
  const currentBarShowNumber = column.barShowNumber !== false;
  const currentOptionSort: DatabaseOptionSort = column.optionSort ?? 'manual';
  const currentDateFormat: DatabaseDateFormat = column.dateFormat ?? 'full';
  const currentTimeFormat: DatabaseTimeFormat = column.timeFormat ?? '12h';

  const addOption = (): void => {
    const trimmed = optionDraft.trim();
    if (!trimmed) return;
    const existing = column.options ?? [];
    if (!existing.includes(trimmed)) {
      onPatch({ options: [...existing, trimmed] });
    }
    setOptionDraft('');
  };

  const reorderOption = (fromOpt: string, toOpt: string): void => {
    if (fromOpt === toOpt) return;
    const list = [...sortedOptions];
    const fromIdx = list.indexOf(fromOpt);
    const toIdx = list.indexOf(toOpt);
    if (fromIdx < 0 || toIdx < 0) return;
    const [moved] = list.splice(fromIdx, 1);
    list.splice(toIdx, 0, moved!);
    onPatch({ options: list, optionSort: 'manual' });
  };

  const setOptionColor = (option: string, color: NotionOptionColor): void => {
    const nextColors: Record<string, NotionOptionColor> = { ...(column.optionColors ?? {}), [option]: color };
    onPatch({ optionColors: nextColors });
  };

  const deleteOption = (option: string): void => {
    const nextOptions = (column.options ?? []).filter((item) => item !== option);
    const nextColors = { ...(column.optionColors ?? {}) };
    delete nextColors[option];
    onPatch({ options: nextOptions, optionColors: Object.keys(nextColors).length > 0 ? nextColors : undefined });
    setEditingOption(null);
  };

  const commitOptionRename = (oldName: string): void => {
    const nextName = editingOptionDraft.trim();
    if (!nextName || nextName === oldName) return;
    if ((column.options ?? []).includes(nextName)) return;
    const nextOptions = (column.options ?? []).map((item) => (item === oldName ? nextName : item));
    const nextColors = { ...(column.optionColors ?? {}) };
    if (nextColors[oldName]) {
      nextColors[nextName] = nextColors[oldName];
      delete nextColors[oldName];
    }
    onPatch({ options: nextOptions, optionColors: Object.keys(nextColors).length > 0 ? nextColors : undefined });
    onRenameOption?.(oldName, nextName);
    setEditingOption(nextName);
  };

  const renderEditPropertyPanel = (): React.ReactElement => {
    if (isOptionType(column.type)) {
      const sortLabels: Record<DatabaseOptionSort, string> = {
        manual: 'Manual',
        asc: 'Alphabetical',
        desc: 'Reverse alphabetical',
      };
      return (
        <div className="prop-edit-panel prop-edit-options">
          <div className="prop-edit-row-wrap">
            <button
              type="button"
              className="prop-edit-select-row"
              aria-expanded={optionSortOpen}
              onClick={() => setOptionSortOpen((curr) => !curr)}
            >
              <ArrowUpDown size={14} className="prop-menu-icon" />
              <span>Sort</span>
              <span className="prop-edit-row-value">{sortLabels[currentOptionSort]}</span>
              <ChevronRight size={13} className="prop-menu-chevron" />
            </button>
            {optionSortOpen && (
              <div className="prop-inline-dropdown" role="menu" aria-label="Option sort order">
                {(['manual', 'asc', 'desc'] as const).map((sortMode) => (
                  <button
                    key={sortMode}
                    type="button"
                    role="menuitemradio"
                    aria-checked={currentOptionSort === sortMode}
                    className={`prop-dropdown-item${currentOptionSort === sortMode ? ' is-selected' : ''}`}
                    onClick={() => {
                      onPatch({ optionSort: sortMode });
                      setOptionSortOpen(false);
                    }}
                  >
                    <span>{sortLabels[sortMode]}</span>
                    {currentOptionSort === sortMode && <Check size={13} className="prop-check-icon" />}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="prop-edit-section-label">Options</div>
          <input
            className="prop-option-create-input"
            value={optionDraft}
            placeholder="Type a new option..."
            aria-label="New option name"
            onChange={(event) => setOptionDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                addOption();
              }
            }}
          />
          <div className="prop-options-list" role="list" aria-label="Property options">
            {sortedOptions.map((option) => {
              const isEditingThis = editingOption === option;
              const activeColor = column.optionColors?.[option] ?? 'default';
              return (
                <div
                  key={option}
                  role="listitem"
                  className={`prop-option-row${dragOption === option ? ' is-dragging' : ''}`}
                  draggable={!isMobile}
                  onDragStart={() => setDragOption(option)}
                  onDragOver={(event) => { if (dragOption && dragOption !== option) event.preventDefault(); }}
                  onDrop={(event) => {
                    event.preventDefault();
                    if (dragOption) reorderOption(dragOption, option);
                    setDragOption(null);
                  }}
                  onDragEnd={() => setDragOption(null)}
                >
                  <div className="prop-option-row-main">
                    <span className="prop-option-grip" aria-hidden="true"><GripVertical size={12} /></span>
                    <span className={`status-pill ${resolveOptionToneClass(option, column.optionColors)}`}>
                      {column.type === 'status' && <span className="status-dot" aria-hidden="true" />}
                      {option}
                    </span>
                    <button
                      type="button"
                      className="prop-option-more-btn"
                      aria-label={`Edit option ${option}`}
                      aria-expanded={isEditingThis}
                      onClick={() => {
                        if (isEditingThis) {
                          setEditingOption(null);
                        } else {
                          setEditingOption(option);
                          setEditingOptionDraft(option);
                        }
                      }}
                    >
                      {isEditingThis ? <ChevronDown size={13} className="prop-menu-chevron" /> : <ChevronRight size={13} className="prop-menu-chevron" />}
                    </button>
                  </div>
                  {isEditingThis && (
                    <div className="prop-option-editor">
                      <input
                        className="prop-option-rename-input"
                        value={editingOptionDraft}
                        aria-label={`Rename option ${option}`}
                        onChange={(event) => setEditingOptionDraft(event.target.value)}
                        onBlur={() => commitOptionRename(option)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            commitOptionRename(option);
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="prop-menu-item danger-menu-item prop-option-delete-btn"
                        onClick={() => deleteOption(option)}
                      >
                        <Trash2 size={13} /><span>Delete</span>
                      </button>
                      <div className="prop-edit-section-label">Colors</div>
                      <div className="prop-option-colors" role="radiogroup" aria-label={`Color for ${option}`}>
                        {NOTION_OPTION_COLORS.map((colorChoice) => (
                          <button
                            key={colorChoice.id}
                            type="button"
                            role="radio"
                            aria-checked={activeColor === colorChoice.id}
                            className={`prop-color-row${activeColor === colorChoice.id ? ' is-selected' : ''}`}
                            onClick={() => setOptionColor(option, colorChoice.id)}
                          >
                            <span
                              className={`prop-color-swatch status-tone-${colorChoice.id === 'default' ? 'gray' : colorChoice.id}`}
                              aria-hidden="true"
                            />
                            <span>{colorChoice.label}</span>
                            {activeColor === colorChoice.id && <Check size={12} className="prop-check-icon" />}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            {sortedOptions.length === 0 && <div className="prop-options-empty">No options yet.</div>}
          </div>
        </div>
      );
    }

    if (isNumericType(column.type)) {
      const decimalLabel = column.decimalPlaces === undefined ? 'Default' : String(column.decimalPlaces);
      return (
        <div className="prop-edit-panel prop-edit-number">
          <div className="prop-edit-row-wrap">
            <button
              type="button"
              className="prop-edit-select-row"
              aria-expanded={numFormatOpen}
              onClick={() => { setDecimalsOpen(false); setNumFormatOpen((curr) => !curr); }}
            >
              <span>Number format</span>
              <span className="prop-edit-row-value">{numberFormatLabel(currentNumFormat)}</span>
              <ChevronRight size={13} className="prop-menu-chevron" />
            </button>
            {numFormatOpen && (
              <div className="prop-inline-dropdown prop-format-list" role="menu" aria-label="Number format">
                {NUMBER_FORMAT_OPTIONS.map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={currentNumFormat === fmt.id}
                    className={`prop-dropdown-item${currentNumFormat === fmt.id ? ' is-selected' : ''}`}
                    onClick={() => {
                      onPatch({ format: fmt.id });
                      setNumFormatOpen(false);
                    }}
                  >
                    <span>{fmt.label}</span>
                    {currentNumFormat === fmt.id && <Check size={13} className="prop-check-icon" />}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="prop-edit-row-wrap">
            <button
              type="button"
              className="prop-edit-select-row"
              aria-expanded={decimalsOpen}
              onClick={() => { setNumFormatOpen(false); setDecimalsOpen((curr) => !curr); }}
            >
              <span>Decimal places</span>
              <span className="prop-edit-row-value">{decimalLabel}</span>
              <ChevronRight size={13} className="prop-menu-chevron" />
            </button>
            {decimalsOpen && (
              <div className="prop-inline-dropdown" role="menu" aria-label="Decimal places">
                {([undefined, 0, 1, 2, 3, 4] as const).map((dec) => (
                  <button
                    key={dec === undefined ? 'default' : String(dec)}
                    type="button"
                    role="menuitemradio"
                    aria-checked={column.decimalPlaces === dec}
                    className={`prop-dropdown-item${column.decimalPlaces === dec ? ' is-selected' : ''}`}
                    onClick={() => {
                      onPatch({ decimalPlaces: dec });
                      setDecimalsOpen(false);
                    }}
                  >
                    <span>{dec === undefined ? 'Default' : String(dec)}</span>
                    {column.decimalPlaces === dec && <Check size={13} className="prop-check-icon" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="prop-edit-divider" />
          <div className="prop-edit-section-label">Show as</div>
          <div className="prop-show-as-grid" role="radiogroup" aria-label="Show number as">
            <button
              type="button"
              role="radio"
              aria-checked={currentShowAs === 'number'}
              className={`prop-show-as-card${currentShowAs === 'number' ? ' is-active' : ''}`}
              onClick={() => onPatch({ showAs: 'number' })}
            >
              <span className="prop-show-as-glyph prop-show-as-num" aria-hidden="true">42</span>
              <span>Number</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={currentShowAs === 'bar'}
              className={`prop-show-as-card${currentShowAs === 'bar' ? ' is-active' : ''}`}
              onClick={() => onPatch({ showAs: 'bar' })}
            >
              <span className="prop-show-as-glyph prop-show-as-bar" aria-hidden="true">
                <span className="prop-bar-preview-track"><span className="prop-bar-preview-fill" /></span>
              </span>
              <span>Bar</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={currentShowAs === 'ring'}
              className={`prop-show-as-card${currentShowAs === 'ring' ? ' is-active' : ''}`}
              onClick={() => onPatch({ showAs: 'ring' })}
            >
              <span className="prop-show-as-glyph prop-show-as-ring" aria-hidden="true">
                <svg viewBox="0 0 20 20" width="18" height="18">
                  <circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" strokeOpacity="0.24" strokeWidth="2.2" />
                  <circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeDasharray="30 44" strokeLinecap="round" transform="rotate(-90 10 10)" />
                </svg>
              </span>
              <span>Ring</span>
            </button>
          </div>

          {(currentShowAs === 'bar' || currentShowAs === 'ring') && (
            <div className="prop-bar-settings">
              <div className="prop-bar-setting-row">
                <span>Color</span>
                <div className="prop-bar-color-dots" role="radiogroup" aria-label="Progress color">
                  {NOTION_BAR_COLORS.map((colorChoice) => (
                    <button
                      key={colorChoice.id}
                      type="button"
                      role="radio"
                      aria-label={colorChoice.label}
                      aria-checked={currentBarColor === colorChoice.id}
                      className={`prop-bar-color-dot${currentBarColor === colorChoice.id ? ' is-active' : ''}`}
                      onClick={() => onPatch({ barColor: colorChoice.id })}
                    >
                      <span
                        className="prop-bar-color-swatch"
                        style={{ backgroundColor: optionColorCssVar(colorChoice.id) }}
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </div>
              </div>
              <label className="prop-bar-setting-row">
                <span>Divide by</span>
                <input
                  type="number"
                  min={1}
                  max={1000000000}
                  className="prop-bar-divide-input"
                  aria-label="Divide by"
                  value={currentDivideBy}
                  onChange={(event) => {
                    const num = Number(event.target.value);
                    if (Number.isFinite(num) && num > 0) onPatch({ barDivideBy: num });
                  }}
                />
              </label>
              <label className="prop-bar-setting-row prop-bar-toggle-row">
                <span>Show number</span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label="Show number"
                  checked={currentBarShowNumber}
                  onChange={(event) => onPatch({ barShowNumber: event.target.checked })}
                />
              </label>
            </div>
          )}

          <p className="prop-edit-note">Changes apply to all views showing this property.</p>
        </div>
      );
    }

    if (column.type === 'date') {
      const activeDateMeta = DATE_FORMAT_OPTIONS.find((d) => d.id === currentDateFormat) ?? DATE_FORMAT_OPTIONS[0]!;
      return (
        <div className="prop-edit-panel prop-edit-date">
          <div className="prop-edit-row-wrap">
            <button
              type="button"
              className="prop-edit-select-row"
              aria-expanded={dateFormatOpen}
              onClick={() => setDateFormatOpen((curr) => !curr)}
            >
              <span>Date format</span>
              <span className="prop-edit-row-value">{activeDateMeta.label}</span>
              <ChevronRight size={13} className="prop-menu-chevron" />
            </button>
            {dateFormatOpen && (
              <div className="prop-inline-dropdown" role="menu" aria-label="Date format">
                {DATE_FORMAT_OPTIONS.map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={currentDateFormat === fmt.id}
                    className={`prop-dropdown-item${currentDateFormat === fmt.id ? ' is-selected' : ''}`}
                    onClick={() => {
                      onPatch({ dateFormat: fmt.id });
                      setDateFormatOpen(false);
                    }}
                  >
                    <span>{fmt.label}</span>
                    {currentDateFormat === fmt.id && <Check size={13} className="prop-check-icon" />}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="prop-bar-setting-row">
            <span>Time format</span>
            <div className="prop-segmented">
              {(['12h', '24h'] as const).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  className={`prop-seg-btn${currentTimeFormat === tf ? ' is-active' : ''}`}
                  onClick={() => onPatch({ timeFormat: tf })}
                >
                  {tf === '12h' ? '12 hour' : '24 hour'}
                </button>
              ))}
            </div>
          </div>
          <p className="prop-edit-note">Changes apply to all views showing this property.</p>
        </div>
      );
    }

    return (
      <div className="prop-edit-panel prop-edit-generic">
        {supportsDefaultValue && !column.isTitle && !READ_ONLY_PROPERTY_TYPES.has(column.type as DatabaseColumnType) && (
          <label className="prop-edit-field">
            <span>Default value</span>
            <input
              value={column.default === undefined || column.default === null ? '' : String(column.default)}
              placeholder="None"
              aria-label="Default value"
              onChange={(event) => {
                const raw = event.target.value;
                onPatch({ default: raw === '' ? undefined : raw });
              }}
            />
          </label>
        )}
        <label className="prop-edit-field">
          <span>Column width (px)</span>
          <input
            type="number"
            min={80}
            max={600}
            value={column.width ?? 180}
            aria-label="Property width"
            onChange={(event) => {
              const num = Number(event.target.value);
              if (Number.isFinite(num)) onPatch({ width: Math.max(80, Math.min(600, num)) });
            }}
          />
        </label>
        <p className="prop-edit-note">Changes apply to all views showing this property.</p>
      </div>
    );
  };

  const renderChangeTypePanel = (): React.ReactElement => (
    <div className="prop-type-flyout-list" role="menu" aria-label="Change property type">
      {availableTypes.map((item) => {
        const active = column.type === item.type;
        return (
          <button
            key={item.type}
            type="button"
            role="menuitemradio"
            aria-checked={active}
            className={`prop-menu-item${active ? ' is-selected' : ''}`}
            onClick={() => {
              const patch: Partial<UnifiedPropertyColumn> = { type: item.type };
              if (isOptionType(item.type) && (!column.options || column.options.length === 0)) {
                patch.options = item.type === 'status' ? ['Not started', 'In progress', 'Done'] : ['Option 1', 'Option 2'];
              }
              if (item.type === 'currency') patch.format = 'usd';
              else if (item.type === 'percent') patch.format = 'percent';
              onPatch(patch);
              setFlyout(null);
              setMobileSection(null);
            }}
          >
            <span className="prop-menu-icon" aria-hidden="true">{item.icon}</span>
            <span>{item.label}</span>
            {active && <Check size={13} className="prop-check-icon" />}
          </button>
        );
      })}
    </div>
  );

  const renderSortPanel = (): React.ReactElement => (
    <div className="prop-sub-list" role="menu" aria-label={`Sort by ${column.name}`}>
      <button
        type="button"
        role="menuitemradio"
        aria-checked={sortDirection === 'asc'}
        className={`prop-menu-item${sortDirection === 'asc' ? ' is-selected' : ''}`}
        onClick={() => { onSort?.('asc'); closeAll(); }}
      >
        <ArrowUp size={14} className="prop-menu-icon" />
        <span>Sort ascending</span>
        {sortDirection === 'asc' && <Check size={13} className="prop-check-icon" />}
      </button>
      <button
        type="button"
        role="menuitemradio"
        aria-checked={sortDirection === 'desc'}
        className={`prop-menu-item${sortDirection === 'desc' ? ' is-selected' : ''}`}
        onClick={() => { onSort?.('desc'); closeAll(); }}
      >
        <ArrowDown size={14} className="prop-menu-icon" />
        <span>Sort descending</span>
        {sortDirection === 'desc' && <Check size={13} className="prop-check-icon" />}
      </button>
      {sortDirection && (
        <button
          type="button"
          role="menuitem"
          className="prop-menu-item"
          onClick={() => { onSort?.(null); closeAll(); }}
        >
          <X size={14} className="prop-menu-icon" />
          <span>Clear sort</span>
        </button>
      )}
    </div>
  );

  const renderCalcPanel = (): React.ReactElement => (
    <div className="prop-sub-list" role="menu" aria-label={`Calculate ${column.name}`}>
      <button
        type="button"
        role="menuitemradio"
        aria-checked={!currentCalculation}
        className={`prop-menu-item${!currentCalculation ? ' is-selected' : ''}`}
        onClick={() => { onCalculate?.(''); closeAll(); }}
      >
        <span>None</span>
        {!currentCalculation && <Check size={13} className="prop-check-icon" />}
      </button>
      {(calculateOptions ?? []).map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="menuitemradio"
          aria-checked={currentCalculation === opt.value}
          className={`prop-menu-item${currentCalculation === opt.value ? ' is-selected' : ''}`}
          onClick={() => { onCalculate?.(opt.value); closeAll(); }}
        >
          <span>{opt.label}</span>
          {currentCalculation === opt.value && <Check size={13} className="prop-check-icon" />}
        </button>
      ))}
    </div>
  );

  const triggerSubmenu = (id: FlyoutId, element: HTMLElement): void => {
    if (isMobile) {
      setMobileSection((curr) => (curr === id ? null : id));
    } else {
      flyoutIntent.openImmediately(id, element);
    }
  };

  return (
    <>
      <NotionPopover
        open={open}
        onOpenChange={(next) => { if (!next) closeAll(); else onOpenChange(true); }}
        anchor={anchor ?? undefined}
        className="notion-prop-menu"
        role="menu"
        ariaLabel={`${column.name} property menu`}
        side="bottom"
        align="start"
        mobileSheet
        onMouseMove={isMobile ? undefined : flyoutIntent.onMenuMouseMove}
        onMouseLeave={isMobile ? undefined : flyoutIntent.onMenuMouseLeave}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onFocusOutside={(event) => {
          if (flyout || iconPickerOpen || confirmDeleteOpen) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          const target = event.target as HTMLElement | null;
          if (iconPickerOpen || confirmDeleteOpen || target?.closest('.notion-prop-flyout, .prop-icon-picker, .confirm-dialog')) {
            event.preventDefault();
          }
        }}
      >
        {/* Top Notion Header Bar: [Icon button] [Name input] [i Info button] */}
        <div className="prop-menu-header-bar">
          <button
            ref={iconBtnRef}
            type="button"
            className="prop-menu-icon-btn"
            aria-label="Change property icon"
            title="Change property icon"
            onClick={() => {
              setFlyout(null);
              setIconPickerOpen((curr) => !curr);
            }}
          >
            {PropertyIconGlyph({ icon: column.icon, size: 15 }) ?? defaultIconForType(column.type, column.isTitle)}
          </button>
          <input
            className="prop-menu-name-input"
            dir="auto"
            value={nameDraft}
            aria-label="Property name"
            onChange={(event) => setNameDraft(event.target.value)}
            onBlur={commitName}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commitName();
                event.currentTarget.blur();
              } else if (event.key === 'Escape') {
                setNameDraft(column.name);
                closeAll();
              }
            }}
          />
          <button
            type="button"
            className={`prop-menu-info-btn${descOpen || column.description ? ' is-active' : ''}`}
            aria-label="Property description"
            aria-pressed={descOpen}
            title={column.description || 'Add description'}
            onClick={() => setDescOpen((curr) => !curr)}
          >
            <Info size={14} />
          </button>
        </div>

        {descOpen && (
          <div className="prop-menu-desc-wrap">
            <input
              className="prop-menu-desc-input"
              dir="auto"
              value={descDraft}
              placeholder="Add a description..."
              aria-label="Property description text"
              onChange={(event) => setDescDraft(event.target.value)}
              onBlur={commitDescription}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  commitDescription();
                  event.currentTarget.blur();
                }
              }}
            />
          </div>
        )}

        {/* Section 1: Edit property & Change type */}
        <button
          type="button"
          role="menuitem"
          className="prop-menu-item"
          data-submenu-trigger="edit"
          aria-expanded={isMobile ? mobileSection === 'edit' : flyout?.id === 'edit'}
          onMouseEnter={isMobile ? undefined : (event) => flyoutIntent.handleTriggerEnter('edit', event)}
          onClick={(event) => triggerSubmenu('edit', event.currentTarget)}
        >
          <SlidersHorizontal size={14} className="prop-menu-icon" />
          <span>Edit property</span>
          {isMobile && mobileSection === 'edit'
            ? <ChevronDown size={13} className="prop-menu-chevron" />
            : <ChevronRight size={13} className="prop-menu-chevron" />}
        </button>
        {isMobile && mobileSection === 'edit' && (
          <div className="prop-mobile-inline-sub">{renderEditPropertyPanel()}</div>
        )}

        {!column.isTitle && (
          <>
            <button
              type="button"
              role="menuitem"
              className="prop-menu-item"
              data-submenu-trigger="type"
              aria-expanded={isMobile ? mobileSection === 'type' : flyout?.id === 'type'}
              onMouseEnter={isMobile ? undefined : (event) => flyoutIntent.handleTriggerEnter('type', event)}
              onClick={(event) => triggerSubmenu('type', event.currentTarget)}
            >
              <RefreshCw size={14} className="prop-menu-icon" />
              <span>Change type</span>
              {isMobile && mobileSection === 'type'
                ? <ChevronDown size={13} className="prop-menu-chevron" />
                : <ChevronRight size={13} className="prop-menu-chevron" />}
            </button>
            {isMobile && mobileSection === 'type' && (
              <div className="prop-mobile-inline-sub">{renderChangeTypePanel()}</div>
            )}
          </>
        )}

        <div className="prop-menu-divider" />

        {/* Section 2: Filter, Sort, Group, Calculate, Freeze, Hide, Wrap content */}
        {onFilter && (
          <button
            type="button"
            role="menuitem"
            className="prop-menu-item"
            onClick={() => { closeAll(); onFilter(); }}
          >
            <ListFilter size={14} className="prop-menu-icon" />
            <span>Filter</span>
          </button>
        )}

        {onSort && (
          <>
            <button
              type="button"
              role="menuitem"
              className="prop-menu-item"
              data-submenu-trigger="sort"
              aria-expanded={isMobile ? mobileSection === 'sort' : flyout?.id === 'sort'}
              onMouseEnter={isMobile ? undefined : (event) => flyoutIntent.handleTriggerEnter('sort', event)}
              onClick={(event) => triggerSubmenu('sort', event.currentTarget)}
            >
              <ArrowUpDown size={14} className="prop-menu-icon" />
              <span>Sort</span>
              {isMobile && mobileSection === 'sort'
                ? <ChevronDown size={13} className="prop-menu-chevron" />
                : <ChevronRight size={13} className="prop-menu-chevron" />}
            </button>
            {isMobile && mobileSection === 'sort' && (
              <div className="prop-mobile-inline-sub">{renderSortPanel()}</div>
            )}
          </>
        )}

        {onGroup && (
          <button
            type="button"
            role="menuitem"
            className={`prop-menu-item${isGrouped ? ' is-selected' : ''}`}
            onClick={() => { onGroup(); closeAll(); }}
          >
            <LayoutGrid size={14} className="prop-menu-icon" />
            <span>Group</span>
            {isGrouped && <Check size={13} className="prop-check-icon" />}
          </button>
        )}

        {onCalculate && calculateOptions && calculateOptions.length > 0 && (
          <>
            <button
              type="button"
              role="menuitem"
              className="prop-menu-item"
              data-submenu-trigger="calc"
              aria-expanded={isMobile ? mobileSection === 'calc' : flyout?.id === 'calc'}
              onMouseEnter={isMobile ? undefined : (event) => flyoutIntent.handleTriggerEnter('calc', event)}
              onClick={(event) => triggerSubmenu('calc', event.currentTarget)}
            >
              <Sigma size={14} className="prop-menu-icon" />
              <span>Calculate</span>
              {isMobile && mobileSection === 'calc'
                ? <ChevronDown size={13} className="prop-menu-chevron" />
                : <ChevronRight size={13} className="prop-menu-chevron" />}
            </button>
            {isMobile && mobileSection === 'calc' && (
              <div className="prop-mobile-inline-sub">{renderCalcPanel()}</div>
            )}
          </>
        )}

        {onToggleFreeze && (
          <button
            type="button"
            role="menuitem"
            className={`prop-menu-item${isFrozen ? ' is-selected' : ''}`}
            onClick={() => { onToggleFreeze(); closeAll(); }}
          >
            <Pin size={14} className="prop-menu-icon" />
            <span>{isFrozen ? 'Unfreeze column' : 'Freeze'}</span>
            {isFrozen && <Check size={13} className="prop-check-icon" />}
          </button>
        )}

        {onToggleHide && !column.isTitle && (
          <button
            type="button"
            role="menuitem"
            className="prop-menu-item"
            onClick={() => { onToggleHide(); closeAll(); }}
          >
            <EyeOff size={14} className="prop-menu-icon" />
            <span>{isHidden ? 'Show in view' : 'Hide'}</span>
          </button>
        )}

        <button
          type="button"
          role="menuitemcheckbox"
          aria-checked={Boolean(column.wrap)}
          className={`prop-menu-item${column.wrap ? ' is-selected' : ''}`}
          onClick={() => onPatch({ wrap: !column.wrap })}
        >
          <WrapText size={14} className="prop-menu-icon" />
          <span>Wrap content</span>
          {column.wrap && <Check size={13} className="prop-check-icon" />}
        </button>

        {/* Section 3: Insert left / right, Duplicate, Delete */}
        {(onInsertLeft || onInsertRight || onDuplicate || (onDelete && canDelete)) && (
          <>
            <div className="prop-menu-divider" />
            {onInsertLeft && (
              <button
                type="button"
                role="menuitem"
                className="prop-menu-item"
                onClick={() => { onInsertLeft(); closeAll(); }}
              >
                <ArrowLeftToLine size={14} className="prop-menu-icon" />
                <span>Insert left</span>
              </button>
            )}
            {onInsertRight && (
              <button
                type="button"
                role="menuitem"
                className="prop-menu-item"
                onClick={() => { onInsertRight(); closeAll(); }}
              >
                <ArrowRightToLine size={14} className="prop-menu-icon" />
                <span>Insert right</span>
              </button>
            )}
            {onDuplicate && (
              <button
                type="button"
                role="menuitem"
                className="prop-menu-item"
                onClick={() => { onDuplicate(); closeAll(); }}
              >
                <Copy size={14} className="prop-menu-icon" />
                <span>Duplicate property</span>
              </button>
            )}
            {onDelete && canDelete && (
              <button
                type="button"
                role="menuitem"
                className="prop-menu-item danger-menu-item"
                onClick={() => {
                  if (confirmDelete) {
                    setConfirmDeleteOpen(true);
                  } else {
                    onDelete();
                    closeAll();
                  }
                }}
              >
                <Trash2 size={14} className="prop-menu-icon" />
                <span>Delete property</span>
              </button>
            )}
          </>
        )}
      </NotionPopover>

      {/* Desktop Right Flyouts */}
      {!isMobile && open && (
        <>
          <NotionPopover
            open={flyout?.id === 'edit'}
            onOpenChange={(next) => { if (!next) setFlyout((curr) => (curr?.id === 'edit' ? null : curr)); }}
            anchor={flyout?.id === 'edit' ? rectAnchor(flyout.rect) : null}
            contentRef={flyoutRefCallbacks.edit}
            className="notion-prop-flyout notion-prop-edit-flyout"
            role="dialog"
            ariaLabel={`Edit ${column.name} property`}
            side="right"
            align="start"
            sideOffset={4}
            onMouseEnter={flyoutIntent.onSubmenuMouseEnter}
            onMouseLeave={flyoutIntent.onSubmenuMouseLeave}
            onOpenAutoFocus={(event) => event.preventDefault()}
            onFocusOutside={(event) => event.preventDefault()}
          >
            {renderEditPropertyPanel()}
          </NotionPopover>

          <NotionPopover
            open={flyout?.id === 'type'}
            onOpenChange={(next) => { if (!next) setFlyout((curr) => (curr?.id === 'type' ? null : curr)); }}
            anchor={flyout?.id === 'type' ? rectAnchor(flyout.rect) : null}
            contentRef={flyoutRefCallbacks.type}
            className="notion-prop-flyout notion-prop-type-flyout"
            role="menu"
            ariaLabel="Change property type"
            side="right"
            align="start"
            sideOffset={4}
            onMouseEnter={flyoutIntent.onSubmenuMouseEnter}
            onMouseLeave={flyoutIntent.onSubmenuMouseLeave}
            onOpenAutoFocus={(event) => event.preventDefault()}
            onFocusOutside={(event) => event.preventDefault()}
          >
            {renderChangeTypePanel()}
          </NotionPopover>

          <NotionPopover
            open={flyout?.id === 'sort'}
            onOpenChange={(next) => { if (!next) setFlyout((curr) => (curr?.id === 'sort' ? null : curr)); }}
            anchor={flyout?.id === 'sort' ? rectAnchor(flyout.rect) : null}
            contentRef={flyoutRefCallbacks.sort}
            className="notion-prop-flyout notion-prop-compact-flyout"
            role="menu"
            ariaLabel="Sort column"
            side="right"
            align="start"
            sideOffset={4}
            onMouseEnter={flyoutIntent.onSubmenuMouseEnter}
            onMouseLeave={flyoutIntent.onSubmenuMouseLeave}
            onOpenAutoFocus={(event) => event.preventDefault()}
            onFocusOutside={(event) => event.preventDefault()}
          >
            {renderSortPanel()}
          </NotionPopover>

          <NotionPopover
            open={flyout?.id === 'calc'}
            onOpenChange={(next) => { if (!next) setFlyout((curr) => (curr?.id === 'calc' ? null : curr)); }}
            anchor={flyout?.id === 'calc' ? rectAnchor(flyout.rect) : null}
            contentRef={flyoutRefCallbacks.calc}
            className="notion-prop-flyout notion-prop-compact-flyout"
            role="menu"
            ariaLabel="Calculate column"
            side="right"
            align="start"
            sideOffset={4}
            onMouseEnter={flyoutIntent.onSubmenuMouseEnter}
            onMouseLeave={flyoutIntent.onSubmenuMouseLeave}
            onOpenAutoFocus={(event) => event.preventDefault()}
            onFocusOutside={(event) => event.preventDefault()}
          >
            {renderCalcPanel()}
          </NotionPopover>
        </>
      )}

      {/* Property Icon Picker */}
      {open && iconPickerOpen && (
        <PropertyIconPicker
          open={iconPickerOpen}
          onOpenChange={setIconPickerOpen}
          anchor={iconBtnRef.current ?? undefined}
          value={column.icon}
          onSelect={(token) => onPatch({ icon: token })}
          onRemove={() => onPatch({ icon: undefined })}
        />
      )}

      {/* Safe delete confirmation (Database) */}
      {confirmDeleteOpen && (
        <ConfirmDialog
          title={`Delete "${column.name}" from ${containerName?.trim() || 'this database'}?`}
          onCancel={() => setConfirmDeleteOpen(false)}
          onConfirm={() => {
            setConfirmDeleteOpen(false);
            onDelete?.();
            closeAll();
          }}
        />
      )}
    </>
  );
}
