import { NextRequest, NextResponse } from "next/server";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/client";
import { ensureProfile, updateProfile } from "@/lib/db/repositories";
import { profileUpdateSchema } from "@/lib/validation/schemas";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const db = getDb();
    const profile = await ensureProfile(db, {
      authUserId: auth.userId,
      email: auth.email,
    });
    return NextResponse.json({ profile });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const body = await req.json();
    const parsed = profileUpdateSchema.partial().parse(body);
    const db = getDb();
    await ensureProfile(db, {
      authUserId: auth.userId,
      email: auth.email,
    });
    const profile = await updateProfile(db, auth.userId, parsed);
    return NextResponse.json({ profile });
  } catch (err) {
    return handleApiError(err);
  }
}
