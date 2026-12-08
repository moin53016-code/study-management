import type { DbClient, DbQueryable } from "@/lib/db/client";
import { DomainError, getProfile } from "@/lib/db/repositories";
import { backupPayloadSchema } from "@/lib/validation/schemas";

export interface BackupDocument {
  format: "study-management-backup";
  schemaVersion: 1;
  exportedAt: string;
  ownerAuthUserId: string;
  ownerEmail?: string;
  data: {
    semesters: Record<string, unknown>[];
    subjects: Record<string, unknown>[];
    timetableVersions: Record<string, unknown>[];
    weeklySlots: Record<string, unknown>[];
    holidays: Record<string, unknown>[];
    occurrences: Record<string, unknown>[];
    attendanceRecords: Record<string, unknown>[];
  };
}

export async function exportUserBackup(
  db: DbClient,
  userId: string
): Promise<BackupDocument> {
  const profile = await getProfile(db, userId);
  const [semesters, subjects, versions, slots, holidays, occurrences, attendance] =
    await Promise.all([
      db.query(`SELECT * FROM semesters WHERE user_id = $1 ORDER BY created_at ASC`, [userId]),
      db.query(`SELECT * FROM subjects WHERE user_id = $1 ORDER BY created_at ASC`, [userId]),
      db.query(
        `SELECT * FROM timetable_versions WHERE user_id = $1 ORDER BY created_at ASC`,
        [userId]
      ),
      db.query(
        `SELECT * FROM weekly_class_slots WHERE user_id = $1 ORDER BY created_at ASC`,
        [userId]
      ),
      db.query(`SELECT * FROM holidays WHERE user_id = $1 ORDER BY created_at ASC`, [userId]),
      db.query(
        `SELECT * FROM dated_class_occurrences WHERE user_id = $1 ORDER BY class_date ASC, start_time ASC`,
        [userId]
      ),
      db.query(
        `SELECT * FROM attendance_records WHERE user_id = $1 ORDER BY created_at ASC`,
        [userId]
      ),
    ]);

  return {
    format: "study-management-backup",
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    ownerAuthUserId: userId,
    ownerEmail: profile?.email,
    data: {
      semesters: semesters.rows,
      subjects: subjects.rows,
      timetableVersions: versions.rows,
      weeklySlots: slots.rows,
      holidays: holidays.rows,
      occurrences: occurrences.rows,
      attendanceRecords: attendance.rows,
    },
  };
}

export async function previewBackupRestore(
  db: DbClient,
  currentUserId: string,
  rawPayload: unknown
) {
  const parsed = backupPayloadSchema.safeParse(rawPayload);
  if (!parsed.success) {
    throw new DomainError(
      "Invalid backup file format or unsupported schema version.",
      400,
      "INVALID_BACKUP",
      parsed.error.flatten()
    );
  }
  const backup = parsed.data;
  const ownershipMatches = backup.ownerAuthUserId === currentUserId;

  const existingSemesters = await db.query(
    `SELECT id FROM semesters WHERE user_id = $1`,
    [currentUserId]
  );
  const existingSemIds = new Set(existingSemesters.rows.map((r) => String(r.id)));
  const incomingSemIds = backup.data.semesters.map((s) => String(s.id));
  const overlappingSemesters = incomingSemIds.filter((id) =>
    existingSemIds.has(id)
  ).length;

  return {
    valid: true,
    schemaVersion: backup.schemaVersion,
    exportedAt: backup.exportedAt,
    ownershipMatches,
    ownerEmail: backup.ownerEmail ?? null,
    counts: {
      semesters: backup.data.semesters.length,
      subjects: backup.data.subjects.length,
      timetableVersions: backup.data.timetableVersions.length,
      weeklySlots: backup.data.weeklySlots.length,
      holidays: backup.data.holidays.length,
      occurrences: backup.data.occurrences.length,
      attendanceRecords: backup.data.attendanceRecords.length,
    },
    existingSemestersCount: existingSemIds.size,
    overlappingSemesters,
  };
}

/** Verify restored entity IDs and all foreign references are owned by this account.
 * A collision with another account must roll back the entire restore transaction.
 */
