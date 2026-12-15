import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createReactBlockSpec } from '@blocknote/react';
import { ArrowDown, ArrowUp, Copy, Eye, Filter, MoreHorizontal, Plus, Search, SortAsc, Trash2, X } from 'lucide-react';
import { NotionSelect } from '../NotionSelect';
import { NotionPopover } from '../RadixUI';

/**
 * Excel-like plain-text table: typed columns and rows live entirely in the
 * block's `data` JSON (SQLite blocks.data_json + Yjs). It never creates pages.
 */

export type TextTableColumnType = 'text' | 'number' | 'select' | 'multiSelect' | 'checkbox' | 'date' | 'url';
export type TextTableAggregate = 'count' | 'sum' | 'average' | 'min' | 'max';

export interface TextTableColumn {
  id: string;
  name: string;
  type: TextTableColumnType;
  width?: number;
  options?: string[];
}
export interface TextTableRow { id: string; cells: Record<string, string> }
export interface TextTableData {
  name?: string;
  hideTitle?: boolean;
  columns: TextTableColumn[];
  rows: TextTableRow[];
  hidden?: string[];
  sort?: { columnId: string; desc: boolean } | null;
  filter?: { columnId: string; value: string } | null;
  aggregate?: Record<string, TextTableAggregate>;
}

const COLUMN_TYPES: Array<{ value: TextTableColumnType; label: string }> = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'select', label: 'Select' },
  { value: 'multiSelect', label: 'Multi-select' },
  { value: 'checkbox', label: 'Checkbox' },
  { value: 'date', label: 'Date' },
  { value: 'url', label: 'URL' },
];

const DEFAULT_DATA: TextTableData = {
  name: 'Text Table',
  hideTitle: false,
  columns: [
    { id: 'col-name', name: 'Name', type: 'text', width: 220 },
    { id: 'col-status', name: 'Status', type: 'select', width: 150, options: ['Todo', 'Doing', 'Done'] },
    { id: 'col-done', name: 'Done', type: 'checkbox', width: 90 },
    { id: 'col-hours', name: 'Hours', type: 'number', width: 110 },
  ],
  rows: [
    { id: 'row-1', cells: { 'col-name': 'Draft the spec', 'col-status': 'Doing', 'col-done': 'false', 'col-hours': '2.5' } },
    { id: 'row-2', cells: { 'col-name': 'Review with the team', 'col-status': 'Todo', 'col-done': 'false', 'col-hours': '1' } },
    { id: 'row-3', cells: { 'col-name': 'Ship the release', 'col-status': 'Done', 'col-done': 'true', 'col-hours': '4' } },
  ],
};

let counter = 0;
const nextId = (prefix: string): string => `${prefix}-${Date.now().toString(36)}-${(counter += 1)}`;

export function parseTextTableData(raw: string): TextTableData {
  try {
    const parsed = JSON.parse(raw || '{}') as Partial<TextTableData>;
    const columns = Array.isArray(parsed.columns) ? parsed.columns.filter((column): column is TextTableColumn => Boolean(column) && typeof column.id === 'string' && typeof column.name === 'string') : [];
    const rows = Array.isArray(parsed.rows) ? parsed.rows.filter((row): row is TextTableRow => Boolean(row) && typeof row.id === 'string').map((row) => ({ id: row.id, cells: row.cells && typeof row.cells === 'object' ? row.cells : {} })) : [];
    if (columns.length === 0) return structuredClone(DEFAULT_DATA);
    return {
      name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name : 'Text Table',
      hideTitle: parsed.hideTitle === true,
      columns: columns.map((column) => ({ ...column, type: COLUMN_TYPES.some((item) => item.value === column.type) ? column.type : 'text' })),
      rows,
      hidden: Array.isArray(parsed.hidden) ? parsed.hidden.filter((id): id is string => typeof id === 'string') : [],
      sort: parsed.sort && typeof parsed.sort === 'object' ? parsed.sort : null,
      filter: parsed.filter && typeof parsed.filter === 'object' ? parsed.filter : null,
      aggregate: parsed.aggregate && typeof parsed.aggregate === 'object' ? parsed.aggregate : {},
    };
  } catch {
    return structuredClone(DEFAULT_DATA);
  }
}

