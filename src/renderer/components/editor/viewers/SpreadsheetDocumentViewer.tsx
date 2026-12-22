import { useEffect, useMemo, useRef, useState } from 'react';
import { Database, Search, Table2, X } from 'lucide-react';
import { formatFileSize } from '../../../../shared/file-signatures.js';
import {
  indexToColumnLetters, inferSheetDatabaseSchema, parseSpreadsheetDocument, type ParsedSpreadsheet,
} from '../../../../shared/office-parsers.js';
import { api } from '../../../api';
import { loadAssetBytes } from '../../../assets';
import { useEditorUI } from '../editor-context';
import type { DocumentViewerProps } from './types';

export default function SpreadsheetDocumentViewer({
  assetUrl, name, format, height, fullscreen, onMeta, onError,
}: DocumentViewerProps): React.ReactElement {
  const ui = useEditorUI();
  const [workbook, setWorkbook] = useState<ParsedSpreadsheet | null>(null);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [converting, setConverting] = useState(false);

  const callbacksRef = useRef({ onMeta, onError });
  callbacksRef.current = { onMeta, onError };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setWorkbook(null);
    setActiveSheetIdx(0);

    void (async () => {
      try {
        if (format.extension === 'xls') {
          throw new Error('Legacy .xls binary workbooks cannot be previewed in-browser. Open in Excel/LibreOffice or save as .xlsx / .csv.');
        }
        const asset = await loadAssetBytes(assetUrl);
        if (cancelled) return;
        if (!asset || asset.bytes.byteLength === 0) {
          throw new Error('This spreadsheet is not available on this device yet.');
        }
        if (asset.partial) {
          throw new Error(`This linked spreadsheet (${formatFileSize(asset.size)}) is too large for inline preview. Click "Open in app" to open it in Excel.`);
        }
        const parsed = parseSpreadsheetDocument(asset.bytes, name);
        if (cancelled) return;
        setWorkbook(parsed);
        const first = parsed.sheets[0];
        callbacksRef.current.onMeta({
          sheetCount: parsed.sheets.length,
          summary: first ? `${first.totalRows} rows × ${first.totalCols} cols` : undefined,
        });
      } catch (err) {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Could not preview this spreadsheet.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [assetUrl, format.extension, name]);

  const activeSheet = workbook?.sheets[activeSheetIdx] ?? null;

  const filteredRows = useMemo(() => {
    if (!activeSheet) return [];
    const q = filter.trim().toLowerCase();
    if (!q) return activeSheet.rows.map((cells, idx) => ({ rowNumber: idx + 1, cells }));
    return activeSheet.rows
      .map((cells, idx) => ({ rowNumber: idx + 1, cells }))
      .filter((entry, idx) => idx === 0 || entry.cells.some((c) => c.toLowerCase().includes(q)));
  }, [activeSheet, filter]);

  const colCount = activeSheet ? Math.max(1, activeSheet.rows[0]?.length ?? activeSheet.totalCols) : 0;

  const handleConvertToDatabase = async (): Promise<void> => {
    if (!activeSheet || converting) return;
    setConverting(true);
    try {
      const { columns, rows, totalDataRows, truncatedRows } = inferSheetDatabaseSchema(activeSheet);
      const dbTitle = `${name.replace(/\.(xlsx|csv|tsv)$/i, '')}${workbook && workbook.sheets.length > 1 ? ` — ${activeSheet.name}` : ''}`.slice(0, 120) || 'Imported Table';
      const created = await api.pages.create({
        title: dbTitle,
        parentId: ui.pageId || null,
        icon: '📊',
      });
      const newPageId = created.page.id;
      const initialBatch = rows.slice(0, 100);
      const db = await api.databases.create({
        name: dbTitle,
        pageId: newPageId,
        columns,
        viewType: 'table',
        rows: initialBatch,
      });
      for (const extraRow of rows.slice(100)) {
        await api.databaseRows.add(db.id, extraRow);
      }
      if (truncatedRows > 0) {
        callbacksRef.current.onError(`Imported the first ${rows.length} of ${totalDataRows} rows into "${dbTitle}" (500-row database import limit).`);
      }
      window.dispatchEvent(new Event('al-dafter:workspace-changed'));
      ui.onOpenPage(newPageId);
    } catch (err) {
      callbacksRef.current.onError(err instanceof Error ? err.message : 'Could not convert sheet to a database.');
    } finally {
      setConverting(false);
    }
  };

  return (
    <div className={`doc-viewer doc-sheet-viewer${fullscreen ? ' is-fullscreen' : ''}`}>
      <div className="doc-viewer-subbar" onMouseDown={(e) => e.stopPropagation()}>
        <div className="doc-search-input">
          <Search size={13} aria-hidden="true" />
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter rows…" aria-label="Filter spreadsheet rows" />
          {filter && <button type="button" className="icon-button small" aria-label="Clear filter" onClick={() => setFilter('')}><X size={12} /></button>}
        </div>
        <div className="doc-viewer-controls">
          {activeSheet && (
            <span className="doc-sheet-stats">
              <Table2 size={12} />{activeSheet.totalRows} × {activeSheet.totalCols}
              {activeSheet.truncated ? ' (preview)' : ''}
            </span>
          )}
          {activeSheet && !ui.locked && (
            <button type="button" className="doc-pill-btn is-primary" disabled={converting} onClick={() => void handleConvertToDatabase()}>
              <Database size={13} /><span>{converting ? 'Converting…' : 'Convert to Database'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="doc-sheet-stage" style={fullscreen ? undefined : { height: `${Math.max(220, height - 78)}px` }}>
        {loading && <div className="doc-viewer-status">Parsing spreadsheet…</div>}
        {!loading && loadError && <div className="doc-viewer-status is-error">{loadError}</div>}
        {!loading && !loadError && activeSheet && (
          <table className="doc-sheet-grid">
            <thead>
              <tr>
                <th className="doc-sheet-corner" aria-label="Row number">#</th>
                {Array.from({ length: colCount }, (_, colIdx) => (
                  <th key={colIdx}>{indexToColumnLetters(colIdx)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredRows.map(({ rowNumber, cells }) => (
                <tr key={rowNumber} className={rowNumber === 1 ? 'is-header-row' : undefined}>
                  <td className="doc-sheet-rownum">{rowNumber}</td>
                  {Array.from({ length: colCount }, (_, colIdx) => (
                    <td key={colIdx} dir="auto" title={cells[colIdx] ?? ''}>{cells[colIdx] ?? ''}</td>
                  ))}
                </tr>
              ))}
              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={colCount + 1} className="doc-sheet-empty">No matching rows.</td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {workbook && workbook.sheets.length > 0 && (
        <div className="doc-sheet-tabs" role="tablist" aria-label="Worksheets" onMouseDown={(e) => e.stopPropagation()}>
          {workbook.sheets.map((sheet, idx) => (
            <button
              key={sheet.name}
              type="button"
              role="tab"
              aria-selected={idx === activeSheetIdx}
              className={`doc-sheet-tab${idx === activeSheetIdx ? ' is-active' : ''}`}
              onClick={() => setActiveSheetIdx(idx)}
            >
              {sheet.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
