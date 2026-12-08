import { describe, expect, it } from "vitest";
import {
  calculateTargetProjection,
  canMarkAttendance,
  computeAttendanceSummary,
  getOccurrenceLifecycle,
} from "@/features/attendance/calculations";
import { analyzeTimetableSlots } from "@/features/timetable/validation";
import {
  isWithinQuietHours,
  localDateTimeToUtc,
} from "@/lib/dates/timezone";
import {
  decryptBackupEnvelope,
  encryptBackupJson,
} from "@/features/reports/crypto-backup";
import { generateAttendanceCsv } from "@/features/reports/export";
import type {
  DatedClassOccurrence,
  Profile,
  Semester,
} from "@/lib/types/domain";

function makeOcc(overrides: Partial<DatedClassOccurrence> = {}): DatedClassOccurrence {
  return {
    id: crypto.randomUUID(),
    userId: "user-a",
    semesterId: "sem-1",
    subjectId: "sub-1",
    subjectNameSnapshot: "DBMS",
    timetableVersionId: "ver-1",
    weeklySlotId: "slot-1",
    classDate: "2026-12-08",
    startTime: "10:00",
    endTime: "11:00",
    startsAtUtc: "2026-12-08T04:30:00.000Z",
    endsAtUtc: "2026-12-08T05:30:00.000Z",
    room: "204",
    classType: "theory",
    color: "#4f46e5",
    isExtra: false,
    overridesHoliday: false,
    status: "scheduled",
    previousStatus: null,
    cancelReason: null,
    version: 1,
    deletedAt: null,
    createdAt: "2026-12-08T00:00:00.000Z",
    updatedAt: "2026-12-08T00:00:00.000Z",
    ...overrides,
  };
}

describe("Attendance marking rules & calculations", () => {
  it("blocks attendance before class ends and allows after class ends", () => {
    const occ = makeOcc({
      startsAtUtc: "2026-12-08T10:00:00.000Z",
      endsAtUtc: "2026-12-08T11:00:00.000Z",
    });

    const before = canMarkAttendance(occ, new Date("2026-12-08T10:30:00.000Z"));
    expect(before.allowed).toBe(false);

    const atEnd = canMarkAttendance(occ, new Date("2026-12-08T11:00:00.000Z"));
    expect(atEnd.allowed).toBe(true);

    expect(
      getOccurrenceLifecycle(occ, "unmarked", new Date("2026-12-08T09:00:00.000Z"))
    ).toBe("upcoming");
    expect(
      getOccurrenceLifecycle(occ, "unmarked", new Date("2026-12-08T10:15:00.000Z"))
    ).toBe("in_progress");
    expect(
      getOccurrenceLifecycle(occ, "unmarked", new Date("2026-12-08T11:05:00.000Z"))
    ).toBe("ended_unmarked");
  });

  it("returns 'No attendance recorded' without red 0% warning when no classes are marked", () => {
    const res = calculateTargetProjection(0, 0, 75, 2);
    expect(res.hasRecords).toBe(false);
    expect(res.percentage).toBeNull();
    expect(res.status).toBe("no_records");
    expect(res.message).toContain("No attendance recorded");
    expect(res.hasIncompleteUnmarked).toBe(true);
  });

  it("computes required future classes and safe margin accurately with integer rounding", () => {
    // 6 present, 4 absent => 60% < 75%. Need (6+x)/(10+x) >= 0.75 => 6+x >= 7.5 + 0.75x => 0.25x >= 1.5 => x=6
    const below = calculateTargetProjection(6, 4, 75, 0);
    expect(below.percentage).toBe(60);
    expect(below.status).toBe("below");
    expect(below.requiredFutureClasses).toBe(6);

    // 9 present, 1 absent => 90% >= 75%. Margin: 9 / (10+y) >= 0.75 => 10+y <= 12 => y=2
    const met = calculateTargetProjection(9, 1, 75, 0);
    expect(met.percentage).toBe(90);
    expect(met.status).toBe("met");
    expect(met.allowedMissedClasses).toBe(2);
  });

  it("explains 100% target cannot be recovered when an absence exists", () => {
    const res = calculateTargetProjection(9, 1, 100, 0);
    expect(res.status).toBe("unrecoverable_100");
    expect(res.requiredFutureClasses).toBeNull();
    expect(res.message).toContain("100% cannot be recovered");
  });

  it("computes overall percentage from total Present/Absent rather than averaging subject percentages", () => {
    // Subject A: 9/10 (90%), Subject B: 1/2 (50%) -> average of % would be 70%,
    // true overall is 10/12 = 83%
    const now = new Date("2026-12-08T18:00:00.000Z");
    const occs: DatedClassOccurrence[] = [];
    const records: { occurrenceId: string; status: "present" | "absent" | "unmarked" }[] = [];

    for (let i = 0; i < 10; i++) {
      const occ = makeOcc({ subjectId: "sub-a", subjectNameSnapshot: "A" });
      occs.push(occ);
      records.push({ occurrenceId: occ.id, status: i < 9 ? "present" : "absent" });
    }
    for (let i = 0; i < 2; i++) {
      const occ = makeOcc({ subjectId: "sub-b", subjectNameSnapshot: "B" });
      occs.push(occ);
      records.push({ occurrenceId: occ.id, status: i === 0 ? "present" : "absent" });
    }
    // Add cancelled, holiday, and unmarked ended classes -> must be excluded from %
    occs.push(makeOcc({ subjectId: "sub-b", subjectNameSnapshot: "B", status: "cancelled" }));
    occs.push(makeOcc({ subjectId: "sub-b", subjectNameSnapshot: "B", status: "holiday_excluded" }));
    occs.push(makeOcc({ subjectId: "sub-b", subjectNameSnapshot: "B", status: "scheduled" }));

    const summary = computeAttendanceSummary(occs, records, 75, now);
    expect(summary.present).toBe(10);
    expect(summary.absent).toBe(2);
    expect(summary.cancelled).toBe(1);
    expect(summary.holidayExcluded).toBe(1);
    expect(summary.unmarkedEnded).toBe(1);
    expect(summary.projection.percentage).toBe(83);
  });
});

