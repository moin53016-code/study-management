import { NextRequest, NextResponse } from "next/server";
import {
  handleApiError,
  requireAuthenticatedUser,
  requireExpectedAccount,
} from "@/lib/auth/require-user";
import { privateHeaders } from "@/lib/auth/account-binding";
import { getDb } from "@/lib/db/client";
import {
  ensureProfile,
  getSemesterBundle,
  listSemesters,
} from "@/lib/db/repositories";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const started = performance.now();
  try {
    const auth = await requireAuthenticatedUser(req);

    requireExpectedAccount(req, auth.userId);

    const db = getDb();

    const authenticated = performance.now();
    const [profile, semesters] = await Promise.all([
      ensureProfile(db, {
        authUserId: auth.userId,
        email: auth.email,
        displayName: auth.user.name,
        initialOnboardingStep: "profile",
      }),
      listSemesters(db, auth.userId),
    ]);
    const listed = performance.now();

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


    const activeSemesterBundle = targetSemester
      ? await getSemesterBundle(
          db,
          auth.userId,
          targetSemester.id
        )
      : null;

    const bundled = performance.now();
    const headers = new Headers(privateHeaders(auth.userId));
    headers.set("Server-Timing", [
      `auth;dur=${(authenticated-started).toFixed(1)}`,
      `profile_semesters;dur=${(listed-authenticated).toFixed(1)}`,
      `bundle;dur=${(bundled-listed).toFixed(1)}`,
      `total;dur=${(bundled-started).toFixed(1)}`,
    ].join(", "));
    return NextResponse.json(
      {
        profile,
        semesters,
        activeSemesterBundle,
      },
      {
        headers,
      }
    );
  } catch (err) {
    return handleApiError(err);
  }
}