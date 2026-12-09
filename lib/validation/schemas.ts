import { z } from "zod";
import { isValidTimezone } from "@/lib/dates/timezone";

export const dateStringSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format");

export const timeStringSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be in HH:mm 24-hour format");

export const hexColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Color must be a 6-digit hex code");

export const timezoneSchema = z
  .string()
  .min(1)
  .refine(isValidTimezone, "Invalid IANA timezone");

export const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(1, "Display name is required").max(80),
  college: z.string().trim().min(1, "College / institution is required").max(120),
  course: z.string().trim().min(1, "Course / program is required").max(120),
  batchSection: z.string().trim().max(40).optional().nullable(),
  defaultTargetPercent: z.number().int().min(1).max(100).optional(),
  timezone: timezoneSchema.optional(),
  timeFormat: z.enum(["12h", "24h"]).optional(),
  theme: z.enum(["system", "light", "dark"]).optional(),
  reminderEnabled: z.boolean().optional(),
  reminderMinutesBefore: z.union([z.literal(5), z.literal(10), z.literal(15), z.literal(30)]).optional(),
  quietHoursStart: timeStringSchema.optional().nullable(),
  quietHoursEnd: timeStringSchema.optional().nullable(),
  onboardingStep: z
    .enum(["password", "profile", "semester", "timetable", "completed"])
    .optional(),
});

export const createSemesterSchema = z.object({
  name: z.string().trim().min(1, "Semester name is required").max(80),
  startDate: dateStringSchema,
  timezone: timezoneSchema,
  weeklyOffDays: z
    .array(z.number().int().min(0).max(6))
    .max(6, "At least one day must remain available")
    .default([0]),
  targetPercent: z.number().int().min(1).max(100).default(75),
});

export const weeklySlotInputSchema = z
  .object({
    id: z.string().uuid().optional(),
    subjectName: z.string().trim().min(1, "Subject/class name is required").max(100),
    dayOfWeek: z.number().int().min(0).max(6),
    startTime: timeStringSchema,
    endTime: timeStringSchema,
    room: z.string().trim().max(50).optional().nullable(),
    classType: z.enum(["theory", "practical"]).default("theory"),
    batchSection: z.string().trim().max(40).optional().nullable(),
    color: hexColorSchema.default("#4f46e5"),
  })
  .refine((slot) => slot.endTime > slot.startTime, {
    message: "End time must be after start time",
    path: ["endTime"],
  });

export const saveTimetableSchema = z.object({
  semesterId: z.string().uuid(),
  effectiveFrom: dateStringSchema,
  label: z.string().trim().max(100).optional(),
  dayOfWeek: z.number().int().min(1).max(6).optional(),
  slots: z.array(weeklySlotInputSchema),
  confirmHistoricalReconciliation: z.boolean().default(false),
}).superRefine((value, ctx) => {
  if (value.dayOfWeek === undefined && value.slots.length === 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["slots"], message: "Add at least one class slot" });
  }
  if (value.dayOfWeek !== undefined && value.slots.some(slot => slot.dayOfWeek !== value.dayOfWeek)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["slots"], message: "All slots must belong to the selected day" });
  }
});

export const attendanceMarkSchema = z.object({
  occurrenceId: z.string().uuid(),
  status: z.enum(["unmarked", "present", "absent"]),
  baseVersion: z.number().int().min(0).optional(),
  deviceId: z.string().trim().max(100).optional(),
  reason: z.string().trim().max(200).optional(),
  allowArchivedCorrection: z.boolean().default(false),
});

export const bulkAttendanceSchema = z.object({
  semesterId: z.string().uuid(),
  classDate: dateStringSchema,
  status: z.enum(["present", "absent"]),
  overwriteExisting: z.boolean().default(false),
  deviceId: z.string().trim().max(100).optional(),
});

export const holidayInputSchema = z
  .object({
    semesterId: z.string().uuid(),
    title: z.string().trim().min(1, "Holiday title is required").max(100),
    startDate: dateStringSchema,
    endDate: dateStringSchema,
    source: z.enum(["manual", "suggested_confirmed"]).default("manual"),
    confirmMarkedExclusion: z.boolean().default(false),
  })
  .refine((h) => h.endDate >= h.startDate, {
    message: "End date must be on or after start date",
    path: ["endDate"],
  });

export const extraClassSchema = z
  .object({
    semesterId: z.string().uuid(),
    subjectName: z.string().trim().min(1, "Subject/class name is required").max(100),
    classDate: dateStringSchema,
    startTime: timeStringSchema,
    endTime: timeStringSchema,
    room: z.string().trim().max(50).optional().nullable(),
    classType: z.enum(["theory", "practical"]).default("theory"),
    color: hexColorSchema.default("#4f46e5"),
    confirmHolidayOverride: z.boolean().default(false),
  })
  .refine((c) => c.endTime > c.startTime, {
    message: "End time must be after start time",
    path: ["endTime"],
  });

export const syncMutationSchema = z.object({
  mutationId: z.string().uuid(),
  deviceId: z.string().trim().min(1).max(100),
  createdAt: z.string().datetime().optional(),
  type: z.enum([
    "MARK_ATTENDANCE",
    "BULK_MARK_ATTENDANCE",
    "CANCEL_OCCURRENCE",
    "RESTORE_OCCURRENCE",
    "ADD_EXTRA_CLASS",
  ]),
  payload: z.record(z.unknown()),
});

export const syncBatchSchema = z.object({
  deviceId: z.string().trim().min(1).max(100),
  mutations: z.array(syncMutationSchema).max(100),
});

export const pushSubscriptionSchema = z.object({
  deviceId: z.string().trim().min(1).max(100),
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
  userAgent: z.string().max(300).optional(),
});

export const ocrExtractedSlotSchema = z.object({
  subjectName: z.string().trim().min(1),
  dayOfWeek: z.number().int().min(0).max(6),
  startTime: timeStringSchema,
  endTime: timeStringSchema,
  room: z.string().trim().optional().nullable(),
  classType: z.enum(["theory", "practical"]).default("theory"),
  batchSection: z.string().trim().optional().nullable(),
  uncertain: z.boolean().default(false),
  note: z.string().optional().nullable(),
});

export const backupPayloadSchema = z.object({
  format: z.literal("study-management-backup"),
  schemaVersion: z.literal(1),
  exportedAt: z.string(),
  ownerAuthUserId: z.string().min(1).max(1024),
  ownerEmail: z.string().email().optional(),
  data: z.object({
    semesters: z.array(z.record(z.unknown())),
    subjects: z.array(z.record(z.unknown())),
    timetableVersions: z.array(z.record(z.unknown())),
    weeklySlots: z.array(z.record(z.unknown())),
    holidays: z.array(z.record(z.unknown())),
    occurrences: z.array(z.record(z.unknown())),
    attendanceRecords: z.array(z.record(z.unknown())),
  }),
});
