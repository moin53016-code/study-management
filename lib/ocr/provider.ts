import { z } from "zod";
import { ocrExtractedSlotSchema } from "@/lib/validation/schemas";
import type { analyzeTimetableSlots } from "@/features/timetable/validation";

export type OcrSlot = z.infer<typeof ocrExtractedSlotSchema>;

export interface RejectedOcrSlot {
  subjectName: string;
  dayOfWeek: number | null;
  startTime: string;
  endTime: string;
  reason: string;
}

export interface OcrExtractionResponse {
  configured: boolean;
  provider: string;
  courseLabel: string;
  discardedCount: number;
  invalidCount: number;
  rejectedSlots: RejectedOcrSlot[];
  message?: string;
  slots: OcrSlot[];
  batchesDetected: string[];
  warnings: ReturnType<typeof analyzeTimetableSlots>;
  dayCoverage?: { dayOfWeek: number; classCount: number; matchedCourseLabel: string }[];
}

export class OcrProviderError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly statusCode: number
  ) {
    super(message);
    this.name = "OcrProviderError";
  }
}

export function normalizeCourseLabel(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[‐‑‒–—−]/g, "-")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\s*-\s*/g, "-")
    .toUpperCase();
}

export const courseLabelSchema = z
  .string()
  .trim()
  .min(1, "Enter your course or division label.")
  .max(80, "Course label is too long.")
  .regex(
    /^[\p{L}\p{N}][\p{L}\p{N} ._()/&‐‑‒–—−-]*$/u,
    "Enter a valid course label, for example BCA-4."
  )
  .transform(normalizeCourseLabel);

/**
 * Normalize explicit AM/PM and 24-hour time formats.
 * Never guess whether an ambiguous time is AM or PM.
 */
export function normalizeOcrTime(value: unknown): unknown {
  if (typeof value !== "string") {
    return value;
  }

  const text = value
    .trim()
    .toUpperCase()
    .replace(/\bA\.M\.?$/i, "AM")
    .replace(/\bP\.M\.?$/i, "PM");

  const match = text.match(
    /^(\d{1,2}):(\d{2})\s*(AM|PM)?$/
  );

  if (!match) return text;

  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const period = match[3];

  if (minute > 59) return text;

  if (period) {
    if (hour < 1 || hour > 12) {
      return text;
    }

    if (hour === 12) hour = 0;
    if (period === "PM") hour += 12;
  } else if (hour > 23) {
    return text;
  }

  return (
    String(hour).padStart(2, "0") +
    ":" +
    String(minute).padStart(2, "0")
  );
}

const extractionEnvelopeSchema = z.object({
  matchedCourseLabel: z.string().nullable(),
  dayCoverage: z.array(z.object({ dayOfWeek: z.number().int().min(1).max(6), matchedCourseLabel: z.string().nullable(), status: z.enum(["read", "empty", "uncertain", "missing"]), classCount: z.number().int().min(0).max(500) })).max(6).optional(),
  slots: z.array(z.unknown()).max(500),
});

const courseSlotSchema = ocrExtractedSlotSchema
  .extend({
    sourceCourseLabel: z.string().trim().min(1).max(80),
    subjectName: z.string().trim().min(1).max(100),
    room: z.string().trim().max(50).optional().nullable(),
    batchSection: z.string().trim().max(40).optional().nullable(),
    note: z.string().max(500).optional().nullable(),
  })
  .refine(
    (slot) => slot.endTime > slot.startTime,
    {
      path: ["endTime"],
      message: "Class end time must be after start time.",
    }
  );

function readableText(
  value: unknown,
  fallback: string,
  maxLength: number
): string {
  return typeof value === "string" && value.trim()
    ? value.trim().slice(0, maxLength)
    : fallback;
}

