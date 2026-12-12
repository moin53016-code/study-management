import {
  getOrCreateDeviceId,
  getStoredConflicts,
  getUserOfflineDb,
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

import {
  localDateTimeToUtc,
} from "@/lib/dates/timezone";

import {
  ACCOUNT_HEADER,
  accountHeaders,
  accountMatches,
} from "@/lib/auth/account-binding";

import {
  snapshotBelongsToAccount,
} from "@/lib/auth/snapshot-owner";

import type {
  SyncBatchResult,
} from "@/lib/sync/processor";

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

export const semesterSnapshotKey = (
  semesterId: string
) => `semesterSnapshot:${semesterId}`;

export const TIMETABLE_CACHE_REVISION = "timetableCacheRevision";

export async function hydrateOfflineSnapshot(
  userId: string,
  snapshot: BootstrapSnapshot,
  signal?: AbortSignal,
  expectedTimetableRevision?: string
): Promise<boolean> {
  if (
    !snapshotBelongsToAccount(
      snapshot,
      userId
    )
  ) {
    throw new Error(
      "Snapshot account mismatch."
    );
  }

  const bundle = snapshot.activeSemesterBundle;

  if (
    bundle &&
    (
      !snapshot.semesters.some(
        (s) => s.id === bundle.semester.id
      ) ||
      ![
        bundle.subjects,
        bundle.versions,
        bundle.slots,
        bundle.holidays,
        bundle.occurrences,
        bundle.attendanceRecords,
      ].every((rows) =>
        rows.every(
          (row) =>
            row.semesterId === bundle.semester.id
        )
      )
    )
  ) {
    throw new Error(
      "Snapshot semester mismatch. Retry sync."
    );
  }

  signal?.throwIfAborted();

  const db = getUserOfflineDb(userId);

  return db.transaction(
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
      db.syncQueue,
    ],
    async () => {
      signal?.throwIfAborted();

      if (expectedTimetableRevision !== undefined) {
        const revision = String((await db.meta.get(TIMETABLE_CACHE_REVISION))?.value ?? "");
        if (revision !== expectedTimetableRevision) return false;
      }

      // Preserve optimistic local attendance changes
      // until pending mutations have synchronized.
      if (
        (await db.syncQueue.count()) > 0
      ) {
        return false;
      }

      await db.profiles.clear();

      await db.profiles.put(
        snapshot.profile
      );

      await db.semesters.clear();

      if (snapshot.semesters.length > 0) {
        await db.semesters.bulkPut(
          snapshot.semesters
        );
      }

      // Remove outdated semester readiness markers.
      const validSemesterIds = new Set(
        snapshot.semesters.map((s) => s.id)
      );

      for (
        const entry of await db.meta.toArray()
      ) {
        if (
          entry.key.startsWith(
            "semesterSnapshot:"
          ) &&
          !validSemesterIds.has(
            entry.key.slice(
              "semesterSnapshot:".length
            )
          )
        ) {
          await db.meta.delete(entry.key);
        }
      }

      if (snapshot.activeSemesterBundle) {
        const b =
          snapshot.activeSemesterBundle;

        const semId = b.semester.id;

        // The bundle is read after the semester
        // list on the server. Its copy is newer.
        await db.semesters.put(b.semester);

        await db.subjects
          .where("semesterId")
          .equals(semId)
          .delete();

        await db.timetableVersions
          .where("semesterId")
          .equals(semId)
          .delete();

        await db.weeklySlots
          .where("semesterId")
          .equals(semId)
          .delete();

        await db.holidays
          .where("semesterId")
          .equals(semId)
          .delete();

        await db.occurrences
          .where("semesterId")
          .equals(semId)
          .delete();

        await db.attendanceRecords
          .where("semesterId")
          .equals(semId)
          .delete();

        if (b.subjects.length) {
          await db.subjects.bulkPut(
            b.subjects
          );
        }

        if (b.versions.length) {
          await db.timetableVersions.bulkPut(
            b.versions
          );
        }

        if (b.slots.length) {
          await db.weeklySlots.bulkPut(
            b.slots
          );
        }

        if (b.holidays.length) {
          await db.holidays.bulkPut(
            b.holidays
          );
        }

        if (b.occurrences.length) {
          await db.occurrences.bulkPut(
            b.occurrences
          );
        }

        if (b.attendanceRecords.length) {
          await db.attendanceRecords.bulkPut(
            b.attendanceRecords
          );
        }

        // Distinguish a downloaded empty semester
        // from a semester not downloaded yet.
        await db.meta.put({
          key: semesterSnapshotKey(semId),
          value: new Date().toISOString(),
        });
      }

      await db.meta.put({
        key: "lastSyncedAt",
        value: new Date().toISOString(),
      });

      signal?.throwIfAborted();

      return true;
    }
  );
}

