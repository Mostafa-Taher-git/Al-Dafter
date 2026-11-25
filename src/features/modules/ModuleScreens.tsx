import { api, errorMessage } from '@/lib/api';
import { GeometricPattern } from '@/features/brand/GeometricPattern';
import type { Destination } from '@/features/shell/navigation';
import { displayTitle } from '@/lib/format';
import { BoltIcon, CheckIcon, ClockIcon, CloseIcon, DevicesIcon, FolderIcon, RepairIcon } from '@/lib/icons';
import type {
  AutomationLogItem, AutomationRule, AttachmentRecord, BackupInfo, ExternalReferenceRecord,
  HabitRecord, IntegrityReport, ReminderRecord, SyncLogItem, TrustedDevice,
} from '@/lib/types';
import { useEffect, useState } from 'react';

interface Props { onError: (msg: string) => void; onNotice: (msg: string) => void }
const fail = (onError: Props['onError']) => (cause: unknown) => onError(errorMessage(cause));

// ------------------------------------------------------------- journal view

export function JournalView({ onError, onNotice, onOpenObject, spaceId }: Props & { onOpenObject: (id: string) => void; spaceId: string | null }): React.ReactElement {
  const [habits, setHabits] = useState<HabitRecord[]>([]);
  const [reminders, setReminders] = useState<ReminderRecord[]>([]);
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [when, setWhen] = useState('');
  const [review, setReview] = useState<'day' | 'daily' | 'weekly'>('day');

  const load = (): void => {
    void Promise.all([api.habits.list(), api.reminders.list()])
      .then(([h, r]) => { setHabits(h); setReminders(r); })
      .catch(fail(onError));
  };
  useEffect(load, []);

  return (
    <section className="space-view">
      <header className="space-header"><div><h2 className="headline-lg">Habits, goals & journal</h2><p className="muted small">Local habits, streaks and reminders — no cloud, no AI.</p></div>
        <button className="button" disabled={!spaceId} onClick={() => {
          if (!spaceId) return;
          void api.objects.create({ typeName: 'journal_entry', title: new Date().toLocaleDateString(), content: `# ${review === 'weekly' ? 'Weekly' : review === 'daily' ? 'Daily' : ''} review\n\n`, spaceId, folderId: null })
            .then((detail) => { onOpenObject(detail.object.id); onNotice('Journal entry created.'); }).catch(fail(onError));
        }}>New journal entry</button>
      </header>
      <div className="calendar-view-tabs" role="tablist">
        {([['day', 'My Day'], ['daily', 'Daily Review'], ['weekly', 'Weekly Review']] as const).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={review === id} className={review === id ? 'filter-tab is-active' : 'filter-tab'} onClick={() => setReview(id)}>{label}</button>
        ))}
      </div>
      <form className="composer" onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        void api.habits.create(name.trim(), 'daily', 1, null).then(() => { setName(''); load(); onNotice('Habit created.'); }).catch(fail(onError));
      }}>
        <input className="input grow" value={name} onChange={(e) => setName(e.target.value)} placeholder="New habit (e.g. Read 20 minutes)" dir="auto" />
        <button className="button primary" type="submit" disabled={!name.trim()}>Add habit</button>
      </form>
      <div className="dash-grid">
        <article className="dash-card">
          <h3 className="headline-sm">Today's habits</h3>
          {habits.length === 0 ? <p className="muted small">No habits yet.</p> : (
            <ul className="dash-list">
              {habits.map((habit) => (
                <li key={habit.id}>
                  <button type="button" onClick={() => void api.habits.log(habit.id, 1, 'logged').then(() => { load(); onNotice('Logged.'); }).catch(fail(onError))}>
                    <span className="task-check"><CheckIcon size={12} /></span>
                    <span dir="auto">{habit.name}</span>
                  </button>
                  <span className="pill">{habit.todayCount}/{habit.targetCount} · {habit.streak} streak</span>
                </li>
              ))}
            </ul>
          )}
        </article>
        <article className="dash-card">
          <h3 className="headline-sm">Reminders</h3>
          <form className="inline-form" onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) return;
            const at = when ? new Date(when).getTime() : Date.now() + 3_600_000;
            void api.reminders.create(title.trim(), null, at, 'none').then(() => { setTitle(''); setWhen(''); load(); onNotice('Reminder created.'); }).catch(fail(onError));
          }}>
            <input className="input grow" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Reminder title" dir="auto" />
            <input className="input" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Remind at" />
            <button className="button primary" type="submit" disabled={!title.trim()}>Add</button>
          </form>
          {reminders.length === 0 ? <p className="muted small">No reminders.</p> : (
            <ul className="dash-list">
              {reminders.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => { if (r.objectId) onOpenObject(r.objectId); }}>
                    <ClockIcon size={14} /><span dir="auto">{displayTitle(r.title, null)}</span>
                  </button>
                  <span className="inline-form">
                    <button className="link-button" onClick={() => void api.reminders.snooze(r.id, Date.now() + 3_600_000).then(load).catch(fail(onError))}>Snooze</button>
                    <button className="link-button" onClick={() => void api.reminders.dismiss(r.id).then(load).catch(fail(onError))}>Dismiss</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </article>
      </div>
    </section>
  );
}

