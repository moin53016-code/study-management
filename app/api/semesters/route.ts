import { NextRequest, NextResponse } from "next/server";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { privateHeaders } from "@/lib/auth/account-binding";
import { getDb } from "@/lib/db/client";
import { listSemesters } from "@/lib/db/repositories";
import { academicKey } from "@/lib/official-timetable/academic";
import { createOfficialSemester, getPendingOfficial } from "@/lib/official-timetable/student-sync";
import { createSemesterSchema } from "@/lib/validation/schemas";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const db = getDb();
    const semesters = await listSemesters(db, auth.userId);
    return NextResponse.json({ semesters, pending: await getPendingOfficial(db,auth.userId) },{headers:privateHeaders(auth.userId)});
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const body = await req.json();
    const key = academicKey.parse(body);
    const parsed = createSemesterSchema.parse({...body,name:`Semester ${key.semester}`,startDate:"2000-01-01"});
    const db = getDb();
    const semester = await createOfficialSemester(db, auth.userId, key, parsed);
    return NextResponse.json({ semester, pending: !semester }, { status: semester?201:202,headers:privateHeaders(auth.userId) });
  } catch (err) {
    return handleApiError(err);
  }
}
