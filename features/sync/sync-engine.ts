import {
  getOrCreateDeviceId,
  getStoredConflicts,
  getUserOfflineDb,
  setStoredConflicts,
  type QueuedMutation,
} from "@/lib/offline/db";
import type {
  AttendanceRecord,
  AttendanceStatus,
  DatedClassOccurrence,
  Holiday,
  Profile,
  Semester,
  SubjectIdentity,
  SyncConflict,
  TimetableVersion,
  WeeklyClassSlot,
} from "@/lib/types/domain";
import { localDateTimeToUtc } from "@/lib/dates/timezone";

export type SyncState =
  | "offline"
  | "saved_local"
  | "sync_pending"
  | "syncing"
  | "synced"
  | "sync_failed";

export interface BootstrapSnapshot {
  profile: Profile;
  semesters: Semester[];
  activeSemesterBundle: {
    semester: Semester;
    subjects: SubjectIdentity[];
    versions: TimetableVersion[];
    slots: WeeklyClassSlot[];
    holidays: Holiday[];
    occurrences: DatedClassOccurrence[];
    attendanceRecords: AttendanceRecord[];
  } | null;
}

export async function hydrateOfflineSnapshot(
  userId: string,
  snapshot: BootstrapSnapshot
): Promise<void> {
  const db = getUserOfflineDb(userId);
  await db.transaction(
    "rw",
    [
      db.profiles,
      db.semesters,
      db.subjects,
      db.timetableVersions,
      db.weeklySlots,
      db.holidays,
      db.occurrences,
      db.attendanceRecords,
      db.meta,
    ],
    async () => {
      await db.profiles.clear();
      await db.profiles.put(snapshot.profile);

      await db.semesters.clear();
      if (snapshot.semesters.length > 0) {
        await db.semesters.bulkPut(snapshot.semesters);
      }

      if (snapshot.activeSemesterBundle) {
        const b = snapshot.activeSemesterBundle;
        const semId = b.semester.id;

        await db.subjects.where("semesterId").equals(semId).delete();
        await db.timetableVersions.where("semesterId").equals(semId).delete();
        await db.weeklySlots.where("semesterId").equals(semId).delete();
        await db.holidays.where("semesterId").equals(semId).delete();
        await db.occurrences.where("semesterId").equals(semId).delete();
        await db.attendanceRecords.where("semesterId").equals(semId).delete();

        if (b.subjects.length) await db.subjects.bulkPut(b.subjects);
        if (b.versions.length) await db.timetableVersions.bulkPut(b.versions);
        if (b.slots.length) await db.weeklySlots.bulkPut(b.slots);
        if (b.holidays.length) await db.holidays.bulkPut(b.holidays);
        if (b.occurrences.length) await db.occurrences.bulkPut(b.occurrences);
        if (b.attendanceRecords.length) {
          await db.attendanceRecords.bulkPut(b.attendanceRecords);
        }
      }

      await db.meta.put({
        key: "lastSyncedAt",
        value: new Date().toISOString(),
      });
    }
  );
}

