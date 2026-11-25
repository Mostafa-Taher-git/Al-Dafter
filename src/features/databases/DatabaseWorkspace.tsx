import { api, errorMessage } from '@/lib/api';
import { displayTitle, formatDate, typeLabel } from '@/lib/format';
import type {
  DatabaseQueryResult,
  DatabaseRecord,
  DatabaseViewType,
  ObjectType,
  PropertyDefinition,
  PropertyType,
  RelationRollup,
  RelationType,
  Space,
  Tag,
} from '@/lib/types';
import { buildCalendarMonth, extractDateRange, formatCellValue, groupRowsByField } from '@/lib/views';
import { useEffect, useMemo, useState } from 'react';

interface DatabaseWorkspaceProps {
  spaces: Space[];
  currentSpaceId: string | null;
  types: ObjectType[];
  selectedObjectId: string | null;
  onSelectObject: (id: string) => void;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
  refreshSignal: number;
}

const VIEW_TYPES: DatabaseViewType[] = [
  'table',
  'list',
  'kanban',
  'calendar',
  'timeline',
  'gallery',
];

const PROP_TYPES: PropertyType[] = [
  'text',
  'rich_text',
  'number',
  'currency',
  'date',
  'date_range',
  'checkbox',
  'select',
  'multi_select',
  'url',
  'email',
  'rating',
  'formula',
];

