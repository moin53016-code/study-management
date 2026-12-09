import { describe, expect, it } from "vitest";

import {
  buildFutureLectures,
  estimateRecovery,
  getWeeklyAttendance,
  getRecoveryMilestones,
  projectedAttendance,
} from "@/features/attendance/analytics";

import {
  calculateTargetProjection,
} from "@/features/attendance/calculations";

import type {
  DatedClassOccurrence,
  Holiday,
  Semester,
  TimetableVersion,
  WeeklyClassSlot,
} from "@/lib/types/domain";

const stamp = "2026-12-01T00:00:00Z";

const semester: Semester = {
  id: "sem",
  userId: "u",
  name: "SEM-4",
  startDate: "2026-12-01",
  timezone: "UTC",
  weeklyOffDays: [0],
  targetPercent: 80,
  status: "active",
  endedAt: null,
  createdAt: stamp,
  updatedAt: stamp,
};

const version: TimetableVersion = {
  id: "v1",
  userId: "u",
  semesterId: "sem",
  versionNumber: 1,
  effectiveFrom: "2026-12-01",
  label: "V1",
  createdAt: stamp,
};

function slot(
  id: string,
  dayOfWeek: number,
  startTime = "09:00",
  endTime = "10:00",
  overrides: Partial<WeeklyClassSlot> = {}
): WeeklyClassSlot {
  return {
    id,
    userId: "u",
    semesterId: "sem",
    timetableVersionId: "v1",
    subjectId: "s",
    subjectNameSnapshot: "DBMS",
    dayOfWeek,
    startTime,
    endTime,
    room: null,
    classType: "theory",
    batchSection: null,
    color: "#4f46e5",
    createdAt: stamp,
    ...overrides,
  };
}

function occ(
  id: string,
  date: string,
  overrides: Partial<DatedClassOccurrence> = {}
): DatedClassOccurrence {
  return {
    id,
    userId: "u",
    semesterId: "sem",
    subjectId: "s",
    subjectNameSnapshot: "DBMS",
    timetableVersionId: "v1",
    weeklySlotId: "mon",
    classDate: date,
    startTime: "09:00",
    endTime: "10:00",
    startsAtUtc: `${date}T09:00:00Z`,
    endsAtUtc: `${date}T10:00:00Z`,
    room: null,
    classType: "theory",
    color: "#4f46e5",
    isExtra: false,
    overridesHoliday: false,
    status: "scheduled",
    previousStatus: null,
    cancelReason: null,
    version: 1,
    deletedAt: null,
    createdAt: stamp,
    updatedAt: stamp,
    ...overrides,
  };
}

function holiday(date: string): Holiday {
  return {
    id: "h",
    userId: "u",
    semesterId: "sem",
    title: "Holiday",
    startDate: date,
    endDate: date,
    source: "manual",
    deletedAt: null,
    createdAt: stamp,
    updatedAt: stamp,
  };
}