export async function queueAttendanceMarkOffline(params: {
  userId: string;
  semesterId: string;
  occurrenceId: string;
  status: AttendanceStatus;
  reason?: string;
  allowArchivedCorrection?: boolean;
}): Promise<string> {
  const db = getUserOfflineDb(params.userId);
  const deviceId = getOrCreateDeviceId();
  const mutationId = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  const existing = await db.attendanceRecords
    .where("occurrenceId")
    .equals(params.occurrenceId)
    .first();

  const baseVersion = existing?.version ?? 0;

  const updatedRecord: AttendanceRecord = existing
    ? {
        ...existing,
        status: params.status,
        markedAt: params.status === "unmarked" ? null : nowIso,
        updatedByDeviceId: deviceId,
        updatedAt: nowIso,
      }
    : {
        id: crypto.randomUUID(),
        userId: params.userId,
        semesterId: params.semesterId,
        occurrenceId: params.occurrenceId,
        status: params.status,
        previousStatusBeforeExclusion: null,
        markedAt: params.status === "unmarked" ? null : nowIso,
        version: 0,
        updatedByDeviceId: deviceId,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

  await db.transaction("rw", [db.attendanceRecords, db.syncQueue], async () => {
    await db.attendanceRecords.put(updatedRecord);
    const mutation: QueuedMutation = {
      mutationId,
      deviceId,
      type: "MARK_ATTENDANCE",
      payload: {
        occurrenceId: params.occurrenceId,
        status: params.status,
        baseVersion,
        deviceId,
        reason: params.reason,
        allowArchivedCorrection: params.allowArchivedCorrection ?? false,
      },
      createdAt: nowIso,
      retryCount: 0,
    };
    await db.syncQueue.put(mutation);
  });

  return mutationId;
}

export async function queueBulkAttendanceOffline(params: {
  userId: string;
  semesterId: string;
  classDate: string;
  status: "present" | "absent";
  overwriteExisting: boolean;
}): Promise<string> {
  const db = getUserOfflineDb(params.userId);
  const deviceId = getOrCreateDeviceId();
  const mutationId = crypto.randomUUID();
  const now = new Date();
  const nowIso = now.toISOString();

  const dayOccurrences = await db.occurrences
    .where("semesterId")
    .equals(params.semesterId)
    .filter(
      (o) =>
        o.classDate === params.classDate &&
        o.status === "scheduled" &&
        !o.deletedAt &&
        new Date(o.endsAtUtc).getTime() <= now.getTime()
    )
    .toArray();

  await db.transaction("rw", [db.attendanceRecords, db.syncQueue], async () => {
    for (const occ of dayOccurrences) {
      const existing = await db.attendanceRecords
        .where("occurrenceId")
        .equals(occ.id)
        .first();
      const cur = existing?.status ?? "unmarked";
      if (!params.overwriteExisting && cur !== "unmarked") continue;

      const rec: AttendanceRecord = existing
        ? {
            ...existing,
            status: params.status,
            markedAt: nowIso,
            updatedByDeviceId: deviceId,
            updatedAt: nowIso,
          }
        : {
            id: crypto.randomUUID(),
            userId: params.userId,
            semesterId: params.semesterId,
            occurrenceId: occ.id,
            status: params.status,
            previousStatusBeforeExclusion: null,
            markedAt: nowIso,
            version: 0,
            updatedByDeviceId: deviceId,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
      await db.attendanceRecords.put(rec);
    }

    await db.syncQueue.put({
      mutationId,
      deviceId,
      type: "BULK_MARK_ATTENDANCE",
      payload: {
        semesterId: params.semesterId,
        classDate: params.classDate,
        status: params.status,
        overwriteExisting: params.overwriteExisting,
        deviceId,
      },
      createdAt: nowIso,
      retryCount: 0,
    });
  });

  return mutationId;
}

export async function queueOccurrenceStatusOffline(params: {
  userId: string;
  occurrenceId: string;
  action: "cancel" | "restore";
  reason?: string;
}): Promise<string> {
  const db = getUserOfflineDb(params.userId);
  const deviceId = getOrCreateDeviceId();
  const mutationId = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  await db.transaction("rw", [db.occurrences, db.syncQueue], async () => {
    const occ = await db.occurrences.get(params.occurrenceId);
    if (occ) {
      await db.occurrences.put({
        ...occ,
        status: params.action === "cancel" ? "cancelled" : "scheduled",
        cancelReason:
          params.action === "cancel"
            ? params.reason ?? "Cancelled by student"
            : null,
        updatedAt: nowIso,
      });
    }
    await db.syncQueue.put({
      mutationId,
      deviceId,
      type: params.action === "cancel" ? "CANCEL_OCCURRENCE" : "RESTORE_OCCURRENCE",
      payload: {
        occurrenceId: params.occurrenceId,
        reason: params.reason,
      },
      createdAt: nowIso,
      retryCount: 0,
    });
  });

  return mutationId;
}

export async function queueExtraClassOffline(params: {
  userId: string;
  semester: Semester;
  subjectName: string;
  classDate: string;
  startTime: string;
  endTime: string;
  room?: string | null;
  classType: "theory" | "practical";
  color: string;
  confirmHolidayOverride: boolean;
}): Promise<string> {
  const db = getUserOfflineDb(params.userId);
  const deviceId = getOrCreateDeviceId();
  const mutationId = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  const startsAtUtc = localDateTimeToUtc(
    params.classDate,
    params.startTime,
    params.semester.timezone
  ).toISOString();
  const endsAtUtc = localDateTimeToUtc(
    params.classDate,
    params.endTime,
    params.semester.timezone
  ).toISOString();

  const tempOcc: DatedClassOccurrence = {
    id: crypto.randomUUID(),
    userId: params.userId,
    semesterId: params.semester.id,
    subjectId: crypto.randomUUID(),
    subjectNameSnapshot: params.subjectName.trim(),
    timetableVersionId: null,
    weeklySlotId: null,
    classDate: params.classDate,
    startTime: params.startTime,
    endTime: params.endTime,
    startsAtUtc,
    endsAtUtc,
    room: params.room ?? null,
    classType: params.classType,
    color: params.color,
    isExtra: true,
    overridesHoliday: params.confirmHolidayOverride,
    status: "scheduled",
    previousStatus: null,
    cancelReason: null,
    version: 1,
    deletedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await db.transaction("rw", [db.occurrences, db.syncQueue], async () => {
    await db.occurrences.put(tempOcc);
    await db.syncQueue.put({
      mutationId,
      deviceId,
      type: "ADD_EXTRA_CLASS",
      payload: {
        semesterId: params.semester.id,
        subjectName: params.subjectName.trim(),
        classDate: params.classDate,
        startTime: params.startTime,
        endTime: params.endTime,
        room: params.room ?? null,
        classType: params.classType,
        color: params.color,
        confirmHolidayOverride: params.confirmHolidayOverride,
      },
      createdAt: nowIso,
      retryCount: 0,
    });
  });

  return mutationId;
}

export async function runSyncCycle(
  userId: string,
  semesterId?: string
): Promise<{
  ok: boolean;
  conflicts: SyncConflict[];
  snapshot: BootstrapSnapshot | null;
  error?: string;
}> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return {
      ok: false,
      conflicts: await getStoredConflicts(userId),
      snapshot: null,
      error: "Offline",
    };
  }

  const db = getUserOfflineDb(userId);
  const deviceId = getOrCreateDeviceId();
  const pending = await db.syncQueue.orderBy("createdAt").toArray();
  let newConflicts: SyncConflict[] = [];

  if (pending.length > 0) {
    const res = await fetch("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deviceId,
        mutations: pending.map((m) => ({
          mutationId: m.mutationId,
          deviceId: m.deviceId,
          createdAt: m.createdAt,
          type: m.type,
          payload: m.payload,
        })),
      }),
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      for (const m of pending) {
        await db.syncQueue.update(m.mutationId, {
          retryCount: m.retryCount + 1,
          lastError: errBody.error ?? `HTTP ${res.status}`,
        });
      }
      return {
        ok: false,
        conflicts: await getStoredConflicts(userId),
        snapshot: null,
        error: errBody.error ?? "Sync failed",
      };
    }

    const syncResult = await res.json();
    const doneIds = new Set<string>([
      ...(syncResult.appliedIds ?? []),
      ...(syncResult.alreadyProcessedIds ?? []),
      ...((syncResult.conflicts ?? []).map((c: SyncConflict) => c.mutationId) ?? []),
    ]);

    for (const id of doneIds) {
      await db.syncQueue.delete(id);
    }

    if (Array.isArray(syncResult.conflicts) && syncResult.conflicts.length > 0) {
      const existingConflicts = await getStoredConflicts(userId);
      const merged = [
        ...existingConflicts.filter(
          (e) =>
            !syncResult.conflicts.some(
              (n: SyncConflict) => n.occurrenceId === e.occurrenceId
            )
        ),
        ...syncResult.conflicts,
      ];
      await setStoredConflicts(userId, merged);
      newConflicts = merged;
    }

    if (Array.isArray(syncResult.errors) && syncResult.errors.length > 0) {
      for (const errItem of syncResult.errors) {
        const m = await db.syncQueue.get(errItem.mutationId);
        if (m) {
          await db.syncQueue.update(m.mutationId, {
            retryCount: m.retryCount + 1,
            lastError: errItem.message,
          });
        }
      }
    }
  }

  const bootstrapUrl = semesterId
    ? `/api/bootstrap?semesterId=${encodeURIComponent(semesterId)}`
    : "/api/bootstrap";
  const bootRes = await fetch(bootstrapUrl, { cache: "no-store" });
  if (!bootRes.ok) {
    return {
      ok: false,
      conflicts: await getStoredConflicts(userId),
      snapshot: null,
      error: `Failed to refresh server state (HTTP ${bootRes.status})`,
    };
  }

  const snapshot = (await bootRes.json()) as BootstrapSnapshot;
  await hydrateOfflineSnapshot(userId, snapshot);

  return {
    ok: true,
    conflicts: newConflicts.length
      ? newConflicts
      : await getStoredConflicts(userId),
    snapshot,
  };
}