export function DatabaseWorkspace({
  spaces,
  currentSpaceId,
  types,
  selectedObjectId,
  onSelectObject,
  onError,
  onNotice,
  refreshSignal,
}: DatabaseWorkspaceProps): React.ReactElement {
  const [databases, setDatabases] = useState<DatabaseRecord[]>([]);
  const [activeDbId, setActiveDbId] = useState<string | null>(null);
  const [activeViewId, setActiveViewId] = useState<string | null>(null);
  const [queryResult, setQueryResult] = useState<DatabaseQueryResult | null>(null);
  const [schemaOpen, setSchemaOpen] = useState(false);

  // Create database form
  const [dbName, setDbName] = useState('');
  const [dbScope, setDbScope] = useState<'global' | 'local'>('global');
  const [sourceKind, setSourceKind] = useState<'all' | 'type' | 'space' | 'tag'>('type');
  const [sourceRef, setSourceRef] = useState('task');

  // Add view form
  const [newViewName, setNewViewName] = useState('');
  const [newViewType, setNewViewType] = useState<DatabaseViewType>('kanban');

  // Structured filter/sort controls
  const [filterField, setFilterField] = useState('title');
  const [filterOp, setFilterOp] = useState('contains');
  const [filterValue, setFilterValue] = useState('');
  const [sortField, setSortField] = useState('title');
  const [sortDesc, setSortDesc] = useState(false);
  const [kanbanField, setKanbanField] = useState('typeName');
  const [dateField, setDateField] = useState('');

  // Schema & Tag Studio state
  const [tags, setTags] = useState<Tag[]>([]);
  const [propDefs, setPropDefs] = useState<PropertyDefinition[]>([]);
  const [relTypes, setRelTypes] = useState<RelationType[]>([]);
  const [rollups, setRollups] = useState<RelationRollup[]>([]);

  const [propName, setPropName] = useState('');
  const [propKey, setPropKey] = useState('');
  const [propType, setPropType] = useState<PropertyType>('text');
  const [propChoices, setPropChoices] = useState('todo, doing, done');
  const [propFormula, setPropFormula] = useState('');

  const [relName, setRelName] = useState('');
  const [relInverse, setRelInverse] = useState('');
  const [relCard, setRelCard] = useState('one_to_many');

  const [rollupName, setRollupName] = useState('');
  const [rollupKey, setRollupKey] = useState('');
  const [rollupRelId, setRollupRelId] = useState('');
  const [rollupPropId, setRollupPropId] = useState('');
  const [rollupAgg, setRollupAgg] = useState('count');

  const [tagName, setTagName] = useState('');
  const [tagColor, setTagColor] = useState('#2563eb');
  const [mergeSource, setMergeSource] = useState('');
  const [mergeTarget, setMergeTarget] = useState('');

  const [linkSpaceId, setLinkSpaceId] = useState(currentSpaceId ?? spaces[0]?.id ?? '');

  const loadListAndSchema = async (): Promise<void> => {
    try {
      const [dbs, tgs, defs, rts, rls] = await Promise.all([
        api.databases.list(null),
        api.tags.list(null),
        api.properties.listDefinitions(null),
        api.relations.listTypes(null),
        api.rollups.list(null),
      ]);
      setDatabases(dbs);
      setTags(tgs);
      setPropDefs(defs);
      setRelTypes(rts);
      setRollups(rls);
      setActiveDbId((cur) => (cur && dbs.some((d) => d.id === cur) ? cur : dbs[0]?.id ?? null));
      if (!rollupRelId && rts[0]) setRollupRelId(rts[0].id);
    } catch (cause) {
      onError(errorMessage(cause));
    }
  };

  useEffect(() => {
    void loadListAndSchema();
  }, [refreshSignal]);

  useEffect(() => {
    if (!linkSpaceId && (currentSpaceId || spaces[0]?.id)) {
      setLinkSpaceId(currentSpaceId ?? spaces[0]?.id ?? '');
    }
  }, [currentSpaceId, spaces]);

  const runQuery = async (dbId: string, viewId: string | null): Promise<void> => {
    try {
      const res = await api.databases.query(dbId, viewId, false);
      setQueryResult(res);
      const active = res.activeView;
      if (active) {
        setActiveViewId(active.id);
        setKanbanField(active.config.kanbanField ?? 'typeName');
        setDateField(active.config.dateField ?? '');
      }
    } catch (cause) {
      onError(errorMessage(cause));
    }
  };

  useEffect(() => {
    if (!activeDbId) {
      setQueryResult(null);
      return;
    }
    void runQuery(activeDbId, activeViewId);
  }, [activeDbId, activeViewId, refreshSignal]);

  const handleCreateDatabase = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!dbName.trim()) return;
    try {
      const detail = await api.databases.create({
        name: dbName.trim(),
        scope: dbScope,
        spaceId: dbScope === 'local' ? currentSpaceId : null,
        sourceKind,
        sourceRef: sourceKind === 'all' ? null : sourceRef,
      });
      setDbName('');
      await loadListAndSchema();
      setActiveDbId(detail.database.id);
      setActiveViewId(detail.views[0]?.id ?? null);
      onNotice(`Database “${detail.database.name}” created.`);
    } catch (cause) {
      onError(errorMessage(cause));
    }
  };

  const handleAddView = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!activeDbId || !newViewName.trim()) return;
    try {
      const created = await api.databases.createView(
        activeDbId,
        newViewName.trim(),
        newViewType,
        {},
      );
      setNewViewName('');
      setActiveViewId(created.id);
      await runQuery(activeDbId, created.id);
      onNotice(`View “${created.name}” added.`);
    } catch (cause) {
      onError(errorMessage(cause));
    }
  };

  const saveViewConfig = async (patch: Record<string, unknown>): Promise<void> => {
    if (!queryResult?.activeView || !activeDbId) return;
    const nextConfig = { ...queryResult.activeView.config, ...patch };
    try {
      await api.databases.updateView(queryResult.activeView.id, { config: nextConfig });
      await runQuery(activeDbId, queryResult.activeView.id);
    } catch (cause) {
      onError(errorMessage(cause));
    }
  };

  const handleAddFilter = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!queryResult?.activeView) return;
    const existing = queryResult.activeView.config.filters ?? [];
    await saveViewConfig({
      filters: [...existing, { field: filterField, op: filterOp, value: filterValue }],
    });
    setFilterValue('');
  };

  const handleCreateProperty = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!propName.trim() || !propKey.trim()) return;
    const options: Record<string, unknown> = {};
    if (propType === 'select' || propType === 'multi_select') {
      options.choices = propChoices
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
    if (propType === 'formula') {
      options.expression = propFormula;
    }
    try {
      await api.properties.createDefinition({
        name: propName.trim(),
        key: propKey.trim(),
        propType,
        options,
      });
      setPropName('');
      setPropKey('');
      setPropFormula('');
      await loadListAndSchema();
      if (activeDbId) await runQuery(activeDbId, activeViewId);
      onNotice('Custom property created.');
    } catch (cause) {
      onError(errorMessage(cause));
    }
  };

  const handleCreateRelationType = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!relName.trim() || !relInverse.trim()) return;
    try {
      await api.relations.createType({
        name: relName.trim(),
        inverseName: relInverse.trim(),
        cardinality: relCard,
        bidirectional: true,
      });
      setRelName('');
      setRelInverse('');
      await loadListAndSchema();
      onNotice('Relation type created.');
    } catch (cause) {
      onError(errorMessage(cause));
    }
  };

  const handleCreateRollup = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!rollupName.trim() || !rollupKey.trim() || !rollupRelId) return;
    try {
      await api.rollups.create({
        name: rollupName.trim(),
        key: rollupKey.trim(),
        relationTypeId: rollupRelId,
        targetPropertyId: rollupPropId || null,
        aggregation: rollupAgg,
      });
      setRollupName('');
      setRollupKey('');
      await loadListAndSchema();
      if (activeDbId) await runQuery(activeDbId, activeViewId);
      onNotice('Rollup created.');
    } catch (cause) {
      onError(errorMessage(cause));
    }
  };

  const handleCreateTag = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!tagName.trim()) return;
    try {
      await api.tags.create(tagName.trim(), tagColor, null);
      setTagName('');
      await loadListAndSchema();
      onNotice('Tag created.');
    } catch (cause) {
      onError(errorMessage(cause));
    }
  };

  const handleMergeTags = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!mergeSource || !mergeTarget) return;
    try {
      await api.tags.merge(mergeSource, mergeTarget);
      await loadListAndSchema();
      if (activeDbId) await runQuery(activeDbId, activeViewId);
      onNotice('Tags merged without duplicates.');
    } catch (cause) {
      onError(errorMessage(cause));
    }
  };

  const handleLinkToSpace = async (): Promise<void> => {
    if (!activeDbId || !linkSpaceId) return;
    try {
      await api.databases.linkToSpace(linkSpaceId, activeDbId, activeViewId);
      onNotice('Linked database view added to space.');
    } catch (cause) {
      onError(errorMessage(cause));
    }
  };

  const activeView = queryResult?.activeView ?? null;
  const visibleProps = useMemo(() => {
    if (!queryResult) return [];
    const vis = activeView?.config.visibleProperties ?? [];
    if (vis.length === 0) return queryResult.properties;
    return queryResult.properties.filter((p) => vis.includes(p.id));
  }, [queryResult, activeView]);

  const now = new Date();
  const calendarDays = useMemo(
    () =>
      queryResult
        ? buildCalendarMonth(now.getUTCFullYear(), now.getUTCMonth(), queryResult.rows, dateField)
        : [],
    [queryResult, dateField],
  );

  return (
    <section className="space-view" aria-label="Databases and Schema">
      <header className="space-header">
        <div>
          <h2>Databases &amp; Relations</h2>
          <p className="muted small">
            Structured queries, custom properties, tags, rollups, formulas, and linked views.
          </p>
        </div>
        <button
          type="button"
          className={schemaOpen ? 'button primary' : 'button'}
          onClick={() => setSchemaOpen((v) => !v)}
        >
          {schemaOpen ? 'Hide Schema & Tags' : 'Schema & Tags Studio'}
        </button>
      </header>

      {schemaOpen && (
        <div className="schema-studio">
          <div className="schema-card">
            <h3>Custom Property</h3>
            <form className="inline-form" onSubmit={handleCreateProperty}>
              <input
                className="input"
                value={propName}
                onChange={(e) => setPropName(e.target.value)}
                placeholder="Name (e.g. Status)"
                dir="auto"
              />
              <input
                className="input"
                value={propKey}
                onChange={(e) => setPropKey(e.target.value)}
                placeholder="key (e.g. status)"
              />
              <select
                className="select compact"
                value={propType}
                onChange={(e) => setPropType(e.target.value as PropertyType)}
              >
                {PROP_TYPES.map((pt) => (
                  <option key={pt} value={pt}>
                    {pt}
                  </option>
                ))}
              </select>
              {(propType === 'select' || propType === 'multi_select') && (
                <input
                  className="input"
                  value={propChoices}
                  onChange={(e) => setPropChoices(e.target.value)}
                  placeholder="Choices (comma-separated)"
                />
              )}
              {propType === 'formula' && (
                <input
                  className="input grow"
                  value={propFormula}
                  onChange={(e) => setPropFormula(e.target.value)}
                  placeholder='e.g. prop("priority") * 10'
                />
              )}
              <button className="button primary" type="submit">
                Add property
              </button>
            </form>
            <p className="muted small">
              Defined: {propDefs.map((p) => `${p.name} (${p.propType})`).join(', ') || 'none'}
            </p>
          </div>

          <div className="schema-card">
            <h3>Relation Type &amp; Rollup</h3>
            <form className="inline-form" onSubmit={handleCreateRelationType}>
              <input
                className="input"
                value={relName}
                onChange={(e) => setRelName(e.target.value)}
                placeholder="Forward label (e.g. Tasks)"
              />
              <input
                className="input"
                value={relInverse}
                onChange={(e) => setRelInverse(e.target.value)}
                placeholder="Inverse label (e.g. Project)"
              />
              <select
                className="select compact"
                value={relCard}
                onChange={(e) => setRelCard(e.target.value)}
              >
                <option value="one_to_many">One-to-Many</option>
                <option value="many_to_many">Many-to-Many</option>
                <option value="one_to_one">One-to-One</option>
              </select>
              <button className="button" type="submit">
                Add relation
              </button>
            </form>
            {relTypes.length > 0 && (
              <form className="inline-form" onSubmit={handleCreateRollup}>
                <input
                  className="input"
                  value={rollupName}
                  onChange={(e) => setRollupName(e.target.value)}
                  placeholder="Rollup name"
                />
                <input
                  className="input"
                  value={rollupKey}
                  onChange={(e) => setRollupKey(e.target.value)}
                  placeholder="key (e.g. progress)"
                />
                <select
                  className="select compact"
                  value={rollupRelId}
                  onChange={(e) => setRollupRelId(e.target.value)}
                >
                  {relTypes.map((rt) => (
                    <option key={rt.id} value={rt.id}>
                      {rt.name}
                    </option>
                  ))}
                </select>
                <select
                  className="select compact"
                  value={rollupAgg}
                  onChange={(e) => setRollupAgg(e.target.value)}
                >
                  <option value="count">count</option>
                  <option value="count_checked">count_checked</option>
                  <option value="percent_checked">percent_checked</option>
                  <option value="sum">sum</option>
                  <option value="avg">avg</option>
                  <option value="min">min</option>
                  <option value="max">max</option>
                </select>
                <select
                  className="select compact"
                  value={rollupPropId}
                  onChange={(e) => setRollupPropId(e.target.value)}
                >
                  <option value="">(count objects)</option>
                  {propDefs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <button className="button" type="submit">
                  Add rollup
                </button>
              </form>
            )}
            <p className="muted small">
              Rollups: {rollups.map((r) => `${r.name} (${r.aggregation})`).join(', ') || 'none'}
            </p>
          </div>

          <div className="schema-card">
            <h3>Tags ({tags.length})</h3>
            <form className="inline-form" onSubmit={handleCreateTag}>
              <input
                className="input"
                value={tagName}
                onChange={(e) => setTagName(e.target.value)}
                placeholder="Tag name"
                dir="auto"
              />
              <input
                type="color"
                className="color-input"
                value={tagColor}
                onChange={(e) => setTagColor(e.target.value)}
              />
              <button className="button" type="submit">
                Create tag
              </button>
            </form>
            {tags.length >= 2 && (
              <form className="inline-form" onSubmit={handleMergeTags}>
                <select
                  className="select compact"
                  value={mergeSource}
                  onChange={(e) => setMergeSource(e.target.value)}
                >
                  <option value="">Source tag…</option>
                  {tags.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.usageCount})
                    </option>
                  ))}
                </select>
                <span className="muted small">→</span>
                <select
                  className="select compact"
                  value={mergeTarget}
                  onChange={(e) => setMergeTarget(e.target.value)}
                >
                  <option value="">Target tag…</option>
                  {tags.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.usageCount})
                    </option>
                  ))}
                </select>
                <button className="button" type="submit" disabled={!mergeSource || !mergeTarget}>
                  Merge
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      <form className="composer" onSubmit={handleCreateDatabase}>
        <input
          className="input grow"
          value={dbName}
          onChange={(e) => setDbName(e.target.value)}
          placeholder="New database name (e.g. Task Tracker)"
          dir="auto"
        />
        <select
          className="select compact"
          value={dbScope}
          onChange={(e) => setDbScope(e.target.value as 'global' | 'local')}
        >
          <option value="global">Global database</option>
          <option value="local" disabled={!currentSpaceId}>
            Local to space
          </option>
        </select>
        <select
          className="select compact"
          value={sourceKind}
          onChange={(e) => {
            const next = e.target.value as 'all' | 'type' | 'space' | 'tag';
            setSourceKind(next);
            if (next === 'type') setSourceRef(types[0]?.typeName ?? 'note');
            else if (next === 'space') setSourceRef(currentSpaceId ?? spaces[0]?.id ?? '');
            else if (next === 'tag') setSourceRef(tags[0]?.id ?? '');
            else setSourceRef('');
          }}
        >
          <option value="type">By object type</option>
          <option value="space">By space</option>
          <option value="tag">By tag</option>
          <option value="all">All objects</option>
        </select>
        {sourceKind === 'type' && (
          <select
            className="select compact"
            value={sourceRef}
            onChange={(e) => setSourceRef(e.target.value)}
          >
            {types.map((t) => (
              <option key={t.typeName} value={t.typeName}>
                {t.label}
              </option>
            ))}
          </select>
        )}
        {sourceKind === 'space' && (
          <select
            className="select compact"
            value={sourceRef}
            onChange={(e) => setSourceRef(e.target.value)}
          >
            {spaces.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
        {sourceKind === 'tag' && (
          <select
            className="select compact"
            value={sourceRef}
            onChange={(e) => setSourceRef(e.target.value)}
          >
            {tags.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        )}
        <button className="button primary" type="submit" disabled={!dbName.trim()}>
          Create database
        </button>
      </form>

      <div className="folder-bar">
        {databases.map((db) => (
          <button
            key={db.id}
            type="button"
            className={db.id === activeDbId ? 'chip is-active' : 'chip'}
            onClick={() => {
              setActiveDbId(db.id);
              setActiveViewId(null);
            }}
          >
            {db.name} ({db.scope})
          </button>
        ))}
        {databases.length === 0 && (
          <span className="muted small">No databases yet. Create one above.</span>
        )}
      </div>

      {queryResult && (
        <>
          <div className="view-toolbar">
            <div className="folder-bar">
              {queryResult.views.map((view) => (
                <button
                  key={view.id}
                  type="button"
                  className={view.id === activeView?.id ? 'chip is-active' : 'chip'}
                  onClick={() => setActiveViewId(view.id)}
                >
                  {view.name} · {view.viewType}
                </button>
              ))}
            </div>

            <form className="inline-form" onSubmit={handleAddView}>
              <input
                className="input"
                value={newViewName}
                onChange={(e) => setNewViewName(e.target.value)}
                placeholder="New view name"
              />
              <select
                className="select compact"
                value={newViewType}
                onChange={(e) => setNewViewType(e.target.value as DatabaseViewType)}
              >
                {VIEW_TYPES.map((vt) => (
                  <option key={vt} value={vt}>
                    {vt}
                  </option>
                ))}
              </select>
              <button className="button" type="submit" disabled={!newViewName.trim()}>
                + View
              </button>
            </form>

            {spaces.length > 0 && (
              <div className="inline-form">
                <select
                  className="select compact"
                  value={linkSpaceId}
                  onChange={(e) => setLinkSpaceId(e.target.value)}
                >
                  {spaces.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <button type="button" className="button" onClick={() => void handleLinkToSpace()}>
                  Link view to space
                </button>
              </div>
            )}
          </div>

          <div className="view-controls">
            <form className="inline-form" onSubmit={handleAddFilter}>
              <select
                className="select compact"
                value={filterField}
                onChange={(e) => setFilterField(e.target.value)}
              >
                <option value="title">Title</option>
                <option value="typeName">Type</option>
                <option value="tag">Tag</option>
                {queryResult.properties.map((p) => (
                  <option key={p.id} value={`prop:${p.key}`}>
                    Prop: {p.name}
                  </option>
                ))}
              </select>
              <select
                className="select compact"
                value={filterOp}
                onChange={(e) => setFilterOp(e.target.value)}
              >
                <option value="contains">contains</option>
                <option value="eq">equals</option>
                <option value="neq">not equals</option>
                <option value="not_empty">not empty</option>
                <option value="is_empty">is empty</option>
              </select>
              <input
                className="input"
                value={filterValue}
                onChange={(e) => setFilterValue(e.target.value)}
                placeholder="Filter value"
              />
              <button className="button" type="submit">
                Filter
              </button>
              {(activeView?.config.filters?.length ?? 0) > 0 && (
                <button
                  type="button"
                  className="link-button"
                  onClick={() => void saveViewConfig({ filters: [] })}
                >
                  Clear filters ({activeView?.config.filters?.length})
                </button>
              )}
            </form>

            <div className="inline-form">
              <select
                className="select compact"
                value={sortField}
                onChange={(e) => setSortField(e.target.value)}
              >
                <option value="title">Sort: Title</option>
                <option value="updatedAt">Sort: Updated</option>
                {queryResult.properties.map((p) => (
                  <option key={p.id} value={`prop:${p.key}`}>
                    Sort: {p.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="button"
                onClick={() => {
                  const nextDesc = !sortDesc;
                  setSortDesc(nextDesc);
                  void saveViewConfig({ sorts: [{ field: sortField, descending: nextDesc }] });
                }}
              >
                {sortDesc ? '↓ Desc' : '↑ Asc'}
              </button>
              {activeView?.viewType === 'kanban' && (
                <select
                  className="select compact"
                  value={kanbanField}
                  onChange={(e) => {
                    setKanbanField(e.target.value);
                    void saveViewConfig({ kanbanField: e.target.value });
                  }}
                >
                  <option value="typeName">Group: Type</option>
                  {queryResult.properties.map((p) => (
                    <option key={p.id} value={p.key}>
                      Group: {p.name}
                    </option>
                  ))}
                </select>
              )}
              {(activeView?.viewType === 'calendar' || activeView?.viewType === 'timeline') && (
                <select
                  className="select compact"
                  value={dateField}
                  onChange={(e) => {
                    setDateField(e.target.value);
                    void saveViewConfig({ dateField: e.target.value || null });
                  }}
                >
                  <option value="">Auto date</option>
                  <option value="updatedAt">Updated date</option>
                  {queryResult.properties
                    .filter((p) => p.propType === 'date' || p.propType === 'date_range')
                    .map((p) => (
                      <option key={p.id} value={p.key}>
                        {p.name}
                      </option>
                    ))}
                </select>
              )}
            </div>
          </div>

          {activeView?.viewType === 'table' && (
            <div className="db-table-wrap">
              <table className="db-table">
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Type</th>
                    <th>Tags</th>
                    {visibleProps.map((p) => (
                      <th key={p.id}>{p.name}</th>
                    ))}
                    {queryResult.rollups.map((r) => (
                      <th key={r.id}>{r.name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {queryResult.rows.map((row) => (
                    <tr
                      key={row.object.id}
                      className={row.object.id === selectedObjectId ? 'is-active' : undefined}
                      onClick={() => onSelectObject(row.object.id)}
                    >
                      <td dir="auto">{displayTitle(row.object.title, null)}</td>
                      <td>
                        <span className={`type-badge type-${row.object.typeName}`}>
                          {typeLabel(row.object.typeName)}
                        </span>
                      </td>
                      <td>{row.tags.map((t) => t.name).join(', ') || '—'}</td>
                      {visibleProps.map((p) => (
                        <td key={p.id}>{formatCellValue(row.properties[p.key])}</td>
                      ))}
                      {queryResult.rollups.map((r) => (
                        <td key={r.id}>{formatCellValue(row.rollups[r.key])}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeView?.viewType === 'list' && (
            <div className="object-list">
              {queryResult.rows.map((row) => (
                <button
                  key={row.object.id}
                  type="button"
                  className={
                    row.object.id === selectedObjectId ? 'object-row is-active' : 'object-row'
                  }
                  onClick={() => onSelectObject(row.object.id)}
                >
                  <span className={`type-badge type-${row.object.typeName}`}>
                    {typeLabel(row.object.typeName)}
                  </span>
                  <span className="object-main">
                    <span className="object-title" dir="auto">
                      {displayTitle(row.object.title, null)}
                    </span>
                    <span className="muted small">
                      {row.tags.map((t) => `#${t.name}`).join(' ') || `Updated ${formatDate(row.object.updatedAt)}`}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {activeView?.viewType === 'kanban' && (
            <div className="kanban-board">
              {groupRowsByField(queryResult.rows, kanbanField).map((group) => (
                <div key={group.key} className="kanban-col">
                  <div className="kanban-col-head">
                    <strong>{group.label}</strong>
                    <span className="pill">{group.rows.length}</span>
                  </div>
                  <div className="kanban-cards">
                    {group.rows.map((row) => (
                      <button
                        key={row.object.id}
                        type="button"
                        className="kanban-card"
                        onClick={() => onSelectObject(row.object.id)}
                      >
                        <div className="object-title" dir="auto">
                          {displayTitle(row.object.title, null)}
                        </div>
                        <div className="muted small">{typeLabel(row.object.typeName)}</div>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeView?.viewType === 'calendar' && (
            <div className="calendar-grid">
              {calendarDays.map((day) => (
                <div key={day.iso} className="calendar-cell">
                  <div className="calendar-day">{day.day}</div>
                  {day.rows.map((row) => (
                    <button
                      key={row.object.id}
                      type="button"
                      className="calendar-chip"
                      onClick={() => onSelectObject(row.object.id)}
                    >
                      {displayTitle(row.object.title, null)}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}

          {activeView?.viewType === 'timeline' && (
            <div className="timeline-list">
              {queryResult.rows.map((row) => {
                const span = extractDateRange(row, dateField);
                return (
                  <button
                    key={row.object.id}
                    type="button"
                    className="timeline-row"
                    onClick={() => onSelectObject(row.object.id)}
                  >
                    <span className="object-title" dir="auto">
                      {displayTitle(row.object.title, null)}
                    </span>
                    <span className="timeline-bar">
                      {span ? `${span.start} → ${span.end}` : 'No date'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {activeView?.viewType === 'gallery' && (
            <div className="gallery-grid">
              {queryResult.rows.map((row) => (
                <button
                  key={row.object.id}
                  type="button"
                  className="gallery-card"
                  onClick={() => onSelectObject(row.object.id)}
                >
                  <span className={`type-badge type-${row.object.typeName}`}>
                    {typeLabel(row.object.typeName)}
                  </span>
                  <div className="object-title" dir="auto">
                    {displayTitle(row.object.title, null)}
                  </div>
                  <p className="muted small">
                    {row.object.content.slice(0, 80) || 'No content yet.'}
                  </p>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
