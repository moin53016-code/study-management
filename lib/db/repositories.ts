import type { DbClient, DbQueryable } from "@/lib/db/client";
import {
  mapAttendanceRow,
  mapAuditLogRow,
  mapHolidayRow,
  mapNotificationRow,
  mapOccurrenceRow,
  mapProfileRow,
  mapSemesterRow,
  mapSubjectRow,
  mapTimetableVersionRow,
  mapWeeklySlotRow,
} from "@/lib/db/mappers";
import type {
  AttendanceRecord,
  AttendanceStatus,
  AuditLogEntry,
  DatedClassOccurrence,
  Holiday,
  NotificationItem,
  OnboardingStep,
  Profile,
  Semester,
  SubjectIdentity,
  SyncConflict,
  TimetableVersion,
  WeeklyClassSlot,
} from "@/lib/types/domain";
import {
  addDaysToDateString,
  getTodayDateString,
  localDateTimeToUtc,
} from "@/lib/dates/timezone";
import { canMarkAttendance } from "@/features/attendance/calculations";
import {
  buildRegularOccurrenceDrafts,
  isDateExcludedByOffOrHoliday,
} from "@/features/timetable/schedule-engine";
import { normalizeSubjectName } from "@/features/timetable/validation";
import type { SlotCandidate } from "@/features/timetable/validation";