// -------------------------------------------------------------- automation

export function AutomationView({ onError, onNotice }: Props): React.ReactElement {
  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [log, setLog] = useState<AutomationLogItem[]>([]);
  const [name, setName] = useState('');
  const load = (): void => {
    void Promise.all([api.automation.listRules(), api.automation.listLog()])
      .then(([r, l]) => { setRules(r); setLog(l); }).catch(fail(onError));
  };
  useEffect(load, []);
  return (
    <section className="space-view">
      <header className="space-header"><div><h2 className="headline-lg">Local automation</h2><p className="muted small">Offline triggers and actions. Every run is logged locally.</p></div></header>
      <form className="composer" onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        void api.automation.createRule(name.trim(), 'object_created', 'note', 'add_tag', 'inbox')
          .then(() => { setName(''); load(); onNotice('Rule created.'); }).catch(fail(onError));
      }}>
        <input className="input grow" value={name} onChange={(e) => setName(e.target.value)} placeholder="Rule name" dir="auto" />
        <button className="button primary" type="submit" disabled={!name.trim()}>Create rule</button>
      </form>
      {rules.length === 0 ? <div className="empty"><BoltIcon size={26} /><h3>No automation rules</h3><p className="muted small">Create one above. Rules run on local object events only.</p></div> : (
        <div className="object-list">
          {rules.map((rule) => (
            <div key={rule.id} className="object-row">
              <span className="pill">{rule.triggerEvent}</span>
              <span className="object-main"><span className="object-title" dir="auto">{rule.name}</span><span className="muted small">{rule.actionKind} · {rule.actionValue}</span></span>
              <button className="button" type="button" onClick={() => void api.automation.toggleRule(rule.id, !rule.enabled).then(load).catch(fail(onError))}>
                {rule.enabled ? 'Pause' : 'Enable'}
              </button>
              <button className="icon-button danger-hover" title="Delete rule" onClick={() => void api.automation.deleteRule(rule.id).then(load).catch(fail(onError))}><CloseIcon size={15} /></button>
            </div>
          ))}
        </div>
      )}
      <section className="panel">
        <h3>Run log</h3>
        {log.length === 0 ? <p className="muted small">No runs recorded yet.</p> : (
          <ul className="dash-list">{log.slice(0, 20).map((item) => (
            <li key={item.id}><span>{item.ruleName} · {item.message}</span><span className="pill">{item.status}</span></li>
          ))}</ul>
        )}
      </section>
    </section>
  );
}

// ------------------------------------------------------------------- files

