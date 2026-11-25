import { api, errorMessage } from '@/lib/api';
import { CloseIcon } from '@/lib/icons';
import type { TemplateRecord } from '@/lib/types';
import { useEffect, useState } from 'react';

export function TemplatesView({ onNotice, onError }: {
  onNotice: (msg: string) => void; onError: (msg: string) => void;
}): React.ReactElement {
  const [templates, setTemplates] = useState<TemplateRecord[]>([]);
  const [name, setName] = useState('');
  const [type, setType] = useState('note');

  const load = (): void => {
    void api.templates.list().then(setTemplates).catch((cause) => onError(errorMessage(cause)));
  };
  useEffect(load, []);

  return (
    <section className="space-view">
      <header className="space-header"><div><h2 className="headline-lg">Templates</h2><p className="muted small">Reusable starting points for new objects.</p></div></header>
      <form className="composer" onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        void api.templates.create(name.trim(), type, '', '')
          .then(() => { setName(''); load(); onNotice('Template created.'); })
          .catch((cause) => onError(errorMessage(cause)));
      }}>
        <input className="input grow" value={name} onChange={(e) => setName(e.target.value)} placeholder="Template name" dir="auto" />
        <select className="select compact" value={type} onChange={(e) => setType(e.target.value)} aria-label="Type">
          <option value="note">Note</option><option value="task">Task</option><option value="project">Project</option>
        </select>
        <button className="button primary" type="submit" disabled={!name.trim()}>Create template</button>
      </form>
      {templates.length === 0 ? (
        <div className="empty"><h3>No templates</h3><p className="muted small">Create one above, or save an object as a template from its History tab.</p></div>
      ) : (
        <div className="object-list">
          {templates.map((tpl) => (
            <div key={tpl.id} className="object-row">
              <span className="type-badge">{tpl.typeName}</span>
              <span className="object-main"><span className="object-title" dir="auto">{tpl.name}</span><span className="muted small">Saved template</span></span>
              <button type="button" className="icon-button danger-hover" title="Delete template" onClick={() => {
                void api.templates.remove(tpl.id).then(() => { load(); onNotice('Template deleted.'); }).catch((cause) => onError(errorMessage(cause)));
              }}><CloseIcon size={15} /></button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