export class DomainError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(
    message: string,
    statusCode = 400,
    code = "DOMAIN_ERROR",
    details?: unknown
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export async function ensureProfile(
  db: DbClient,
  params: {
    authUserId: string;
    email: string;
    displayName?: string;
    initialOnboardingStep?: OnboardingStep;
  }
): Promise<Profile> {
  const existing = await getProfile(db, params.authUserId);
  if (existing) return existing;
  const step = params.initialOnboardingStep ?? "profile";
  const inserted = await db.query(
    `INSERT INTO profiles (auth_user_id, email, display_name, onboarding_step)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (auth_user_id) DO NOTHING RETURNING *`,
    [params.authUserId, params.email, params.displayName ?? "", step]
  );
  if (inserted.rows[0]) return mapProfileRow(inserted.rows[0]);
  // A concurrent request may have created the profile first.
  const res = await db.query(
    `SELECT * FROM profiles WHERE auth_user_id = $1`,
    [params.authUserId]
  );
  if (!res.rows[0]) {
    throw new DomainError("Failed to initialize user profile", 500);
  }
  return mapProfileRow(res.rows[0]);
}

export async function getProfile(
  db: DbQueryable,
  userId: string
): Promise<Profile | null> {
  const res = await db.query(
    `SELECT * FROM profiles WHERE auth_user_id = $1`,
    [userId]
  );
  return res.rows[0] ? mapProfileRow(res.rows[0]) : null;
}

export async function updateProfile(
  db: DbClient,
  userId: string,
  patch: Partial<{
    displayName: string;
    college: string;
    course: string;
    batchSection: string | null;
    defaultTargetPercent: number;
    timezone: string;
    timeFormat: "12h" | "24h";
    theme: "system" | "light" | "dark";
    reminderEnabled: boolean;
    reminderMinutesBefore: 5 | 10 | 15 | 30;
    quietHoursStart: string | null;
    quietHoursEnd: string | null;
    onboardingStep: OnboardingStep;
  }>
): Promise<Profile> {
  const existing = await getProfile(db, userId);
  if (!existing) throw new DomainError("Profile not found", 404);

  const next = {
    displayName: patch.displayName ?? existing.displayName,
    college: patch.college ?? existing.college,
    course: patch.course ?? existing.course,
    batchSection:
      patch.batchSection !== undefined
        ? patch.batchSection
        : existing.batchSection,
    defaultTargetPercent:
      patch.defaultTargetPercent ?? existing.defaultTargetPercent,
    timezone: patch.timezone ?? existing.timezone,
    timeFormat: patch.timeFormat ?? existing.timeFormat,
    theme: patch.theme ?? existing.theme,
    reminderEnabled: patch.reminderEnabled ?? existing.reminderEnabled,
    reminderMinutesBefore:
      patch.reminderMinutesBefore ?? existing.reminderMinutesBefore,
    quietHoursStart:
      patch.quietHoursStart !== undefined
        ? patch.quietHoursStart
        : existing.quietHoursStart,
    quietHoursEnd:
      patch.quietHoursEnd !== undefined
        ? patch.quietHoursEnd
        : existing.quietHoursEnd,
    onboardingStep: patch.onboardingStep ?? existing.onboardingStep,
  };

  const res = await db.query(
    `UPDATE profiles
     SET display_name = $2,
         college = $3,
         course = $4,
         batch_section = $5,
         default_target_percent = $6,
         timezone = $7,
         time_format = $8,
         theme = $9,
         reminder_enabled = $10,
         reminder_minutes_before = $11,
         quiet_hours_start = $12,
         quiet_hours_end = $13,
         onboarding_step = $14,
         updated_at = NOW()
     WHERE auth_user_id = $1
     RETURNING *`,
    [
      userId,
      next.displayName,
      next.college,
      next.course,
      next.batchSection,
      next.defaultTargetPercent,
      next.timezone,
      next.timeFormat,
      next.theme,
      next.reminderEnabled,
      next.reminderMinutesBefore,
      next.quietHoursStart,
      next.quietHoursEnd,
      next.onboardingStep,
    ]
  );
  return mapProfileRow(res.rows[0]);
}

export async function listSemesters(
  db: DbQueryable,
  userId: string
): Promise<Semester[]> {
  const res = await db.query(
    `SELECT * FROM semesters WHERE user_id = $1 ORDER BY created_at DESC`,
    [userId]
  );
  return res.rows.map(mapSemesterRow);
}

export async function getSemesterOwned(
  db: DbQueryable,
  userId: string,
  semesterId: string
): Promise<Semester> {
  const res = await db.query(
    `SELECT * FROM semesters WHERE id = $1 AND user_id = $2`,
    [semesterId, userId]
  );
  if (!res.rows[0]) {
    throw new DomainError("Semester not found", 404, "NOT_FOUND");
  }
  return mapSemesterRow(res.rows[0]);
}

export async function createSemester(
  db: DbClient,
  userId: string,
  input: {
    name: string;
    startDate: string;
    timezone: string;
    weeklyOffDays: number[];
    targetPercent: number;
  }
): Promise<Semester> {
  return db.transaction(async (tx) => {
    const activeCheck = await tx.query(
      `SELECT id FROM semesters WHERE user_id = $1 AND status = 'active'`,
      [userId]
    );
    if (activeCheck.rows.length > 0) {
      throw new DomainError(
        "You already have an active semester. Please end the current semester before starting a new one.",
        409,
        "ACTIVE_SEMESTER_EXISTS"
      );
    }

    const res = await tx.query(
      `INSERT INTO semesters (user_id, name, start_date, timezone, weekly_off_days, target_percent, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'active')
       RETURNING *`,
      [
        userId,
        input.name,
        input.startDate,
        input.timezone,
        input.weeklyOffDays,
        input.targetPercent,
      ]
    );

    await tx.query(
      `UPDATE profiles
       SET onboarding_step = CASE WHEN onboarding_step = 'semester' THEN 'timetable' ELSE onboarding_step END,
           timezone = $2,
           default_target_percent = $3,
           updated_at = NOW()
       WHERE auth_user_id = $1`,
      [userId, input.timezone, input.targetPercent]
    );

    return mapSemesterRow(res.rows[0]);
  });
}

export async function endSemester(
  db: DbClient,
  userId: string,
  semesterId: string
): Promise<Semester> {
  return db.transaction(async (tx) => {
    const sem = await getSemesterOwned(tx, userId, semesterId);
    if (sem.status === "archived") {
      return sem;
    }

    const res = await tx.query(
      `UPDATE semesters
       SET status = 'archived', ended_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND user_id = $2
       RETURNING *`,
      [semesterId, userId]
    );

    await tx.query(
      `INSERT INTO audit_logs (user_id, semester_id, entity_type, entity_id, action, after_state)
       VALUES ($1, $2, 'semester', $2, 'END_SEMESTER', $3::jsonb)`,
      [userId, semesterId, JSON.stringify({ status: "archived" })]
    );

    return mapSemesterRow(res.rows[0]);
  });
}

async function upsertSubjectIdentity(
  tx: DbQueryable,
  userId: string,
  semesterId: string,
  name: string,
  color: string
): Promise<SubjectIdentity> {
  const cleanName = name.trim().replace(/\s+/g, " ");
  const normalized = normalizeSubjectName(cleanName);
  const res = await tx.query(
    `INSERT INTO subjects (user_id, semester_id, name, normalized_name, color)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (semester_id, normalized_name)
     DO UPDATE SET name = EXCLUDED.name, color = EXCLUDED.color, updated_at = NOW()
     RETURNING *`,
    [userId, semesterId, cleanName, normalized, color]
  );
  return mapSubjectRow(res.rows[0]);
}

export async function getTimetableState(
  db: DbQueryable,
  userId: string,
  semesterId: string
): Promise<{
  versions: TimetableVersion[];
  slots: WeeklyClassSlot[];
  subjects: SubjectIdentity[];
}> {
  await getSemesterOwned(db, userId, semesterId);
  const [vRes, sRes, subRes] = await Promise.all([
    db.query(
      `SELECT * FROM timetable_versions WHERE user_id = $1 AND semester_id = $2 ORDER BY effective_from DESC, version_number DESC`,
      [userId, semesterId]
    ),
    db.query(
      `SELECT * FROM weekly_class_slots WHERE user_id = $1 AND semester_id = $2 ORDER BY day_of_week ASC, start_time ASC`,
      [userId, semesterId]
    ),
    db.query(
      `SELECT * FROM subjects WHERE user_id = $1 AND semester_id = $2 ORDER BY name ASC`,
      [userId, semesterId]
    ),
  ]);
  return {
    versions: vRes.rows.map(mapTimetableVersionRow),
    slots: sRes.rows.map(mapWeeklySlotRow),
    subjects: subRes.rows.map(mapSubjectRow),
  };
}

export async function previewTimetableReconciliation(
  db: DbQueryable,
  userId: string,
  semesterId: string,
  effectiveFrom: string
): Promise<{
  markedAttendanceCount: number;
  extraClassesCount: number;
  scheduledRegularCount: number;
}> {
  await getSemesterOwned(db, userId, semesterId);
  const res = await db.query(
    `SELECT
       COUNT(*) FILTER (WHERE o.is_extra = FALSE AND o.status = 'scheduled') AS regular_count,
       COUNT(*) FILTER (WHERE o.is_extra = TRUE AND o.status = 'scheduled') AS extra_count,
       COUNT(*) FILTER (WHERE ar.status IN ('present', 'absent')) AS marked_count
     FROM dated_class_occurrences o
     LEFT JOIN attendance_records ar ON ar.occurrence_id = o.id
     WHERE o.user_id = $1
       AND o.semester_id = $2
       AND o.class_date >= $3
       AND o.deleted_at IS NULL`,
    [userId, semesterId, effectiveFrom]
  );
  const row = res.rows[0] ?? {};
  return {
    scheduledRegularCount: Number(row.regular_count ?? 0),
    extraClassesCount: Number(row.extra_count ?? 0),
    markedAttendanceCount: Number(row.marked_count ?? 0),
  };
}

export async function ensureOccurrencesGeneratedThrough(
  tx: DbQueryable,
  userId: string,
  semester: Semester,
  throughDate: string
): Promise<DatedClassOccurrence[]> {
  if (semester.status === "archived") {
    const res = await tx.query(
      `SELECT * FROM dated_class_occurrences WHERE user_id = $1 AND semester_id = $2 AND deleted_at IS NULL`,
      [userId, semester.id]
    );
    return res.rows.map(mapOccurrenceRow);
  }

  const [vRes, sRes, hRes, oRes] = await Promise.all([
    tx.query(
      `SELECT * FROM timetable_versions WHERE user_id = $1 AND semester_id = $2 ORDER BY effective_from DESC`,
      [userId, semester.id]
    ),
    tx.query(
      `SELECT * FROM weekly_class_slots WHERE user_id = $1 AND semester_id = $2`,
      [userId, semester.id]
    ),
    tx.query(
      `SELECT * FROM holidays WHERE user_id = $1 AND semester_id = $2 AND deleted_at IS NULL`,
      [userId, semester.id]
    ),
    tx.query(
      `SELECT * FROM dated_class_occurrences WHERE user_id = $1 AND semester_id = $2 AND deleted_at IS NULL`,
      [userId, semester.id]
    ),
  ]);

  const versions = vRes.rows.map(mapTimetableVersionRow);
  const slots = sRes.rows.map(mapWeeklySlotRow);
  const holidays = hRes.rows.map(mapHolidayRow);
  const existing = oRes.rows.map(mapOccurrenceRow);

  const drafts = buildRegularOccurrenceDrafts({
    semester,
    versions,
    slots,
    holidays,
    existingOccurrences: existing,
    fromDate: semester.startDate,
    toDate: throughDate,
  });

  // Existing occurrences were already loaded above. Avoid one duplicate
  // lookup and one insert round trip per lecture.
  const occurrenceKey = (item: { classDate: string; startTime: string; endTime: string; subjectId: string }) =>
    JSON.stringify([item.classDate, item.startTime, item.endTime, item.subjectId]);
  const existingKeys = new Set(existing.filter(item => !item.isExtra).map(occurrenceKey));
  const pending = drafts.filter(draft => {
    const key = occurrenceKey(draft);
    if (existingKeys.has(key)) return false;
    existingKeys.add(key);
    return true;
  });

  for (let offset = 0; offset < pending.length; offset += 200) {
    const chunk = pending.slice(offset, offset + 200);
    const values: unknown[] = [];
    const rows = chunk.map(draft => {
      const start = values.length;
      values.push(draft.userId, draft.semesterId, draft.subjectId, draft.subjectNameSnapshot,
        draft.timetableVersionId, draft.weeklySlotId, draft.classDate, draft.startTime,
        draft.endTime, draft.startsAtUtc.toISOString(), draft.endsAtUtc.toISOString(),
        draft.room, draft.classType, draft.color, draft.status);
      const p = (n: number) => "$" + (start + n);
      return "(" + Array.from({ length: 14 }, (_, i) => p(i + 1)).join(",") + ",FALSE,FALSE," + p(15) + ")";
    });
    await tx.query(
      `INSERT INTO dated_class_occurrences (
         user_id, semester_id, subject_id, subject_name_snapshot,
         timetable_version_id, weekly_slot_id, class_date,
         start_time, end_time, starts_at_utc, ends_at_utc,
         room, class_type, color, is_extra, overrides_holiday, status
       ) VALUES ${rows.join(",")}
       ON CONFLICT DO NOTHING`,
      values
    );
  }

  const finalRes = await tx.query(
    `SELECT * FROM dated_class_occurrences
     WHERE user_id = $1 AND semester_id = $2 AND deleted_at IS NULL
     ORDER BY class_date ASC, start_time ASC`,
    [userId, semester.id]
  );
  return finalRes.rows.map(mapOccurrenceRow);
}

export async function saveTimetableVersion(
  db: DbClient,
  userId: string,
  input: {
    semesterId: string;
    effectiveFrom: string;
    label?: string;
    slots: SlotCandidate[];
    dayOfWeek?: number;
    confirmHistoricalReconciliation?: boolean;
    now?: Date;
  }
): Promise<{
  version: TimetableVersion;
  slots: WeeklyClassSlot[];
  occurrences: DatedClassOccurrence[];
}> {
  return db.transaction(async (tx) => {
    // Serialize timetable writes with official review confirmation for this semester.
    await tx.query("SELECT id FROM semesters WHERE id=$1 AND user_id=$2 FOR UPDATE",[input.semesterId,userId]);
    const sem = await getSemesterOwned(tx, userId, input.semesterId);
    if (sem.status !== "active") {
      throw new DomainError("Cannot modify timetable of an archived semester.", 400);
    }
    if (input.effectiveFrom < sem.startDate) {
      throw new DomainError(
        `Timetable effective date (${input.effectiveFrom}) cannot be earlier than semester start date (${sem.startDate}).`,
        400
      );
    }

    const preview = await previewTimetableReconciliation(
      tx,
      userId,
      sem.id,
      input.effectiveFrom
    );
    if (
      (preview.markedAttendanceCount > 0 || preview.extraClassesCount > 0) &&
      !input.confirmHistoricalReconciliation
    ) {
      throw new DomainError(
        "This timetable change affects dates that already contain marked attendance or extra classes. Confirm reconciliation to proceed.",
        409,
        "TIMETABLE_RECONCILIATION_REQUIRED",
        preview
      );
    }

    const scopedDay = input.dayOfWeek ?? null;
    if (scopedDay !== null && (!Number.isInteger(scopedDay) || scopedDay < 1 || scopedDay > 6 || input.slots.some(slot => slot.dayOfWeek !== scopedDay))) {
      throw new DomainError("Invalid selected day or class slots.", 400);
    }
    const nextVersion = await tx.query(`SELECT MIN(effective_from)::text AS next_date FROM timetable_versions WHERE semester_id = $1 AND effective_from > $2`, [sem.id, input.effectiveFrom]);
    const nextDate = nextVersion.rows[0]?.next_date ?? null;
    const baseSlots = scopedDay === null ? [] : (await tx.query(`SELECT s.* FROM weekly_class_slots s WHERE s.timetable_version_id = (SELECT id FROM timetable_versions WHERE semester_id = $1 AND effective_from <= $2 ORDER BY effective_from DESC, version_number DESC LIMIT 1) AND s.day_of_week <> $3`, [sem.id, input.effectiveFrom, scopedDay])).rows.map(mapWeeklySlotRow);

    // Check if version already exists on exact effectiveFrom
    const existingVerRes = await tx.query(
      `SELECT * FROM timetable_versions WHERE semester_id = $1 AND effective_from = $2`,
      [sem.id, input.effectiveFrom]
    );

    let version: TimetableVersion;
    if (existingVerRes.rows[0]) {
      const verId = String(existingVerRes.rows[0].id);
      const updatedVerRes = await tx.query(
        `UPDATE timetable_versions SET label = $2 WHERE id = $1 RETURNING *`,
        [verId, input.label ?? String(existingVerRes.rows[0].label)]
      );
      version = mapTimetableVersionRow(updatedVerRes.rows[0]);
      // Clear unmarked regular occurrences linked to this replaced version before deleting slots
      await tx.query(
        `UPDATE dated_class_occurrences o
         SET deleted_at = NOW(), updated_at = NOW()
         WHERE o.semester_id = $1
           AND o.user_id = $2
           AND o.class_date >= $3
           AND ($4::int IS NULL OR EXTRACT(DOW FROM o.class_date::date)::int = $4)
           AND ($5::text IS NULL OR o.class_date::date < $5::date)
           AND o.is_extra = FALSE
           AND o.status = 'scheduled'
           AND o.deleted_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM attendance_records ar
             WHERE ar.occurrence_id = o.id AND ar.status IN ('present', 'absent')
           )`,
        [sem.id, userId, input.effectiveFrom, scopedDay, nextDate]
      );
      await tx.query(
        `DELETE FROM weekly_class_slots WHERE timetable_version_id = $1 AND ($2::int IS NULL OR day_of_week = $2)`,
        [verId, scopedDay]
      );
    } else {
      const countRes = await tx.query(
        `SELECT COALESCE(MAX(version_number), 0) AS max_ver FROM timetable_versions WHERE semester_id = $1`,
        [sem.id]
      );
      const nextNum = Number(countRes.rows[0]?.max_ver ?? 0) + 1;
      const insVer = await tx.query(
        `INSERT INTO timetable_versions (user_id, semester_id, version_number, effective_from, label)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [
          userId,
          sem.id,
          nextNum,
          input.effectiveFrom,
          input.label ?? (nextNum === 1 ? "Initial timetable" : `Update from ${input.effectiveFrom}`),
        ]
      );
      version = mapTimetableVersionRow(insVer.rows[0]);

      // Remove future/unmarked regular occurrences on/after effectiveFrom from older versions
      await tx.query(
        `UPDATE dated_class_occurrences o
         SET deleted_at = NOW(), updated_at = NOW()
         WHERE o.semester_id = $1
           AND o.user_id = $2
           AND o.class_date >= $3
           AND ($4::int IS NULL OR EXTRACT(DOW FROM o.class_date::date)::int = $4)
           AND ($5::text IS NULL OR o.class_date::date < $5::date)
           AND o.is_extra = FALSE
           AND o.status = 'scheduled'
           AND o.deleted_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM attendance_records ar
             WHERE ar.occurrence_id = o.id AND ar.status IN ('present', 'absent')
           )`,
        [sem.id, userId, input.effectiveFrom, scopedDay, nextDate]
      );
    }

    const insertedSlots: WeeklyClassSlot[] = existingVerRes.rows[0] && scopedDay !== null ? [...baseSlots] : [];
    const slotsToInsert: SlotCandidate[] = !existingVerRes.rows[0] && scopedDay !== null
      ? [...baseSlots.map(slot => ({ subjectName: slot.subjectNameSnapshot, dayOfWeek: slot.dayOfWeek, startTime: slot.startTime, endTime: slot.endTime, room: slot.room, classType: slot.classType, batchSection: slot.batchSection, color: slot.color })), ...input.slots]
      : input.slots;
    const subjectCache = new Map<string, SubjectIdentity>();
    for (const slot of slotsToInsert) {
      const key = normalizeSubjectName(slot.subjectName);
      if (!subjectCache.has(key)) {
        subjectCache.set(key, await upsertSubjectIdentity(tx, userId, sem.id, slot.subjectName, slot.color));
      }
    }
    for (let offset = 0; offset < slotsToInsert.length; offset += 200) {
      const values: unknown[] = [];
      const rows = slotsToInsert.slice(offset, offset + 200).map(slot => {
        const subject = subjectCache.get(normalizeSubjectName(slot.subjectName))!;
        const start = values.length;
        values.push(userId, sem.id, version.id, subject.id, subject.name, slot.dayOfWeek,
          slot.startTime, slot.endTime, slot.room ?? null, slot.classType, slot.batchSection ?? null, slot.color);
        return "(" + Array.from({ length: 12 }, (_, i) => "$" + (start + i + 1)).join(",") + ")";
      });
      const result = await tx.query(
        `INSERT INTO weekly_class_slots (
           user_id, semester_id, timetable_version_id, subject_id,
           subject_name_snapshot, day_of_week, start_time, end_time,
           room, class_type, batch_section, color
         ) VALUES ${rows.join(",")} RETURNING *`,
        values
      );
      insertedSlots.push(...result.rows.map(mapWeeklySlotRow));
    }

    const todayStr = getTodayDateString(sem.timezone, input.now ?? new Date());
    const horizon = addDaysToDateString(
      todayStr > input.effectiveFrom ? todayStr : input.effectiveFrom,
      14
    );
    const occurrences = await ensureOccurrencesGeneratedThrough(
      tx,
      userId,
      sem,
      horizon
    );

    await tx.query(
      `UPDATE profiles
       SET onboarding_step = 'completed', updated_at = NOW()
       WHERE auth_user_id = $1 AND onboarding_step = 'timetable'`,
      [userId]
    );

    await tx.query(
      `INSERT INTO audit_logs (user_id, semester_id, entity_type, entity_id, action, after_state)
       VALUES ($1, $2, 'timetable_version', $3, 'SAVE_TIMETABLE_VERSION', $4::jsonb)`,
      [
        userId,
        sem.id,
        version.id,
        JSON.stringify({ effectiveFrom: input.effectiveFrom, slotCount: insertedSlots.length }),
      ]
    );

    return { version, slots: insertedSlots, occurrences };
  });
}

export async function getSemesterBundle(
  db: DbClient,
  userId: string,
  semesterId: string,
  now: Date = new Date()
): Promise<{
  semester: Semester;
  subjects: SubjectIdentity[];
  versions: TimetableVersion[];
  slots: WeeklyClassSlot[];
  holidays: Holiday[];
  occurrences: DatedClassOccurrence[];
  attendanceRecords: AttendanceRecord[];
}> {
  return db.transaction(async (tx) => {
    const semester = await getSemesterOwned(tx, userId, semesterId);
    const todayStr = getTodayDateString(semester.timezone, now);
    const horizon = addDaysToDateString(todayStr, 14);
    const occurrences = await ensureOccurrencesGeneratedThrough(
      tx,
      userId,
      semester,
      horizon
    );

    const [subRes, vRes, sRes, hRes, aRes] = await Promise.all([
      tx.query(`SELECT * FROM subjects WHERE user_id = $1 AND semester_id = $2 ORDER BY name ASC`, [
        userId,
        semesterId,
      ]),
      tx.query(
        `SELECT * FROM timetable_versions WHERE user_id = $1 AND semester_id = $2 ORDER BY effective_from DESC`,
        [userId, semesterId]
      ),
      tx.query(
        `SELECT * FROM weekly_class_slots WHERE user_id = $1 AND semester_id = $2 ORDER BY day_of_week ASC, start_time ASC`,
        [userId, semesterId]
      ),
      tx.query(
        `SELECT * FROM holidays WHERE user_id = $1 AND semester_id = $2 AND deleted_at IS NULL ORDER BY start_date ASC`,
        [userId, semesterId]
      ),
      tx.query(
        `SELECT * FROM attendance_records WHERE user_id = $1 AND semester_id = $2`,
        [userId, semesterId]
      ),
    ]);

    return {
      semester,
      subjects: subRes.rows.map(mapSubjectRow),
      versions: vRes.rows.map(mapTimetableVersionRow),
      slots: sRes.rows.map(mapWeeklySlotRow),
      holidays: hRes.rows.map(mapHolidayRow),
      occurrences,
      attendanceRecords: aRes.rows.map(mapAttendanceRow),
    };
  });
}

export async function markAttendance(
  db: DbClient,
  userId: string,
  input: {
    occurrenceId: string;
    status: AttendanceStatus;
    baseVersion?: number;
    deviceId?: string;
    reason?: string;
    allowArchivedCorrection?: boolean;
    now?: Date;
  }
): Promise<{
  record?: AttendanceRecord;
  conflict?: SyncConflict;
}> {
  return db.transaction(async (tx) => {
    const occRes = await tx.query(
      `SELECT * FROM dated_class_occurrences WHERE id = $1 AND user_id = $2`,
      [input.occurrenceId, userId]
    );
    if (!occRes.rows[0]) {
      throw new DomainError("Class occurrence not found", 404, "NOT_FOUND");
    }
    const occ = mapOccurrenceRow(occRes.rows[0]);
    const sem = await getSemesterOwned(tx, userId, occ.semesterId);

    if (sem.status === "archived" && !input.allowArchivedCorrection) {
      throw new DomainError(
        "Archived semesters are read-only unless you explicitly confirm an archived correction.",
        403,
        "ARCHIVED_SEMESTER_READONLY"
      );
    }

    const now = input.now ?? new Date();
    const check = canMarkAttendance(occ, now);
    if (!check.allowed) {
      throw new DomainError(
        check.reason ?? "Cannot mark attendance for this class.",
        400,
        "ATTENDANCE_NOT_ALLOWED"
      );
    }

    const existingRes = await tx.query(
      `SELECT * FROM attendance_records WHERE occurrence_id = $1 AND user_id = $2`,
      [occ.id, userId]
    );
    const existing = existingRes.rows[0]
      ? mapAttendanceRow(existingRes.rows[0])
      : null;

    if (
      existing &&
      input.baseVersion !== undefined &&
      existing.version !== input.baseVersion &&
      existing.status !== input.status
    ) {
      return {
        conflict: {
          mutationId: "",
          occurrenceId: occ.id,
          subjectName: occ.subjectNameSnapshot,
          classDate: occ.classDate,
          startTime: occ.startTime,
          clientStatus: input.status,
          serverStatus: existing.status,
          serverVersion: existing.version,
          serverUpdatedAt: existing.updatedAt,
        },
      };
    }

    let saved: AttendanceRecord;
    if (!existing) {
      const ins = await tx.query(
        `INSERT INTO attendance_records (
           user_id, semester_id, occurrence_id, status, marked_at, version, updated_by_device_id
         ) VALUES ($1, $2, $3, $4, $5, 1, $6)
         RETURNING *`,
        [
          userId,
          occ.semesterId,
          occ.id,
          input.status,
          input.status === "unmarked" ? null : now.toISOString(),
          input.deviceId ?? null,
        ]
      );
      saved = mapAttendanceRow(ins.rows[0]);
    } else {
      const upd = await tx.query(
        `UPDATE attendance_records
         SET status = $2,
             marked_at = $3,
             version = version + 1,
             updated_by_device_id = $4,
             updated_at = NOW()
         WHERE id = $1 AND user_id = $5
         RETURNING *`,
        [
          existing.id,
          input.status,
          input.status === "unmarked" ? null : now.toISOString(),
          input.deviceId ?? null,
          userId,
        ]
      );
      saved = mapAttendanceRow(upd.rows[0]);
    }

    if (existing || sem.status === "archived") {
      await tx.query(
        `INSERT INTO audit_logs (user_id, semester_id, entity_type, entity_id, action, reason, before_state, after_state)
         VALUES ($1, $2, 'attendance_record', $3, $4, $5, $6::jsonb, $7::jsonb)`,
        [
          userId,
          occ.semesterId,
          saved.id,
          sem.status === "archived" ? "ARCHIVED_CORRECTION" : "EDIT_ATTENDANCE",
          input.reason ?? null,
          JSON.stringify(existing ? { status: existing.status } : { status: "unmarked" }),
          JSON.stringify({ status: saved.status }),
        ]
      );
    }

    return { record: saved };
  });
}

export async function bulkMarkAttendance(
  db: DbClient,
  userId: string,
  input: {
    semesterId: string;
    classDate: string;
    status: "present" | "absent";
    overwriteExisting: boolean;
    deviceId?: string;
    now?: Date;
  }
): Promise<{ updatedCount: number; records: AttendanceRecord[] }> {
  return db.transaction(async (tx) => {
    const sem = await getSemesterOwned(tx, userId, input.semesterId);
    if (sem.status !== "active") {
      throw new DomainError("Cannot bulk mark an archived semester.", 400);
    }
    const now = input.now ?? new Date();

    const occRes = await tx.query(
      `SELECT o.*, ar.id AS ar_id, ar.status AS ar_status
       FROM dated_class_occurrences o
       LEFT JOIN attendance_records ar ON ar.occurrence_id = o.id
       WHERE o.user_id = $1
         AND o.semester_id = $2
         AND o.class_date = $3
         AND o.status = 'scheduled'
         AND o.deleted_at IS NULL
         AND o.ends_at_utc <= $4`,
      [userId, input.semesterId, input.classDate, now.toISOString()]
    );

    const updated: AttendanceRecord[] = [];
    for (const row of occRes.rows) {
      const currentStatus = (row.ar_status as AttendanceStatus | null) ?? "unmarked";
      if (!input.overwriteExisting && currentStatus !== "unmarked") {
        continue;
      }

      if (!row.ar_id) {
        const ins = await tx.query(
          `INSERT INTO attendance_records (
             user_id, semester_id, occurrence_id, status, marked_at, version, updated_by_device_id
           ) VALUES ($1, $2, $3, $4, $5, 1, $6)
           RETURNING *`,
          [
            userId,
            input.semesterId,
            row.id,
            input.status,
            now.toISOString(),
            input.deviceId ?? null,
          ]
        );
        updated.push(mapAttendanceRow(ins.rows[0]));
      } else {
        const upd = await tx.query(
          `UPDATE attendance_records
           SET status = $2, marked_at = $3, version = version + 1, updated_by_device_id = $4, updated_at = NOW()
           WHERE id = $1 AND user_id = $5
           RETURNING *`,
          [
            row.ar_id,
            input.status,
            now.toISOString(),
            input.deviceId ?? null,
            userId,
          ]
        );
        updated.push(mapAttendanceRow(upd.rows[0]));
      }
    }

    return { updatedCount: updated.length, records: updated };
  });
}

export async function addHoliday(
  db: DbClient,
  userId: string,
  input: {
    semesterId: string;
    title: string;
    startDate: string;
    endDate: string;
    source?: "manual" | "suggested_confirmed";
    confirmMarkedExclusion?: boolean;
  }
): Promise<{ holiday: Holiday; excludedCount: number }> {
  return db.transaction(async (tx) => {
    const sem = await getSemesterOwned(tx, userId, input.semesterId);
    if (sem.status !== "active") {
      throw new DomainError("Cannot add holidays to an archived semester.", 400);
    }

    const affectedMarked = await tx.query(
      `SELECT o.id, o.subject_name_snapshot, o.class_date, o.start_time, ar.status AS attendance_status
       FROM dated_class_occurrences o
       JOIN attendance_records ar ON ar.occurrence_id = o.id
       WHERE o.user_id = $1
         AND o.semester_id = $2
         AND o.class_date BETWEEN $3 AND $4
         AND o.is_extra = FALSE
         AND o.status = 'scheduled'
         AND o.deleted_at IS NULL
         AND ar.status IN ('present', 'absent')`,
      [userId, sem.id, input.startDate, input.endDate]
    );

    if (affectedMarked.rows.length > 0 && !input.confirmMarkedExclusion) {
      throw new DomainError(
        "Some classes in this date range already have marked attendance. Confirm to exclude them and preserve their previous state for restore.",
        409,
        "HOLIDAY_MARKED_ATTENDANCE_CONFLICT",
        { affectedRecords: affectedMarked.rows }
      );
    }

    const hRes = await tx.query(
      `INSERT INTO holidays (user_id, semester_id, title, start_date, end_date, source)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        userId,
        sem.id,
        input.title,
        input.startDate,
        input.endDate,
        input.source ?? "manual",
      ]
    );

    // Save attendance state before exclusion
    await tx.query(
      `UPDATE attendance_records ar
       SET previous_status_before_exclusion = ar.status, updated_at = NOW()
       FROM dated_class_occurrences o
       WHERE ar.occurrence_id = o.id
         AND o.user_id = $1
         AND o.semester_id = $2
         AND o.class_date BETWEEN $3 AND $4
         AND o.is_extra = FALSE
         AND o.status = 'scheduled'
         AND o.deleted_at IS NULL`,
      [userId, sem.id, input.startDate, input.endDate]
    );

    const exclRes = await tx.query(
      `UPDATE dated_class_occurrences
       SET previous_status = status, status = 'holiday_excluded', version = version + 1, updated_at = NOW()
       WHERE user_id = $1
         AND semester_id = $2
         AND class_date BETWEEN $3 AND $4
         AND is_extra = FALSE
         AND status = 'scheduled'
         AND deleted_at IS NULL`,
      [userId, sem.id, input.startDate, input.endDate]
    );

    return {
      holiday: mapHolidayRow(hRes.rows[0]),
      excludedCount: exclRes.rowCount ?? 0,
    };
  });
}

