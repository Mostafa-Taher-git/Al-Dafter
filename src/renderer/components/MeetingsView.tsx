import { useMemo, useState } from 'react';
import {
  Bell, CalendarDays, Check, ChevronLeft, ChevronRight, Clock, FileText, MapPin, Plus, Repeat, Settings, Video,
} from 'lucide-react';
import {
  calendarColorHex, formatAlertLabel, formatRepeatLabel, formatTimeDisplay, getEventsForDate, toIsoDate,
} from '../../shared/calendar.js';
import type { CalendarEntryKind, CalendarEventEntry, PageRecord } from '../../shared/types.js';
import { weekStartsOnMonday } from '../settings-snapshot';
import { CalendarEventModal } from './CalendarEventModal';
import { PageIcon } from './PageIcon';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function monthGrid(month: Date): Date[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = new Date(first);
  const weekdayIndex = weekStartsOnMonday() ? (first.getDay() + 6) % 7 : first.getDay();
  start.setDate(1 - weekdayIndex);
  return Array.from({ length: 42 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return day;
  });
}

function isMeetingPage(page: PageRecord): boolean {
  return /meeting|stand-?up|sync|1:1|retro/i.test(page.title);
}

/**
 * Offline Meetings & Calendar hub: full event + reminder composer (Desktop & Mobile),
 * recurring schedules, custom ringtone alerts, and optional linked BlockNote meeting pages.
 */
