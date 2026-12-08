import { describe, expect, it } from "vitest";

import {
  normalizeCourseLabel,
  normalizeOcrTime,
  courseLabelSchema,
  parseCourseExtraction,
} from "@/lib/ocr/provider";

function createSlot(
  sourceCourseLabel: string,
  overrides: Record<string, unknown> = {}
) {
  return {
    sourceCourseLabel,
    subjectName: "OOPS",
    dayOfWeek: 1,
    startTime: "09:30",
    endTime: "10:15",
    room: null,
    classType: "theory",
    batchSection: null,
    uncertain: false,
    note: null,
    ...overrides,
  };
}

function response(
  matchedCourseLabel: string | null,
  slots: unknown[]
) {
  return JSON.stringify({
    matchedCourseLabel,
    slots,
  });
}

describe("Course label normalization", () => {
  it("normalizes course case and spacing", () => {
    expect(
      normalizeCourseLabel(" bca - 4 ")
    ).toBe("BCA-4");
  });

  it("normalizes Unicode hyphens", () => {
    expect(
      normalizeCourseLabel("BCA–4")
    ).toBe("BCA-4");

    expect(
      normalizeCourseLabel("BCA‑4")
    ).toBe("BCA-4");
  });

  it("rejects missing course labels", () => {
    expect(
      courseLabelSchema.safeParse("").success
    ).toBe(false);

    expect(
      courseLabelSchema.safeParse(null).success
    ).toBe(false);
  });
});

describe("OCR time normalization", () => {
  it("normalizes single-digit hours", () => {
    expect(
      normalizeOcrTime("9:30")
    ).toBe("09:30");
  });

  it("preserves valid 24-hour times", () => {
    expect(
      normalizeOcrTime("13:15")
    ).toBe("13:15");
  });

  it("converts explicit morning times", () => {
    expect(
      normalizeOcrTime("09:30 AM")
    ).toBe("09:30");
  });

  it("converts explicit afternoon times", () => {
    expect(
      normalizeOcrTime("01:15 PM")
    ).toBe("13:15");

    expect(
      normalizeOcrTime("2:45 pm")
    ).toBe("14:45");

    expect(
      normalizeOcrTime("03:30 PM")
    ).toBe("15:30");
  });

  it("handles noon and midnight correctly", () => {
    expect(
      normalizeOcrTime("12:00 PM")
    ).toBe("12:00");

    expect(
      normalizeOcrTime("12:00 AM")
    ).toBe("00:00");
  });

  it("does not guess ambiguous afternoon times", () => {
    expect(
      normalizeOcrTime("01:15")
    ).toBe("01:15");
  });

  it("does not invent a correction for invalid times", () => {
    expect(
      normalizeOcrTime("25:30")
    ).toBe("25:30");

    expect(
      normalizeOcrTime("10:75")
    ).toBe("10:75");

    expect(
      normalizeOcrTime("Unknown")
    ).toBe("UNKNOWN");
  });
});