export async function removeHoliday(
  db: DbClient,
  userId: string,
  holidayId: string,
  now: Date = new Date()
): Promise<{ restoredCount: number }> {
  return db.transaction(async (tx) => {
    const hRes = await tx.query(
      `SELECT * FROM holidays WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
      [holidayId, userId]
    );
    if (!hRes.rows[0]) {
      throw new DomainError("Holiday not found", 404);
    }
    const holiday = mapHolidayRow(hRes.rows[0]);
    const sem = await getSemesterOwned(tx, userId, holiday.semesterId);

    await tx.query(
      `UPDATE holidays SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1 AND user_id = $2`,
      [holidayId, userId]
    );

    // Fetch remaining active holidays
    const remHRes = await tx.query(
      `SELECT * FROM holidays WHERE user_id = $1 AND semester_id = $2 AND deleted_at IS NULL`,
      [userId, sem.id]
    );
    const remainingHolidays = remHRes.rows.map(mapHolidayRow);

    const occRes = await tx.query(
      `SELECT * FROM dated_class_occurrences
       WHERE user_id = $1
         AND semester_id = $2
         AND class_date BETWEEN $3 AND $4
         AND status = 'holiday_excluded'
         AND is_extra = FALSE
         AND deleted_at IS NULL`,
      [userId, sem.id, holiday.startDate, holiday.endDate]
    );

    let restoredCount = 0;
    for (const row of occRes.rows) {
      const occ = mapOccurrenceRow(row);
      const stillExcluded = isDateExcludedByOffOrHoliday(
        occ.classDate,
        sem.weeklyOffDays,
        remainingHolidays
      );
      if (stillExcluded.excluded) continue;

      await tx.query(
        `UPDATE dated_class_occurrences
         SET status = 'scheduled', version = version + 1, updated_at = NOW()
         WHERE id = $1 AND user_id = $2`,
        [occ.id, userId]
      );
      await tx.query(
        `UPDATE attendance_records
         SET status = COALESCE(previous_status_before_exclusion, status),
             previous_status_before_exclusion = NULL,
             updated_at = NOW()
         WHERE occurrence_id = $1 AND user_id = $2`,
        [occ.id, userId]
      );
      restoredCount += 1;
    }

    // Also generate any regular occurrences on those newly restored dates if they weren't created earlier
    const todayStr = getTodayDateString(sem.timezone, now);
    await ensureOccurrencesGeneratedThrough(
      tx,
      userId,
      sem,
      addDaysToDateString(todayStr, 14)
    );

    return { restoredCount };
  });
}

export async function updateWeeklyOffDays(
  db: DbClient,
  userId: string,
  semesterId: string,
  weeklyOffDays: number[],
  confirmMarkedExclusion = false,
  now: Date = new Date()
): Promise<Semester> {
  return db.transaction(async (tx) => {
    const sem = await getSemesterOwned(tx, userId, semesterId);
    if (sem.status !== "active") {
      throw new DomainError("Cannot modify weekly offs of an archived semester.", 400);
    }

    const hRes = await tx.query(
      `SELECT * FROM holidays WHERE user_id = $1 AND semester_id = $2 AND deleted_at IS NULL`,
      [userId, sem.id]
    );
    const holidays = hRes.rows.map(mapHolidayRow);

    const occRes = await tx.query(
      `SELECT o.*, ar.status AS attendance_status
       FROM dated_class_occurrences o
       LEFT JOIN attendance_records ar ON ar.occurrence_id = o.id
       WHERE o.user_id = $1 AND o.semester_id = $2 AND o.is_extra = FALSE AND o.deleted_at IS NULL`,
      [userId, sem.id]
    );

    const toExclude: DatedClassOccurrence[] = [];
    const toRestore: DatedClassOccurrence[] = [];
    const markedConflicts: unknown[] = [];

    for (const row of occRes.rows) {
      const occ = mapOccurrenceRow(row);
      const excl = isDateExcludedByOffOrHoliday(
        occ.classDate,
        weeklyOffDays,
        holidays
      );
      if (excl.excluded && occ.status === "scheduled") {
        toExclude.push(occ);
        if (
          row.attendance_status === "present" ||
          row.attendance_status === "absent"
        ) {
          markedConflicts.push({
            id: occ.id,
            subjectName: occ.subjectNameSnapshot,
            classDate: occ.classDate,
            attendanceStatus: row.attendance_status,
          });
        }
      } else if (!excl.excluded && occ.status === "holiday_excluded") {
        toRestore.push(occ);
      }
    }

    if (markedConflicts.length > 0 && !confirmMarkedExclusion) {
      throw new DomainError(
        "Changing weekly off days affects classes with already-marked attendance.",
        409,
        "WEEKLY_OFF_MARKED_CONFLICT",
        { affectedRecords: markedConflicts }
      );
    }

    for (const occ of toExclude) {
      await tx.query(
        `UPDATE attendance_records
         SET previous_status_before_exclusion = status, updated_at = NOW()
         WHERE occurrence_id = $1 AND user_id = $2`,
        [occ.id, userId]
      );
      await tx.query(
        `UPDATE dated_class_occurrences
         SET previous_status = status, status = 'holiday_excluded', version = version + 1, updated_at = NOW()
         WHERE id = $1 AND user_id = $2`,
        [occ.id, userId]
      );
    }

    for (const occ of toRestore) {
      await tx.query(
        `UPDATE dated_class_occurrences
         SET status = 'scheduled', version = version + 1, updated_at = NOW()
         WHERE id = $1 AND user_id = $2`,
        [occ.id, userId]
      );
      await tx.query(
        `UPDATE attendance_records
         SET status = COALESCE(previous_status_before_exclusion, status),
             previous_status_before_exclusion = NULL,
             updated_at = NOW()
         WHERE occurrence_id = $1 AND user_id = $2`,
        [occ.id, userId]
      );
    }

    const upd = await tx.query(
      `UPDATE semesters SET weekly_off_days = $3, updated_at = NOW()
       WHERE id = $1 AND user_id = $2
       RETURNING *`,
      [sem.id, userId, weeklyOffDays]
    );
    const updatedSem = mapSemesterRow(upd.rows[0]);
    const todayStr = getTodayDateString(updatedSem.timezone, now);
    await ensureOccurrencesGeneratedThrough(
      tx,
      userId,
      updatedSem,
      addDaysToDateString(todayStr, 14)
    );
    return updatedSem;
  });
}

export async function cancelOrRestoreOccurrence(
  db: DbClient,
  userId: string,
  occurrenceId: string,
  action: "cancel" | "restore",
  reason?: string
): Promise<DatedClassOccurrence> {
  return db.transaction(async (tx) => {
    const res = await tx.query(
      `SELECT * FROM dated_class_occurrences WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
      [occurrenceId, userId]
    );
    if (!res.rows[0]) {
      throw new DomainError("Class occurrence not found", 404);
    }
    const occ = mapOccurrenceRow(res.rows[0]);
    const sem = await getSemesterOwned(tx, userId, occ.semesterId);
    if (sem.status !== "active") {
      throw new DomainError("Cannot modify occurrences in an archived semester.", 400);
    }

    if (action === "cancel") {
      await tx.query(
        `UPDATE attendance_records
         SET previous_status_before_exclusion = status, updated_at = NOW()
         WHERE occurrence_id = $1 AND user_id = $2`,
        [occ.id, userId]
      );
      const upd = await tx.query(
        `UPDATE dated_class_occurrences
         SET previous_status = status, status = 'cancelled', cancel_reason = $3, version = version + 1, updated_at = NOW()
         WHERE id = $1 AND user_id = $2
         RETURNING *`,
        [occ.id, userId, reason ?? "Cancelled by student"]
      );
      return mapOccurrenceRow(upd.rows[0]);
    } else {
      const upd = await tx.query(
        `UPDATE dated_class_occurrences
         SET status = 'scheduled', cancel_reason = NULL, version = version + 1, updated_at = NOW()
         WHERE id = $1 AND user_id = $2
         RETURNING *`,
        [occ.id, userId]
      );
      await tx.query(
        `UPDATE attendance_records
         SET status = COALESCE(previous_status_before_exclusion, status),
             previous_status_before_exclusion = NULL,
             updated_at = NOW()
         WHERE occurrence_id = $1 AND user_id = $2`,
        [occ.id, userId]
      );
      return mapOccurrenceRow(upd.rows[0]);
    }
  });
}