export async function queueAttendanceMarkOffline(
  params: {
    userId: string;
    semesterId: string;
    occurrenceId: string;
    status: AttendanceStatus;
    reason?: string;
    allowArchivedCorrection?: boolean;
  }
): Promise<string> {
  const db = getUserOfflineDb(
    params.userId
  );

  const deviceId = getOrCreateDeviceId();

  const mutationId = crypto.randomUUID();

  const nowIso = new Date().toISOString();

  const existing =
    await db.attendanceRecords
      .where("occurrenceId")
      .equals(params.occurrenceId)
      .first();

  const baseVersion =
    existing?.version ?? 0;

  const updatedRecord: AttendanceRecord =
    existing
      ? {
          ...existing,

          status: params.status,

          markedAt:
            params.status === "unmarked"
              ? null
              : nowIso,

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

          markedAt:
            params.status === "unmarked"
              ? null
              : nowIso,

          version: 0,

          updatedByDeviceId: deviceId,

          createdAt: nowIso,

          updatedAt: nowIso,
        };

  await db.transaction(
    "rw",
    [
      db.attendanceRecords,
      db.syncQueue,
    ],
    async () => {
      await db.attendanceRecords.put(
        updatedRecord
      );

      const mutation: QueuedMutation = {
        mutationId,

        deviceId,

        type: "MARK_ATTENDANCE",

        payload: {
          occurrenceId:
            params.occurrenceId,

          status: params.status,

          baseVersion,

          deviceId,

          reason: params.reason,

          allowArchivedCorrection:
            params.allowArchivedCorrection ??
            false,
        },

        createdAt: nowIso,

        retryCount: 0,
      };

      await db.syncQueue.put(mutation);
    }
  );

  return mutationId;
}

export async function queueBulkAttendanceOffline(
  params: {
    userId: string;
    semesterId: string;
    classDate: string;
    status: "present" | "absent";
    overwriteExisting: boolean;
  }
): Promise<string> {
  const db = getUserOfflineDb(
    params.userId
  );

  const deviceId = getOrCreateDeviceId();

  const mutationId = crypto.randomUUID();

  const now = new Date();

  const nowIso = now.toISOString();

  const dayOccurrences =
    await db.occurrences
      .where("semesterId")
      .equals(params.semesterId)
      .filter(
        (o) =>
          o.classDate === params.classDate &&
          o.status === "scheduled" &&
          !o.deletedAt &&
          new Date(
            o.endsAtUtc
          ).getTime() <= now.getTime()
      )
      .toArray();

  await db.transaction(
    "rw",
    [
      db.attendanceRecords,
      db.syncQueue,
    ],
    async () => {
      for (const occ of dayOccurrences) {
        const existing =
          await db.attendanceRecords
            .where("occurrenceId")
            .equals(occ.id)
            .first();

        const cur =
          existing?.status ?? "unmarked";

        if (
          !params.overwriteExisting &&
          cur !== "unmarked"
        ) {
          continue;
        }

        const rec: AttendanceRecord =
          existing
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

                previousStatusBeforeExclusion:
                  null,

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

          overwriteExisting:
            params.overwriteExisting,

          deviceId,
        },

        createdAt: nowIso,

        retryCount: 0,
      });
    }
  );

  return mutationId;
}

export async function queueOccurrenceStatusOffline(
  params: {
    userId: string;
    occurrenceId: string;
    action: "cancel" | "restore";
    reason?: string;
  }
): Promise<string> {
  const db = getUserOfflineDb(
    params.userId
  );

  const deviceId = getOrCreateDeviceId();

  const mutationId = crypto.randomUUID();

  const nowIso = new Date().toISOString();

  await db.transaction(
    "rw",
    [
      db.occurrences,
      db.syncQueue,
    ],
    async () => {
      const occ = await db.occurrences.get(
        params.occurrenceId
      );

      if (occ) {
        await db.occurrences.put({
          ...occ,

          status:
            params.action === "cancel"
              ? "cancelled"
              : "scheduled",

          cancelReason:
            params.action === "cancel"
              ? params.reason ??
                "Cancelled by student"
              : null,

          updatedAt: nowIso,
        });
      }

      await db.syncQueue.put({
        mutationId,

        deviceId,

        type:
          params.action === "cancel"
            ? "CANCEL_OCCURRENCE"
            : "RESTORE_OCCURRENCE",

        payload: {
          occurrenceId:
            params.occurrenceId,

          reason: params.reason,
        },

        createdAt: nowIso,

        retryCount: 0,
      });
    }
  );

  return mutationId;
}