async function assertRestoredOwnership(tx: DbQueryable, userId: string, data: BackupDocument["data"]): Promise<void> {
  const values = (rows: Record<string, unknown>[], field: string) => rows.map(row => row[field]).filter((value): value is string => typeof value === "string" && value.length > 0);
  const refs: Array<[string, string[]]> = [
    ["semesters", [...values(data.semesters, "id"), ...[data.subjects, data.timetableVersions, data.weeklySlots, data.holidays, data.occurrences, data.attendanceRecords].flatMap(rows => values(rows, "semester_id"))]],
    ["subjects", [...values(data.subjects, "id"), ...values(data.weeklySlots, "subject_id"), ...values(data.occurrences, "subject_id")]],
    ["timetable_versions", [...values(data.timetableVersions, "id"), ...values(data.weeklySlots, "timetable_version_id"), ...values(data.occurrences, "timetable_version_id")]],
    ["weekly_class_slots", [...values(data.weeklySlots, "id"), ...values(data.occurrences, "weekly_slot_id")]],
    ["holidays", values(data.holidays, "id")],
    ["dated_class_occurrences", [...values(data.occurrences, "id"), ...values(data.attendanceRecords, "occurrence_id")]],
    ["attendance_records", values(data.attendanceRecords, "id")],
  ];
  // Table names are fixed above; IDs are parameterized, not interpolated.
  for (const [table, ids] of refs) {
    if (!ids.length) continue;
    const rows = await tx.query<{ user_id: string }>(`SELECT user_id FROM ${table} WHERE id = ANY($1::uuid[]) FOR SHARE`, [[...new Set(ids)]]);
    if (rows.rows.some(row => row.user_id !== userId)) {
      throw new DomainError("Backup contains an entity or reference owned by another account. No data was restored.", 409, "BACKUP_ENTITY_OWNERSHIP_MISMATCH");
    }
  }
}

