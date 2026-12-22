import { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import type { PageRecord } from '../../shared/types.js';
import { PageIcon } from './PageIcon';
import { weekStartsOnMonday } from '../settings-snapshot';
import { useMobilePlatform } from '../viewport';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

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

/** Offline meetings hub: a local calendar plus meeting-note pages. No AI, no accounts. */
export function MeetingsView({ pages, onOpenPage, onNewMeeting }: {
  pages: PageRecord[];
  onOpenPage: (id: string) => void;
  onNewMeeting: (title: string) => void;
}): React.ReactElement {
  const isMobile = useMobilePlatform();
  const today = new Date();
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [selected, setSelected] = useState(() => new Date(today.getFullYear(), today.getMonth(), today.getDate()));
  const meetings = useMemo(() => pages.filter((page) => !page.trashedAt && isMeetingPage(page)).sort((a, b) => b.updatedAt - a.updatedAt), [pages]);
  const byDay = useMemo(() => {
    const map = new Map<string, PageRecord[]>();
    for (const page of meetings) {
      const key = dayKey(new Date(page.updatedAt));
      map.set(key, [...(map.get(key) ?? []), page]);
    }
    return map;
  }, [meetings]);
  const selectedKey = dayKey(selected);
  const selectedMeetings = byDay.get(selectedKey) ?? [];
  const grid = monthGrid(month);

  return (
    <section className="meetings-view" aria-label="Meetings">
      <header className="meetings-header">
        <div>
          <span className="meetings-eyebrow"><CalendarDays size={15} /> Meetings</span>
          <h1>Meetings</h1>
          <p>Keep an offline calendar of meeting notes. Everything stays on this device and syncs only with your paired peers.</p>
        </div>
        {!(isMobile && meetings.length === 0) && (
          <button type="button" className="primary-button meetings-new" onClick={() => onNewMeeting(`Meeting — ${selected.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`)}>
            <Plus size={15} /> New meeting note
          </button>
        )}
      </header>

      {meetings.length === 0 && (
        <div className="meetings-empty-state">
          <CalendarDays size={26} aria-hidden="true" />
          <strong>No meetings yet</strong>
          <span>Capture local meeting notes anytime</span>
          <button type="button" className="primary-button" onClick={() => onNewMeeting(`Meeting — ${selected.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`)}>
            <Plus size={14} /> Start new meeting
          </button>
        </div>
      )}

      <div className="meetings-layout">
        <div className="meetings-calendar" role="grid" aria-label="Meetings calendar">
          <div className="meetings-calendar-head">
            <button type="button" className="icon-button small" aria-label="Previous month" onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))}><ChevronLeft size={15} /></button>
            <strong>{month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</strong>
            <button type="button" className="icon-button small" aria-label="Next month" onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))}><ChevronRight size={15} /></button>
          </div>
          <div className="meetings-weekdays">{(weekStartsOnMonday() ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : WEEKDAYS).map((day) => <span key={day}>{day}</span>)}</div>
          <div className="meetings-days">
            {grid.map((day) => {
              const key = dayKey(day);
              const count = byDay.get(key)?.length ?? 0;
              const isSelected = key === selectedKey;
              return (
                <button
                  type="button" key={key}
                  className={`meetings-day ${day.getMonth() !== month.getMonth() ? 'is-outside' : ''} ${isSelected ? 'is-selected' : ''} ${key === dayKey(today) ? 'is-today' : ''}`}
                  onClick={() => setSelected(day)}
                  aria-label={day.toLocaleDateString()}
                >
                  <span>{day.getDate()}</span>
                  {count > 0 && <span className="meetings-day-count" aria-label={`${count} meeting notes`}>{count}</span>}
                </button>
              );
            })}
          </div>
        </div>

        <aside className="meetings-agenda">
          <div className="meetings-agenda-head">
            <strong>{selected.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</strong>
            <span>{selectedMeetings.length} note{selectedMeetings.length === 1 ? '' : 's'}</span>
          </div>
          {selectedMeetings.length > 0 ? (
            <div className="meetings-list">
              {selectedMeetings.map((page) => (
                <button type="button" key={page.id} className="meetings-item" onClick={() => onOpenPage(page.id)}>
                  <PageIcon name={page.icon} size={20} />
                  <span><strong dir="auto">{page.title || 'Untitled'}</strong><small>{new Date(page.updatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</small></span>
                </button>
              ))}
            </div>
          ) : (
            <div className="meetings-empty"><CalendarDays size={22} /><span>No meeting notes on this day.</span></div>
          )}
          <button type="button" className="secondary-button meetings-add" onClick={() => onNewMeeting(`Meeting — ${selected.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`)}><Plus size={14} /> Add note for this day</button>
        </aside>
      </div>
    </section>
  );
}