export function parseCourseExtraction(
  rawText: string,
  requestedCourse: string,
  requireFullWeek = false
): {
  slots: OcrSlot[];
  discardedCount: number;
  invalidCount: number;
  rejectedSlots: RejectedOcrSlot[];
} {
  const targetResult =
    courseLabelSchema.safeParse(requestedCourse);

  if (!targetResult.success) {
    throw new OcrProviderError(
      "Enter a valid course or division label.",
      "OCR_COURSE_REQUIRED",
      400
    );
  }

  const target = targetResult.data;

  const cleanText = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  let parsed: unknown;

  try {
    parsed = JSON.parse(cleanText);
  } catch {
    throw new OcrProviderError(
      "The extraction returned invalid timetable JSON.",
      "OCR_INVALID_JSON",
      422
    );
  }

  const envelope =
    extractionEnvelopeSchema.safeParse(parsed);

  if (!envelope.success) {
    throw new OcrProviderError(
      "The extraction returned an invalid timetable structure.",
      "OCR_VALIDATION_FAILED",
      422
    );
  }

  const observedHeader =
    envelope.data.matchedCourseLabel;

  if (
    !observedHeader ||
    normalizeCourseLabel(observedHeader) !== target
  ) {
    throw new OcrProviderError(
      `The exact course "${target}" could not be identified. Check the column header in your image.`,
      "OCR_COURSE_NOT_FOUND",
      422
    );
  }

  if (requireFullWeek) {
    const coverage = envelope.data.dayCoverage ?? [];
    const missing = [1, 2, 3, 4, 5, 6].filter(day => {
      const matches = coverage.filter(item => item.dayOfWeek === day);
      const entry = matches[0];
      if (matches.length !== 1 || !entry?.matchedCourseLabel || normalizeCourseLabel(entry.matchedCourseLabel) !== target) return true;
      const actualCount = envelope.data.slots.filter(raw => typeof raw === "object" && raw !== null && (raw as Record<string, unknown>).dayOfWeek === day && typeof (raw as Record<string, unknown>).sourceCourseLabel === "string" && normalizeCourseLabel((raw as Record<string, unknown>).sourceCourseLabel as string) === target).length;
      return !["read", "empty"].includes(entry.status) || entry.classCount !== actualCount || (entry.status === "empty" ? actualCount !== 0 : actualCount === 0);
    });
    if (missing.length) {
      const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
      throw new OcrProviderError(`Could not verify ${target} for ${missing.map(day => names[day]).join(", ")}. Upload a clear full-week timetable. Your existing timetable has not changed.`, "OCR_INCOMPLETE_WEEK", 422);
    }
  }

  let discardedCount = 0;

  const rejectedSlots: RejectedOcrSlot[] = [];
  const uniqueSlots = new Map<string, OcrSlot>();

  for (const rawSlot of envelope.data.slots) {
    if (
      typeof rawSlot !== "object" ||
      rawSlot === null
    ) {
      discardedCount++;
      continue;
    }

    const record =
      rawSlot as Record<string, unknown>;

    const source = record.sourceCourseLabel;

    // Never allow foreign-course or unlabeled classes.
    if (
      typeof source !== "string" ||
      normalizeCourseLabel(source) !== target
    ) {
      discardedCount++;
      continue;
    }

    const normalizedSlot = {
      ...record,
      startTime: normalizeOcrTime(record.startTime),
      endTime: normalizeOcrTime(record.endTime),
    };

    const validated =
      courseSlotSchema.safeParse(normalizedSlot);

    if (!validated.success) {
      const issues = validated.error.issues.map(
        (issue) => ({
          path: issue.path.join(".") || "timeRange",
          code: issue.code,
        })
      );

      console.warn("[OCR] Invalid slot skipped", {
        issues,
      });

      const day = record.dayOfWeek;

      rejectedSlots.push({
        subjectName: readableText(
          record.subjectName,
          "Unreadable subject",
          100
        ),
        dayOfWeek:
          typeof day === "number" &&
          Number.isInteger(day) &&
          day >= 0 &&
          day <= 6
            ? day
            : null,
        startTime: readableText(
          record.startTime,
          "Unknown",
          30
        ),
        endTime: readableText(
          record.endTime,
          "Unknown",
          30
        ),
        reason: validated.error.issues
          .map(
            (issue) =>
              `${issue.path.join(".") || "Time range"}: ${issue.message}`
          )
          .join("; ")
          .slice(0, 300),
      });

      // Do not reject the entire course because
      // one extracted class is invalid.
      continue;
    }

    const slot =
      ocrExtractedSlotSchema.parse(validated.data);

    const batch = slot.batchSection?.trim() || null;

    const cleanSlot: OcrSlot = {
      ...slot,
      batchSection:
        batch && normalizeCourseLabel(batch) !== target
          ? batch
          : null,
    };

    const key = JSON.stringify([
      cleanSlot.dayOfWeek,
      cleanSlot.startTime,
      cleanSlot.endTime,
      cleanSlot.subjectName.trim().toLowerCase(),
      cleanSlot.classType,
      cleanSlot.batchSection?.toLowerCase() ?? "",
      cleanSlot.room?.toLowerCase() ?? "",
    ]);

    const existing = uniqueSlots.get(key);

    if (existing) {
      discardedCount++;

      uniqueSlots.set(key, {
        ...existing,
        uncertain:
          existing.uncertain || cleanSlot.uncertain,
        note: existing.note || cleanSlot.note,
      });

      continue;
    }

    uniqueSlots.set(key, cleanSlot);
  }

  const slots = Array.from(uniqueSlots.values()).sort(
    (a, b) =>
      ((a.dayOfWeek + 6) % 7) -
        ((b.dayOfWeek + 6) % 7) ||
      a.startTime.localeCompare(b.startTime)
  );

  const invalidCount = rejectedSlots.length;

  if (slots.length === 0) {
    if (invalidCount > 0) {
      throw new OcrProviderError(
        "The selected course contains invalid extracted fields. No valid classes could be recovered.",
        "OCR_VALIDATION_FAILED",
        422
      );
    }

    throw new OcrProviderError(
      `No readable classes were found for "${target}". Check the course label and image clarity.`,
      "OCR_NO_CLASSES_FOUND",
      422
    );
  }

  return {
    slots,
    discardedCount,
    invalidCount,
    rejectedSlots,
  };
}