export async function applyBackupRestore(
  db: DbClient,
  currentUserId: string,
  rawPayload: unknown,
  options: {
    mode: "merge" | "replace";
    confirmCrossAccount?: boolean;
  }
): Promise<{ restoredSemesters: number; restoredAttendance: number }> {
  const parsed = backupPayloadSchema.safeParse(rawPayload);
  if (!parsed.success) {
    throw new DomainError("Invalid backup format", 400, "INVALID_BACKUP");
  }
  const backup = parsed.data;
  if (
    backup.ownerAuthUserId !== currentUserId &&
    !options.confirmCrossAccount
  ) {
    throw new DomainError(
      "This backup belongs to a different account ID. Confirm cross-account import to remap ownership to your current account.",
      409,
      "BACKUP_OWNERSHIP_MISMATCH"
    );
  }

  return db.transaction(async (tx) => {
    if (options.mode === "replace") {
      await tx.query(`DELETE FROM attendance_records WHERE user_id = $1`, [currentUserId]);
      await tx.query(`DELETE FROM dated_class_occurrences WHERE user_id = $1`, [currentUserId]);
      await tx.query(`DELETE FROM holidays WHERE user_id = $1`, [currentUserId]);
      await tx.query(`DELETE FROM weekly_class_slots WHERE user_id = $1`, [currentUserId]);
      await tx.query(`DELETE FROM timetable_versions WHERE user_id = $1`, [currentUserId]);
      await tx.query(`DELETE FROM subjects WHERE user_id = $1`, [currentUserId]);
      await tx.query(`DELETE FROM semesters WHERE user_id = $1`, [currentUserId]);
    }

    // Only keep one active semester if user already has one in merge mode
    const existingActive = await tx.query(
      `SELECT id FROM semesters WHERE user_id = $1 AND status = 'active'`,
      [currentUserId]
    );
    let hasActive = existingActive.rows.length > 0;

    let restoredSemesters = 0;
    for (const s of backup.data.semesters) {
      let status = s.status === "archived" ? "archived" : "active";
      if (status === "active" && hasActive) {
        status = "archived";
      } else if (status === "active") {
        hasActive = true;
      }

      const res = await tx.query(
        `INSERT INTO semesters (id, user_id, name, start_date, timezone, weekly_off_days, target_percent, status, ended_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (id) DO NOTHING`,
        [
          s.id,
          currentUserId,
          s.name,
          s.start_date,
          s.timezone ?? "UTC",
          Array.isArray(s.weekly_off_days) ? s.weekly_off_days : [0],
          Number(s.target_percent ?? 75),
          status,
          status === "archived" ? s.ended_at ?? new Date().toISOString() : null,
        ]
      );
      if (res.rowCount && res.rowCount > 0) restoredSemesters += 1;
    }

    for (const sub of backup.data.subjects) {
      await tx.query(
        `INSERT INTO subjects (id, user_id, semester_id, name, normalized_name, color)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO NOTHING`,
        [
          sub.id,
          currentUserId,
          sub.semester_id,
          sub.name,
          sub.normalized_name,
          sub.color ?? "#4f46e5",
        ]
      );
    }

    for (const tv of backup.data.timetableVersions) {
      await tx.query(
        `INSERT INTO timetable_versions (id, user_id, semester_id, version_number, effective_from, label)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO NOTHING`,
        [
          tv.id,
          currentUserId,
          tv.semester_id,
          Number(tv.version_number ?? 1),
          tv.effective_from,
          tv.label ?? "Restored timetable",
        ]
      );
    }

    for (const slot of backup.data.weeklySlots) {
      await tx.query(
        `INSERT INTO weekly_class_slots (
           id, user_id, semester_id, timetable_version_id, subject_id,
           subject_name_snapshot, day_of_week, start_time, end_time,
           room, class_type, batch_section, color
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT (id) DO NOTHING`,
        [
          slot.id,
          currentUserId,
          slot.semester_id,
          slot.timetable_version_id,
          slot.subject_id,
          slot.subject_name_snapshot,
          Number(slot.day_of_week),
          slot.start_time,
          slot.end_time,
          slot.room ?? null,
          slot.class_type ?? "theory",
          slot.batch_section ?? null,
          slot.color ?? "#4f46e5",
        ]
      );
    }

    for (const h of backup.data.holidays) {
      await tx.query(
        `INSERT INTO holidays (id, user_id, semester_id, title, start_date, end_date, source, deleted_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO NOTHING`,
        [
          h.id,
          currentUserId,
          h.semester_id,
          h.title,
          h.start_date,
          h.end_date,
          h.source ?? "manual",
          h.deleted_at ?? null,
        ]
      );
    }

    for (const occ of backup.data.occurrences) {
      await tx.query(
        `INSERT INTO dated_class_occurrences (
           id, user_id, semester_id, subject_id, subject_name_snapshot,
           timetable_version_id, weekly_slot_id, class_date,
           start_time, end_time, starts_at_utc, ends_at_utc,
           room, class_type, color, is_extra, overrides_holiday,
           status, previous_status, cancel_reason, version, deleted_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
         ON CONFLICT (id) DO NOTHING`,
        [
          occ.id,
          currentUserId,
          occ.semester_id,
          occ.subject_id,
          occ.subject_name_snapshot,
          occ.timetable_version_id ?? null,
          occ.weekly_slot_id ?? null,
          occ.class_date,
          occ.start_time,
          occ.end_time,
          occ.starts_at_utc,
          occ.ends_at_utc,
          occ.room ?? null,
          occ.class_type ?? "theory",
          occ.color ?? "#4f46e5",
          Boolean(occ.is_extra),
          Boolean(occ.overrides_holiday),
          occ.status ?? "scheduled",
          occ.previous_status ?? null,
          occ.cancel_reason ?? null,
          Number(occ.version ?? 1),
          occ.deleted_at ?? null,
        ]
      );
    }

    let restoredAttendance = 0;
    for (const att of backup.data.attendanceRecords) {
      const res = await tx.query(
        `INSERT INTO attendance_records (
           id, user_id, semester_id, occurrence_id, status,
           previous_status_before_exclusion, marked_at, version, updated_by_device_id
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (occurrence_id) DO NOTHING`,
        [
          att.id,
          currentUserId,
          att.semester_id,
          att.occurrence_id,
          att.status ?? "unmarked",
          att.previous_status_before_exclusion ?? null,
          att.marked_at ?? null,
          Number(att.version ?? 1),
          att.updated_by_device_id ?? null,
        ]
      );
      if (res.rowCount && res.rowCount > 0) restoredAttendance += 1;
    }

    await assertRestoredOwnership(tx, currentUserId, backup.data);
    return { restoredSemesters, restoredAttendance };
  });
}
