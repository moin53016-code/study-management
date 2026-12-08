import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/client";
import { pushSubscriptionSchema } from "@/lib/validation/schemas";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const parsed = pushSubscriptionSchema.parse(await req.json());
    const db = getDb();

    await db.query(
      `INSERT INTO push_subscriptions (user_id, device_id, endpoint, p256dh, auth, user_agent, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE)
       ON CONFLICT (endpoint)
       DO UPDATE SET
         user_id = EXCLUDED.user_id,
         device_id = EXCLUDED.device_id,
         p256dh = EXCLUDED.p256dh,
         auth = EXCLUDED.auth,
         user_agent = EXCLUDED.user_agent,
         is_active = TRUE,
         updated_at = NOW()`,
      [
        auth.userId,
        parsed.deviceId,
        parsed.endpoint,
        parsed.keys.p256dh,
        parsed.keys.auth,
        parsed.userAgent ?? "",
      ]
    );

    await db.query(
      `UPDATE profiles SET reminder_enabled = TRUE, updated_at = NOW() WHERE auth_user_id = $1`,
      [auth.userId]
    );

    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

const deleteSchema = z.object({
  endpoint: z.string().url().optional(),
});

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const body = await req.json().catch(() => ({}));
    const parsed = deleteSchema.parse(body);
    const db = getDb();

    if (parsed.endpoint) {
      await db.query(
        `UPDATE push_subscriptions SET is_active = FALSE, updated_at = NOW() WHERE user_id = $1 AND endpoint = $2`,
        [auth.userId, parsed.endpoint]
      );
    } else {
      await db.query(
        `UPDATE push_subscriptions SET is_active = FALSE, updated_at = NOW() WHERE user_id = $1`,
        [auth.userId]
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
