import type {
  CalendarAlertStyle, CalendarEntryKind, CalendarEventEntry, CalendarRepeatUnit, CustomRingtoneEntry,
} from './types.js';

export interface BuiltinRingtone {
  id: 'builtin:chime' | 'builtin:crystal' | 'builtin:marimba' | 'builtin:pulse' | 'builtin:classic';
  name: string;
  description: string;
  durationSec: number;
}

/** 5 ultra-compact built-in alert rings synthesized locally via Web Audio API (zero binary bloat). */
export const BUILTIN_RINGTONES: readonly BuiltinRingtone[] = [
  { id: 'builtin:chime', name: 'Soft Chime', description: 'Warm rising triad alarm chime', durationSec: 2.3 },
  { id: 'builtin:crystal', name: 'Crystal Drops', description: 'Bright sparkling alarm bells', durationSec: 2.4 },
  { id: 'builtin:marimba', name: 'Warm Marimba', description: 'Full rhythmic marimba alarm', durationSec: 2.3 },
  { id: 'builtin:pulse', name: 'Calm Pulse', description: 'Resonant dual-chord wake pulse', durationSec: 2.2 },
  { id: 'builtin:classic', name: 'Classic Bell', description: 'Loud classic twin alarm bell', durationSec: 2.4 },
] as const;

export const DEFAULT_RINGTONE_ID = BUILTIN_RINGTONES[0]!.id;
export const SILENT_RINGTONE_ID = 'silent';

export interface CalendarColorOption {
  id: string;
  label: string;
  hex: string;
}

export const CALENDAR_COLORS: readonly CalendarColorOption[] = [
  { id: 'blue', label: 'Blue', hex: '#4c8bf5' },
  { id: 'purple', label: 'Purple', hex: '#9b77e8' },
  { id: 'green', label: 'Green', hex: '#49a878' },
  { id: 'orange', label: 'Orange', hex: '#e08a3c' },
  { id: 'red', label: 'Red', hex: '#e0625b' },
  { id: 'pink', label: 'Pink', hex: '#d46a9e' },
  { id: 'yellow', label: 'Yellow', hex: '#d4a73d' },
  { id: 'gray', label: 'Slate', hex: '#8b8b89' },
] as const;

export const CALENDAR_COLOR_IDS = new Set(CALENDAR_COLORS.map((item) => item.id));

export const ALERT_PRESETS: ReadonlyArray<{ label: string; minutes: number | null }> = [
  { label: 'No alert', minutes: null },
  { label: 'At time of event', minutes: 0 },
  { label: '10 mins before', minutes: 10 },
  { label: '15 mins before', minutes: 15 },
  { label: '1 hour before', minutes: 60 },
  { label: '1 day before', minutes: 1440 },
];

export const ALERT_STYLE_OPTIONS: ReadonlyArray<{ id: CalendarAlertStyle; title: string; subtitle: string }> = [
  {
    id: 'notification',
    title: 'Notification',
    subtitle: 'Quiet banner & local Inbox notice with short sound.',
  },
  {
    id: 'fullscreen_short',
    title: 'Full screen: short sound',
    subtitle: 'Focused alert overlay with a single crisp ring.',
  },
  {
    id: 'fullscreen_long',
    title: 'Full screen: long sound',
    subtitle: 'Focused alarm overlay with a repeating ring until dismissed.',
  },
];

export function calendarColorHex(colorId: string | undefined): string {
  return CALENDAR_COLORS.find((item) => item.id === colorId)?.hex ?? CALENDAR_COLORS[0]!.hex;
}

export function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseIsoDate(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const result = new Date(year, month, day, 12, 0, 0, 0);
  if (result.getFullYear() !== year || result.getMonth() !== month || result.getDate() !== day) return null;
  return result;
}

export function parseTimeHm(hm: string | undefined): { hours: number; minutes: number } | null {
  if (!hm) return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hm.trim());
  if (!match) return null;
  return { hours: Number(match[1]), minutes: Number(match[2]) };
}

