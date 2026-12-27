import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { MAX_CUSTOM_RINGTONES, MAX_RINGTONE_SIZE } from '../src/shared/asset-limits.js';
import {
  BUILTIN_RINGTONES, createDefaultCalendarDraft, eventOccursOnDate, formatAlertLabel,
  formatMissedElapsed, formatRepeatLabel, getDueCalendarAlerts, getEventsForDate,
  getMissedCalendarAlerts, getUpcomingCalendarAlerts,
} from '../src/shared/calendar.js';
import {
  applySnapshotToDoc, emptyWorkspaceSnapshot, normalizeCalendarEventList,
  normalizeCustomRingtoneList, snapshotFromDoc,
} from '../src/shared/crdt.js';
import type { CalendarEventEntry, CustomRingtoneEntry } from '../src/shared/types.js';

const VALID_HASH = 'a'.repeat(64);
const VALID_ASSET = `asset:${VALID_HASH}`;

describe('Calendar events, recurrence, alerts, and ringtone limits', () => {
  it('provides exactly 5 compact built-in rings and enforces the 512 KB / 20-ring custom cap', () => {
    expect(BUILTIN_RINGTONES).toHaveLength(5);
    expect(new Set(BUILTIN_RINGTONES.map((r) => r.id)).size).toBe(5);
    expect(MAX_RINGTONE_SIZE).toBe(512 * 1024);
    expect(MAX_CUSTOM_RINGTONES).toBe(20);

    const normalized = normalizeCustomRingtoneList([
      { id: 'r-ok', name: 'Soft Ping', asset: VALID_ASSET, mime: 'audio/wav', size: 12_000, durationSec: 1.5, addedAt: 100 },
      { id: 'r-big', name: 'Too Large', asset: `asset:${'b'.repeat(64)}`, mime: 'audio/mpeg', size: MAX_RINGTONE_SIZE + 1, addedAt: 101 },
      { id: 'r-bad-mime', name: 'Script', asset: `asset:${'c'.repeat(64)}`, mime: 'text/javascript', size: 500, addedAt: 102 },
      { id: 'r-bad-ref', name: 'Http', asset: 'https://example.com/a.mp3', mime: 'audio/mpeg', size: 500, addedAt: 103 },
    ]);
    expect(normalized).toHaveLength(1);
    expect(normalized![0]?.id).toBe('r-ok');
  });

  it('sanitizes calendar events (strips blocked emojis & unsafe URLs)', () => {
    const cleaned = normalizeCalendarEventList([
      {
        id: 'ev-1',
        kind: 'event',
        title: 'Standup',
        icon: '🏳️‍🌈',
        color: 'blue',
        allDay: false,
        startDate: '2026-12-25',
        startTime: '08:00',
        endDate: '2026-12-25',
        endTime: '09:00',
        videoUrl: 'javascript:alert(1)',
        alertMinutes: 10,
        repeatUnit: 'week',
        repeatInterval: 2,
        alertStyle: 'fullscreen_short',
        ringtoneId: 'builtin:chime',
        createdAt: 10,
        updatedAt: 20,
      },
      {
        id: 'ev-bad-date',
        kind: 'event',
        title: 'Invalid',
        color: 'blue',
        allDay: false,
        startDate: 'not-a-date',
        endDate: 'not-a-date',
        alertMinutes: null,
        repeatUnit: 'none',
        repeatInterval: 1,
        alertStyle: 'notification',
        ringtoneId: 'builtin:chime',
        createdAt: 10,
        updatedAt: 20,
      },
    ]);
    expect(cleaned).toHaveLength(1);
    expect(cleaned![0]?.icon).toBeUndefined();
    expect(cleaned![0]?.videoUrl).toBeUndefined();
    expect(cleaned![0]?.repeatInterval).toBe(2);
  });

  it('projects single-day, multi-day, daily, weekly, monthly (month-end), and yearly recurrences', () => {
    const base = createDefaultCalendarDraft('event', new Date(2026, 0, 31));
    const multiDay: CalendarEventEntry = { ...base, id: 'm1', title: 'Retreat', startDate: '2026-12-24', endDate: '2026-12-26', startTime: '09:00', repeatUnit: 'none', repeatInterval: 1 };
    expect(eventOccursOnDate(multiDay, '2026-12-23')).toBe(false);
    expect(eventOccursOnDate(multiDay, '2026-12-24')).toBe(true);
    expect(eventOccursOnDate(multiDay, '2026-12-25')).toBe(true);
    expect(eventOccursOnDate(multiDay, '2026-12-26')).toBe(true);
    expect(eventOccursOnDate(multiDay, '2026-12-27')).toBe(false);

    const every2Days: CalendarEventEntry = { ...base, id: 'd2', title: 'Standup', startDate: '2026-12-20', endDate: '2026-12-20', startTime: '08:00', repeatUnit: 'day', repeatInterval: 2 };
    expect(eventOccursOnDate(every2Days, '2026-12-20')).toBe(true);
    expect(eventOccursOnDate(every2Days, '2026-12-21')).toBe(false);
    expect(eventOccursOnDate(every2Days, '2026-12-22')).toBe(true);

    const monthlyEnd: CalendarEventEntry = { ...base, id: 'mo', startDate: '2026-01-31', endDate: '2026-01-31', repeatUnit: 'month', repeatInterval: 1 };
    expect(eventOccursOnDate(monthlyEnd, '2026-02-28')).toBe(true);
    expect(eventOccursOnDate(monthlyEnd, '2026-03-31')).toBe(true);
    expect(eventOccursOnDate(monthlyEnd, '2026-03-28')).toBe(false);

    const yearly: CalendarEventEntry = { ...base, id: 'yr', startDate: '2026-12-25', endDate: '2026-12-25', repeatUnit: 'year', repeatInterval: 1 };
    expect(eventOccursOnDate(yearly, '2027-12-25')).toBe(true);
    expect(eventOccursOnDate(yearly, '2027-12-24')).toBe(false);

    expect(getEventsForDate([multiDay, every2Days], '2026-12-24').map((e) => e.id)).toEqual(['d2', 'm1']);
  });

  it('computes due alerts including early alert offsets and skips fired or completed items', () => {
    const base = createDefaultCalendarDraft('event', new Date(2026, 11, 25));
    const event: CalendarEventEntry = {
      ...base,
      id: 'ev-due',
      title: 'Morning Sync',
      startDate: '2026-12-25',
      endDate: '2026-12-25',
      startTime: '08:00',
      endTime: '09:00',
      alertMinutes: 10,
      repeatUnit: 'none',
      repeatInterval: 1,
      createdAt: new Date(2026, 11, 25, 7, 0, 0).getTime(),
      updatedAt: new Date(2026, 11, 25, 7, 0, 0).getTime(),
    };
    const doneReminder: CalendarEventEntry = {
      ...base,
      id: 'rem-done',
      kind: 'reminder',
      title: 'Already Done',
      startDate: '2026-12-25',
      endDate: '2026-12-25',
      startTime: '07:50',
      alertMinutes: 0,
      completed: true,
    };
    const nowAt750 = new Date(2026, 11, 25, 7, 50, 0).getTime();
    const fired = new Set<string>();
    const due = getDueCalendarAlerts([event, doneReminder], nowAt750, fired);
    expect(due).toHaveLength(1);
    expect(due[0]?.event.id).toBe('ev-due');

    fired.add(due[0]!.key);
    expect(getDueCalendarAlerts([event, doneReminder], nowAt750, fired)).toHaveLength(0);

    expect(formatAlertLabel(30, 'reminder')).toBe('30 mins before');
    expect(formatAlertLabel(null, 'reminder')).toBe('No early alert');
    expect(formatRepeatLabel('week', 2)).toBe('Every 2 weeks');
  });

  it('surfaces missed alarms (> 5 min up to 24h) instead of silently dropping them and schedules upcoming OS alerts', () => {
    const base = createDefaultCalendarDraft('reminder', new Date(2026, 11, 25));
    const createdEarlier = new Date(2026, 11, 25, 6, 0, 0).getTime();
    const missedReminder: CalendarEventEntry = {
      ...base,
      id: 'rem-missed',
      kind: 'reminder',
      title: 'Pay electricity bill',
      startDate: '2026-12-25',
      endDate: '2026-12-25',
      startTime: '08:00',
      alertMinutes: 0,
      repeatUnit: 'none',
      repeatInterval: 1,
      createdAt: createdEarlier,
      updatedAt: createdEarlier,
    };
    const newlyLoggedPast: CalendarEventEntry = {
      ...base,
      id: 'ev-just-logged',
      kind: 'event',
      title: 'Retroactive note',
      startDate: '2026-12-25',
      endDate: '2026-12-25',
      startTime: '09:00',
      alertMinutes: 10,
      createdAt: new Date(2026, 11, 25, 10, 0, 0).getTime(),
      updatedAt: new Date(2026, 11, 25, 10, 0, 0).getTime(),
    };
    const oldMissed: CalendarEventEntry = {
      ...base,
      id: 'rem-ancient',
      kind: 'reminder',
      title: 'Two days ago',
      startDate: '2026-12-23',
      endDate: '2026-12-23',
      startTime: '08:00',
      alertMinutes: 0,
      createdAt: new Date(2026, 11, 22, 12, 0, 0).getTime(),
      updatedAt: new Date(2026, 11, 22, 12, 0, 0).getTime(),
    };
    const futureRecurring: CalendarEventEntry = {
      ...base,
      id: 'ev-daily',
      kind: 'event',
      title: 'Daily Review',
      startDate: '2026-12-25',
      endDate: '2026-12-25',
      startTime: '18:00',
      alertMinutes: 15,
      repeatUnit: 'day',
      repeatInterval: 1,
      createdAt: createdEarlier,
      updatedAt: createdEarlier,
    };

    // User opens app 2 hours after 08:00 reminder (10:00).
    const nowAt1000 = new Date(2026, 11, 25, 10, 0, 0).getTime();
    const fired = new Set<string>();
    expect(getDueCalendarAlerts([missedReminder, newlyLoggedPast, oldMissed], nowAt1000, fired)).toHaveLength(0);
    const missed = getMissedCalendarAlerts([missedReminder, newlyLoggedPast, oldMissed], nowAt1000, fired);
    expect(missed).toHaveLength(1);
    expect(missed[0]!.event.id).toBe('rem-missed');
    expect(missed[0]!.missed).toBe(true);
    expect(formatMissedElapsed(missed[0]!.triggerAt, nowAt1000)).toBe('2 hours ago');

    // Once acknowledged/fired, it never re-surfaces on restart.
    fired.add(missed[0]!.key);
    expect(getMissedCalendarAlerts([missedReminder], nowAt1000, fired)).toHaveLength(0);

    // Upcoming alerts for native OS scheduling span up to 30 days and cap at 48.
    const upcoming = getUpcomingCalendarAlerts([futureRecurring], nowAt1000, 30, 48);
    expect(upcoming.length).toBeGreaterThanOrEqual(30);
    expect(upcoming.length).toBeLessThanOrEqual(48);
    expect(upcoming[0]!.occurrenceDate).toBe('2026-12-25');
  });

  it('round-trips customRingtones, calendarEvents, and defaultRingtoneId cleanly through Yjs CRDT', () => {
    const ring: CustomRingtoneEntry = {
      id: 'ring-1',
      name: 'Morning Chime',
      asset: VALID_ASSET,
      mime: 'audio/wav',
      size: 4096,
      durationSec: 1.2,
      addedAt: 1700000000000,
    };
    const event: CalendarEventEntry = {
      ...createDefaultCalendarDraft('reminder', new Date(2026, 11, 25), 'ring-1'),
      id: 'cal-1',
      title: 'Take break',
      alertMinutes: 15,
      repeatUnit: 'day',
      repeatInterval: 1,
      alertStyle: 'fullscreen_long',
      ringtoneId: 'ring-1',
    };
    const doc = new Y.Doc();
    applySnapshotToDoc(doc, {
      ...emptyWorkspaceSnapshot(),
      customRingtones: [ring],
      calendarEvents: [event],
      workspaceSettings: { defaultRingtoneId: 'ring-1' },
    });
    const out = snapshotFromDoc(doc);
    expect(out.customRingtones).toHaveLength(1);
    expect(out.customRingtones![0]?.name).toBe('Morning Chime');
    expect(out.calendarEvents).toHaveLength(1);
    expect(out.calendarEvents![0]?.title).toBe('Take break');
    expect(out.calendarEvents![0]?.alertStyle).toBe('fullscreen_long');
    expect(out.workspaceSettings?.defaultRingtoneId).toBe('ring-1');

    // Deletion round-trip preserves empty arrays rather than resurrecting old entries.
    applySnapshotToDoc(doc, {
      ...emptyWorkspaceSnapshot(),
      customRingtones: [],
      calendarEvents: [],
    });
    const afterDelete = snapshotFromDoc(doc);
    expect(afterDelete.customRingtones).toEqual([]);
    expect(afterDelete.calendarEvents).toEqual([]);
    doc.destroy();
  });
});
