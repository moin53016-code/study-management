import { NextRequest, NextResponse } from "next/server";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/client";
import { bulkMarkAttendance } from "@/lib/db/repositories";
import { bulkAttendanceSchema } from "@/lib/validation/schemas";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const parsed = bulkAttendanceSchema.parse(await req.json());
    const db = getDb();
    const res = await bulkMarkAttendance(db, auth.userId, parsed);
    return NextResponse.json(res);
  } catch (err) {
    return handleApiError(err);
  }
}