describe("Course-specific timetable OCR", () => {
  it("imports only the requested course", () => {
    const result = parseCourseExtraction(
      response("BCA-4", [
        createSlot("BCA-2"),
        createSlot("BCA-4"),
        createSlot("BCA-6"),
        createSlot("BCA-8"),
      ]),
      "BCA-4"
    );

    expect(result.slots).toHaveLength(1);
    expect(result.discardedCount).toBe(3);
    expect(result.invalidCount).toBe(0);
  });

  it("does not use partial course matching", () => {
    const result = parseCourseExtraction(
      response("BCA-4", [
        createSlot("BCA-4"),
        createSlot("BCA-40"),
        createSlot("BCA-4-A"),
        createSlot("BCA"),
      ]),
      "BCA-4"
    );

    expect(result.slots).toHaveLength(1);
    expect(result.discardedCount).toBe(3);
  });

  it("rejects a different observed course header", () => {
    expect(() =>
      parseCourseExtraction(
        response("BCA-6", [
          createSlot("BCA-6"),
        ]),
        "BCA-4"
      )
    ).toThrow(/could not be identified/);
  });

  it("rejects a missing observed course header", () => {
    expect(() =>
      parseCourseExtraction(
        response(null, []),
        "BCA-4"
      )
    ).toThrow(/could not be identified/);
  });

  it("discards unlabeled slots", () => {
    const result = parseCourseExtraction(
      response("BCA-4", [
        createSlot("BCA-4"),
        createSlot("", {
          subjectName: "Foreign class",
        }),
        {
          subjectName: "Unknown course",
        },
      ]),
      "BCA-4"
    );

    expect(result.slots).toHaveLength(1);
    expect(result.discardedCount).toBe(2);
  });

  it("keeps practical batch separate from course", () => {
    const result = parseCourseExtraction(
      response("BCA-4", [
        createSlot("BCA-4", {
          subjectName: "DBMS LAB",
          classType: "practical",
          batchSection: "Batch A",
        }),
      ]),
      "BCA-4"
    );

    expect(
      result.slots[0].batchSection
    ).toBe("Batch A");

    expect(
      result.slots[0].classType
    ).toBe("practical");
  });

  it("removes a course label incorrectly used as a batch", () => {
    const result = parseCourseExtraction(
      response("BCA-4", [
        createSlot("BCA-4", {
          batchSection: "BCA-4",
        }),
      ]),
      "BCA-4"
    );

    expect(
      result.slots[0].batchSection
    ).toBeNull();
  });

  it("removes exact duplicate classes", () => {
    const slot = createSlot("BCA-4");

    const result = parseCourseExtraction(
      response("BCA-4", [slot, slot]),
      "BCA-4"
    );

    expect(result.slots).toHaveLength(1);
    expect(result.discardedCount).toBe(1);
  });

  it("preserves different practical batches", () => {
    const result = parseCourseExtraction(
      response("BCA-4", [
        createSlot("BCA-4", {
          classType: "practical",
          batchSection: "Batch A",
        }),
        createSlot("BCA-4", {
          classType: "practical",
          batchSection: "Batch B",
        }),
      ]),
      "BCA-4"
    );

    expect(result.slots).toHaveLength(2);
  });

  it("preserves uncertainty information", () => {
    const result = parseCourseExtraction(
      response("BCA-4", [
        createSlot("BCA-4", {
          uncertain: true,
          note: "Check subject abbreviation.",
        }),
      ]),
      "BCA-4"
    );

    expect(
      result.slots[0].uncertain
    ).toBe(true);

    expect(
      result.slots[0].note
    ).toBe("Check subject abbreviation.");
  });

  it("sorts classes Monday to Sunday", () => {
    const result = parseCourseExtraction(
      response("BCA-4", [
        createSlot("BCA-4", {
          dayOfWeek: 6,
        }),
        createSlot("BCA-4", {
          dayOfWeek: 1,
        }),
        createSlot("BCA-4", {
          dayOfWeek: 3,
        }),
        createSlot("BCA-4", {
          dayOfWeek: 0,
        }),
      ]),
      "BCA-4"
    );

    expect(
      result.slots.map(
        (slot) => slot.dayOfWeek
      )
    ).toEqual([1, 3, 6, 0]);
  });

  it("recovers valid classes when another class has invalid timings", () => {
    const result = parseCourseExtraction(
      response("BCA-4", [
        createSlot("BCA-4"),
        createSlot("BCA-4", {
          subjectName: "DBMS",
          startTime: "12:30",
          endTime: "01:15",
        }),
      ]),
      "BCA-4"
    );

    expect(result.slots).toHaveLength(1);
    expect(result.invalidCount).toBe(1);
    expect(result.rejectedSlots).toHaveLength(1);

    expect(
      result.rejectedSlots[0].subjectName
    ).toBe("DBMS");

    expect(
      result.rejectedSlots[0].startTime
    ).toBe("12:30");

    expect(
      result.rejectedSlots[0].endTime
    ).toBe("01:15");

    expect(
      result.rejectedSlots[0].reason
    ).toMatch(/end time must be after start time/i);
  });

  it("recovers valid explicit PM timings", () => {
    const result = parseCourseExtraction(
      response("BCA-4", [
        createSlot("BCA-4", {
          subjectName: "DBMS",
          startTime: "12:30 PM",
          endTime: "01:15 PM",
        }),
      ]),
      "BCA-4"
    );

    expect(result.slots).toHaveLength(1);
    expect(result.invalidCount).toBe(0);

    expect(
      result.slots[0].startTime
    ).toBe("12:30");

    expect(
      result.slots[0].endTime
    ).toBe("13:15");
  });

  it("normalizes single-digit hour values before validation", () => {
    const result = parseCourseExtraction(
      response("BCA-4", [
        createSlot("BCA-4", {
          startTime: "9:30",
          endTime: "10:15",
        }),
      ]),
      "BCA-4"
    );

    expect(
      result.slots[0].startTime
    ).toBe("09:30");
  });

  it("skips equal start and end times", () => {
    const result = parseCourseExtraction(
      response("BCA-4", [
        createSlot("BCA-4"),
        createSlot("BCA-4", {
          subjectName: "DBMS LAB",
          startTime: "13:15",
          endTime: "13:15",
        }),
      ]),
      "BCA-4"
    );

    expect(result.slots).toHaveLength(1);
    expect(result.invalidCount).toBe(1);
  });

  it("rejects the extraction if every matching class is invalid", () => {
    expect(() =>
      parseCourseExtraction(
        response("BCA-4", [
          createSlot("BCA-4", {
            startTime: "10:15",
            endTime: "09:30",
          }),
        ]),
        "BCA-4"
      )
    ).toThrow(/invalid extracted fields/);
  });

  it("does not include foreign classes in the rejected course list", () => {
    const result = parseCourseExtraction(
      response("BCA-4", [
        createSlot("BCA-4"),
        createSlot("BCA-6", {
          startTime: "12:30",
          endTime: "01:15",
        }),
      ]),
      "BCA-4"
    );

    expect(result.slots).toHaveLength(1);
    expect(result.invalidCount).toBe(0);
    expect(result.discardedCount).toBe(1);
    expect(result.rejectedSlots).toHaveLength(0);
  });

  it("rejects an extraction with no matching classes", () => {
    expect(() =>
      parseCourseExtraction(
        response("BCA-4", [
          createSlot("BCA-6"),
        ]),
        "BCA-4"
      )
    ).toThrow(/No readable classes/);
  });

  it("rejects invalid JSON", () => {
    expect(() =>
      parseCourseExtraction(
        "invalid JSON response",
        "BCA-4"
      )
    ).toThrow(/invalid timetable JSON/);
  });

  it("does not persist the OCR source course field", () => {
    const result = parseCourseExtraction(
      response("BCA-4", [
        createSlot("BCA-4"),
      ]),
      "BCA-4"
    );

    expect(result.slots[0]).not.toHaveProperty(
      "sourceCourseLabel"
    );
  });
});