export function formatTimeDisplay(hm: string | undefined): string {
  const parsed = parseTimeHm(hm);
  if (!parsed) return '';
  const suffix = parsed.hours >= 12 ? 'PM' : 'AM';
  const hour12 = parsed.hours % 12 || 12;
  return `${hour12}:${String(parsed.minutes).padStart(2, '0')} ${suffix}`;
}

export function formatDateChip(iso: string): string {
  const parsed = parseIsoDate(iso);
  if (!parsed) return iso;
  try {
    return new Intl.DateTimeFormat('en-US', { weekday: 'short', day: 'numeric', month: 'short' }).format(parsed);
  } catch {
    return iso;
  }
}

export function formatAlertLabel(minutes: number | null, kind: CalendarEntryKind = 'event'): string {
  if (minutes === null) return kind === 'reminder' ? 'No early alert' : 'No alert';
  if (minutes === 0) return kind === 'reminder' ? 'At scheduled time' : 'At time of event';
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return `${days} ${days === 1 ? 'day' : 'days'} before`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${hours} ${hours === 1 ? 'hour' : 'hours'} before`;
  }
  return `${minutes} ${minutes === 1 ? 'min' : 'mins'} before`;
}

export function formatRepeatLabel(unit: CalendarRepeatUnit, interval = 1): string {
  const count = Math.max(1, Math.floor(interval || 1));
  if (unit === 'none') return "Don't repeat";
  if (count === 1) {
    if (unit === 'day') return 'Every day';
    if (unit === 'week') return 'Every week';
    if (unit === 'month') return 'Every month';
    return 'Every year';
  }
  const plural = unit === 'day' ? 'days' : unit === 'week' ? 'weeks' : unit === 'month' ? 'months' : 'years';
  return `Every ${count} ${plural}`;
}

export function formatAlertStyleLabel(style: CalendarAlertStyle): string {
  return ALERT_STYLE_OPTIONS.find((item) => item.id === style)?.title ?? 'Notification';
}

export function resolveRingtoneName(ringtoneId: string | undefined, customRingtones: readonly CustomRingtoneEntry[] = []): string {
  if (!ringtoneId || ringtoneId === SILENT_RINGTONE_ID) return 'Silent';
  const builtin = BUILTIN_RINGTONES.find((item) => item.id === ringtoneId);
  if (builtin) return builtin.name;
  const custom = customRingtones.find((item) => item.id === ringtoneId);
  if (custom) return custom.name;
  return BUILTIN_RINGTONES[0]!.name;
}

export function formatFileSizeShort(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function localTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export interface TimezoneOption {
  id: string;
  label: string;
  offsetLabel: string;
}

const FALLBACK_TIMEZONES = [
  'UTC', 'Africa/Cairo', 'Africa/Casablanca', 'Africa/Johannesburg', 'Africa/Lagos', 'Africa/Nairobi',
  'America/Anchorage', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Mexico_City',
  'America/New_York', 'America/Sao_Paulo', 'America/Toronto',
  'Asia/Baghdad', 'Asia/Bangkok', 'Asia/Beirut', 'Asia/Dubai', 'Asia/Hong_Kong', 'Asia/Jakarta',
  'Asia/Karachi', 'Asia/Kolkata', 'Asia/Kuwait', 'Asia/Qatar', 'Asia/Riyadh', 'Asia/Seoul',
  'Asia/Shanghai', 'Asia/Singapore', 'Asia/Tokyo',
  'Australia/Adelaide', 'Australia/Melbourne', 'Australia/Sydney',
  'Europe/Amsterdam', 'Europe/Athens', 'Europe/Berlin', 'Europe/Istanbul', 'Europe/London',
  'Europe/Madrid', 'Europe/Moscow', 'Europe/Paris', 'Europe/Rome', 'Europe/Zurich',
  'Pacific/Auckland', 'Pacific/Honolulu',
];

function computeGmtOffsetLabel(timeZone: string, refDate: Date): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' }).formatToParts(refDate);
    const tzPart = parts.find((part) => part.type === 'timeZoneName')?.value;
    if (tzPart) return tzPart.replace('UTC', 'GMT');
  } catch {
    // Fallback below
  }
  return 'GMT';
}

export function getTimezoneOptions(refDate = new Date()): TimezoneOption[] {
  let zones: string[];
  try {
    const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
    zones = typeof intl.supportedValuesOf === 'function' ? intl.supportedValuesOf('timeZone') : FALLBACK_TIMEZONES;
  } catch {
    zones = FALLBACK_TIMEZONES;
  }
  const local = localTimeZone();
  const unique = Array.from(new Set([local, ...zones]));
  return unique.map((id) => {
    const parts = id.split('/');
    const city = (parts.at(-1) ?? id).replace(/_/g, ' ');
    const region = parts.length > 1 ? parts.slice(0, -1).join(' / ').replace(/_/g, ' ') : '';
    const offsetLabel = computeGmtOffsetLabel(id, refDate);
    return {
      id,
      label: region ? `${city} (${region})` : city,
      offsetLabel,
    };
  }).sort((a, b) => a.label.localeCompare(b.label));
}

export function formatTimezoneSummary(tz: string | undefined, refDate = new Date()): string {
  const zone = tz || localTimeZone();
  const offset = computeGmtOffsetLabel(zone, refDate);
  const pretty = zone.split('/').pop()?.replace(/_/g, ' ') || zone;
  return `(${offset}) ${pretty}`;
}

function diffDays(start: Date, target: Date): number {
  const utcStart = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const utcTarget = Date.UTC(target.getFullYear(), target.getMonth(), target.getDate());
  return Math.round((utcTarget - utcStart) / 86_400_000);
}

/** Check whether an event (including multi-day & repeating occurrences) occurs on a given YYYY-MM-DD date. */
export function eventOccursOnDate(event: CalendarEventEntry, targetIso: string): boolean {
  const start = parseIsoDate(event.startDate);
  const end = parseIsoDate(event.endDate || event.startDate) ?? start;
  const target = parseIsoDate(targetIso);
  if (!start || !end || !target) return false;
  const spanDays = Math.max(0, diffDays(start, end));
  const delta = diffDays(start, target);
  if (delta < 0) return false;

  const interval = Math.max(1, Math.floor(event.repeatInterval || 1));
  if (event.repeatUnit === 'none') {
    return delta <= spanDays;
  }
  if (event.repeatUnit === 'day') {
    return (delta % interval) <= spanDays;
  }
  if (event.repeatUnit === 'week') {
    const cycle = interval * 7;
    return (delta % cycle) <= spanDays;
  }
  if (event.repeatUnit === 'month') {
    const monthsDiff = (target.getFullYear() - start.getFullYear()) * 12 + (target.getMonth() - start.getMonth());
    for (let offset = 0; offset <= spanDays; offset += 1) {
      const candidateStart = new Date(target.getFullYear(), target.getMonth(), target.getDate() - offset, 12);
      const mDiff = (candidateStart.getFullYear() - start.getFullYear()) * 12 + (candidateStart.getMonth() - start.getMonth());
      if (mDiff >= 0 && mDiff % interval === 0) {
        const lastDayOfMonth = new Date(candidateStart.getFullYear(), candidateStart.getMonth() + 1, 0).getDate();
        const expectedDay = Math.min(start.getDate(), lastDayOfMonth);
        if (candidateStart.getDate() === expectedDay) return true;
      }
    }
    void monthsDiff;
    return false;
  }
  if (event.repeatUnit === 'year') {
    for (let offset = 0; offset <= spanDays; offset += 1) {
      const candidateStart = new Date(target.getFullYear(), target.getMonth(), target.getDate() - offset, 12);
      const yDiff = candidateStart.getFullYear() - start.getFullYear();
      if (yDiff >= 0 && yDiff % interval === 0 && candidateStart.getMonth() === start.getMonth()) {
        const lastDayOfMonth = new Date(candidateStart.getFullYear(), candidateStart.getMonth() + 1, 0).getDate();
        const expectedDay = Math.min(start.getDate(), lastDayOfMonth);
        if (candidateStart.getDate() === expectedDay) return true;
      }
    }
    return false;
  }
  return false;
}

/** Return all events & reminders occurring on a specific YYYY-MM-DD date, sorted chronologically. */
export function getEventsForDate(events: readonly CalendarEventEntry[], dateIso: string): CalendarEventEntry[] {
  return events
    .filter((event) => eventOccursOnDate(event, dateIso))
    .slice()
    .sort((left, right) => {
      if (left.allDay !== right.allDay) return left.allDay ? -1 : 1;
      const lt = left.startTime ?? '99:99';
      const rt = right.startTime ?? '99:99';
      if (lt !== rt) return lt.localeCompare(rt);
      if (left.kind !== right.kind) return left.kind === 'event' ? -1 : 1;
      return left.title.localeCompare(right.title);
    });
}

export interface DueCalendarAlert {
  key: string;
  event: CalendarEventEntry;
  occurrenceDate: string;
  scheduledAt: number;
  triggerAt: number;
  missed?: boolean;
}

function resolveEffectiveAlertMinutes(event: CalendarEventEntry): number | null {
  if (event.completed) return null;
  if (event.alertMinutes !== null) return event.alertMinutes;
  if (event.kind === 'reminder' && event.startTime) return 0;
  return null;
}

function alertKeyFor(event: CalendarEventEntry, dateIso: string, alertMinutes: number): string {
  const timeToken = event.allDay ? 'allday' : (event.startTime ?? 'none');
  return `${event.id}::${dateIso}::${timeToken}::${alertMinutes}`;
}

function collectOccurrenceTriggers(
  events: readonly CalendarEventEntry[],
  nowMs: number,
  startDayOffset: number,
  endDayOffset: number,
): DueCalendarAlert[] {
  const results: DueCalendarAlert[] = [];
  const today = new Date(nowMs);
  const checkDates: string[] = [];
  for (let offset = startDayOffset; offset <= endDayOffset; offset += 1) {
    const candidate = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset, 12);
    checkDates.push(toIsoDate(candidate));
  }

  for (const event of events) {
    const alertMinutes = resolveEffectiveAlertMinutes(event);
    if (alertMinutes === null) continue;

    for (const dateIso of checkDates) {
      if (!eventOccursOnDate(event, dateIso)) continue;
      const parsedDate = parseIsoDate(dateIso);
      if (!parsedDate) continue;
      const parsedTime = event.allDay ? { hours: 9, minutes: 0 } : parseTimeHm(event.startTime);
      if (!parsedTime) continue;
      const scheduledAt = new Date(
        parsedDate.getFullYear(),
        parsedDate.getMonth(),
        parsedDate.getDate(),
        parsedTime.hours,
        parsedTime.minutes,
        0,
        0,
      ).getTime();
      const triggerAt = scheduledAt - alertMinutes * 60_000;
      results.push({
        key: alertKeyFor(event, dateIso, alertMinutes),
        event,
        occurrenceDate: dateIso,
        scheduledAt,
        triggerAt,
      });
    }
  }
  return results;
}

/**
 * Find live alerts whose trigger time falls within [nowMs - lookbackMs, nowMs + 15000]
 * and have not yet been fired in `firedKeys`.
 */
export function getDueCalendarAlerts(
  events: readonly CalendarEventEntry[],
  nowMs: number,
  firedKeys: ReadonlySet<string>,
  lookbackMs = 5 * 60_000,
): DueCalendarAlert[] {
  return collectOccurrenceTriggers(events, nowMs, -1, 2)
    .filter((item) => (
      item.triggerAt <= nowMs + 15_000
      && item.triggerAt >= nowMs - lookbackMs
      && item.event.createdAt <= item.triggerAt + 60_000
      && !firedKeys.has(item.key)
    ))
    .map((item) => ({ ...item, missed: false }))
    .sort((a, b) => a.triggerAt - b.triggerAt);
}

/**
 * Find alerts that were missed while the app was closed or asleep:
 * triggerAt falls within [nowMs - maxMissedMs, nowMs - liveLookbackMs) and not yet acknowledged.
 */
export function getMissedCalendarAlerts(
  events: readonly CalendarEventEntry[],
  nowMs: number,
  firedKeys: ReadonlySet<string>,
  liveLookbackMs = 5 * 60_000,
  maxMissedMs = 24 * 60 * 60_000,
): DueCalendarAlert[] {
  const daysBack = Math.max(2, Math.ceil(maxMissedMs / 86_400_000) + 1);
  return collectOccurrenceTriggers(events, nowMs, -daysBack, 2)
    .filter((item) => (
      item.triggerAt < nowMs - liveLookbackMs
      && item.triggerAt >= nowMs - maxMissedMs
      // Only treat an alarm as missed if the event already existed when the alarm was scheduled to fire.
      && item.event.createdAt <= item.triggerAt + 60_000
      && !firedKeys.has(item.key)
    ))
    .map((item) => ({ ...item, missed: true }))
    .sort((a, b) => a.triggerAt - b.triggerAt);
}

/**
 * Compute upcoming future alert triggers over the next `horizonDays` (capped at `maxCount`)
 * for OS-level native scheduling (Android LocalNotifications).
 */
export function getUpcomingCalendarAlerts(
  events: readonly CalendarEventEntry[],
  nowMs: number,
  horizonDays = 30,
  maxCount = 48,
): DueCalendarAlert[] {
  const horizonEnd = nowMs + horizonDays * 86_400_000;
  const seen = new Set<string>();
  return collectOccurrenceTriggers(events, nowMs, 0, horizonDays + 2)
    .filter((item) => {
      if (item.triggerAt <= nowMs + 5_000 || item.triggerAt > horizonEnd) return false;
      if (seen.has(item.key)) return false;
      seen.add(item.key);
      return true;
    })
    .sort((a, b) => a.triggerAt - b.triggerAt)
    .slice(0, maxCount);
}

export function formatMissedElapsed(triggerAt: number, nowMs = Date.now()): string {
  const deltaMin = Math.max(1, Math.round((nowMs - triggerAt) / 60_000));
  if (deltaMin < 60) return `${deltaMin} ${deltaMin === 1 ? 'min' : 'mins'} ago`;
  const hours = Math.floor(deltaMin / 60);
  const mins = deltaMin % 60;
  if (hours < 24) {
    return mins > 0 ? `${hours}h ${mins}m ago` : `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  }
  return 'Over 24h ago';
}