describe("Timetable validation, timezones, and encrypted backup", () => {
  it("detects duplicates and overlaps while respecting distinct batches", () => {
    const warnings = analyzeTimetableSlots([
      {
        subjectName: "DBMS",
        dayOfWeek: 1,
        startTime: "09:00",
        endTime: "10:00",
        classType: "theory",
        color: "#4f46e5",
      },
      {
        subjectName: "DBMS",
        dayOfWeek: 1,
        startTime: "09:00",
        endTime: "10:00",
        classType: "theory",
        color: "#4f46e5",
      },
      {
        subjectName: "OS Lab",
        dayOfWeek: 1,
        startTime: "09:30",
        endTime: "11:00",
        classType: "practical",
        batchSection: "Batch A",
        color: "#059669",
      },
      {
        subjectName: "CN Lab",
        dayOfWeek: 1,
        startTime: "09:30",
        endTime: "11:00",
        classType: "practical",
        batchSection: "Batch B",
        color: "#0284c7",
      },
    ]);

    expect(warnings.some((w) => w.kind === "duplicate")).toBe(true);
    expect(warnings.some((w) => w.kind === "overlap")).toBe(true);
    // Batch A vs Batch B should NOT trigger an overlap between indices 2 and 3
    expect(warnings.some((w) => w.indexA === 2 && w.indexB === 3)).toBe(false);
  });

  it("handles timezone conversion and overnight quiet hours accurately", () => {
    const utc = localDateTimeToUtc("2026-12-08", "10:00", "Asia/Kolkata");
    expect(utc.toISOString()).toBe("2026-12-08T04:30:00.000Z");

    // 23:00 IST = 17:30 UTC
    expect(
      isWithinQuietHours(
        new Date("2026-12-08T17:30:00.000Z"),
        "Asia/Kolkata",
        "22:00",
        "07:00"
      )
    ).toBe(true);

    // 10:00 IST = 04:30 UTC
    expect(
      isWithinQuietHours(
        new Date("2026-12-08T04:30:00.000Z"),
        "Asia/Kolkata",
        "22:00",
        "07:00"
      )
    ).toBe(false);
  });

  it("encrypts and decrypts backup payloads with AES-256-GCM", async () => {
    const original = { hello: "world", count: 42 };
    const envelope = await encryptBackupJson(original, "strong-pass-123");
    expect(envelope.encrypted).toBe(true);
    expect(envelope.algorithm).toBe("AES-256-GCM");

    const decrypted = await decryptBackupEnvelope(envelope, "strong-pass-123");
    expect(decrypted).toEqual(original);

    await expect(
      decryptBackupEnvelope(envelope, "wrong-password")
    ).rejects.toThrow();
  });

  it("generates CSV export separating eligible totals from cancelled/holiday counts", () => {
    const profile: Profile = {
      id: "p1",
      authUserId: "u1",
      email: "student@college.edu",
      displayName: "Riya Verma",
      college: "NIT",
      course: "CSE",
      batchSection: null,
      defaultTargetPercent: 75,
      timezone: "Asia/Kolkata",
      timeFormat: "12h",
      theme: "system",
      reminderEnabled: false,
      reminderMinutesBefore: 10,
      quietHoursStart: null,
      quietHoursEnd: null,
      onboardingStep: "completed",
      createdAt: "2026-11-13T00:00:00Z",
      updatedAt: "2026-11-13T00:00:00Z",
    };
    const semester: Semester = {
      id: "s1",
      userId: "u1",
      name: "Sem 5",
      startDate: "2026-11-13",
      timezone: "Asia/Kolkata",
      weeklyOffDays: [0],
      targetPercent: 75,
      status: "active",
      endedAt: null,
      createdAt: "2026-11-13T00:00:00Z",
      updatedAt: "2026-11-13T00:00:00Z",
    };
    const occ1 = makeOcc({ id: "o1", subjectNameSnapshot: "DBMS" });
    const occ2 = makeOcc({
      id: "o2",
      subjectNameSnapshot: "DBMS",
      status: "cancelled",
    });
    const csv = generateAttendanceCsv({
      profile,
      semester,
      occurrences: [occ1, occ2],
      attendanceRecords: [
        {
          id: "a1",
          userId: "u1",
          semesterId: "s1",
          occurrenceId: "o1",
          status: "present",
          previousStatusBeforeExclusion: null,
          markedAt: "2026-12-08T06:00:00Z",
          version: 1,
          updatedByDeviceId: "d1",
          createdAt: "2026-12-08T06:00:00Z",
          updatedAt: "2026-12-08T06:00:00Z",
        },
      ],
      now: new Date("2026-12-08T12:00:00Z"),
    });

    expect(csv).toContain("Riya Verma");
    expect(csv).toContain("Overall Attendance,100%");
    expect(csv).toContain("Cancelled: 1");
    expect(csv).toContain("DBMS");
  });
});
