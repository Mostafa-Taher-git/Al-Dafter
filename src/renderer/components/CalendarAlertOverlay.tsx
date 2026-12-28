import { AlarmClock, AlertTriangle, Bell, CalendarDays, Check, Clock, FileText, MapPin, VolumeX } from 'lucide-react';
import { calendarColorHex, formatDateChip, formatMissedElapsed, formatTimeDisplay } from '../../shared/calendar.js';
import type { CalendarEventEntry } from '../../shared/types.js';
import { PageIcon } from './PageIcon';
import { WorkspaceDialog } from './RadixUI';

export interface ActiveCalendarAlert {
  key: string;
  event: CalendarEventEntry;
  occurrenceDate: string;
  scheduledAt: number;
  triggerAt?: number;
  missed?: boolean;
}

export function CalendarAlertOverlay({
  alert,
  queuedCount = 0,
  onDismiss,
  onSnooze,
  onComplete,
  onOpenMeetings,
  onOpenNotes,
}: {
  alert: ActiveCalendarAlert | null;
  queuedCount?: number;
  onDismiss: () => void;
  onSnooze: (minutes: number) => void;
  onComplete?: (eventId: string) => void;
  onOpenMeetings: () => void;
  onOpenNotes?: (pageId: string) => void;
}): React.ReactElement | null {
  if (!alert) return null;
  const { event, occurrenceDate, missed, triggerAt } = alert;
  const accent = missed ? '#e08a3c' : calendarColorHex(event.color);
  const isLong = !missed && event.alertStyle === 'fullscreen_long';

  return (
    <WorkspaceDialog
      open
      onOpenChange={(open) => { if (!open) onDismiss(); }}
      className={`calendar-alert-modal${missed ? ' is-missed' : ''}`}
      overlayClassName="modal-backdrop calendar-alert-backdrop"
      ariaLabel={`${missed ? 'Missed calendar alert' : 'Calendar alert'}: ${event.title}`}
      title={event.title}
    >
      <div className="calendar-alert-accent" style={{ backgroundColor: accent }} aria-hidden="true" />
      <div className="calendar-alert-badge-row">
        <div className="calendar-alert-badge" style={{ color: accent }}>
          {missed ? <AlertTriangle size={20} /> : isLong ? <AlarmClock size={22} /> : <Bell size={22} />}
          <span dir="auto">
            {missed
              ? (event.kind === 'reminder' ? 'Missed reminder' : 'Missed event')
              : (event.kind === 'reminder' ? 'Reminder' : 'Upcoming event')}
          </span>
        </div>
        {missed && triggerAt !== undefined && (
          <span className="calendar-alert-missed-pill" dir="ltr">{formatMissedElapsed(triggerAt)}</span>
        )}
        {queuedCount > 0 && (
          <span className="calendar-alert-queue-pill" dir="ltr">+{queuedCount} more</span>
        )}
      </div>
      <div className="calendar-alert-title-row">
        {event.icon && <PageIcon name={event.icon} size={24} />}
        <h2 dir="auto">{event.title}</h2>
      </div>
      <div className="calendar-alert-meta">
        <span dir="ltr"><CalendarDays size={14} />{formatDateChip(occurrenceDate)}</span>
        {event.startTime && (
          <span dir="ltr">
            <Clock size={14} />
            {formatTimeDisplay(event.startTime)}
            {event.endTime ? ` – ${formatTimeDisplay(event.endTime)}` : ''}
          </span>
        )}
        {event.location && <span dir="auto"><MapPin size={14} />{event.location}</span>}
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
        {event.linkedPageId && onOpenNotes && (
          <button type="button" className="secondary-button" onClick={() => onOpenNotes(event.linkedPageId!)}>
            <FileText size={14} />Open notes
          </button>
        )}
        <button type="button" className="secondary-button" onClick={onOpenMeetings}>
          Open Meetings
        </button>
        <button type="button" className="primary-button" onClick={onDismiss}>
          <VolumeX size={14} />Dismiss
        </button>
      </div>
    </WorkspaceDialog>
  );
}
