import { NextRequest, NextResponse } from "next/server";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/client";
import { createVapidPushSender } from "@/lib/reminders/scheduler";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const db = getDb();
    const sender = createVapidPushSender();

    const title = "Study Management — Test Reminder";
    const body =
      "Class reminders are configured on this device. Remember: push notifications are not a continuous alarm clock.";

    await db.query(
      `INSERT INTO notifications (user_id, title, body) VALUES ($1, $2, $3)`,
      [auth.userId, title, body]
    );

    if (!sender) {
      return NextResponse.json(
        {
          ok: false,
          inAppSaved: true,
          error:
            "VAPID keys are not configured on the server (NEXT_PUBLIC_VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY). Saved an in-app notification instead.",
        },
        { status: 503 }
      );
    }

    const subs = await db.query(
      `SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1 AND is_active = TRUE`,
      [auth.userId]
    );

    if (subs.rows.length === 0) {
      return NextResponse.json(
        {
          ok: false,
          inAppSaved: true,
          error:
            "No active push subscription found for your account. Click Enable Class Reminders on this device first.",
        },
        { status: 400 }
      );
    }

    let delivered = 0;
    for (const sub of subs.rows) {
      try {
        await sender.sendNotification(
          {
            endpoint: String(sub.endpoint),
            keys: { p256dh: String(sub.p256dh), auth: String(sub.auth) },
          },
          JSON.stringify({ title, body, url: "/today" })
        );
        delivered += 1;
      } catch (err: unknown) {
        const statusCode =
          typeof err === "object" && err !== null && "statusCode" in err
            ? Number((err as { statusCode: unknown }).statusCode)
            : 500;
        if (statusCode === 404 || statusCode === 410) {
          await db.query(
            `UPDATE push_subscriptions SET is_active = FALSE, updated_at = NOW() WHERE id = $1`,
            [String(sub.id)]
          );
        }
      }
    }

    return NextResponse.json({
      ok: delivered > 0,
      deliveredDevices: delivered,
      inAppSaved: true,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