export async function addExtraClass(
  db: DbClient,
  userId: string,
  input: {
    semesterId: string;
    occurrenceId?: string;
    subjectName: string;
    classDate: string;
    startTime: string;
    endTime: string;
    room?: string | null;
    classType: "theory" | "practical";
    color: string;
    confirmHolidayOverride?: boolean;
  }
): Promise<DatedClassOccurrence> {
  return db.transaction(async (tx) => {
    const sem = await getSemesterOwned(tx, userId, input.semesterId);
    if (sem.status !== "active") {
      throw new DomainError("Cannot add extra classes to an archived semester.", 400);
    }
    if (input.classDate < sem.startDate) {
      throw new DomainError(
        `Extra class date cannot be earlier than semester start date (${sem.startDate}).`,
        400
      );
    }

    const hRes = await tx.query(
      `SELECT * FROM holidays WHERE user_id = $1 AND semester_id = $2 AND deleted_at IS NULL`,
      [userId, sem.id]
    );
    const holidays = hRes.rows.map(mapHolidayRow);
    const exclusion = isDateExcludedByOffOrHoliday(
      input.classDate,
      sem.weeklyOffDays,
      holidays
    );

    if (exclusion.excluded && !input.confirmHolidayOverride) {
      throw new DomainError(
        `${input.classDate} is a ${exclusion.reason === "weekly_off" ? "weekly off" : "confirmed holiday"}. Confirm to add an extra class on this day (regular classes remain excluded).`,
        409,
        "EXTRA_CLASS_HOLIDAY_CONFIRMATION_REQUIRED",
        { reason: exclusion.reason }
      );
    }

    const subject = await upsertSubjectIdentity(
      tx,
      userId,
      sem.id,
      input.subjectName,
      input.color
    );

    const startsAtUtc = localDateTimeToUtc(
      input.classDate,
      input.startTime,
      sem.timezone
    );
    const endsAtUtc = localDateTimeToUtc(
      input.classDate,
      input.endTime,
      sem.timezone
    );

    const ins = await tx.query(
      `INSERT INTO dated_class_occurrences (
         user_id, semester_id, subject_id, subject_name_snapshot,
         class_date, start_time, end_time, starts_at_utc, ends_at_utc,
         room, class_type, color, is_extra, overrides_holiday, status, id
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,TRUE,$13,'scheduled',COALESCE($14::uuid,gen_random_uuid()))
       RETURNING *`,
      [
        userId,
        sem.id,
        subject.id,
        subject.name,
        input.classDate,
        input.startTime,
        input.endTime,
        startsAtUtc.toISOString(),
        endsAtUtc.toISOString(),
        input.room ?? null,
        input.classType,
        subject.color,
        exclusion.excluded,
        input.occurrenceId ?? null,
      ]
    );
    return mapOccurrenceRow(ins.rows[0]);
  });
}