export function FilesView({ onError, onNotice }: Props): React.ReactElement {
  const [attachments, setAttachments] = useState<AttachmentRecord[]>([]);
  const [external, setExternal] = useState<ExternalReferenceRecord[]>([]);
  const [path, setPath] = useState('');
  const [label, setLabel] = useState('');
  const load = (): void => {
    void Promise.all([api.files.attachments(), api.files.external()])
      .then(([a, e]) => { setAttachments(a); setExternal(e); }).catch(fail(onError));
  };
  useEffect(load, []);
  return (
    <section className="space-view">
      <header className="space-header"><div><h2 className="headline-lg">Local files</h2><p className="muted small">Managed attachments and external references — paths are recorded, files stay on this device.</p></div></header>
      <form className="composer" onSubmit={(e) => {
        e.preventDefault();
        if (!path.trim()) return;
        void api.files.addAttachment(null, path.trim()).then(() => { setPath(''); load(); onNotice('Attachment recorded.'); }).catch(fail(onError));
      }}>
        <input className="input grow" value={path} onChange={(e) => setPath(e.target.value)} placeholder="Absolute path to a local file" dir="ltr" />
        <button className="button primary" type="submit" disabled={!path.trim()}>Add attachment</button>
      </form>
      <div className="dash-grid">
        <article className="dash-card">
          <h3 className="headline-sm">Attachments</h3>
          {attachments.length === 0 ? <p className="muted small">No attachments recorded.</p> : (
            <ul className="dash-list">{attachments.map((a) => (
              <li key={a.id}><span><FolderIcon size={14} /> {a.fileName}</span>
                <span className="inline-form"><span className="mono muted">{a.sizeBytes} B</span>
                  <button className="link-button danger" onClick={() => void api.files.removeAttachment(a.id).then(load).catch(fail(onError))}>Remove</button></span></li>
            ))}</ul>
          )}
        </article>
        <article className="dash-card">
          <h3 className="headline-sm">External references</h3>
          <form className="inline-form" onSubmit={(e) => {
            e.preventDefault();
            if (!label.trim() || !path.trim()) return;
            void api.files.addExternal(null, label.trim(), path.trim()).then(() => { setLabel(''); load(); onNotice('Reference added.'); }).catch(fail(onError));
          }}>
            <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label" dir="auto" />
            <button className="button" type="submit" disabled={!label.trim() || !path.trim()}>Add</button>
          </form>
          {external.length === 0 ? <p className="muted small">No external references.</p> : (
            <ul className="dash-list">{external.map((x) => (
              <li key={x.id}><span>{x.label}</span>
                <span className="inline-form"><span className={x.existsOnDisk ? 'pill is-home' : 'pill is-unsaved'}>{x.existsOnDisk ? 'Available' : 'Missing'}</span>
                  <button className="link-button danger" onClick={() => void api.files.removeExternal(x.id).then(load).catch(fail(onError))}>Remove</button></span></li>
            ))}</ul>
          )}
        </article>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ devices

export function DevicesView({ onError, onNotice }: Props): React.ReactElement {
  const [devices, setDevices] = useState<TrustedDevice[]>([]);
  const [log, setLog] = useState<SyncLogItem[]>([]);
  const [name, setName] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [code, setCode] = useState('');
  const load = (): void => {
    void Promise.all([api.devices.list(), api.devices.log()])
      .then(([d, l]) => { setDevices(d); setLog(l); }).catch(fail(onError));
  };
  useEffect(load, []);
  return (
    <section className="space-view">
      <header className="space-header"><div><h2 className="headline-lg">Devices & sync</h2><p className="muted small">Manual, direct peer-to-peer only. No cloud. Network transport is not part of this build; pairing intent is stored locally.</p></div></header>
      <form className="composer" onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim() || !endpoint.trim()) return;
        void api.devices.pair(name.trim(), endpoint.trim(), code || '0000')
          .then(() => { setName(''); setEndpoint(''); setCode(''); load(); onNotice('Device registered locally.'); }).catch(fail(onError));
      }}>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Device name" dir="auto" />
        <input className="input" value={endpoint} onChange={(e) => setEndpoint(e.target.value)} placeholder="LAN endpoint" dir="ltr" />
        <input className="input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Pair code" dir="ltr" />
        <button className="button primary" type="submit" disabled={!name.trim() || !endpoint.trim()}>Pair locally</button>
      </form>
      {devices.length === 0 ? <div className="empty"><DevicesIcon size={26} /><h3>No trusted devices</h3><p className="muted small">Register a peer above when P2P transport is available.</p></div> : (
        <div className="object-list">{devices.map((d) => (
          <div key={d.id} className="object-row">
            <DevicesIcon size={16} />
            <span className="object-main"><span className="object-title">{d.deviceName}</span><span className="muted small mono">{d.endpoint}</span></span>
            <button className="button danger" onClick={() => void api.devices.revoke(d.id).then(() => { load(); onNotice('Device revoked.'); }).catch(fail(onError))}>Revoke</button>
          </div>
        ))}</div>
      )}
      <section className="panel"><h3>Sync log</h3>
        {log.length === 0 ? <p className="muted small">No sync attempts recorded.</p> : (
          <ul className="dash-list">{log.map((item) => (
            <li key={item.id}><span>{item.details}</span><span className="pill">{item.status}</span></li>
          ))}</ul>
        )}
      </section>
    </section>
  );
}

