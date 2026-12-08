import type {
  AttendanceRecord,
  AuditLogEntry,
  DatedClassOccurrence,
  Holiday,
  NotificationItem,
  Profile,
  Semester,
  SubjectIdentity,
  TimetableVersion,
  WeeklyClassSlot,
} from "@/lib/types/domain";

function toIso(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  if (typeof val === "string") return new Date(val).toISOString();
  return new Date().toISOString();
}

function toNullableIso(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  return toIso(val);
}

export function mapProfileRow(row: Record<string, unknown>): Profile {
  return {
    id: String(row.id),
    authUserId: String(row.auth_user_id),
    email: String(row.email),
    displayName: String(row.display_name ?? ""),
    college: String(row.college ?? ""),
    course: String(row.course ?? ""),
    batchSection: row.batch_section ? String(row.batch_section) : null,
    defaultTargetPercent: Number(row.default_target_percent ?? 75),
    timezone: String(row.timezone ?? "UTC"),
    timeFormat: (row.time_format === "24h" ? "24h" : "12h"),
    theme:
      row.theme === "light" || row.theme === "dark" ? row.theme : "system",
    reminderEnabled: Boolean(row.reminder_enabled),
    reminderMinutesBefore: ([5, 10, 15, 30].includes(
      Number(row.reminder_minutes_before)
    )
      ? Number(row.reminder_minutes_before)
      : 10) as 5 | 10 | 15 | 30,
    quietHoursStart: row.quiet_hours_start
      ? String(row.quiet_hours_start)
      : null,
    quietHoursEnd: row.quiet_hours_end ? String(row.quiet_hours_end) : null,
    onboardingStep: (row.onboarding_step as Profile["onboardingStep"]) ?? "profile",
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function mapSemesterRow(row: Record<string, unknown>): Semester {
  const offs = Array.isArray(row.weekly_off_days)
    ? row.weekly_off_days.map(Number)
    : [0];
  return {
    id: String(row.id),
    userId: String(row.user_id),
    name: String(row.name),
    startDate: String(row.start_date),
    timezone: String(row.timezone),
    weeklyOffDays: offs,
    targetPercent: Number(row.target_percent ?? 75),
    status: row.status === "archived" ? "archived" : "active",
    endedAt: toNullableIso(row.ended_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function mapSubjectRow(row: Record<string, unknown>): SubjectIdentity {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    semesterId: String(row.semester_id),
    name: String(row.name),
    normalizedName: String(row.normalized_name),
    color: String(row.color ?? "#4f46e5"),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function mapTimetableVersionRow(
  row: Record<string, unknown>
): TimetableVersion {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    semesterId: String(row.semester_id),
    versionNumber: Number(row.version_number),
    effectiveFrom: String(row.effective_from),
    label: String(row.label),
    createdAt: toIso(row.created_at),
  };
}

export function mapWeeklySlotRow(row: Record<string, unknown>): WeeklyClassSlot {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    semesterId: String(row.semester_id),
    timetableVersionId: String(row.timetable_version_id),
    subjectId: String(row.subject_id),
    subjectNameSnapshot: String(row.subject_name_snapshot),
    dayOfWeek: Number(row.day_of_week),
    startTime: String(row.start_time),
    endTime: String(row.end_time),
    room: row.room ? String(row.room) : null,
    classType: row.class_type === "practical" ? "practical" : "theory",
    batchSection: row.batch_section ? String(row.batch_section) : null,
    color: String(row.color ?? "#4f46e5"),
    createdAt: toIso(row.created_at),
  };
}

export function mapHolidayRow(row: Record<string, unknown>): Holiday {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    semesterId: String(row.semester_id),
    title: String(row.title),
    startDate: String(row.start_date),
    endDate: String(row.end_date),
    source:
      row.source === "suggested_confirmed" ? "suggested_confirmed" : "manual",
    deletedAt: toNullableIso(row.deleted_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function mapOccurrenceRow(
  row: Record<string, unknown>
): DatedClassOccurrence {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    semesterId: String(row.semester_id),
    subjectId: String(row.subject_id),
    subjectNameSnapshot: String(row.subject_name_snapshot),
    timetableVersionId: row.timetable_version_id
      ? String(row.timetable_version_id)
      : null,
    weeklySlotId: row.weekly_slot_id ? String(row.weekly_slot_id) : null,
    classDate: String(row.class_date),
    startTime: String(row.start_time),
    endTime: String(row.end_time),
    startsAtUtc: toIso(row.starts_at_utc),
    endsAtUtc: toIso(row.ends_at_utc),
    room: row.room ? String(row.room) : null,
    classType: row.class_type === "practical" ? "practical" : "theory",
    color: String(row.color ?? "#4f46e5"),
    isExtra: Boolean(row.is_extra),
    overridesHoliday: Boolean(row.overrides_holiday),
    status: (row.status as DatedClassOccurrence["status"]) ?? "scheduled",
    previousStatus: row.previous_status
      ? (row.previous_status as DatedClassOccurrence["status"])
      : null,
    cancelReason: row.cancel_reason ? String(row.cancel_reason) : null,
    version: Number(row.version ?? 1),
    deletedAt: toNullableIso(row.deleted_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function mapAttendanceRow(
  row: Record<string, unknown>
): AttendanceRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    semesterId: String(row.semester_id),
    occurrenceId: String(row.occurrence_id),
    status: (row.status as AttendanceRecord["status"]) ?? "unmarked",
    previousStatusBeforeExclusion: row.previous_status_before_exclusion
      ? (row.previous_status_before_exclusion as AttendanceRecord["status"])
      : null,
    markedAt: toNullableIso(row.marked_at),
    version: Number(row.version ?? 1),
    updatedByDeviceId: row.updated_by_device_id
      ? String(row.updated_by_device_id)
      : null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function mapNotificationRow(
  row: Record<string, unknown>
): NotificationItem {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    semesterId: row.semester_id ? String(row.semester_id) : null,
    occurrenceId: row.occurrence_id ? String(row.occurrence_id) : null,
    title: String(row.title),
    body: String(row.body),
    classDate: row.class_date ? String(row.class_date) : null,
    isRead: Boolean(row.is_read),
    createdAt: toIso(row.created_at),
  };
}

export function mapAuditLogRow(row: Record<string, unknown>): AuditLogEntry {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    semesterId: row.semester_id ? String(row.semester_id) : null,
    entityType: String(row.entity_type),
    entityId: String(row.entity_id),
    action: String(row.action),
    reason: row.reason ? String(row.reason) : null,
    beforeState: (row.before_state as Record<string, unknown> | null) ?? null,
    afterState: (row.after_state as Record<string, unknown> | null) ?? null,
    createdAt: toIso(row.created_at),
  };
}
