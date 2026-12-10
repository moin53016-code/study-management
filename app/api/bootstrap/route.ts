import { NextRequest, NextResponse } from "next/server";
import {
  handleApiError,
  requireAuthenticatedUser,
  requireExpectedAccount,
} from "@/lib/auth/require-user";
import { privateHeaders } from "@/lib/auth/account-binding";
import { syncOfficialSemester, activatePendingOfficial } from "@/lib/official-timetable/student-sync";
import { getDb } from "@/lib/db/client";
import {
  ensureProfile,
  getSemesterBundle,
  listSemesters,
} from "@/lib/db/repositories";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);

    requireExpectedAccount(req, auth.userId);

    const db = getDb();

    const profile = await ensureProfile(db, {
      authUserId: auth.userId,
      email: auth.email,
      displayName: auth.user.name,
      initialOnboardingStep: "profile",
    });

    await activatePendingOfficial(db,auth.userId).catch(()=>{});
    const semesters = await listSemesters(
      db,
      auth.userId
    );

    const requestedSemesterId =
      req.nextUrl.searchParams.get("semesterId");

    const targetSemester =
      (requestedSemesterId
        ? semesters.find(
            (s) => s.id === requestedSemesterId
          )
        : undefined) ??
      semesters.find(
        (s) => s.status === "active"
      ) ??
      null;

    if(targetSemester?.status==="active") await syncOfficialSemester(db,auth.userId,targetSemester.id).catch(()=>{});

    const activeSemesterBundle = targetSemester
      ? await getSemesterBundle(
          db,
          auth.userId,
          targetSemester.id
        )
      : null;

    return NextResponse.json(
      {
        profile,
        semesters,
        activeSemesterBundle,
      },
      {
        headers: privateHeaders(auth.userId),
      }
    );
  } catch (err) {
    return handleApiError(err);
  }
}