// ----------------------------------------------------------- backup/recovery

export function BackupView({ onError, onNotice }: Props): React.ReactElement {
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const load = (): void => { void api.backup.list().then(setBackups).catch(fail(onError)); };
  useEffect(load, []);
  return (
    <section className="space-view">
      <header className="space-header"><div><h2 className="headline-lg">Backup & recovery</h2><p className="muted small">Local snapshots with SQLite integrity verification. Nothing leaves this device.</p></div>
        <button className="button primary" onClick={() => void api.backup.create().then(() => { load(); onNotice('Backup created and verified.'); }).catch(fail(onError))}>Create backup</button>
      </header>
      {backups.length === 0 ? <div className="empty"><h3>No backups yet</h3><p className="muted small">Create a local snapshot above.</p></div> : (
        <div className="object-list">{backups.map((b) => (
          <div key={b.fileName} className="object-row">
            <span className={b.quickCheckOk ? 'pill is-home' : 'pill is-unsaved'}>{b.quickCheckOk ? 'Verified' : 'Check failed'}</span>
            <span className="object-main"><span className="object-title mono">{b.fileName}</span><span className="muted small">{(b.sizeBytes / 1024).toFixed(0)} KB · {new Date(b.createdAt).toLocaleString()}</span></span>
            <button className="button" onClick={() => void api.backup.verify(b.fileName).then((ok) => onNotice(ok ? 'Integrity check passed.' : 'Integrity check failed.')).catch(fail(onError))}>Verify</button>
          </div>
        ))}</div>
      )}
    </section>
  );
}

export function RecoveryView({ onError }: Props): React.ReactElement {
  const [report, setReport] = useState<IntegrityReport | null>(null);
  const load = (): void => { void api.system.integrity().then(setReport).catch(fail(onError)); };
  useEffect(load, []);
  return (
    <section className="space-view">
      <header className="space-header"><div><h2 className="headline-lg">Recovery & vault health</h2><p className="muted small">Read-only checks. This screen never deletes or modifies data.</p></div>
        <button className="button" onClick={load}><RepairIcon size={15} /> Run checks</button>
      </header>
      {report === null ? <p className="muted">Running checks…</p> : (
        <div className="dash-grid">
          <article className="dash-card"><h3 className="headline-sm">Database</h3>
            <div className="inspector-rows">
              <div><span>quick_check</span><span>{report.quickCheck}</span></div>
              <div><span>Objects</span><span>{report.objects}</span></div>
              <div><span>Placements</span><span>{report.placements}</span></div>
              <div><span>Overall</span><span>{report.healthy ? 'Healthy' : 'Needs review'}</span></div>
            </div>
          </article>
          <article className="dash-card"><h3 className="headline-sm">References</h3>
            <div className="inspector-rows">
              <div><span>Orphan placements</span><span>{report.orphanPlacements}</span></div>
              <div><span>Objects without home</span><span>{report.objectsWithoutHome}</span></div>
              <div><span>Broken wiki links</span><span>{report.brokenWikiLinks}</span></div>
              <div><span>Trashed objects</span><span>{report.trashedObjects}</span></div>
            </div>
          </article>
        </div>
      )}
    </section>
  );
}

