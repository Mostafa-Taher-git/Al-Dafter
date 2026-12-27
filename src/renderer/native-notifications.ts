import { Capacitor } from '@capacitor/core';
import { formatTimeDisplay, getUpcomingCalendarAlerts } from '../shared/calendar.js';
import type { CalendarEventEntry } from '../shared/types.js';

const CHANNEL_ID = 'al-dafter-alarms';
const NOTIFICATION_ID_BASE = 140_000;
const NOTIFICATION_ID_SPAN = 40_000;

let channelReady = false;
let actionListenerAttached = false;
let lastScheduleSignature = '';

function hashNotificationId(key: string): number {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return NOTIFICATION_ID_BASE + (Math.abs(hash) % NOTIFICATION_ID_SPAN);
}

/**
 * Schedule upcoming calendar & reminder alerts via native Android OS LocalNotifications
 * so reminders still fire reliably even when AL-Dafter is closed or backgrounded.
 * No-ops gracefully on Desktop Electron and plain web browsers.
 */
export async function syncNativeCalendarNotifications(
  events: readonly CalendarEventEntry[],
  options: { requestPermissionIfNeeded?: boolean; onOpenMeetings?: (eventId?: string) => void } = {},
): Promise<number> {
  if (!Capacitor.isNativePlatform()) return 0;
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');

    if (options.onOpenMeetings && !actionListenerAttached) {
      actionListenerAttached = true;
      void LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
        const extra = action.notification.extra as { eventId?: string } | undefined;
        options.onOpenMeetings?.(extra?.eventId);
      });
    }

    const upcoming = getUpcomingCalendarAlerts(events, Date.now(), 30, 48);
    const signature = upcoming.map((item) => `${item.key}@${item.triggerAt}:${item.event.title}`).join('|');
    if (signature === lastScheduleSignature && !options.requestPermissionIfNeeded) {
      return upcoming.length;
    }

    const perm = await LocalNotifications.checkPermissions();
    let granted = perm.display === 'granted';
    if (!granted && upcoming.length > 0 && options.requestPermissionIfNeeded) {
      const requested = await LocalNotifications.requestPermissions();
      granted = requested.display === 'granted';
    }
    if (!granted) return 0;

    if (!channelReady) {
      try {
        await LocalNotifications.createChannel({
          id: CHANNEL_ID,
          name: 'AL-Dafter Reminders & Alarms',
          description: 'Offline calendar reminders and event alarms',
          importance: 5,
          visibility: 1,
          vibration: true,
          lights: true,
        });
      } catch {
        // Channel creation may no-op on iOS or older Android builds.
      }
      channelReady = true;
    }

    // Cancel previously scheduled AL-Dafter notifications before rescheduling fresh horizon.
    const pending = await LocalNotifications.getPending();
    const toCancel = pending.notifications
      .filter((item) => item.id >= NOTIFICATION_ID_BASE && item.id < NOTIFICATION_ID_BASE + NOTIFICATION_ID_SPAN)
      .map((item) => ({ id: item.id }));
    if (toCancel.length > 0) {
      await LocalNotifications.cancel({ notifications: toCancel });
    }

    if (upcoming.length === 0) {
      lastScheduleSignature = signature;
      return 0;
    }

    const notifications = upcoming.map((item) => {
      const prefix = item.event.kind === 'reminder' ? 'Reminder' : 'Event';
      const timeLabel = item.event.allDay ? 'All day' : formatTimeDisplay(item.event.startTime);
      const bodyParts = [
        timeLabel,
        item.event.location?.trim(),
        item.event.notes?.trim(),
      ].filter(Boolean);
      return {
        id: hashNotificationId(item.key),
        title: `${prefix}: ${item.event.title || 'Untitled'}`,
        body: bodyParts.join(' · ') || item.occurrenceDate,
        channelId: CHANNEL_ID,
        schedule: {
          at: new Date(item.triggerAt),
          allowWhileIdle: true,
        },
        extra: {
          eventId: item.event.id,
          alertKey: item.key,
          occurrenceDate: item.occurrenceDate,
        },
      };
    });

    await LocalNotifications.schedule({ notifications });
    lastScheduleSignature = signature;
    return notifications.length;
  } catch {
    return 0;
  }
}
