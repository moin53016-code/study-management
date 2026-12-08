export type ThemePreference = "system" | "light" | "dark";
export type TimeFormatPreference = "12h" | "24h";
export type OnboardingStep =
  | "password"
  | "profile"
  | "semester"
  | "timetable"
  | "completed";

export type SemesterStatus = "active" | "archived";
export type ClassType = "theory" | "practical";
export type OccurrenceStatus = "scheduled" | "cancelled" | "holiday_excluded";
export type AttendanceStatus = "unmarked" | "present" | "absent";

export type OccurrenceLifecycle =
  | "upcoming"
  | "in_progress"
  | "ended_unmarked"
  | "present"
  | "absent"
  | "cancelled"
  | "holiday_excluded";

export interface Profile {
  id: string;
  authUserId: string;
  email: string;
  displayName: string;
  college: string;
  course: string;
  batchSection: string | null;
  defaultTargetPercent: number;
  timezone: string;
  timeFormat: TimeFormatPreference;
  theme: ThemePreference;
  reminderEnabled: boolean;
  reminderMinutesBefore: 5 | 10 | 15 | 30;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  onboardingStep: OnboardingStep;
  createdAt: string;
  updatedAt: string;
}

export interface Semester {
  id: string;
  userId: string;
  name: string;
  startDate: string;
  timezone: string;
  weeklyOffDays: number[];
  targetPercent: number;
  status: SemesterStatus;
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SubjectIdentity {
  id: string;
  userId: string;
  semesterId: string;
  name: string;
  normalizedName: string;
  color: string;
  createdAt: string;
  updatedAt: string;
}

export interface TimetableVersion {
  id: string;
  userId: string;
  semesterId: string;
  versionNumber: number;
  effectiveFrom: string;
  label: string;
  createdAt: string;
}

export interface WeeklyClassSlot {
  id: string;
  userId: string;
  semesterId: string;
  timetableVersionId: string;
  subjectId: string;
  subjectNameSnapshot: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  room: string | null;
  classType: ClassType;
  batchSection: string | null;
  color: string;
  createdAt: string;
}

export interface Holiday {
  id: string;
  userId: string;
  semesterId: string;
  title: string;
  startDate: string;
  endDate: string;
  source: "manual" | "suggested_confirmed";
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DatedClassOccurrence {
  id: string;
  userId: string;
  semesterId: string;
  subjectId: string;
  subjectNameSnapshot: string;
  timetableVersionId: string | null;
  weeklySlotId: string | null;
  classDate: string;
  startTime: string;
  endTime: string;
  startsAtUtc: string;
  endsAtUtc: string;
  room: string | null;
  classType: ClassType;
  color: string;
  isExtra: boolean;
  overridesHoliday: boolean;
  status: OccurrenceStatus;
  previousStatus: OccurrenceStatus | null;
  cancelReason: string | null;
  version: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceRecord {
  id: string;
  userId: string;
  semesterId: string;
  occurrenceId: string;
  status: AttendanceStatus;
  previousStatusBeforeExclusion: AttendanceStatus | null;
  markedAt: string | null;
  version: number;
  updatedByDeviceId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  semesterId: string | null;
  occurrenceId: string | null;
  title: string;
  body: string;
  classDate: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  userId: string;
  semesterId: string | null;
  entityType: string;
  entityId: string;
  action: string;
  reason: string | null;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  createdAt: string;
}

export interface SyncConflict {
  mutationId: string;
  occurrenceId: string;
  subjectName: string;
  classDate: string;
  startTime: string;
  clientStatus: AttendanceStatus;
  serverStatus: AttendanceStatus;
  serverVersion: number;
  serverUpdatedAt: string;
}
