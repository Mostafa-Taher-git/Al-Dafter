import { AlarmClock, Bell, CalendarDays, Check, Clock, MapPin, VolumeX } from 'lucide-react';
import { calendarColorHex, formatDateChip, formatTimeDisplay } from '../../shared/calendar.js';
import type { CalendarEventEntry } from '../../shared/types.js';
import { PageIcon } from './PageIcon';
import { NotionDialog } from './RadixUI';

export interface ActiveCalendarAlert {
  key: string;
  event: CalendarEventEntry;
  occurrenceDate: string;
  scheduledAt: number;
}

export function CalendarAlertOverlay({
  alert,
  onDismiss,
  onSnooze,
  onComplete,
  onOpenMeetings,
}: {
  alert: ActiveCalendarAlert | null;
  onDismiss: () => void;
  onSnooze: (minutes: number) => void;
  onComplete?: (eventId: string) => void;
  onOpenMeetings: () => void;
}): React.ReactElement | null {
  if (!alert) return null;
  const { event, occurrenceDate } = alert;
  const accent = calendarColorHex(event.color);
  const isLong = event.alertStyle === 'fullscreen_long';

  return (
    <NotionDialog
      open
      onOpenChange={(open) => { if (!open) onDismiss(); }}
      className="calendar-alert-modal"
      overlayClassName="modal-backdrop calendar-alert-backdrop"
      ariaLabel={`Calendar alert: ${event.title}`}
      title={event.title}
    >
      <div className="calendar-alert-accent" style={{ backgroundColor: accent }} aria-hidden="true" />
      <div className="calendar-alert-badge" style={{ color: accent }}>
        {isLong ? <AlarmClock size={22} /> : <Bell size={22} />}
        <span>{event.kind === 'reminder' ? 'Reminder' : 'Upcoming event'}</span>
      </div>
      <div className="calendar-alert-title-row">
        {event.icon && <PageIcon name={event.icon} size={24} />}
        <h2 dir="auto">{event.title}</h2>
      </div>
      <div className="calendar-alert-meta">
        <span><CalendarDays size={14} />{formatDateChip(occurrenceDate)}</span>
        {event.startTime && (
          <span>
            <Clock size={14} />
            {formatTimeDisplay(event.startTime)}
            {event.endTime ? ` – ${formatTimeDisplay(event.endTime)}` : ''}
          </span>
        )}
        {event.location && <span><MapPin size={14} />{event.location}</span>}
      </div>
      {event.notes && <p className="calendar-alert-notes" dir="auto">{event.notes}</p>}
      <div className="calendar-alert-actions">
        <button type="button" className="secondary-button" onClick={() => onSnooze(10)}>
          Snooze 10m
        </button>
        {event.kind === 'reminder' && onComplete && (
          <button type="button" className="secondary-button" onClick={() => onComplete(event.id)}>
            <Check size={14} />Mark done
          </button>
        )}
        <button type="button" className="secondary-button" onClick={onOpenMeetings}>
          Open Meetings
        </button>
        <button type="button" className="primary-button" onClick={onDismiss}>
          <VolumeX size={14} />Dismiss
        </button>
      </div>
    </NotionDialog>
  );
}