export function CalendarView({ onError, onNotice }: Props): React.ReactElement {
  const [view, setView] = useState<'day' | 'week' | 'month' | 'agenda'>('month');
  const [reminders, setReminders] = useState<ReminderRecord[]>([]);
  const [title, setTitle] = useState('');
  const [when, setWhen] = useState('');
  const [date, setDate] = useState(new Date());
  const load = (): void => { void api.reminders.list().then(setReminders).catch(fail(onError)); };
  useEffect(load, []);

  const dayKey = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const eventsFor = (d: Date): ReminderRecord[] => reminders.filter((r) => dayKey(new Date(r.remindAt)) === dayKey(d));
  const monthCells = (): Date[] => {
    const first = new Date(date.getFullYear(), date.getMonth(), 1);
    const start = new Date(first);
    start.setDate(1 - first.getDay());
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start); d.setDate(start.getDate() + i); return d;
    });
  };
  const weekDays = (): Date[] => Array.from({ length: 7 }, (_, i) => {
    const d = new Date(date); d.setDate(date.getDate() - date.getDay() + i); return d;
  });

  const exportIcs = (): void => {
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//AL-Dafter//Local//EN'];
    for (const r of reminders) {
      lines.push('BEGIN:VEVENT', `UID:${r.id}`, `DTSTAMP:${new Date(r.createdAt).toISOString().replace(/[-:]/g, '')}`,
        `DTSTART:${new Date(r.remindAt).toISOString().replace(/[-:]/g, '')}`, `SUMMARY:${r.title}`, 'END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    void navigator.clipboard?.writeText(lines.join('\r\n')).then(() => onNotice('ICS copied to clipboard.')).catch(fail(onError));
  };

  return (
    <section className="space-view">
      <header className="space-header">
        <div><h2 className="headline-lg">{date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
          <p className="muted small">Local reminders · direct notifications are separate from content sync.</p></div>
        <div className="inline-form">
          <button className="button" onClick={() => setDate(new Date())}>Today</button>
          <button className="button" onClick={() => setDate(new Date(date.getFullYear(), date.getMonth() - 1, 1))}>‹</button>
          <button className="button" onClick={() => setDate(new Date(date.getFullYear(), date.getMonth() + 1, 1))}>›</button>
          <button className="button" onClick={exportIcs}>Export .ics</button>
        </div>
      </header>

      <div className="calendar-view-tabs" role="tablist">
        {(['day', 'week', 'month', 'agenda'] as const).map((v) => (
          <button key={v} role="tab" aria-selected={view === v} className={view === v ? 'filter-tab is-active' : 'filter-tab'} onClick={() => setView(v)}>{v[0].toUpperCase() + v.slice(1)}</button>
        ))}
      </div>

      <form className="composer" onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return;
        void api.reminders.create(title.trim(), null, when ? new Date(when).getTime() : Date.now() + 3_600_000, 'none')
          .then(() => { setTitle(''); setWhen(''); load(); onNotice('Event created.'); }).catch(fail(onError));
      }}>
        <input className="input grow" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New event" dir="auto" />
        <input className="input" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="When" />
        <button className="button primary" type="submit" disabled={!title.trim()}>+ New event</button>
      </form>

      {view === 'agenda' ? (
        <ul className="dash-list">{reminders.length === 0 ? <li className="muted">No events.</li> : reminders.map((r) => (
          <li key={r.id}><span>{new Date(r.remindAt).toLocaleString()} · {r.title}</span>
            <span className="inline-form">
              <button className="link-button" onClick={() => void api.reminders.snooze(r.id, Date.now() + 900_000).then(load).catch(fail(onError))}>Snooze 15m</button>
              <button className="link-button" onClick={() => void api.reminders.dismiss(r.id).then(load).catch(fail(onError))}>Dismiss</button>
            </span></li>
        ))}</ul>
      ) : (
        <div className="calendar-grid">
          {(view === 'month' ? monthCells() : view === 'week' ? weekDays() : [date]).map((d, i) => (
            <div key={i} className="calendar-cell">
              <span className="calendar-day">{d.getDate()}{d.getMonth() !== date.getMonth() && view === 'month' ? ' ·' : ''}</span>
              {eventsFor(d).map((r) => <button key={r.id} className="calendar-chip" title={r.title} onClick={() => void api.reminders.dismiss(r.id).then(load).catch(fail(onError))}>{r.title}</button>)}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function SettingsView({ onError, onNotice, onNavigate }: Props & { onNavigate: (d: Destination) => void }): React.ReactElement {
  const [onboarded, setOnboarded] = useState(false);
  const [lockEnabled, setLockEnabled] = useState(false);
  const [pin, setPin] = useState('');
  const load = (): void => {
    void Promise.all([api.system.onboardingStatus(), api.system.lockStatus()])
      .then(([o, l]) => { setOnboarded(o); setLockEnabled(l); }).catch(fail(onError));
  };
  useEffect(load, []);

  const tools: Array<{ id: Destination; title: string; description: string; icon: React.ReactNode }> = [
    { id: 'system', title: 'Setup & lock', description: 'First-run environment, local PIN and privacy.', icon: <RepairIcon size={18} /> },
    { id: 'backup', title: 'Backup & recovery', description: 'Local snapshots with SQLite integrity verification.', icon: <ClockIcon size={18} /> },
    { id: 'recovery', title: 'Recovery & vault health', description: 'Read-only data integrity and repair report.', icon: <RepairIcon size={18} /> },
    { id: 'p2p', title: 'Devices & sync', description: 'Trusted device registry and manual sync log.', icon: <DevicesIcon size={18} /> },
    { id: 'automation', title: 'Automation', description: 'Offline rules, triggers and execution log.', icon: <BoltIcon size={18} /> },
    { id: 'importexport', title: 'Import & export', description: 'Portable Markdown and JSON for local files.', icon: <FolderIcon size={18} /> },
  ];

  return (
    <section className="space-view">
      <header className="space-header identity-panel">
        <div><h2 className="headline-lg">Settings</h2><p className="muted small">All system tools and local preferences. No account, no cloud, no telemetry.</p></div>
        <GeometricPattern variant="kufic" size={64} opacity={0.14} className="identity-glyph" />
      </header>

      <section className="panel">
        <h3>System tools</h3>
        <div className="dash-grid settings-grid">
          {tools.map((tool) => (
            <article key={tool.id} className="dash-card settings-card">
              <span className="settings-card-icon">{tool.icon}</span>
              <h3 className="headline-sm">{tool.title}</h3>
              <p className="muted small">{tool.description}</p>
              <button type="button" className="button" onClick={() => onNavigate(tool.id)}>Open</button>
            </article>
          ))}
        </div>
      </section>

      <section className="panel">
        <h3>Local preferences</h3>
        <div className="dash-grid">
          <article className="dash-card">
            <h3 className="headline-sm">First launch</h3>
            <p className="muted small">Onboarding state: {onboarded ? 'complete' : 'pending'}</p>
            <button className="button" onClick={() => void api.system.onboardingComplete().then(() => { load(); onNotice('Onboarding marked complete.'); }).catch(fail(onError))}>Mark onboarding complete</button>
          </article>
          <article className="dash-card">
            <h3 className="headline-sm">App lock</h3>
            <p className="muted small">PIN is hashed locally. {lockEnabled ? 'A lock PIN is set.' : 'No lock PIN set.'}</p>
            <form className="inline-form" onSubmit={(e) => {
              e.preventDefault();
              if (pin.trim().length < 4) return;
              void api.system.setLock(pin.trim()).then(() => { setPin(''); load(); onNotice('Local lock PIN set.'); }).catch(fail(onError));
            }}>
              <input className="input" type="password" value={pin} onChange={(e) => setPin(e.target.value)} placeholder="4+ character PIN" dir="ltr" />
              <button className="button" type="submit" disabled={pin.trim().length < 4}>Set PIN</button>
            </form>
          </article>
        </div>
      </section>
    </section>
  );
}

export function TransferView({ onError, onNotice }: Props): React.ReactElement {
  const [path, setPath] = useState('');
  const [result, setResult] = useState<string | null>(null);
  return (
    <section className="space-view">
      <header className="space-header"><div><h2 className="headline-lg">Import & export</h2><p className="muted small">Portable Markdown and JSON. External folders are never auto-synced.</p></div></header>
      <div className="dash-grid">
        <article className="dash-card">
          <h3 className="headline-sm">Export</h3>
          <p className="muted small">Write all active objects as Markdown files into the local exports folder.</p>
          <button className="button primary" onClick={() => void api.transfer.exportMarkdown()
            .then((r) => setResult(`Exported ${r.count} object(s) to ${r.path}`)).catch(fail(onError))}>Export Markdown</button>
          <button className="button" onClick={() => void api.transfer.exportJson()
            .then((json) => setResult(`JSON ready (${json.length} characters)`)).catch(fail(onError))}>Build JSON</button>
        </article>
        <article className="dash-card">
          <h3 className="headline-sm">Import from folder</h3>
          <form className="inline-form" onSubmit={(e) => {
            e.preventDefault();
            if (!path.trim()) return;
            void api.transfer.importMarkdown(path.trim())
              .then((n) => { setResult(`Imported ${n} Markdown file(s).`); onNotice('Import complete.'); }).catch(fail(onError));
          }}>
            <input className="input grow" value={path} onChange={(e) => setPath(e.target.value)} placeholder="Absolute folder path" dir="ltr" />
            <button className="button primary" type="submit" disabled={!path.trim()}>Import</button>
          </form>
          <p className="muted small">Original files are never modified or deleted.</p>
        </article>
      </div>
      {result && <div className="banner"><span className="mono">{result}</span></div>}
    </section>
  );
}

export function OnboardingView({ onError, onNotice }: Props): React.ReactElement {
  const [done, setDone] = useState<boolean | null>(null);
  const [pin, setPin] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  useEffect(() => {
    void Promise.all([api.system.onboardingStatus(), api.system.lockStatus()])
      .then(([o, locked]) => { setDone(o); setUnlocked(!locked); })
      .catch(fail(onError));
  }, []);

  return (
    <section className="onboarding-screen">
      <div className="onboarding-card">
        <div className="onboarding-glyph">
          <GeometricPattern variant="rosette" size={120} opacity={0.28} />
          <GeometricPattern variant="rub" size={64} opacity={0.5} />
        </div>
        <h1 className="headline-lg">Welcome to AL-Dafter</h1>
        <p className="muted">A private, offline workspace. No account, no cloud, no AI — your data stays on this device.</p>
        {done === null ? <p className="muted small">Checking local environment…</p> : !done ? (
          <form className="onboarding-form" onSubmit={(e) => {
            e.preventDefault();
            void api.system.onboardingComplete().then(() => { setDone(true); onNotice('Personal environment created.'); }).catch(fail(onError));
          }}>
            <label className="field"><span>Local app lock (optional)</span>
              <input className="input" type="password" value={pin} onChange={(e) => setPin(e.target.value)} placeholder="4+ characters" dir="ltr" />
            </label>
            <button className="button primary" type="submit">Create personal environment</button>
          </form>
        ) : !unlocked ? (
          <form className="onboarding-form" onSubmit={(e) => {
            e.preventDefault();
            void api.system.verifyLock(pin).then((ok) => {
              if (ok) { setUnlocked(true); onNotice('Vault unlocked.'); } else onError('Incorrect local PIN.');
            }).catch(fail(onError));
          }}>
            <label className="field"><span>Unlock local vault</span>
              <input className="input" type="password" value={pin} onChange={(e) => setPin(e.target.value)} dir="ltr" autoFocus />
            </label>
            <button className="button primary" type="submit">Unlock vault</button>
          </form>
        ) : (
          <div className="onboarding-form">
            <p className="muted small">Environment ready. Continue from the sidebar.</p>
            <button className="button" onClick={() => onNotice('Workspace ready.')}>Continue</button>
          </div>
        )}
        <p className="muted small">All settings and identity data are stored locally in SQLite.</p>
      </div>
    </section>
  );
}