function numeric(value: string): number | null {
  const parsed = Number(value.replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

function aggregateValue(rows: TextTableRow[], column: TextTableColumn, type: TextTableAggregate): string {
  const values = rows.map((row) => row.cells[column.id] ?? '').filter((value) => value !== '');
  if (type === 'count') return String(values.length);
  if (column.type === 'checkbox') {
    const checked = values.filter((value) => value === 'true').length;
    return type === 'sum' ? String(checked) : type === 'average' ? `${values.length ? Math.round((checked / values.length) * 100) : 0}%` : String(checked);
  }
  const numbers = values.map(numeric).filter((value): value is number => value !== null);
  if (numbers.length === 0) return '';
  const sum = numbers.reduce((total, value) => total + value, 0);
  if (type === 'sum') return String(Math.round(sum * 100) / 100);
  if (type === 'average') return String(Math.round((sum / numbers.length) * 100) / 100);
  if (type === 'min') return String(Math.min(...numbers));
  if (type === 'max') return String(Math.max(...numbers));
  return String(numbers.length);
}

const PILL_COLORS = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'] as const;
function pillColor(value: string): string {
  let hash = 0;
  for (const character of value) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return PILL_COLORS[hash % PILL_COLORS.length] ?? 'gray';
}

function CellInput({ column, value, onChange, onKeyDown, inputRef }: {
  column: TextTableColumn;
  value: string;
  onChange: (value: string) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
  inputRef: (element: HTMLElement | null) => void;
}): React.ReactElement {
  const [editing, setEditing] = useState(false);
  if (column.type === 'checkbox') {
    return (
      <input
        ref={inputRef as (element: HTMLInputElement | null) => void}
        type="checkbox" className="text-table-check"
        checked={value === 'true'}
        onChange={(event) => onChange(String(event.target.checked))}
        onKeyDown={onKeyDown}
        aria-label={`${column.name} checkbox`}
      />
    );
  }
  if (column.type === 'select' || column.type === 'multiSelect') {
    const values = column.type === 'multiSelect'
      ? value.split(',').map((item) => item.trim()).filter(Boolean)
      : value ? [value] : [];
    if (!editing) {
      return (
        <button
          type="button"
          ref={inputRef as (element: HTMLButtonElement | null) => void}
          className="text-table-pill-cell"
          onClick={() => setEditing(true)}
          onKeyDown={onKeyDown}
          aria-label={`${column.name} cell`}
        >
          {values.length === 0
            ? <span className="text-table-pill-empty">Empty</span>
            : values.map((item, index) => <span key={`${item}-${index}`} className={`text-table-pill pill-${pillColor(item)}`}>{item}</span>)}
        </button>
      );
    }
    return (
      <input
        ref={inputRef as (element: HTMLInputElement | null) => void}
        autoFocus
        className="text-table-input" value={value}
        list={`text-table-options-${column.id}`}
        placeholder={column.type === 'multiSelect' ? 'A, B' : 'Select…'}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => setEditing(false)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); setEditing(false); return; }
          onKeyDown(event);
        }}
        aria-label={`${column.name} cell`}
      />
    );
  }
  return (
    <input
      ref={inputRef as (element: HTMLInputElement | null) => void}
      className={`text-table-input ${column.type === 'number' ? 'is-number' : ''}`}
      type={column.type === 'date' ? 'date' : column.type === 'url' ? 'url' : 'text'}
      value={value}
      placeholder={column.type === 'number' ? '0' : column.type === 'url' ? 'https://…' : ''}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={onKeyDown}
      aria-label={`${column.name} cell`}
    />
  );
}

