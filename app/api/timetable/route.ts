import { NextRequest, NextResponse } from "next/server";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/client";
import { privateHeaders } from "@/lib/auth/account-binding";
import {
  getTimetableState,
  saveTimetableVersion,
} from "@/lib/db/repositories";
import { saveTimetableSchema } from "@/lib/validation/schemas";
import { analyzeTimetableSlots } from "@/features/timetable/validation";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const semesterId = req.nextUrl.searchParams.get("semesterId");
    if (!semesterId) {
      return NextResponse.json(
        { error: "semesterId query parameter is required" },
        { status: 400 }
      );
    }
    const db = getDb();
    const state = await getTimetableState(db, auth.userId, semesterId);
    return NextResponse.json(state, { headers: privateHeaders(auth.userId) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const parsed = saveTimetableSchema.parse(await req.json());
    const warnings = analyzeTimetableSlots(parsed.slots);
    const db = getDb();
    const result = await saveTimetableVersion(db, auth.userId, parsed);
    return NextResponse.json({ ...result, warnings }, { status: 201, headers: privateHeaders(auth.userId) });
  } catch (err) {
    return handleApiError(err);
  }
}