export async function listNotifications(
  db: DbQueryable,
  userId: string
): Promise<NotificationItem[]> {
  const res = await db.query(
    `SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`,
    [userId]
  );
  return res.rows.map(mapNotificationRow);
}

export async function markNotificationRead(
  db: DbQueryable,
  userId: string,
  notificationId?: string
): Promise<void> {
  if (notificationId) {
    await db.query(
      `UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2`,
      [notificationId, userId]
    );
  } else {
    await db.query(
      `UPDATE notifications SET is_read = TRUE WHERE user_id = $1`,
      [userId]
    );
  }
}

export async function listAuditLogs(
  db: DbQueryable,
  userId: string,
  semesterId: string
): Promise<AuditLogEntry[]> {
  const res = await db.query(
    `SELECT * FROM audit_logs WHERE user_id = $1 AND semester_id = $2 ORDER BY created_at DESC LIMIT 100`,
    [userId, semesterId]
  );
  return res.rows.map(mapAuditLogRow);
}

export async function deleteAllUserApplicationData(
  db: DbClient,
  userId: string
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query(`DELETE FROM sync_mutations WHERE user_id = $1`, [userId]);
    await tx.query(`DELETE FROM notifications WHERE user_id = $1`, [userId]);
    await tx.query(`DELETE FROM reminder_deliveries WHERE user_id = $1`, [userId]);
    await tx.query(`DELETE FROM push_subscriptions WHERE user_id = $1`, [userId]);
    await tx.query(`DELETE FROM audit_logs WHERE user_id = $1`, [userId]);
    await tx.query(`DELETE FROM attendance_records WHERE user_id = $1`, [userId]);
    await tx.query(`DELETE FROM dated_class_occurrences WHERE user_id = $1`, [userId]);
    await tx.query(`DELETE FROM holidays WHERE user_id = $1`, [userId]);
    await tx.query(`DELETE FROM weekly_class_slots WHERE user_id = $1`, [userId]);
    await tx.query(`DELETE FROM timetable_versions WHERE user_id = $1`, [userId]);
    await tx.query(`DELETE FROM subjects WHERE user_id = $1`, [userId]);
    await tx.query(`DELETE FROM semesters WHERE user_id = $1`, [userId]);
    await tx.query(`DELETE FROM profiles WHERE auth_user_id = $1`, [userId]);
  });
}
