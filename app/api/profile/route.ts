import { NextRequest, NextResponse } from "next/server";

import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";

import { privateHeaders } from "@/lib/auth/account-binding";

import {
  getDb,
  type DbClient,
} from "@/lib/db/client";

import {
  ensureProfile,
  updateProfile,
} from "@/lib/db/repositories";

import { profileUpdateSchema } from "@/lib/validation/schemas";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const db = getDb();

    const profile = await ensureProfile(db, {
      authUserId: auth.userId,
      email: auth.email,
      displayName: auth.user.name,
      initialOnboardingStep: "profile",
    });

    return NextResponse.json(
      { profile },
      { headers: privateHeaders(auth.userId) }
    );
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
      displayName: auth.user.name,
      initialOnboardingStep: "profile",
    });

    const profile = await db.transaction(async (tx) => {
      // Serialize profile preference updates for this account.
      await tx.query(
        `SELECT auth_user_id
         FROM profiles
         WHERE auth_user_id = $1
         FOR UPDATE`,
        [auth.userId]
      );

      // Reuse the existing repository on the same transaction.
      // updateProfile only requires query operations.
      const transactionDb: DbClient = {
        ...tx,
        transaction: async (fn) => fn(tx),
      };

      const updated = await updateProfile(
        transactionDb,
        auth.userId,
        parsed
      );

      // Apply an explicitly saved attendance target to
      // the current active semester as well.
      if (parsed.defaultTargetPercent !== undefined) {
        await tx.query(
          `UPDATE semesters
           SET target_percent = $2,
               updated_at = NOW()
           WHERE user_id = $1
             AND status = 'active'
             AND target_percent IS DISTINCT FROM $2`,
          [
            auth.userId,
            updated.defaultTargetPercent,
          ]
        );
      }

      return updated;
    });

    return NextResponse.json(
      { profile },
      { headers: privateHeaders(auth.userId) }
    );
  } catch (err) {
    return handleApiError(err);
  }
}