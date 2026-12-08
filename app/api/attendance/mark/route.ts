import { NextRequest, NextResponse } from "next/server";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/client";
import { markAttendance } from "@/lib/db/repositories";
import { attendanceMarkSchema } from "@/lib/validation/schemas";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const parsed = attendanceMarkSchema.parse(await req.json());
    const db = getDb();
    const res = await markAttendance(db, auth.userId, parsed);
    if (res.conflict) {
      return NextResponse.json({ conflict: res.conflict }, { status: 409 });
    }
    return NextResponse.json({ record: res.record });
  } catch (err) {
    return handleApiError(err);
  }
}
