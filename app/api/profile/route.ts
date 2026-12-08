import {
  NextRequest,
  NextResponse,
} from "next/server";

import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";

import {
  privateHeaders,
} from "@/lib/auth/account-binding";

import { getDb } from "@/lib/db/client";

import {
  ensureProfile,
  updateProfile,
} from "@/lib/db/repositories";

import {
  profileUpdateSchema,
} from "@/lib/validation/schemas";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const auth =
      await requireAuthenticatedUser(req);

    const db = getDb();

    const profile = await ensureProfile(db, {
      authUserId: auth.userId,
      email: auth.email,
      displayName: auth.user.name,
      initialOnboardingStep: "profile",
    });

    return NextResponse.json(
      {
        profile,
      },
      {
        headers: privateHeaders(auth.userId),
      }
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth =
      await requireAuthenticatedUser(req);

    const body = await req.json();

    const parsed =
      profileUpdateSchema.partial().parse(body);

    const db = getDb();

    await ensureProfile(db, {
      authUserId: auth.userId,
      email: auth.email,
      displayName: auth.user.name,
      initialOnboardingStep: "profile",
    });

    const profile = await updateProfile(
      db,
      auth.userId,
      parsed
    );

    return NextResponse.json(
      {
        profile,
      },
      {
        headers: privateHeaders(auth.userId),
      }
    );
  } catch (err) {
    return handleApiError(err);
  }
}