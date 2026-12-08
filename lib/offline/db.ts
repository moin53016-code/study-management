import Dexie, { type Table } from "dexie";
import type {
  AttendanceRecord,
  DatedClassOccurrence,
  Holiday,
  Profile,
  Semester,
  SubjectIdentity,
  SyncConflict,
  TimetableVersion,
  WeeklyClassSlot,
} from "@/lib/types/domain";

export interface QueuedMutation {
  mutationId: string;
  deviceId: string;
  type:
    | "MARK_ATTENDANCE"
    | "BULK_MARK_ATTENDANCE"
    | "CANCEL_OCCURRENCE"
    | "RESTORE_OCCURRENCE"
    | "ADD_EXTRA_CLASS";
  payload: Record<string, unknown>;
  createdAt: string;
  retryCount: number;
  lastError?: string;
}

export interface OfflineMetaEntry {
  key: string;
  value: unknown;
}

export class UserStudyDatabase extends Dexie {
  profiles!: Table<Profile, string>;
  semesters!: Table<Semester, string>;
  subjects!: Table<SubjectIdentity, string>;
  timetableVersions!: Table<TimetableVersion, string>;
  weeklySlots!: Table<WeeklyClassSlot, string>;
  holidays!: Table<Holiday, string>;
  occurrences!: Table<DatedClassOccurrence, string>;
  attendanceRecords!: Table<AttendanceRecord, string>;
  syncQueue!: Table<QueuedMutation, string>;
  meta!: Table<OfflineMetaEntry, string>;

  constructor(userId: string) {
    super(`StudyManagement_neon_${encodeURIComponent(userId)}`);
    this.version(1).stores({
      profiles: "authUserId",
      semesters: "id, status",
      subjects: "id, semesterId",
      timetableVersions: "id, semesterId, effectiveFrom",
      weeklySlots: "id, semesterId, timetableVersionId",
      holidays: "id, semesterId",
      occurrences: "id, semesterId, classDate, status",
      attendanceRecords: "id, occurrenceId, semesterId",
      syncQueue: "mutationId, createdAt",
      meta: "key",
    });
  }
}

const dbInstances = new Map<string, UserStudyDatabase>();

export function getUserOfflineDb(userId: string): UserStudyDatabase {
  let db = dbInstances.get(userId);
  if (!db) {
    db = new UserStudyDatabase(userId);
    dbInstances.set(userId, db);
  }
  return db;
}

export async function clearUserOfflineDb(userId: string): Promise<void> {
  const existing = dbInstances.get(userId);
  if (existing) {
    existing.close();
    dbInstances.delete(userId);
  }
  await Dexie.delete(`StudyManagement_neon_${encodeURIComponent(userId)}`);
}

export async function getPendingMutationCount(userId: string): Promise<number> {
  if (typeof window === "undefined") return 0;
  const db = getUserOfflineDb(userId);
  return db.syncQueue.count();
}

export async function getStoredConflicts(userId: string): Promise<SyncConflict[]> {
  if (typeof window === "undefined") return [];
  const db = getUserOfflineDb(userId);
  const entry = await db.meta.get("conflicts");
  return Array.isArray(entry?.value) ? (entry.value as SyncConflict[]) : [];
}

export async function setStoredConflicts(
  userId: string,
  conflicts: SyncConflict[]
): Promise<void> {
  const db = getUserOfflineDb(userId);
  await db.meta.put({ key: "conflicts", value: conflicts });
}

export function getOrCreateDeviceId(): string {
  if (typeof window === "undefined") return "server";
  const key = "study_mgmt_device_id";
  let id = window.localStorage.getItem(key);
  if (!id) {
    id = crypto.randomUUID();
    window.localStorage.setItem(key, id);
  }
  return id;
}
