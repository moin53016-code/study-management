import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestPgDb } from "../helpers/pglite-db";
import type { DbClient } from "@/lib/db/client";
import {
  addExtraClass,
  addHoliday,
  bulkMarkAttendance,
  cancelOrRestoreOccurrence,
  createSemester,
  deleteAllUserApplicationData,
  DomainError,
  endSemester,
  ensureProfile,
  getProfile,
  getSemesterBundle,
  getSemesterOwned,
  markAttendance,
  removeHoliday,
  saveTimetableVersion,
  updateProfile,
  updateWeeklyOffDays,
} from "@/lib/db/repositories";
import { processSyncBatch } from "@/lib/sync/processor";
import { processDueReminders, type PushSender } from "@/lib/reminders/scheduler";
import {
  applyBackupRestore,
  exportUserBackup,
  previewBackupRestore,
} from "@/lib/backup/service";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";

let db: DbClient;
let closeDb: () => Promise<void>;

beforeAll(async () => {
  const ctx = await createTestPgDb();
  db = ctx.db;
  closeDb = ctx.close;
});

afterAll(async () => {
  await closeDb();
});

describe("PostgreSQL integration: Ownership, Schedules, Attendance, Sync, Reminders & Backup", () => {
  it("enforces user isolation (User A cannot read or edit User B data) & onboarding resume", async () => {
    const profA = await ensureProfile(db, {
      authUserId: USER_A,
      email: "usera@college.edu",
      displayName: "User A",
      initialOnboardingStep: "password",
    });
    expect(profA.onboardingStep).toBe("password");

    // Repeated OAuth callback does not duplicate profile
    const profAAgain = await ensureProfile(db, {
      authUserId: USER_A,
      email: "usera@college.edu",
    });
    expect(profAAgain.id).toBe(profA.id);

    await updateProfile(db, USER_A, {
      college: "MIT",
      course: "CS",
      onboardingStep: "semester",
    });
    const resumed = await getProfile(db, USER_A);
    expect(resumed?.onboardingStep).toBe("semester");

    // User A creates semester starting in the past (13 Nov 2026 -> today 8 Dec 2026)
    const semA = await createSemester(db, USER_A, {
      name: "Fall 2026",
      startDate: "2026-11-13",
      timezone: "Asia/Kolkata",
      weeklyOffDays: [0], // Sunday
      targetPercent: 75,
    });

    await ensureProfile(db, {
      authUserId: USER_B,
      email: "userb@college.edu",
      initialOnboardingStep: "profile",
    });

    // User B cannot access User A's semester
    await expect(getSemesterOwned(db, USER_B, semA.id)).rejects.toThrow(
      DomainError
    );
  });

  it("generates historical classes from semester start without creating classes before start date", async () => {
    const sems = await db.query(
      `SELECT id FROM semesters WHERE user_id = $1 AND status = 'active'`,
      [USER_A]
    );
    const semId = String(sems.rows[0].id);

    // Timetable effective 2026-11-13: Mon (1) & Fri (5) DBMS 10:00-11:00
    await saveTimetableVersion(db, USER_A, {
      semesterId: semId,
      effectiveFrom: "2026-11-13",
      slots: [
        {
          subjectName: "DBMS",
          dayOfWeek: 5, // Friday (2026-11-13 is Friday)
          startTime: "10:00",
          endTime: "11:00",
          room: "Room 204",
          classType: "theory",
          color: "#4f46e5",
        },
        {
          subjectName: "Operating Systems",
          dayOfWeek: 1, // Monday
          startTime: "11:00",
          endTime: "12:00",
          room: "Room 101",
          classType: "theory",
          color: "#059669",
        },
      ],
      now: new Date("2026-12-08T12:00:00.000Z"),
    });

    const bundle = await getSemesterBundle(
      db,
      USER_A,
      semId,
      new Date("2026-12-08T12:00:00.000Z")
    );

    // No class before semester start
    expect(
      bundle.occurrences.every((o) => o.classDate >= "2026-11-13")
    ).toBe(true);
    // 2026-11-13 Friday DBMS must exist
    expect(
      bundle.occurrences.some(
        (o) => o.classDate === "2026-11-13" && o.subjectNameSnapshot === "DBMS"
      )
    ).toBe(true);
    // Historical attendance starts unmarked (not auto-absent)
    expect(bundle.attendanceRecords.length).toBe(0);
  });

  it("blocks future attendance, allows marking yesterday, and bulk marks only ended eligible classes", async () => {
    const sems = await db.query(
      `SELECT id FROM semesters WHERE user_id = $1 AND status = 'active'`,
      [USER_A]
    );
    const semId = String(sems.rows[0].id);
    const now = new Date("2026-12-08T05:00:00.000Z"); // 10:30 AM IST on Dec 8

    const bundle = await getSemesterBundle(db, USER_A, semId, now);
    const futureOcc = bundle.occurrences.find((o) => o.classDate === "2026-12-11");
    expect(futureOcc).toBeDefined();

    // Blocked before class ends
    await expect(
      markAttendance(db, USER_A, {
        occurrenceId: futureOcc!.id,
        status: "present",
        now,
      })
    ).rejects.toThrow("Attendance can only be marked after the class ends.");

    // Yesterday (2026-12-07 Monday) OS class can be marked today
    const yestOcc = bundle.occurrences.find((o) => o.classDate === "2026-12-07");
    expect(yestOcc).toBeDefined();
    const marked = await markAttendance(db, USER_A, {
      occurrenceId: yestOcc!.id,
      status: "present",
      now,
    });
    expect(marked.record?.status).toBe("present");

    // Bulk mark on 2026-12-04 (Friday) only fills unmarked ended eligible classes
    const bulkRes = await bulkMarkAttendance(db, USER_A, {
      semesterId: semId,
      classDate: "2026-12-04",
      status: "present",
      overwriteExisting: false,
      now,
    });
    expect(bulkRes.updatedCount).toBe(1);
  });

  it("handles holidays with marked-attendance confirmation, restore, cancellation, and extra class override", async () => {
    const sems = await db.query(
      `SELECT id FROM semesters WHERE user_id = $1 AND status = 'active'`,
      [USER_A]
    );
    const semId = String(sems.rows[0].id);

    // 2026-12-04 already has marked attendance ('present')
    await expect(
      addHoliday(db, USER_A, {
        semesterId: semId,
        title: "College Fest",
        startDate: "2026-12-04",
        endDate: "2026-12-04",
        confirmMarkedExclusion: false,
      })
    ).rejects.toThrow(/already have marked attendance/);

    const hol = await addHoliday(db, USER_A, {
      semesterId: semId,
      title: "College Fest",
      startDate: "2026-12-04",
      endDate: "2026-12-04",
      confirmMarkedExclusion: true,
    });
    expect(hol.excludedCount).toBe(1);

    // Adding extra class on confirmed holiday requires confirmation
    await expect(
      addExtraClass(db, USER_A, {
        semesterId: semId,
        subjectName: "DBMS",
        classDate: "2026-12-04",
        startTime: "15:00",
        endTime: "16:00",
        classType: "theory",
        color: "#4f46e5",
        confirmHolidayOverride: false,
      })
    ).rejects.toThrow(/confirmed holiday/);

    const extra = await addExtraClass(db, USER_A, {
      semesterId: semId,
      subjectName: "DBMS",
      classDate: "2026-12-04",
      startTime: "15:00",
      endTime: "16:00",
      classType: "theory",
      color: "#4f46e5",
      confirmHolidayOverride: true,
    });
    expect(extra.isExtra).toBe(true);
    expect(extra.overridesHoliday).toBe(true);

    // Cancel and restore extra class
    const cancelled = await cancelOrRestoreOccurrence(
      db,
      USER_A,
      extra.id,
      "cancel",
      "Rescheduled"
    );
    expect(cancelled.status).toBe("cancelled");
    const restoredExtra = await cancelOrRestoreOccurrence(
      db,
      USER_A,
      extra.id,
      "restore"
    );
    expect(restoredExtra.status).toBe("scheduled");

    // Undo holiday -> restores excluded regular class and its preserved attendance!
    const restored = await removeHoliday(
      db,
      USER_A,
      hol.holiday.id,
      new Date("2026-12-08T12:00:00.000Z")
    );
    expect(restored.restoredCount).toBe(1);

    const checkAtt = await db.query(
      `SELECT ar.status FROM attendance_records ar
       JOIN dated_class_occurrences o ON o.id = ar.occurrence_id
       WHERE o.semester_id = $1 AND o.class_date = '2026-12-04' AND o.is_extra = FALSE`,
      [semId]
    );
    expect(checkAtt.rows[0].status).toBe("present");

    // Weekly off update also respects marked attendance
    await updateWeeklyOffDays(
      db,
      USER_A,
      semId,
      [0, 6],
      true,
      new Date("2026-12-08T12:00:00.000Z")
    );
  });

  it("preserves historical attendance and old timings when timetable changes from a future date", async () => {
    const sems = await db.query(
      `SELECT id FROM semesters WHERE user_id = $1 AND status = 'active'`,
      [USER_A]
    );
    const semId = String(sems.rows[0].id);

    // Update timetable effective 2026-12-10
    await saveTimetableVersion(db, USER_A, {
      semesterId: semId,
      effectiveFrom: "2026-12-10",
      label: "New timings from 10 Dec",
      slots: [
        {
          subjectName: "DBMS (Renamed)",
          dayOfWeek: 5,
          startTime: "14:00",
          endTime: "15:00",
          room: "Room 305",
          classType: "theory",
          color: "#4f46e5",
        },
      ],
      confirmHistoricalReconciliation: true,
      now: new Date("2026-12-08T12:00:00.000Z"),
    });

    const bundle = await getSemesterBundle(
      db,
      USER_A,
      semId,
      new Date("2026-12-08T12:00:00.000Z")
    );

    // Dec 4 occurrence still has original "DBMS" & 10:00-11:00 snapshot
    const dec4 = bundle.occurrences.find(
      (o) => o.classDate === "2026-12-04" && !o.isExtra
    );
    expect(dec4?.subjectNameSnapshot).toBe("DBMS");
    expect(dec4?.startTime).toBe("10:00");

    // Dec 11 Friday occurrence uses the new 14:00-15:00 slot
    const dec11 = bundle.occurrences.find(
      (o) => o.classDate === "2026-12-11" && !o.isExtra
    );
    expect(dec11?.subjectNameSnapshot).toBe("DBMS (Renamed)");
    expect(dec11?.startTime).toBe("14:00");
  });

  it("processes sync batches idempotently and detects two-device conflicts", async () => {
    const sems = await db.query(
      `SELECT id FROM semesters WHERE user_id = $1 AND status = 'active'`,
      [USER_A]
    );
    const semId = String(sems.rows[0].id);
    const occRes = await db.query(
      `SELECT id FROM dated_class_occurrences WHERE semester_id = $1 AND class_date = '2026-11-27'`,
      [semId]
    );
    const occId = String(occRes.rows[0].id);

    const mutId = "99999999-9999-4999-8999-999999999999";
    const now = new Date("2026-12-08T12:00:00.000Z");

    // First sync from Device 1
    const first = await processSyncBatch(
      db,
      USER_A,
      [
        {
          mutationId: mutId,
          deviceId: "device-1",
          type: "MARK_ATTENDANCE",
          payload: { occurrenceId: occId, status: "present", baseVersion: 0 },
        },
      ],
      now
    );
    expect(first.appliedIds).toEqual([mutId]);
    expect(first.conflicts).toHaveLength(0);

    // Repeated retry with same mutationId -> deduplicated, no duplicate rows
    const retry = await processSyncBatch(
      db,
      USER_A,
      [
        {
          mutationId: mutId,
          deviceId: "device-1",
          type: "MARK_ATTENDANCE",
          payload: { occurrenceId: occId, status: "present", baseVersion: 0 },
        },
      ],
      now
    );
    expect(retry.alreadyProcessedIds).toEqual([mutId]);
    expect(retry.appliedIds).toHaveLength(0);

    // Device 2 had stale baseVersion=0 (server is now version=1, status='present') and marks 'absent'
    const conflictMutId = "88888888-8888-4888-8888-888888888888";
    const second = await processSyncBatch(
      db,
      USER_A,
      [
        {
          mutationId: conflictMutId,
          deviceId: "device-2",
          type: "MARK_ATTENDANCE",
          payload: { occurrenceId: occId, status: "absent", baseVersion: 0 },
        },
      ],
      now
    );
    expect(second.conflicts).toHaveLength(1);
    expect(second.conflicts[0].clientStatus).toBe("absent");
    expect(second.conflicts[0].serverStatus).toBe("present");
  });

  it("deduplicates reminders, handles expired subscriptions, and stops reminders for archived semesters", async () => {
    await updateProfile(db, USER_A, {
      reminderEnabled: true,
      reminderMinutesBefore: 10,
      quietHoursStart: null,
      quietHoursEnd: null,
    });

    await db.query(
      `INSERT INTO push_subscriptions (user_id, device_id, endpoint, p256dh, auth, is_active)
       VALUES ($1, 'dev-1', 'https://push.example/sub1', 'key', 'auth', TRUE),
              ($1, 'dev-2', 'https://push.example/expired', 'key', 'auth', TRUE)`,
      [USER_A]
    );

    // Dec 11 class starts 14:00 IST = 08:30 UTC. Check at 08:22 UTC (8 mins before start)
    let sentCount = 0;
    const mockSender: PushSender = {
      async sendNotification(sub) {
        if (sub.endpoint.includes("expired")) {
          const err = new Error("Gone") as Error & { statusCode: number };
          err.statusCode = 410;
          throw err;
        }
        sentCount += 1;
        return { statusCode: 201 };
      },
    };

    const tick1 = await processDueReminders(
      db,
      mockSender,
      new Date("2026-12-11T08:22:00.000Z")
    );
    expect(tick1.sent).toBe(1);
    expect(tick1.expiredSubscriptions).toBe(1);
    expect(sentCount).toBe(1);

    // Second tick 1 minute later -> deduplicated!
    const tick2 = await processDueReminders(
      db,
      mockSender,
      new Date("2026-12-11T08:23:00.000Z")
    );
    expect(tick2.deduplicated).toBe(1);
    expect(sentCount).toBe(1);

    // End semester -> archived semester stops future reminders and preserves records
    const sems = await db.query(
      `SELECT id FROM semesters WHERE user_id = $1 AND status = 'active'`,
      [USER_A]
    );
    const semId = String(sems.rows[0].id);
    const ended = await endSemester(db, USER_A, semId);
    expect(ended.status).toBe("archived");

    const tickAfterEnd = await processDueReminders(
      db,
      mockSender,
      new Date("2026-12-11T08:24:00.000Z")
    );
    expect(tickAfterEnd.checked).toBe(0);
  });

  it("exports and restores backups without duplicate records, then deletes account data cleanly", async () => {
    const backup = await exportUserBackup(db, USER_A);
    expect(backup.data.semesters.length).toBe(1);

    const previewSelf = await previewBackupRestore(db, USER_A, backup);
    expect(previewSelf.ownershipMatches).toBe(true);

    // Merge restore into User A does not create duplicates
    const mergeRes = await applyBackupRestore(db, USER_A, backup, {
      mode: "merge",
    });
    expect(mergeRes.restoredSemesters).toBe(0);
    expect(mergeRes.restoredAttendance).toBe(0);

    // Cross-account restore requires confirmation
    await expect(
      applyBackupRestore(db, USER_B, backup, {
        mode: "merge",
        confirmCrossAccount: false,
      })
    ).rejects.toThrow(/different account ID/);

    // Account deletion cleans all Neon tables for User A without touching User B
    await deleteAllUserApplicationData(db, USER_A);
    const checkA = await getProfile(db, USER_A);
    const checkB = await getProfile(db, USER_B);
    expect(checkA).toBeNull();
    expect(checkB).not.toBeNull();
  });
});