export function createDefaultCalendarDraft(
  kind: CalendarEntryKind,
  selectedDate: Date,
  defaultRingtoneId: string = DEFAULT_RINGTONE_ID,
): CalendarEventEntry {
  const dateIso = toIsoDate(selectedDate);
  const now = new Date();
  const hourAdvance = now.getMinutes() >= 45 ? 2 : 1;
  const nextHour = Math.min(22, now.getHours() + hourAdvance);
  const startTime = `${String(nextHour).padStart(2, '0')}:00`;
  const endTime = `${String(Math.min(23, nextHour + 1)).padStart(2, '0')}:00`;
  return {
    id: `cal-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    kind,
    title: '',
    icon: kind === 'event' ? '📅' : '🔔',
    color: kind === 'event' ? 'blue' : 'purple',
    allDay: false,
    startDate: dateIso,
    startTime,
    endDate: dateIso,
    endTime: kind === 'event' ? endTime : undefined,
    timezone: localTimeZone(),
    location: '',
    videoUrl: '',
    alertMinutes: kind === 'event' ? 10 : null,
    repeatUnit: 'none',
    repeatInterval: 1,
    alertStyle: kind === 'event' ? 'notification' : 'fullscreen_long',
    ringtoneId: defaultRingtoneId || DEFAULT_RINGTONE_ID,
    notes: '',
    linkedPageId: null,
    participants: [],
    attachments: [],
    completed: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}
