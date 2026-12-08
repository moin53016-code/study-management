import { NextRequest, NextResponse } from "next/server";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/client";
import { createSemester, listSemesters } from "@/lib/db/repositories";
import { createSemesterSchema } from "@/lib/validation/schemas";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const db = getDb();
    const semesters = await listSemesters(db, auth.userId);
    return NextResponse.json({ semesters });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const body = await req.json();
    const parsed = createSemesterSchema.parse(body);
    const db = getDb();
    const semester = await createSemester(db, auth.userId, parsed);
    return NextResponse.json({ semester }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
