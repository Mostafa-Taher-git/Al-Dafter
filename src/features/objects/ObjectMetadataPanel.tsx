import { api, errorMessage } from '@/lib/api';
import { formatDate } from '@/lib/format';
import type {
  ObjectDetail,
  ObjectListItem,
  ObjectRelationItem,
  PropertyDefinition,
  PropertyValueRecord,
  RelationType,
  RollupValue,
  Tag,
} from '@/lib/types';
import { useEffect, useState } from 'react';

interface ObjectMetadataPanelProps {
  detail: ObjectDetail;
  spaceId: string | null;
  spaceObjects: ObjectListItem[];
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
  onMutated: () => Promise<void>;
}

export function ObjectMetadataPanel({
  detail,
  spaceId,
  spaceObjects,
  onError,
  onNotice,
  onMutated,
}: ObjectMetadataPanelProps): React.ReactElement {
  const objectId = detail.object.id;
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [objTags, setObjTags] = useState<Tag[]>([]);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState('#2563eb');
  const [propDefs, setPropDefs] = useState<PropertyDefinition[]>([]);
  const [propVals, setPropVals] = useState<PropertyValueRecord[]>([]);
  const [relTypes, setRelTypes] = useState<RelationType[]>([]);
  const [relations, setRelations] = useState<ObjectRelationItem[]>([]);
  const [rollups, setRollups] = useState<RollupValue[]>([]);
  const [linkRelTypeId, setLinkRelTypeId] = useState('');
  const [linkTargetId, setLinkTargetId] = useState('');

  const loadAll = async (): Promise<void> => {
    try {
      const [tags, oTags, defs, vals, rTypes, rels, rVals] = await Promise.all([
        api.tags.list(spaceId),
        api.tags.listForObject(objectId),
        api.properties.listDefinitions(spaceId),
        api.properties.listForObject(objectId),
        api.relations.listTypes(spaceId),
        api.relations.listForObject(objectId),
        api.rollups.evaluateForObject(objectId),
      ]);
      setAllTags(tags);
      setObjTags(oTags);
      setPropDefs(defs);
      setPropVals(vals);
      setRelTypes(rTypes);
      setRelations(rels);
      setRollups(rVals);
      setLinkRelTypeId((cur) => cur || rTypes[0]?.id || '');
      const candidate = spaceObjects.find((item) => item.object.id !== objectId);
      setLinkTargetId((cur) => cur || candidate?.object.id || '');
    } catch (cause) {
      onError(errorMessage(cause));
    }
  };

  useEffect(() => {
    void loadAll();
  }, [objectId, spaceId]);

  const attachedIds = new Set(objTags.map((t) => t.id));
  const availableTags = allTags.filter((t) => !attachedIds.has(t.id));

  const handleAttachTag = async (tagId: string): Promise<void> => {
    if (!tagId) return;
    try {
      setObjTags(await api.tags.attachObject(objectId, tagId));
      setAllTags(await api.tags.list(spaceId));
      await onMutated();
    } catch (cause) {
      onError(errorMessage(cause));
    }
  };

  const handleDetachTag = async (tagId: string): Promise<void> => {
    try {
      setObjTags(await api.tags.detachObject(objectId, tagId));
      setAllTags(await api.tags.list(spaceId));
      await onMutated();
    } catch (cause) {
      onError(errorMessage(cause));
    }
  };

  const handleCreateAndAttachTag = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!newTagName.trim()) return;
    try {
      const created = await api.tags.create(newTagName.trim(), newTagColor, null);
      setNewTagName('');
      setObjTags(await api.tags.attachObject(objectId, created.id));
      setAllTags(await api.tags.list(spaceId));
      onNotice(`Tag “${created.name}” attached.`);
      await onMutated();
    } catch (cause) {
      onError(errorMessage(cause));
    }
  };

  const valueForProp = (def: PropertyDefinition): unknown => {
    if (def.propType === 'created_at') return formatDate(detail.object.createdAt);
    if (def.propType === 'modified_at') return formatDate(detail.object.updatedAt);
    const found = propVals.find((v) => v.propertyId === def.id);
    return found ? found.value : def.defaultValue ?? '';
  };

  const saveProp = async (def: PropertyDefinition, raw: unknown): Promise<void> => {
    try {
      await api.properties.setValue(objectId, def.id, raw);
      setPropVals(await api.properties.listForObject(objectId));
      setRollups(await api.rollups.evaluateForObject(objectId));
      onNotice(`Updated ${def.name}.`);
      await onMutated();
    } catch (cause) {
      onError(errorMessage(cause));
    }
  };

  const handleLinkRelation = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!linkRelTypeId || !linkTargetId) return;
    try {
      await api.relations.link(linkRelTypeId, objectId, linkTargetId);
      setRelations(await api.relations.listForObject(objectId));
      setRollups(await api.rollups.evaluateForObject(objectId));
      onNotice('Relation linked.');
      await onMutated();
    } catch (cause) {
      onError(errorMessage(cause));
    }
  };

  const handleUnlinkRelation = async (relId: string): Promise<void> => {
    try {
      await api.relations.unlink(relId);
      setRelations(await api.relations.listForObject(objectId));
      setRollups(await api.rollups.evaluateForObject(objectId));
      onNotice('Relation unlinked.');
      await onMutated();
    } catch (cause) {
      onError(errorMessage(cause));
    }
  };

  return (
    <>
      <section className="panel">
        <h3>Tags</h3>
        <div className="tag-list">
          {objTags.map((tag) => (
            <span
              key={tag.id}
              className="tag-pill"
              style={tag.color ? { borderColor: tag.color } : undefined}
            >
              <span
                className="tag-swatch"
                style={{ background: tag.color ?? 'var(--color-accent)' }}
              />
              <span>{tag.name}</span>
              <button
                type="button"
                className="tag-remove"
                aria-label={`Remove tag ${tag.name}`}
                onClick={() => void handleDetachTag(tag.id)}
              >
                ×
              </button>
            </span>
          ))}
          {objTags.length === 0 && <span className="muted small">No tags yet.</span>}
        </div>
        {availableTags.length > 0 && (
          <select
            className="select compact"
            value=""
            onChange={(event) => void handleAttachTag(event.target.value)}
            aria-label="Attach existing tag"
          >
            <option value="">+ Attach tag…</option>
            {availableTags.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} {t.spaceId ? '(Space)' : '(Global)'}
              </option>
            ))}
          </select>
        )}
        <form className="inline-form" onSubmit={handleCreateAndAttachTag}>
          <input
            className="input"
            value={newTagName}
            onChange={(event) => setNewTagName(event.target.value)}
            placeholder="New global tag"
            dir="auto"
          />
          <input
            type="color"
            className="color-input"
            value={newTagColor}
            onChange={(event) => setNewTagColor(event.target.value)}
            aria-label="Tag color"
          />
          <button className="button" type="submit" disabled={!newTagName.trim()}>
            Add tag
          </button>
        </form>
      </section>

      <section className="panel">
        <h3>Properties</h3>
        {propDefs.length === 0 && (
          <p className="muted small">
            No custom properties defined yet. Create properties in the Databases workspace.
          </p>
        )}
        <div className="prop-grid">
          {propDefs.map((def) => {
            const val = valueForProp(def);
            if (def.propType === 'checkbox') {
              return (
                <label key={def.id} className="prop-row">
                  <span className="prop-label">{def.name}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(val)}
                    onChange={(event) => void saveProp(def, event.target.checked)}
                  />
                </label>
              );
            }
            if (def.propType === 'select') {
              const choices = Array.isArray(def.options?.choices)
                ? (def.options.choices as string[])
                : [];
              return (
                <label key={def.id} className="prop-row">
                  <span className="prop-label">{def.name}</span>
                  <select
                    className="select compact"
                    value={typeof val === 'string' ? val : ''}
                    onChange={(event) =>
                      void saveProp(def, event.target.value || null)
                    }
                  >
                    <option value="">—</option>
                    {choices.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              );
            }
            if (def.propType === 'formula' || def.propType === 'created_at' || def.propType === 'modified_at') {
              return (
                <div key={def.id} className="prop-row">
                  <span className="prop-label">{def.name}</span>
                  <span className="muted small">
                    {def.propType === 'formula'
                      ? String(def.options?.expression ?? 'Formula')
                      : String(val)}
                  </span>
                </div>
              );
            }
            return (
              <PropertyTextInput
                key={`${def.id}-${String(val)}`}
                def={def}
                initial={val}
                onSave={(next) => void saveProp(def, next)}
              />
            );
          })}
        </div>
        {rollups.length > 0 && (
          <div className="rollup-list">
            {rollups.map((r) => (
              <div key={r.rollupId} className="prop-row">
                <span className="prop-label">Rollup · {r.key}</span>
                <strong>{JSON.stringify(r.value)}</strong>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="panel">
        <h3>Relations &amp; Backlinks</h3>
        <ul className="placement-list">
          {relations.map((rel) => (
            <li key={rel.id} className="placement-row">
              <span className="pill">{rel.direction === 'outgoing' ? '→' : '←'} {rel.relationLabel}</span>
              <span className="grow" dir="auto">
                {rel.relatedTitle || 'Untitled'}
              </span>
              <button
                type="button"
                className="link-button danger"
                onClick={() => void handleUnlinkRelation(rel.id)}
              >
                Unlink
              </button>
            </li>
          ))}
          {relations.length === 0 && <li className="muted small">No relations yet.</li>}
        </ul>
        {relTypes.length > 0 && spaceObjects.some((o) => o.object.id !== objectId) && (
          <form className="inline-form" onSubmit={handleLinkRelation}>
            <select
              className="select compact"
              value={linkRelTypeId}
              onChange={(event) => setLinkRelTypeId(event.target.value)}
              aria-label="Relation type"
            >
              {relTypes.map((rt) => (
                <option key={rt.id} value={rt.id}>
                  {rt.name}
                </option>
              ))}
            </select>
            <select
              className="select compact"
              value={linkTargetId}
              onChange={(event) => setLinkTargetId(event.target.value)}
              aria-label="Related object"
            >
              {spaceObjects
                .filter((item) => item.object.id !== objectId)
                .map((item) => (
                  <option key={item.object.id} value={item.object.id}>
                    {item.object.title || 'Untitled'} ({item.object.typeName})
                  </option>
                ))}
            </select>
            <button className="button" type="submit">
              Link
            </button>
          </form>
        )}
      </section>
    </>
  );
}

function PropertyTextInput({
  def,
  initial,
  onSave,
}: {
  def: PropertyDefinition;
  initial: unknown;
  onSave: (value: unknown) => void;
}): React.ReactElement {
  const [draft, setDraft] = useState(
    initial === null || initial === undefined ? '' : String(initial),
  );
  const inputType =
    def.propType === 'number' || def.propType === 'currency' || def.propType === 'rating'
      ? 'number'
      : def.propType === 'date'
        ? 'date'
        : 'text';

  const commit = (): void => {
    const trimmed = draft.trim();
    if (!trimmed) {
      onSave(null);
      return;
    }
    if (inputType === 'number') {
      const n = Number(trimmed);
      onSave(Number.isNaN(n) ? trimmed : n);
      return;
    }
    onSave(trimmed);
  };

  return (
    <label className="prop-row">
      <span className="prop-label">{def.name}</span>
      <div className="inline-form">
        <input
          className="input"
          type={inputType}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={def.propType}
          dir="auto"
        />
        <button type="button" className="button" onClick={commit}>
          Set
        </button>
      </div>
    </label>
  );
}
