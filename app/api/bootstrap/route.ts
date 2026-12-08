import { NextRequest, NextResponse } from "next/server";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/client";
import {
  ensureProfile,
  getSemesterBundle,
  listSemesters,
} from "@/lib/db/repositories";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const db = getDb();
    const provider = String(auth.user.app_metadata?.provider ?? "email");
    const displayName = String(
      auth.user.user_metadata?.full_name ??
        auth.user.user_metadata?.name ??
        ""
    );

    const profile = await ensureProfile(db, {
      authUserId: auth.userId,
      email: auth.email,
      displayName,
      initialOnboardingStep: provider === "google" ? "profile" : "password",
    });

    const semesters = await listSemesters(db, auth.userId);
    const requestedSemesterId = req.nextUrl.searchParams.get("semesterId");
    const targetSemester =
      (requestedSemesterId
        ? semesters.find((s) => s.id === requestedSemesterId)
        : undefined) ??
      semesters.find((s) => s.status === "active") ??
      null;

    const activeSemesterBundle = targetSemester
      ? await getSemesterBundle(db, auth.userId, targetSemester.id)
      : null;

    return NextResponse.json(
      {
        profile,
        semesters,
        activeSemesterBundle,
      },
      {
        headers: {
          "Cache-Control": "no-store, private",
        },
      }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
