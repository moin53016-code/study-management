import type { DbClient } from "@/lib/db/client";
import {
  addExtraClass,
  bulkMarkAttendance,
  cancelOrRestoreOccurrence,
  DomainError,
  markAttendance,
} from "@/lib/db/repositories";
import type { AttendanceStatus, SyncConflict } from "@/lib/types/domain";
import {
  attendanceMarkSchema,
  bulkAttendanceSchema,
  extraClassSchema,
} from "@/lib/validation/schemas";

export interface SyncMutationInput {
  mutationId: string;
  deviceId: string;
  type:
    | "MARK_ATTENDANCE"
    | "BULK_MARK_ATTENDANCE"
    | "CANCEL_OCCURRENCE"
    | "RESTORE_OCCURRENCE"
    | "ADD_EXTRA_CLASS";
  payload: Record<string, unknown>;
}

export interface SyncBatchResult {
  appliedIds: string[];
  alreadyProcessedIds: string[];
  conflicts: SyncConflict[];
  errors: Array<{ mutationId: string; message: string; code?: string }>;
}

export async function processSyncBatch(
  db: DbClient,
  userId: string,
  mutations: SyncMutationInput[],
  now: Date = new Date()
): Promise<SyncBatchResult> {
  const result: SyncBatchResult = {
    appliedIds: [],
    alreadyProcessedIds: [],
    conflicts: [],
    errors: [],
  };

  for (const mutation of mutations) {
    // Idempotency check
    const existing = await db.query(
      `SELECT status, result_payload FROM sync_mutations WHERE mutation_id = $1 AND user_id = $2`,
      [mutation.mutationId, userId]
    );
    if (existing.rows[0]) {
      result.alreadyProcessedIds.push(mutation.mutationId);
      const cachedStatus = String(existing.rows[0].status);
      if (cachedStatus === "conflict" && existing.rows[0].result_payload) {
        const payload = existing.rows[0].result_payload as Record<string, unknown>;
        if (payload.conflict) {
          result.conflicts.push(payload.conflict as SyncConflict);
        }
      }
      continue;
    }

    try {
      if (mutation.type === "MARK_ATTENDANCE") {
        const parsed = attendanceMarkSchema.parse(mutation.payload);
        const res = await markAttendance(db, userId, {
          occurrenceId: parsed.occurrenceId,
          status: parsed.status as AttendanceStatus,
          baseVersion: parsed.baseVersion,
          deviceId: mutation.deviceId,
          reason: parsed.reason,
          allowArchivedCorrection: parsed.allowArchivedCorrection,
          now,
        });

        if (res.conflict) {
          const conflictWithId: SyncConflict = {
            ...res.conflict,
            mutationId: mutation.mutationId,
          };
          await db.query(
            `INSERT INTO sync_mutations (mutation_id, user_id, device_id, mutation_type, status, result_payload)
             VALUES ($1, $2, $3, $4, 'conflict', $5::jsonb)
             ON CONFLICT (mutation_id) DO NOTHING`,
            [
              mutation.mutationId,
              userId,
              mutation.deviceId,
              mutation.type,
              JSON.stringify({ conflict: conflictWithId }),
            ]
          );
          result.conflicts.push(conflictWithId);
        } else {
          await db.query(
            `INSERT INTO sync_mutations (mutation_id, user_id, device_id, mutation_type, status, result_payload)
             VALUES ($1, $2, $3, $4, 'applied', $5::jsonb)
             ON CONFLICT (mutation_id) DO NOTHING`,
            [
              mutation.mutationId,
              userId,
              mutation.deviceId,
              mutation.type,
              JSON.stringify({ record: res.record }),
            ]
          );
          result.appliedIds.push(mutation.mutationId);
        }
      } else if (mutation.type === "BULK_MARK_ATTENDANCE") {
        const parsed = bulkAttendanceSchema.parse(mutation.payload);
        const res = await bulkMarkAttendance(db, userId, {
          ...parsed,
          deviceId: mutation.deviceId,
          now,
        });
        await db.query(
          `INSERT INTO sync_mutations (mutation_id, user_id, device_id, mutation_type, status, result_payload)
           VALUES ($1, $2, $3, $4, 'applied', $5::jsonb)
           ON CONFLICT (mutation_id) DO NOTHING`,
          [
            mutation.mutationId,
            userId,
            mutation.deviceId,
            mutation.type,
            JSON.stringify({ updatedCount: res.updatedCount }),
          ]
        );
        result.appliedIds.push(mutation.mutationId);
      } else if (mutation.type === "CANCEL_OCCURRENCE") {
        const occId = String(mutation.payload.occurrenceId ?? "");
        const reason = mutation.payload.reason
          ? String(mutation.payload.reason)
          : undefined;
        const occ = await cancelOrRestoreOccurrence(
          db,
          userId,
          occId,
          "cancel",
          reason
        );
        await db.query(
          `INSERT INTO sync_mutations (mutation_id, user_id, device_id, mutation_type, status, result_payload)
           VALUES ($1, $2, $3, $4, 'applied', $5::jsonb)
           ON CONFLICT (mutation_id) DO NOTHING`,
          [
            mutation.mutationId,
            userId,
            mutation.deviceId,
            mutation.type,
            JSON.stringify({ occurrenceId: occ.id }),
          ]
        );
        result.appliedIds.push(mutation.mutationId);
      } else if (mutation.type === "RESTORE_OCCURRENCE") {
        const occId = String(mutation.payload.occurrenceId ?? "");
        const occ = await cancelOrRestoreOccurrence(db, userId, occId, "restore");
        await db.query(
          `INSERT INTO sync_mutations (mutation_id, user_id, device_id, mutation_type, status, result_payload)
           VALUES ($1, $2, $3, $4, 'applied', $5::jsonb)
           ON CONFLICT (mutation_id) DO NOTHING`,
          [
            mutation.mutationId,
            userId,
            mutation.deviceId,
            mutation.type,
            JSON.stringify({ occurrenceId: occ.id }),
          ]
        );
        result.appliedIds.push(mutation.mutationId);
      } else if (mutation.type === "ADD_EXTRA_CLASS") {
        const parsed = extraClassSchema.parse(mutation.payload);
        const occ = await addExtraClass(db, userId, parsed);
        await db.query(
          `INSERT INTO sync_mutations (mutation_id, user_id, device_id, mutation_type, status, result_payload)
           VALUES ($1, $2, $3, $4, 'applied', $5::jsonb)
           ON CONFLICT (mutation_id) DO NOTHING`,
          [
            mutation.mutationId,
            userId,
            mutation.deviceId,
            mutation.type,
            JSON.stringify({ occurrenceId: occ.id }),
          ]
        );
        result.appliedIds.push(mutation.mutationId);
      }
    } catch (err) {
      if (err instanceof DomainError) {
        result.errors.push({
          mutationId: mutation.mutationId,
          message: err.message,
          code: err.code,
        });
      } else {
        result.errors.push({
          mutationId: mutation.mutationId,
          message: err instanceof Error ? err.message : "Sync mutation failed",
        });
      }
    }
  }

  return result;
}