describe("Attendance analytics", () => {
  it("calculates weighted Monday-Saturday attendance and distinguishes zero from no data", () => {
    const rows = [
      occ("p1", "2026-12-07"),
      occ("p2", "2026-12-07"),
      occ("a", "2026-12-08"),

      occ("c", "2026-12-08", {
        status: "cancelled",
      }),

      occ("old", "2026-12-06"),
      occ("u", "2026-12-08"),
      occ("future", "2026-12-10"),
    ];

    const weekly = getWeeklyAttendance(
      rows,
      [
        {
          occurrenceId: "p1",
          status: "present",
        },
        {
          occurrenceId: "p2",
          status: "present",
        },
        {
          occurrenceId: "a",
          status: "absent",
        },
        {
          occurrenceId: "c",
          status: "absent",
        },
        {
          occurrenceId: "old",
          status: "absent",
        },
        {
          occurrenceId: "future",
          status: "present",
        },
      ],
      "UTC",
      new Date("2026-12-09T12:00:00Z")
    );

    expect(weekly.startDate).toBe(
      "2026-12-07"
    );

    expect(weekly.percentage).toBe(67);

    expect(weekly.total).toBe(3);

    expect(
      weekly.days.map((d) => d.percentage)
    ).toEqual([
      100,
      0,
      null,
      null,
      null,
      null,
    ]);
  });

  it("uses the semester timezone at the Monday boundary", () => {
    const week = getWeeklyAttendance(
      [],
      [],
      "Asia/Kolkata",
      new Date("2026-12-06T19:00:00Z")
    );

    expect(week.startDate).toBe(
      "2026-12-07"
    );

    expect(week.percentage).toBeNull();
  });

  it("calculates exact recovery, milestones and impossible 100%", () => {
    expect(
      calculateTargetProjection(
        18,
        63,
        80
      ).requiredFutureClasses
    ).toBe(234);

    expect(
      calculateTargetProjection(
        18,
        63,
        60
      ).requiredFutureClasses
    ).toBe(77);

    expect(
      projectedAttendance(18, 63, 234)
    ).toBe(80);

    expect(
      projectedAttendance(18, 63, 233)
    ).toBeLessThan(80);

    expect(
      calculateTargetProjection(
        18,
        63,
        100
      ).requiredFutureClasses
    ).toBeNull();

    expect(
      calculateTargetProjection(
        8,
        2,
        80
      ).requiredFutureClasses
    ).toBe(0);

    expect(
      getRecoveryMilestones(
        18,
        63,
        80,
        []
      ).find(
        (m) => m.target === 80
      )?.estimatedDate
    ).toBeNull();

    expect(
      calculateTargetProjection(
        0,
        0,
        80
      ).percentage
    ).toBeNull();
  });

  it("projects saved versions, skips holidays and cancellations, includes future extra classes once", () => {
    const v2: TimetableVersion = {
      ...version,
      id: "v2",
      versionNumber: 2,
      effectiveFrom: "2026-12-14",
    };

    const future = buildFutureLectures({
      semester,

      versions: [
        version,
        v2,
      ],

      slots: [
        slot("mon", 1),
        slot("tue", 2),
        slot("sun", 0),

        slot(
          "new",
          1,
          "11:00",
          "12:00",
          {
            timetableVersionId: "v2",
          }
        ),
      ],

      holidays: [
        holiday("2026-12-08"),
      ],

      occurrences: [
        occ(
          "cancelled",
          "2026-12-07",
          {
            status: "cancelled",
          }
        ),

        occ(
          "extra",
          "2026-12-08",
          {
            weeklySlotId: null,
            isExtra: true,
            overridesHoliday: true,
          }
        ),

        occ(
          "existing",
          "2026-12-14",
          {
            weeklySlotId: "old-v2",
            startTime: "11:00",
            endTime: "12:00",
            startsAtUtc:
              "2026-12-14T11:00:00Z",
            endsAtUtc:
              "2026-12-14T12:00:00Z",
          }
        ),
      ],

      attendanceRecords: [],

      now: new Date(
        "2026-12-07T08:00:00Z"
      ),

      horizonDays: 8,
    });

    expect(
      future.map((l) => l.date)
    ).toEqual([
      "2026-12-08",
      "2026-12-14",
    ]);

    expect(
      estimateRecovery(2, future)
    ).toEqual({
      requiredLectures: 2,
      collegeDays: 2,
      estimatedDate: "2026-12-14",
    });

    expect(
      estimateRecovery(
        3,
        future
      ).estimatedDate
    ).toBeNull();
  });

  it("counts multiple lectures on one day as one college day and excludes past/in-progress or marked lectures", () => {
    const future = buildFutureLectures({
      semester,

      versions: [
        version,
      ],

      slots: [
        slot("mon", 1),

        slot(
          "mon2",
          1,
          "11:00",
          "12:00"
        ),

        slot(
          "mon3",
          1,
          "13:00",
          "14:00"
        ),

        slot("tue", 2),
      ],

      holidays: [],

      occurrences: [
        occ(
          "already",
          "2026-12-07",
          {
            weeklySlotId: "mon2",
            startTime: "11:00",
            endTime: "12:00",
            startsAtUtc:
              "2026-12-07T11:00:00Z",
            endsAtUtc:
              "2026-12-07T12:00:00Z",
          }
        ),
      ],

      attendanceRecords: [
        {
          occurrenceId: "already",
          status: "present",
        },
      ],

      now: new Date(
        "2026-12-07T09:30:00Z"
      ),

      horizonDays: 1,
    });

    expect(
      future.map((l) => l.date)
    ).toEqual([
      "2026-12-07",
      "2026-12-08",
    ]);

    expect(
      estimateRecovery(
        2,
        [
          future[0],

          {
            ...future[0],
            startsAt:
              future[0].startsAt + 1000,
          },

          future[1],
        ]
      ).collegeDays
    ).toBe(1);

    expect(
      estimateRecovery(
        0,
        []
      ).collegeDays
    ).toBe(0);
  });
});