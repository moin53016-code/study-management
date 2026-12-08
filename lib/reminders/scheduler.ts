import webpush from "web-push";
import type { DbClient } from "@/lib/db/client";
import { formatTimeDisplay, isWithinQuietHours } from "@/lib/dates/timezone";

export interface PushSender {
  sendNotification(
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string
  ): Promise<{ statusCode: number }>;
}

export function createVapidPushSender(): PushSender | null {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT ?? "mailto:support@example.com";

  if (!publicKey || !privateKey) return null;
  webpush.setVapidDetails(subject, publicKey, privateKey);

  return {
    async sendNotification(subscription, payload) {
      const res = await webpush.sendNotification(subscription, payload);
      return { statusCode: res.statusCode };
    },
  };
}

export interface ReminderTickResult {
  checked: number;
  sent: number;
  deduplicated: number;
  skippedQuietHours: number;
  expiredSubscriptions: number;
  failed: number;
}

/**
 * Evaluates due class reminders for active semesters, enforces idempotency via
 * reminder_deliveries.idempotency_key, skips stale/past classes and quiet hours,
 * and marks expired (404/410) push subscriptions inactive.
 */
export async function processDueReminders(
  db: DbClient,
  pushSender: PushSender,
  now: Date = new Date()
): Promise<ReminderTickResult> {
  const result: ReminderTickResult = {
    checked: 0,
    sent: 0,
    deduplicated: 0,
    skippedQuietHours: 0,
    expiredSubscriptions: 0,
    failed: 0,
  };

  // Max reminder lead window is 30 minutes; never send stale reminders whose starts_at_utc <= now
  const maxWindowEnd = new Date(now.getTime() + 31 * 60 * 1000);

  const dueRes = await db.query(
    `SELECT
       o.id AS occurrence_id,
       o.user_id,
       o.semester_id,
       o.subject_name_snapshot,
       o.class_date,
       o.start_time,
       o.starts_at_utc,
       o.room,
       p.reminder_enabled,
       p.reminder_minutes_before,
       p.quiet_hours_start,
       p.quiet_hours_end,
       p.time_format,
       s.timezone AS semester_timezone
     FROM dated_class_occurrences o
     JOIN semesters s ON s.id = o.semester_id
     JOIN profiles p ON p.auth_user_id = o.user_id
     WHERE s.status = 'active'
       AND o.status = 'scheduled'
       AND o.deleted_at IS NULL
       AND p.reminder_enabled = TRUE
       AND o.starts_at_utc > $1
       AND o.starts_at_utc <= $2`,
    [now.toISOString(), maxWindowEnd.toISOString()]
  );

  for (const row of dueRes.rows) {
    result.checked += 1;
    const occurrenceId = String(row.occurrence_id);
    const userId = String(row.user_id);
    const semesterId = String(row.semester_id);
    const minutesBefore = Number(row.reminder_minutes_before ?? 10);
    const startsAtUtc = new Date(String(row.starts_at_utc));
    const msUntilStart = startsAtUtc.getTime() - now.getTime();
    const minUntilStart = msUntilStart / 60000;

    // Only trigger when within user's configured lead window
    if (minUntilStart > minutesBefore || minUntilStart <= 0) {
      continue;
    }

    const idempotencyKey = `${occurrenceId}:${userId}:${minutesBefore}`;

    // Check quiet hours
    const inQuietHours = isWithinQuietHours(
      now,
      String(row.semester_timezone ?? "UTC"),
      row.quiet_hours_start ? String(row.quiet_hours_start) : null,
      row.quiet_hours_end ? String(row.quiet_hours_end) : null
    );

    if (inQuietHours) {
      const ins = await db.query(
        `INSERT INTO reminder_deliveries (user_id, occurrence_id, reminder_minutes, idempotency_key, status)
         VALUES ($1, $2, $3, $4, 'skipped_quiet_hours')
         ON CONFLICT (idempotency_key) DO NOTHING`,
        [userId, occurrenceId, minutesBefore, idempotencyKey]
      );
      if (ins.rowCount === 0) result.deduplicated += 1;
      else result.skippedQuietHours += 1;
      continue;
    }

    // Reserve idempotency slot before external push call
    const reserve = await db.query(
      `INSERT INTO reminder_deliveries (user_id, occurrence_id, reminder_minutes, idempotency_key, status)
       VALUES ($1, $2, $3, $4, 'sent')
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING id`,
      [userId, occurrenceId, minutesBefore, idempotencyKey]
    );
    if (!reserve.rows[0]) {
      result.deduplicated += 1;
      continue;
    }
    const deliveryId = String(reserve.rows[0].id);

    const subsRes = await db.query(
      `SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1 AND is_active = TRUE`,
      [userId]
    );

    const timeFormatted = formatTimeDisplay(
      String(row.start_time),
      row.time_format === "24h" ? "24h" : "12h"
    );
    const roundedMins = Math.max(1, Math.round(minUntilStart));
    const roomPart = row.room ? `, ${String(row.room)}` : "";
    const subjectName = String(row.subject_name_snapshot);
    const title = `${subjectName} starts in ${roundedMins} min`;
    const body = `${subjectName} starts in ${roundedMins} minutes — ${timeFormatted}${roomPart}.`;
    const classDate = String(row.class_date);

    // Record in-app notification history
    await db.query(
      `INSERT INTO notifications (user_id, semester_id, occurrence_id, title, body, class_date)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [userId, semesterId, occurrenceId, title, body, classDate]
    );

    let anySent = false;
    for (const sub of subsRes.rows) {
      const subId = String(sub.id);
      try {
        await pushSender.sendNotification(
          {
            endpoint: String(sub.endpoint),
            keys: { p256dh: String(sub.p256dh), auth: String(sub.auth) },
          },
          JSON.stringify({
            title,
            body,
            url: `/today?date=${classDate}&occurrence=${occurrenceId}`,
            occurrenceId,
            classDate,
          })
        );
        anySent = true;
      } catch (err: unknown) {
        const statusCode =
          typeof err === "object" && err !== null && "statusCode" in err
            ? Number((err as { statusCode: unknown }).statusCode)
            : 500;
        if (statusCode === 404 || statusCode === 410) {
          await db.query(
            `UPDATE push_subscriptions SET is_active = FALSE, updated_at = NOW() WHERE id = $1`,
            [subId]
          );
          result.expiredSubscriptions += 1;
        } else {
          result.failed += 1;
        }
      }
    }

    if (anySent) {
      result.sent += 1;
    } else if (subsRes.rows.length > 0) {
      await db.query(
        `UPDATE reminder_deliveries SET status = 'failed' WHERE id = $1`,
        [deliveryId]
      );
    }
  }

  return result;
}