export function MeetingsView({
  pages,
  events,
  onOpenPage,
  onCreateLinkedPage,
  onSaveEvent,
  onDeleteEvent,
  onToggleReminderComplete,
  onOpenRingtoneSettings,
  onError,
}: {
  pages: PageRecord[];
  events: CalendarEventEntry[];
  onOpenPage: (id: string) => void;
  onCreateLinkedPage: (entry: CalendarEventEntry) => Promise<void>;
  onSaveEvent: (entry: CalendarEventEntry) => Promise<void>;
  onDeleteEvent: (id: string) => Promise<void>;
  onToggleReminderComplete: (id: string) => Promise<void>;
  onOpenRingtoneSettings: () => void;
  onError: (message: string) => void;
}): React.ReactElement {
  const today = new Date();
  const todayIso = toIsoDate(today);
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [selected, setSelected] = useState(() => new Date(today.getFullYear(), today.getMonth(), today.getDate()));
  const [filterKind, setFilterKind] = useState<'all' | CalendarEntryKind>('all');
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerKind, setComposerKind] = useState<CalendarEntryKind>('event');
  const [editingEvent, setEditingEvent] = useState<CalendarEventEntry | null>(null);

  const selectedIso = toIsoDate(selected);
  const grid = useMemo(() => monthGrid(month), [month]);

  const meetingPages = useMemo(
    () => pages.filter((page) => !page.trashedAt && isMeetingPage(page)).sort((a, b) => b.updatedAt - a.updatedAt),
    [pages],
  );
  const pagesByIso = useMemo(() => {
    const map = new Map<string, PageRecord[]>();
    for (const page of meetingPages) {
      const key = toIsoDate(new Date(page.updatedAt));
      map.set(key, [...(map.get(key) ?? []), page]);
    }
    return map;
  }, [meetingPages]);

  const dayMarkers = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const day of grid) {
      const iso = toIsoDate(day);
      const colors: string[] = [];
      for (const entry of getEventsForDate(events, iso)) {
        colors.push(calendarColorHex(entry.color));
        if (colors.length >= 3) break;
      }
      if (colors.length < 3 && (pagesByIso.get(iso)?.length ?? 0) > 0) {
        colors.push('#8b8b89');
      }
      if (colors.length > 0) map.set(iso, colors);
    }
    return map;
  }, [events, grid, pagesByIso]);

  const selectedDayEvents = useMemo(() => {
    const all = getEventsForDate(events, selectedIso);
    if (filterKind === 'all') return all;
    return all.filter((entry) => entry.kind === filterKind);
  }, [events, filterKind, selectedIso]);

  const selectedMeetings = pagesByIso.get(selectedIso) ?? [];
  const totalDayCount = selectedDayEvents.length + selectedMeetings.length;

  const openNewComposer = (kind: CalendarEntryKind): void => {
    setEditingEvent(null);
    setComposerKind(kind);
    setComposerOpen(true);
  };

  const openEditComposer = (entry: CalendarEventEntry): void => {
    setEditingEvent(entry);
    setComposerKind(entry.kind);
    setComposerOpen(true);
  };

  const jumpToToday = (): void => {
    const now = new Date();
    setMonth(new Date(now.getFullYear(), now.getMonth(), 1));
    setSelected(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
  };

  return (
    <section className="meetings-view" aria-label="Meetings">
      <header className="meetings-header">
        <div>
          <span className="meetings-eyebrow"><CalendarDays size={15} /> Meetings &amp; Calendar</span>
          <h1>Meetings</h1>
          <p>Schedule offline events, reminders with custom alert sounds, and linked meeting notes. Everything stays on this device and syncs only with your paired peers.</p>
        </div>
        <div className="meetings-header-actions">
          <button type="button" className="secondary-button meetings-rings-btn" onClick={onOpenRingtoneSettings} title="Manage alert ringtones">
            <Settings size={14} /> Ringtones
          </button>
          <button type="button" className="secondary-button meetings-new-reminder" onClick={() => openNewComposer('reminder')}>
            <Bell size={14} /> New reminder
          </button>
          <button type="button" className="primary-button meetings-new" onClick={() => openNewComposer('event')}>
            <Plus size={15} /> New event
          </button>
        </div>
      </header>

      <div className="meetings-layout">
        <div className="meetings-calendar" role="grid" aria-label="Meetings calendar">
          <div className="meetings-calendar-head">
            <button type="button" className="icon-button small" aria-label="Previous month" onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))}><ChevronLeft size={15} /></button>
            <div className="meetings-calendar-title">
              <strong>{month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</strong>
              <button type="button" className="meetings-today-btn" onClick={jumpToToday}>Today</button>
            </div>
            <button type="button" className="icon-button small" aria-label="Next month" onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))}><ChevronRight size={15} /></button>
          </div>
          <div className="meetings-weekdays">{(weekStartsOnMonday() ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : WEEKDAYS).map((day) => <span key={day}>{day}</span>)}</div>
          <div className="meetings-days">
            {grid.map((day) => {
              const iso = toIsoDate(day);
              const dots = dayMarkers.get(iso) ?? [];
              const isSelected = iso === selectedIso;
              return (
                <button
                  type="button"
                  key={iso}
                  className={`meetings-day ${day.getMonth() !== month.getMonth() ? 'is-outside' : ''} ${isSelected ? 'is-selected' : ''} ${iso === todayIso ? 'is-today' : ''}`}
                  onClick={() => setSelected(day)}
                  onDoubleClick={() => { setSelected(day); openNewComposer('event'); }}
                  aria-label={day.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                >
                  <span>{day.getDate()}</span>
                  {dots.length > 0 && (
                    <span className="meetings-day-dots" aria-label={`${dots.length} scheduled items`}>
                      {dots.map((hex, index) => (
                        <span key={`${iso}-${index}`} className="meetings-day-dot" style={{ backgroundColor: isSelected ? '#fff' : hex }} />
                      ))}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <aside className="meetings-agenda">
          <div className="meetings-agenda-head">
            <div>
              <strong dir="auto">{selected.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</strong>
              <span dir="auto">{totalDayCount} item{totalDayCount === 1 ? '' : 's'}</span>
            </div>
            <div className="meetings-agenda-filters" role="tablist" aria-label="Filter day items">
              {(['all', 'event', 'reminder'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={filterKind === tab}
                  className={`meetings-filter-chip${filterKind === tab ? ' is-active' : ''}`}
                  onClick={() => setFilterKind(tab)}
                >
                  {tab === 'all' ? 'All' : tab === 'event' ? 'Events' : 'Reminders'}
                </button>
              ))}
            </div>
          </div>

          {selectedDayEvents.length > 0 || (filterKind === 'all' && selectedMeetings.length > 0) ? (
            <div className="meetings-list">
              {selectedDayEvents.map((entry) => {
                const hex = calendarColorHex(entry.color);
                const timeSummary = entry.allDay
                  ? 'All day'
                  : entry.startTime
                    ? `${formatTimeDisplay(entry.startTime)}${entry.endTime ? ` – ${formatTimeDisplay(entry.endTime)}` : ''}`
                    : (entry.kind === 'reminder' ? 'Any time' : '');
                return (
                  <div
                    key={entry.id}
                    className={`meetings-event-card${entry.kind === 'reminder' ? ' is-reminder' : ''}${entry.completed ? ' is-completed' : ''}`}
                  >
                    <span className="meetings-event-bar" style={{ backgroundColor: hex }} aria-hidden="true" />
                    {entry.kind === 'reminder' && (
                      <button
                        type="button"
                        className={`meetings-reminder-check${entry.completed ? ' is-checked' : ''}`}
                        aria-label={entry.completed ? `Mark ${entry.title} incomplete` : `Mark ${entry.title} done`}
                        aria-pressed={Boolean(entry.completed)}
                        onClick={() => void onToggleReminderComplete(entry.id)}
                      >
                        {entry.completed && <Check size={12} />}
                      </button>
                    )}
                    <button
                      type="button"
                      className="meetings-event-main"
                      onClick={() => openEditComposer(entry)}
                    >
                      <div className="meetings-event-title-line">
                        {entry.icon && entry.kind === 'event' && <PageIcon name={entry.icon} size={16} />}
                        <strong dir="auto">{entry.title}</strong>
                      </div>
                      <div className="meetings-event-meta" dir="auto">
                        {timeSummary && <span><Clock size={11} />{timeSummary}</span>}
                        {entry.location && <span><MapPin size={11} />{entry.location}</span>}
                        {entry.repeatUnit !== 'none' && <span><Repeat size={11} />{formatRepeatLabel(entry.repeatUnit, entry.repeatInterval)}</span>}
                        {entry.alertMinutes !== null && <span><Bell size={11} />{formatAlertLabel(entry.alertMinutes, entry.kind)}</span>}
                        {entry.videoUrl && <span><Video size={11} />Link</span>}
                      </div>
                    </button>
                    {entry.linkedPageId && (
                      <button
                        type="button"
                        className="icon-button small meetings-event-page-btn"
                        aria-label={`Open notes page for ${entry.title}`}
                        title="Open linked notes page"
                        onClick={() => onOpenPage(entry.linkedPageId!)}
                      >
                        <FileText size={14} />
                      </button>
                    )}
                  </div>
                );
              })}

              {filterKind === 'all' && selectedMeetings.length > 0 && (
                <>
                  {selectedDayEvents.length > 0 && <div className="meetings-sub-divider">Meeting notes</div>}
                  {selectedMeetings.map((page) => (
                    <button type="button" key={page.id} className="meetings-item" onClick={() => onOpenPage(page.id)}>
                      <PageIcon name={page.icon} size={18} />
                      <span><strong dir="auto">{page.title || 'Untitled'}</strong><small>{new Date(page.updatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</small></span>
                    </button>
                  ))}
                </>
              )}
            </div>
          ) : (
            <div className="meetings-empty">
              <CalendarDays size={22} />
              <span dir="auto">No events or reminders on this day.</span>
            </div>
          )}

          <div className="meetings-agenda-actions">
            <button type="button" className="primary-button meetings-add" onClick={() => openNewComposer('event')}>
              <Plus size={14} /> Add for this day
            </button>
            <button type="button" className="secondary-button meetings-add-reminder" onClick={() => openNewComposer('reminder')}>
              <Bell size={14} /> Reminder
            </button>
          </div>
        </aside>
      </div>

      <CalendarEventModal
        open={composerOpen}
        initialEvent={editingEvent}
        initialKind={composerKind}
        selectedDate={selected}
        onClose={() => setComposerOpen(false)}
        onSave={onSaveEvent}
        onDelete={onDeleteEvent}
        onOpenLinkedPage={async (entry) => {
          setComposerOpen(false);
          await onCreateLinkedPage(entry);
        }}
        onOpenRingtoneSettings={onOpenRingtoneSettings}
        onError={onError}
      />
    </section>
  );
}