export async function queueExtraClassOffline(
  params: {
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
  }
): Promise<string> {
  const db = getUserOfflineDb(
    params.userId
  );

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
    id: mutationId,

    userId: params.userId,

    semesterId: params.semester.id,

    subjectId: crypto.randomUUID(),

    subjectNameSnapshot:
      params.subjectName.trim(),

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

    overridesHoliday:
      params.confirmHolidayOverride,

    status: "scheduled",

    previousStatus: null,

    cancelReason: null,

    version: 1,

    deletedAt: null,

    createdAt: nowIso,

    updatedAt: nowIso,
  };

  await db.transaction(
    "rw",
    [
      db.occurrences,
      db.syncQueue,
    ],
    async () => {
      await db.occurrences.put(tempOcc);

      await db.syncQueue.put({
        mutationId,

        deviceId,

        type: "ADD_EXTRA_CLASS",

        payload: {
          semesterId: params.semester.id,

          subjectName:
            params.subjectName.trim(),

          classDate: params.classDate,

          startTime: params.startTime,

          endTime: params.endTime,

          room: params.room ?? null,

          classType: params.classType,

          color: params.color,

          confirmHolidayOverride:
            params.confirmHolidayOverride,
        },

        createdAt: nowIso,

        retryCount: 0,
      });
    }
  );

  return mutationId;
}

