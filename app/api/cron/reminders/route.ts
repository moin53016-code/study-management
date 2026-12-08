import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db/client";
import {
  createVapidPushSender,
  processDueReminders,
} from "@/lib/reminders/scheduler";

function verifySchedulerSecret(req: NextRequest): boolean {
  const expected = process.env.SCHEDULER_SECRET;
  if (!expected) return false;
  const authHeader = req.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";
  return token === expected;
}

async function handleCronTick(req: NextRequest) {
  if (!verifySchedulerSecret(req)) {
    return NextResponse.json(
      { error: "Unauthorized scheduler invocation" },
      { status: 401 }
    );
  }

  const sender = createVapidPushSender();
  if (!sender) {
    return NextResponse.json(
      {
        error:
          "VAPID keys are not configured (NEXT_PUBLIC_VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY).",
      },
      { status: 503 }
    );
  }

  const db = getDb();
  const result = await processDueReminders(db, sender, new Date());
  return NextResponse.json({ ok: true, result });
}

export async function POST(req: NextRequest) {
  return handleCronTick(req);
}

export async function GET(req: NextRequest) {
  return handleCronTick(req);
}