export const textTableSpec = createReactBlockSpec(
  {
    type: 'textTable',
    content: 'none',
    propSchema: {
      data: { default: '{}' },
    },
  },
  {
    render: ({ block, editor }) => {
      const [data, setData] = useState<TextTableData>(() => parseTextTableData(String(block.props.data ?? '{}')));
      const dataRef = useRef(data);
      dataRef.current = data;
      const [search, setSearch] = useState('');
      const [searchOpen, setSearchOpen] = useState(false);
      const [filterOpen, setFilterOpen] = useState(false);
      const [sortOpen, setSortOpen] = useState(false);
      const [viewOpen, setViewOpen] = useState(false);
      const [columnMenu, setColumnMenu] = useState<string | null>(null);
      const [columnMenuAnchor, setColumnMenuAnchor] = useState<HTMLElement | null>(null);
      const [rowMenu, setRowMenu] = useState<string | null>(null);
      const [rowMenuAnchor, setRowMenuAnchor] = useState<HTMLElement | null>(null);
      const [tableMenuOpen, setTableMenuOpen] = useState(false);
      const [titleEditing, setTitleEditing] = useState(false);
      const [titleDraft, setTitleDraft] = useState('');
      const [bulkColumnId, setBulkColumnId] = useState('');
      const [bulkValue, setBulkValue] = useState('');
      const [selectedRows, setSelectedRows] = useState<Set<string>>(() => new Set());
      const selectAllRef = useRef<HTMLInputElement>(null);
      const cellRefs = useRef(new Map<string, HTMLElement>());
      const resizeRef = useRef<{ columnId: string; startX: number; startWidth: number } | null>(null);

      useEffect(() => {
        const parsed = parseTextTableData(String(block.props.data ?? '{}'));
        if (JSON.stringify(parsed) !== JSON.stringify(dataRef.current)) setData(parsed);
      }, [block.props.data]);

      const commit = useCallback((next: TextTableData) => {
        dataRef.current = next;
        setData(next);
        editor.updateBlock(block.id, { props: { data: JSON.stringify(next) } } as never);
      }, [block.id, editor]);

      const columnById = useMemo(() => new Map(data.columns.map((column) => [column.id, column])), [data.columns]);

      const rows = useMemo(() => {
        let result = data.rows.slice();
        if (data.filter && data.filter.value.trim()) {
          const needle = data.filter.value.trim().toLowerCase();
          result = result.filter((row) => (row.cells[data.filter!.columnId] ?? '').toLowerCase().includes(needle));
        }
        if (search.trim()) {
          const needle = search.trim().toLowerCase();
          result = result.filter((row) => data.columns.some((column) => (row.cells[column.id] ?? '').toLowerCase().includes(needle)));
        }
        if (data.sort) {
          const { columnId, desc } = data.sort;
          const column = columnById.get(columnId);
          result.sort((left, right) => {
            const a = left.cells[columnId] ?? '';
            const b = right.cells[columnId] ?? '';
            if (column?.type === 'number' || column?.type === 'checkbox') return (numeric(a) ?? 0) - (numeric(b) ?? 0);
            return a.localeCompare(b);
          });
          if (desc) result.reverse();
        }
        return result;
      }, [columnById, data.columns, data.filter, data.rows, data.sort, search]);

      const visibleColumns = data.columns.filter((column) => !(data.hidden ?? []).includes(column.id));

      const updateCell = (rowId: string, columnId: string, value: string): void => {
        commit({ ...data, rows: data.rows.map((row) => row.id === rowId ? { ...row, cells: { ...row.cells, [columnId]: value } } : row) });
      };
      const addRow = (): void => {
        const row: TextTableRow = { id: nextId('row'), cells: {} };
        commit({ ...data, rows: [...data.rows, row] });
        window.requestAnimationFrame(() => cellRefs.current.get(`${row.id}:${visibleColumns[0]?.id}`)?.focus());
      };
      const addColumn = (): void => {
        const column: TextTableColumn = { id: nextId('col'), name: `Column ${data.columns.length + 1}`, type: 'text', width: 160 };
        commit({ ...data, columns: [...data.columns, column] });
        window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
          const anchor = document.querySelector<HTMLElement>(`[data-text-table-column="${CSS.escape(column.id)}"]`);
          setColumnMenuAnchor(anchor);
          setColumnMenu(column.id);
        }));
      };
      const commitTitle = (): void => {
        const name = titleDraft.trim() || 'Text Table';
        setTitleEditing(false);
        if (name !== (dataRef.current.name ?? 'Text Table') || dataRef.current.hideTitle) commit({ ...dataRef.current, name, hideTitle: false });
      };
      const startTitleRename = (): void => {
        setTitleDraft(dataRef.current.name ?? 'Text Table');
        if (dataRef.current.hideTitle) commit({ ...dataRef.current, hideTitle: false });
        setTitleEditing(true);
      };
      useEffect(() => {
        const onRename = (event: Event): void => {
          const detail = (event as CustomEvent<{ blockId?: string }>).detail;
          if (detail?.blockId === block.id) startTitleRename();
        };
        document.addEventListener('al-dafter:text-table-rename', onRename);
        return () => document.removeEventListener('al-dafter:text-table-rename', onRename);
      }, [block.id]);
      const applyBulkEdit = (): void => {
        const column = dataRef.current.columns.find((item) => item.id === bulkColumnId);
        if (!column || selectedRows.size === 0) return;
        commit({
          ...dataRef.current,
          rows: dataRef.current.rows.map((row) => selectedRows.has(row.id) ? { ...row, cells: { ...row.cells, [column.id]: bulkValue } } : row),
        });
        setBulkColumnId('');
        setBulkValue('');
      };
      const updateColumn = (id: string, patch: Partial<TextTableColumn>): void => {
        commit({ ...data, columns: data.columns.map((column) => column.id === id ? { ...column, ...patch } : column) });
      };
      const deleteColumn = (id: string): void => {
        commit({ ...data, columns: data.columns.filter((column) => column.id !== id), rows: data.rows.map((row) => { const cells = { ...row.cells }; delete cells[id]; return { ...row, cells }; }) });
        setColumnMenu(null);
        setColumnMenuAnchor(null);
      };
      const moveRow = (id: string, direction: -1 | 1): void => {
        const index = data.rows.findIndex((row) => row.id === id);
        const target = index + direction;
        if (index < 0 || target < 0 || target >= data.rows.length) return;
        const rowsNext = data.rows.slice();
        const [row] = rowsNext.splice(index, 1);
        rowsNext.splice(target, 0, row!);
        commit({ ...data, rows: rowsNext });
      };
      const duplicateRow = (id: string): void => {
        const index = data.rows.findIndex((row) => row.id === id);
        if (index < 0) return;
        const source = data.rows[index]!;
        const copy: TextTableRow = { id: nextId('row'), cells: { ...source.cells } };
        const rowsNext = data.rows.slice();
        rowsNext.splice(index + 1, 0, copy);
        commit({ ...data, rows: rowsNext });
      };
      const deleteRow = (id: string): void => commit({ ...data, rows: data.rows.filter((row) => row.id !== id) });
      const toggleRowSelected = (id: string): void => setSelectedRows((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
      const allRowsSelected = rows.length > 0 && rows.every((row) => selectedRows.has(row.id));
      const someRowsSelected = selectedRows.size > 0 && !allRowsSelected;
      useEffect(() => { if (selectAllRef.current) selectAllRef.current.indeterminate = someRowsSelected; }, [someRowsSelected]);
      const toggleAllRows = (): void => setSelectedRows((current) => current.size >= rows.length ? new Set() : new Set(rows.map((row) => row.id)));
      const deleteSelectedRows = (): void => { commit({ ...data, rows: data.rows.filter((row) => !selectedRows.has(row.id)) }); setSelectedRows(new Set()); setBulkColumnId(''); setBulkValue(''); };
      const duplicateSelectedRows = (): void => {
        const copies = data.rows.filter((row) => selectedRows.has(row.id)).map((row) => ({ id: nextId('row'), cells: { ...row.cells } }));
        commit({ ...data, rows: [...data.rows, ...copies] });
        setSelectedRows(new Set());
        setBulkColumnId('');
        setBulkValue('');
      };

      const focusCell = (rowIndex: number, columnIndex: number): void => {
        const row = rows[rowIndex];
        const column = visibleColumns[columnIndex];
        if (!row || !column) return;
        const element = cellRefs.current.get(`${row.id}:${column.id}`);
        element?.focus();
        if (element instanceof HTMLInputElement && element.type !== 'checkbox') element.select();
      };
      const onCellKeyDown = (event: React.KeyboardEvent<HTMLElement>, rowIndex: number, columnIndex: number): void => {
        const key = event.key;
        if (key === 'Escape') { event.preventDefault(); (event.target as HTMLElement).blur(); return; }
        if (key === 'Tab') { event.preventDefault(); const next = columnIndex + (event.shiftKey ? -1 : 1); if (next < 0) focusCell(rowIndex - 1, visibleColumns.length - 1); else if (next >= visibleColumns.length) focusCell(rowIndex + 1, 0); else focusCell(rowIndex, next); return; }
        if (key === 'Enter' || key === 'ArrowDown') { event.preventDefault(); focusCell(rowIndex + 1, columnIndex); return; }
        if (key === 'ArrowUp') { event.preventDefault(); focusCell(rowIndex - 1, columnIndex); return; }
      };

      const startResize = (event: React.PointerEvent<HTMLSpanElement>, column: TextTableColumn): void => {
        event.preventDefault();
        event.stopPropagation();
        resizeRef.current = { columnId: column.id, startX: event.clientX, startWidth: column.width ?? 150 };
        const move = (moveEvent: PointerEvent): void => {
          const resize = resizeRef.current;
          if (!resize) return;
          const width = Math.max(80, Math.min(640, resize.startWidth + moveEvent.clientX - resize.startX));
          setData((current) => ({ ...current, columns: current.columns.map((item) => item.id === resize.columnId ? { ...item, width } : item) }));
        };
        const finish = (): void => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', finish);
          resizeRef.current = null;
          commit(dataRef.current);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', finish);
      };

      const menuColumn = columnMenu ? columnById.get(columnMenu) ?? null : null;
      const allHidden = visibleColumns.length === 0;
      // Explicit table width (like DatabaseTableView) so fixed layout never
      // stretches the 30px/29px tail columns leaving dead space past +.
      const tableWidth = 30 + visibleColumns.reduce((sum, column) => sum + (column.width ?? 150), 0) + 30 + 29;

      return (
        <div
          className="text-table-block"
          data-block-id={block.id}
          onMouseDown={(event) => {
            if ((event.target as HTMLElement | null)?.closest('input, button, select, textarea, a, label')) event.stopPropagation();
          }}
          onTouchStart={(event) => {
            if ((event.target as HTMLElement | null)?.closest('input, button, select, textarea, a, label')) event.stopPropagation();
          }}
        >
          <div className="text-table-toolbar">
            {!data.hideTitle && (titleEditing ? (
              <input
                className="text-table-name-input"
                autoFocus
                value={titleDraft}
                dir="auto"
                aria-label="Text table title"
                placeholder="Text Table"
                onChange={(event) => setTitleDraft(event.target.value)}
                onBlur={commitTitle}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
                  if (event.key === 'Escape') { event.preventDefault(); setTitleEditing(false); }
                }}
              />
            ) : (
              <button type="button" className="text-table-name" aria-label="Rename text table" title="Click to rename" onClick={startTitleRename}>{data.name ?? 'Text Table'}</button>
            ))}
            <NotionPopover
              open={tableMenuOpen}
              onOpenChange={setTableMenuOpen}
              className="text-table-popover text-table-menu-popover"
              role="menu"
              ariaLabel="Text table menu"
              align="start"
              trigger={<button type="button" className="text-table-tool text-table-menu-button" aria-label="Text table menu" aria-expanded={tableMenuOpen}><MoreHorizontal size={15} /></button>}
            >
              <button type="button" role="menuitem" onClick={() => { setTableMenuOpen(false); startTitleRename(); }}>Rename</button>
              <button type="button" role="menuitem" onClick={() => { setTableMenuOpen(false); commit({ ...dataRef.current, hideTitle: !dataRef.current.hideTitle }); }}>{data.hideTitle ? 'Show title' : 'Hide title'}</button>
              <button type="button" role="menuitem" onClick={() => { setTableMenuOpen(false); addRow(); }}>Add row</button>
              <button type="button" role="menuitem" onClick={() => { setTableMenuOpen(false); addColumn(); }}>Add column</button>
              <button type="button" role="menuitem" onClick={() => { setTableMenuOpen(false); setSearch(''); commit({ ...dataRef.current, filter: null, sort: null }); }}>Clear filters &amp; sort</button>
              <button type="button" role="menuitem" onClick={() => { setTableMenuOpen(false); commit({ ...dataRef.current, columns: dataRef.current.columns.map((column) => ({ id: column.id, name: column.name, type: column.type, options: column.options })) }); }}>Reset column widths</button>
              <button type="button" role="menuitem" className="text-table-danger" onClick={() => { setTableMenuOpen(false); editor.removeBlocks([block.id]); }}>Delete table</button>
            </NotionPopover>
            {searchOpen ? (
              <span className="text-table-search">
                <Search size={13} />
                <input
                  autoFocus
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') {
                      event.preventDefault();
                      event.stopPropagation();
                      setSearch('');
                      setSearchOpen(false);
                    }
                  }}
                  placeholder="Search rows"
                  aria-label="Search text table"
                />
                <button type="button" aria-label="Close text table search" onClick={() => { setSearch(''); setSearchOpen(false); }}><X size={12} /></button>
              </span>
            ) : (
              <button type="button" className="text-table-tool" aria-label="Search text table" onClick={() => setSearchOpen(true)}><Search size={14} /></button>
            )}
            <NotionPopover open={filterOpen} onOpenChange={setFilterOpen} className="text-table-popover" role="dialog" ariaLabel="Filter text table" align="end"
              trigger={<button type="button" className={`text-table-tool ${data.filter ? 'is-active' : ''}`} aria-label="Filter text table"><Filter size={14} /></button>}>
              <strong>Filter</strong>
              <NotionSelect aria-label="Filter column" value={data.filter?.columnId ?? ''} onChange={(event) => commit({ ...data, filter: event.target.value ? { columnId: event.target.value, value: data.filter?.value ?? '' } : null })}>
                <option value="">No filter</option>
                {data.columns.map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
              </NotionSelect>
              {data.filter && <input className="text-table-popover-input" value={data.filter.value} onChange={(event) => commit({ ...data, filter: { ...data.filter!, value: event.target.value } })} placeholder="Contains…" aria-label="Filter value" />}
            </NotionPopover>
            <NotionPopover open={sortOpen} onOpenChange={setSortOpen} className="text-table-popover" role="dialog" ariaLabel="Sort text table" align="end"
              trigger={<button type="button" className={`text-table-tool ${data.sort ? 'is-active' : ''}`} aria-label="Sort text table"><SortAsc size={14} /></button>}>
              <strong>Sort</strong>
              <NotionSelect aria-label="Sort column" value={data.sort?.columnId ?? ''} onChange={(event) => commit({ ...data, sort: event.target.value ? { columnId: event.target.value, desc: data.sort?.desc ?? false } : null })}>
                <option value="">No sort</option>
                {data.columns.map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
              </NotionSelect>
              {data.sort && <button type="button" className="text-table-sort-direction" onClick={() => commit({ ...data, sort: { ...data.sort!, desc: !data.sort!.desc } })}>{data.sort.desc ? <ArrowDown size={13} /> : <ArrowUp size={13} />}{data.sort.desc ? 'Descending' : 'Ascending'}</button>}
            </NotionPopover>
            <NotionPopover open={viewOpen} onOpenChange={setViewOpen} className="text-table-popover" role="dialog" ariaLabel="Column visibility" align="end"
              trigger={<button type="button" className="text-table-tool" aria-label="Column visibility"><Eye size={14} /></button>}>
              <strong>Columns</strong>
              {data.columns.map((column) => (
                <label key={column.id} className="text-table-visibility"><input type="checkbox" checked={!(data.hidden ?? []).includes(column.id)} onChange={() => {
                  const hidden = new Set(data.hidden ?? []);
                  if (hidden.has(column.id)) hidden.delete(column.id); else hidden.add(column.id);
                  commit({ ...data, hidden: [...hidden] });
                }} />{column.name}</label>
              ))}
            </NotionPopover>
            <span className="text-table-spacer" />
            <span className="text-table-count">{rows.length} row{rows.length === 1 ? '' : 's'}</span>
          </div>

          <div className="text-table-scroll">
            <table className="text-table" style={{ width: tableWidth }}>
              <colgroup>
                <col style={{ width: 30 }} />
                {visibleColumns.map((column) => <col key={column.id} style={{ width: column.width ?? 150 }} />)}
                <col style={{ width: 30 }} />
                <col style={{ width: 29 }} />
              </colgroup>
              <thead>
                <tr>
                  <th className="text-table-select-head">
                    <input ref={selectAllRef} type="checkbox" aria-label="Select all rows" checked={allRowsSelected} onChange={toggleAllRows} />
                  </th>
                  {visibleColumns.map((column) => (
                    <th key={column.id}>
                      <div className="text-table-head">
                        <button type="button" className="text-table-head-name" data-text-table-column={column.id} aria-label={`Edit ${column.name}`} aria-expanded={columnMenu === column.id} onClick={(event) => { if (columnMenu === column.id) { setColumnMenu(null); setColumnMenuAnchor(null); } else { setColumnMenuAnchor(event.currentTarget); setColumnMenu(column.id); } }} title={`Edit ${column.name}`}>
                          <span className="text-table-type-glyph" aria-hidden="true">{column.type === 'number' ? '#' : column.type === 'checkbox' ? '☑' : column.type === 'date' ? '📅' : column.type === 'select' ? '▾' : column.type === 'multiSelect' ? '≡' : column.type === 'url' ? '🔗' : 'Aa'}</span>
                          {column.name}
                        </button>
                        {columnMenu === column.id && menuColumn && (
                          <NotionPopover
                            open
                            onOpenChange={(open) => { if (!open) { setColumnMenu(null); setColumnMenuAnchor(null); } }}
                            anchor={columnMenuAnchor ?? undefined}
                            className="text-table-column-menu"
                            role="dialog"
                            ariaLabel={`${column.name} settings`}
                            side="bottom"
                            align="start"
                          >
                            <input value={menuColumn.name} aria-label="Column name" onChange={(event) => updateColumn(menuColumn.id, { name: event.target.value })} />
                            <NotionSelect aria-label="Column type" value={menuColumn.type} onChange={(event) => updateColumn(menuColumn.id, { type: event.target.value as TextTableColumnType })}>
                              {COLUMN_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
                            </NotionSelect>
                            {(menuColumn.type === 'select' || menuColumn.type === 'multiSelect') && (
                              <input value={(menuColumn.options ?? []).join(', ')} placeholder="Options, comma separated" aria-label="Column options" onChange={(event) => updateColumn(menuColumn.id, { options: event.target.value.split(',').map((option) => option.trim()).filter(Boolean) })} />
                            )}
                            <button type="button" className="text-table-danger" onClick={() => deleteColumn(menuColumn.id)}><Trash2 size={13} />Delete column</button>
                          </NotionPopover>
                        )}
                        <span className="text-table-resize" onPointerDown={(event) => startResize(event, column)} aria-hidden="true" />
                      </div>
                      {(column.type === 'select' || column.type === 'multiSelect') && (
                        <datalist id={`text-table-options-${column.id}`}>{(column.options ?? []).map((option) => <option key={option} value={option} />)}</datalist>
                      )}
                    </th>
                  ))}
                  <th className="text-table-add-column"><button type="button" aria-label="Add column" onClick={addColumn}><Plus size={14} /></button></th>
                  <th className="text-table-row-actions-head" aria-hidden="true" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row, rowIndex) => {
                  return (
                    <tr key={row.id}>
                      <td className="text-table-select">
                        <input type="checkbox" aria-label={`Select row ${rowIndex + 1}`} checked={selectedRows.has(row.id)} onChange={() => toggleRowSelected(row.id)} />
                      </td>
                      {visibleColumns.map((column, columnIndex) => (
                        <td key={column.id}>
                          <CellInput
                            column={column}
                            value={row.cells[column.id] ?? ''}
                            inputRef={(element) => { if (element) cellRefs.current.set(`${row.id}:${column.id}`, element); else cellRefs.current.delete(`${row.id}:${column.id}`); }}
                            onChange={(value) => updateCell(row.id, column.id, value)}
                            onKeyDown={(event) => onCellKeyDown(event, rowIndex, columnIndex)}
                          />
                        </td>
                      ))}
                      <td className="text-table-add-column" />
                      <td className="text-table-row-actions">
                        <button type="button" aria-label="Row actions" aria-expanded={rowMenu === row.id} onClick={(event) => { if (rowMenu === row.id) { setRowMenu(null); setRowMenuAnchor(null); } else { setRowMenuAnchor(event.currentTarget); setRowMenu(row.id); } }}><MoreHorizontal size={14} /></button>
                        {rowMenu === row.id && (
                          <NotionPopover
                            open
                            onOpenChange={(open) => { if (!open) { setRowMenu(null); setRowMenuAnchor(null); } }}
                            anchor={rowMenuAnchor ?? undefined}
                            className="text-table-row-menu"
                            role="menu"
                            ariaLabel="Row actions"
                            side="bottom"
                            align="end"
                          >
                            <button type="button" role="menuitem" onClick={() => { duplicateRow(row.id); setRowMenu(null); setRowMenuAnchor(null); }}>Duplicate row</button>
                            <button type="button" role="menuitem" onClick={() => moveRow(row.id, -1)}><ArrowUp size={12} />Move up</button>
                            <button type="button" role="menuitem" onClick={() => moveRow(row.id, 1)}><ArrowDown size={12} />Move down</button>
                            <button type="button" role="menuitem" className="text-table-danger" onClick={() => { deleteRow(row.id); setRowMenu(null); setRowMenuAnchor(null); }}><Trash2 size={12} />Delete row</button>
                          </NotionPopover>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {visibleColumns.length > 0 && (
                <tfoot>
                  <tr>
                    <td className="text-table-select" aria-hidden="true" />
                    {visibleColumns.map((column) => (
                      <td key={column.id}>
                        <div className="text-table-calc-cell">
                          <NotionSelect aria-label={`Calculate ${column.name}`} className="text-table-calc-select" value={data.aggregate?.[column.id] ?? ''} onChange={(event) => {
                            const aggregate = { ...(data.aggregate ?? {}) };
                            if (event.target.value) aggregate[column.id] = event.target.value as TextTableAggregate;
                            else delete aggregate[column.id];
                            commit({ ...data, aggregate });
                          }}>
                            <option value="">Calculate</option>
                            <option value="count">Count</option>
                            <option value="sum">Sum</option>
                            <option value="average">Average</option>
                            <option value="min">Min</option>
                            <option value="max">Max</option>
                          </NotionSelect>
                          {data.aggregate?.[column.id] && <span className="text-table-calc-value">{aggregateValue(rows, column, data.aggregate[column.id]!)}</span>}
                        </div>
                      </td>
                    ))}
                    <td className="text-table-add-column" aria-hidden="true" /><td className="text-table-row-actions" aria-hidden="true" />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <button type="button" className="text-table-add-row" onClick={addRow}><Plus size={13} />New row</button>
          {allHidden && <p className="text-table-empty">Every column is hidden. Re-enable one from the Columns menu.</p>}
          {rows.length === 0 && !allHidden && <p className="text-table-empty">No rows match the current filter.</p>}
          {selectedRows.size > 0 && (
            <div className="database-selection-pill text-table-selection-pill" role="toolbar" aria-label="Bulk edit selected rows">
              <strong className="bulk-edit-count">{selectedRows.size} selected</strong>
              <span className="bulk-pill-divider" aria-hidden="true" />
              <div className="bulk-property-chips" role="group" aria-label="Edit a property">
                {visibleColumns.map((column) => (
                  <button
                    type="button"
                    key={column.id}
                    className={`bulk-property-chip${bulkColumnId === column.id ? ' is-armed' : ''}`}
                    aria-label={`Edit ${column.name}`}
                    aria-pressed={bulkColumnId === column.id}
                    onClick={() => {
                      const nextDefault = column.type === 'checkbox' ? 'false' : '';
                      setBulkColumnId(column.id);
                      setBulkValue((current) => bulkColumnId === column.id ? current : nextDefault);
                    }}
                  >
                    <span className="bulk-chip-icon" aria-hidden="true">{column.type === 'number' ? '#' : column.type === 'checkbox' ? '☑' : column.type === 'date' ? '📅' : column.type === 'select' ? '⊙' : column.type === 'multiSelect' ? '☰' : 'Aa'}</span>{column.name}
                  </button>
                ))}
              </div>
              <span className="bulk-pill-divider" aria-hidden="true" />
              {bulkColumnId && (() => {
                const bulkColumn = columnById.get(bulkColumnId);
                return (
                  <>
                    {bulkColumn?.type === 'checkbox' ? (
                      <NotionSelect aria-label="Bulk edit value" value={bulkValue || 'false'} onChange={(event) => setBulkValue(event.target.value)}>
                        <option value="true">Checked</option>
                        <option value="false">Unchecked</option>
                      </NotionSelect>
                    ) : bulkColumn?.type === 'select' && (bulkColumn.options?.length ?? 0) > 0 ? (
                      <NotionSelect aria-label="Bulk edit value" value={bulkValue} onChange={(event) => setBulkValue(event.target.value)}>
                        <option value="">Empty</option>
                        {(bulkColumn.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
                      </NotionSelect>
                    ) : (
                      <input
                        type={bulkColumn?.type === 'date' ? 'date' : 'text'}
                        aria-label="Bulk edit value"
                        placeholder="New value"
                        value={bulkValue}
                        onChange={(event) => setBulkValue(event.target.value)}
                        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); applyBulkEdit(); } }}
                      />
                    )}
                    <button type="button" className="bulk-edit-apply text-table-bulk-apply" onClick={applyBulkEdit}>Apply</button>
                  </>
                );
              })()}
              <button type="button" className="bulk-pill-icon" aria-label="Delete selected rows" onClick={deleteSelectedRows}><Trash2 size={14} /></button>
              <button type="button" className="bulk-pill-icon" aria-label="Duplicate selected rows" onClick={duplicateSelectedRows}><Copy size={14} /></button>
              <button type="button" className="bulk-pill-icon" aria-label="Clear row selection" onClick={() => setSelectedRows(new Set())}>×</button>
            </div>
          )}
        </div>
      );
    },
  },
)();