async function runSyncCycleInternal(
  userId: string,
  semesterId?: string,
  signal?: AbortSignal
): Promise<{
  ok: boolean;
  conflicts: SyncConflict[];
  snapshot: BootstrapSnapshot | null;
  error?: string;
  status?: number;
}> {
  const fail = async (
    error: string,
    status?: number
  ) => ({
    ok: false,

    conflicts:
      await getStoredConflicts(userId),

    snapshot: null,

    error,

    status,
  });

  if (
    typeof navigator !== "undefined" &&
    navigator.onLine === false
  ) {
    return fail("Offline");
  }

  signal?.throwIfAborted();

  const db = getUserOfflineDb(userId);

  const deviceId = getOrCreateDeviceId();

  const pending = await db.syncQueue
    .orderBy("createdAt")
    .limit(100)
    .toArray();

  // The server derives the authenticated owner
  // from its verified session.
  // The account header prevents stale requests
  // from another account being accepted.
  if (pending.length) {
    // Attach recovery evidence for legacy extra-class IDs; never guess a regular class.
    const outgoing = await Promise.all(pending.map(async m=>{
      const payload = {...m.payload};
      if(typeof payload.occurrenceId==="string"){
        const occ=await db.occurrences.get(payload.occurrenceId);
        if(occ?.isExtra && occ.userId===userId) payload.extraRecovery={semesterId:occ.semesterId,subjectName:occ.subjectNameSnapshot,classDate:occ.classDate,startTime:occ.startTime,endTime:occ.endTime,classType:occ.classType,room:occ.room};
      }
      return {...m,payload};
    }));
    const response = await fetch(
      "/api/sync",
      {
        method: "POST",

        credentials: "same-origin",

        cache: "no-store",

        signal,

        headers: accountHeaders(
          userId,
          {
            "Content-Type":
              "application/json",
          }
        ),

        body: JSON.stringify({
          deviceId,

          mutations: outgoing.map(
            (m) => ({
              mutationId: m.mutationId,

              deviceId: m.deviceId,

              createdAt: m.createdAt,

              type: m.type,

              payload: m.payload,
            })
          ),
        }),
      }
    );

    if (!response.ok) {
      return fail(
        `Sync was not accepted (HTTP ${response.status}). Your changes are kept.`,
        response.status
      );
    }

    if (
      !accountMatches(
        response.headers.get(
          ACCOUNT_HEADER
        ),
        userId
      )
    ) {
      return fail(
        "Sync response account mismatch. Changes kept.",
        409
      );
    }

    const result =
      (await response.json()) as SyncBatchResult;

    signal?.throwIfAborted();

    if (
      !Array.isArray(result.appliedIds) ||
      !Array.isArray(
        result.alreadyProcessedIds
      ) ||
      !Array.isArray(result.conflicts) ||
      !Array.isArray(result.errors)
    ) {
      return fail(
        "Invalid sync response. Changes kept."
      );
    }

    const submitted = new Set(
      pending.map(
        (m) => m.mutationId
      )
    );

    const failedIds = new Set(
      result.errors.map(
        (m) => m.mutationId
      )
    );

    const acknowledged = [
      ...result.appliedIds,

      ...result.alreadyProcessedIds,

      ...result.conflicts.map(
        (c) => c.mutationId
      ),
    ];

    if (
      [
        ...acknowledged,
        ...failedIds,
      ].some(
        (id) => !submitted.has(id)
      )
    ) {
      return fail(
        "Unexpected sync acknowledgment. Changes kept."
      );
    }

    const done = new Set(
      acknowledged.filter(
        (id) => !failedIds.has(id)
      )
    );

    // Conflicts and acknowledged mutations
    // are persisted atomically.
    // Failed and unacknowledged mutations
    // remain in the queue.
    await db.transaction(
      "rw",
      [
        db.syncQueue,
        db.meta,
      ],
      async () => {
        signal?.throwIfAborted();

        const existing =
          await db.meta.get(
            "conflicts"
          );

        const old = Array.isArray(
          existing?.value
        )
          ? existing.value as SyncConflict[]
          : [];

        const received =
          result.conflicts.filter(
            (c) => done.has(
              c.mutationId
            )
          );

        if (received.length) {
          await db.meta.put({
            key: "conflicts",

            value: [
              ...old.filter(
                (c) =>
                  !received.some(
                    (n) =>
                      n.occurrenceId ===
                      c.occurrenceId
                  )
              ),

              ...received,
            ],
          });
        }

        for (const id of done) {
          await db.syncQueue.delete(id);
        }

        for (const err of result.errors) {
          const item =
            await db.syncQueue.get(
              err.mutationId
            );

          if (item) {
            await db.syncQueue.update(
              item.mutationId,
              {
                retryCount:
                  item.retryCount + 1,

                lastError: err.message,
              }
            );
          }
        }
      }
    );

    // Do not overwrite optimistic local edits
    // with a server snapshot while mutations
    // remain pending.
    if (
      (await db.syncQueue.count()) > 0
    ) {
      return fail(
        result.errors.length ? `Some changes remain pending: ${result.errors[0].message}. Your local edits are kept.` : "More local changes are queued; sync will continue."
      );
    }
  }

  signal?.throwIfAborted();

  const timetableRevision = String((await db.meta.get(TIMETABLE_CACHE_REVISION))?.value ?? "");
  const url = semesterId
    ? `/api/bootstrap?semesterId=${encodeURIComponent(
        semesterId
      )}`
    : "/api/bootstrap";

  const response = await fetch(
    url,
    {
      credentials: "same-origin",

      cache: "no-store",

      signal,

      headers: accountHeaders(userId),
    }
  );

  if (!response.ok) {
    return fail(
      `Unable to refresh state (HTTP ${response.status}).`,
      response.status
    );
  }

  if (
    !accountMatches(
      response.headers.get(
        ACCOUNT_HEADER
      ),
      userId
    )
  ) {
    return fail(
      "Snapshot account mismatch.",
      409
    );
  }

  const snapshot =
    (await response.json()) as BootstrapSnapshot;

  signal?.throwIfAborted();

  if (
    !snapshotBelongsToAccount(
      snapshot,
      userId
    )
  ) {
    return fail(
      "Snapshot contains an unexpected account.",
      409
    );
  }

  const hydrated =
    await hydrateOfflineSnapshot(
      userId,
      snapshot,
      signal,
      timetableRevision
    );

  if (!hydrated) {
    return fail(
      "New local changes are pending; snapshot refresh postponed."
    );
  }

  return {
    ok: true,

    conflicts:
      await getStoredConflicts(userId),

    snapshot,
  };
}

/**
 * Serialize synchronization cycles for one
 * account across browser tabs when the
 * Web Locks API is available.
 */
export async function runSyncCycle(
  userId: string,
  semesterId?: string,
  signal?: AbortSignal
): ReturnType<typeof runSyncCycleInternal> {
  if (
    typeof navigator !== "undefined" &&
    navigator.locks
  ) {
    return navigator.locks.request(
      `study-management-neon-sync:${encodeURIComponent(
        userId
      )}`,

      {
        signal,
      },

      () =>
        runSyncCycleInternal(
          userId,
          semesterId,
          signal
        )
    );
  }

  return runSyncCycleInternal(
    userId,
    semesterId,
    signal
  );
}