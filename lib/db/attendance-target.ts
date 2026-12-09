import type {
  DbClient,
} from "@/lib/db/client";

import {
  DomainError,
  updateProfile,
} from "@/lib/db/repositories";

/**
 * Reuse the existing profile repository
 * on the same transaction connection.
 *
 * Only an explicit attendance target save
 * may change active semester targets.
 */
export async function updateProfileAndAttendanceTarget(
  db: DbClient,
  userId: string,
  patch: Parameters<typeof updateProfile>[2]
) {
  const target = patch.defaultTargetPercent;

  if (
    target !== undefined &&
    (
      !Number.isInteger(target) ||
      target < 1 ||
      target > 100
    )
  ) {
    throw new DomainError(
      "Attendance target must be a whole number from 1 to 100.",
      400,
      "VALIDATION_ERROR"
    );
  }

  return db.transaction(async (tx) => {
    const locked = await tx.query(
      `SELECT auth_user_id
       FROM profiles
       WHERE auth_user_id = $1
       FOR UPDATE`,
      [userId]
    );

    if (!locked.rows.length) {
      throw new DomainError(
        "Profile not found",
        404
      );
    }

    const transactionDb: DbClient = {
      query: tx.query,

      transaction: async (action) =>
        action(tx),
    };

    const profile = await updateProfile(
      transactionDb,
      userId,
      patch
    );

    if (target !== undefined) {
      await tx.query(
        `UPDATE semesters
         SET target_percent = $2,
             updated_at = NOW()
         WHERE user_id = $1
           AND status = 'active'
           AND target_percent IS DISTINCT FROM $2`,
        [
          userId,
          target,
        ]
      );
    }

    return profile;
  });
}