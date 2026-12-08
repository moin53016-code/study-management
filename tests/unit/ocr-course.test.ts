import { describe, expect, it } from "vitest";

import {
  normalizeCourseLabel,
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

describe("Course-specific timetable OCR", () => {
  it("normalizes course case and spacing", () => {
    expect(
      normalizeCourseLabel(" bca - 4 ")
    ).toBe("BCA-4");

    expect(
      normalizeCourseLabel("BCA–4")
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

    expect(
      result.slots[0].subjectName
    ).toBe("OOPS");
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

  it("sorts all classes Monday to Sunday", () => {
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

  it("rejects invalid class timings", () => {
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