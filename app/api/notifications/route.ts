import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/client";
import { listNotifications, markNotificationRead } from "@/lib/db/repositories";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const db = getDb();
    const notifications = await listNotifications(db, auth.userId);
    return NextResponse.json({ notifications });
  } catch (err) {
    return handleApiError(err);
  }
}

const patchSchema = z.object({
  notificationId: z.string().uuid().optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const parsed = patchSchema.parse(await req.json());
    const db = getDb();
    await markNotificationRead(db, auth.userId, parsed.notificationId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
