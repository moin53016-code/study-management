import { describe, expect, it } from "vitest";
import { parseLocalTimeRange } from "@/lib/ocr/local-timetable";

describe("local timetable time parsing", () => {
  it("reads printed morning times", () => {
    expect(parseLocalTimeRange("09:30 TO 10:15", null)).toEqual([570,615]);
  });
  it("uses chronological rows to resolve the noon transition", () => {
    expect(parseLocalTimeRange("12:30 TO 01:15",720)).toEqual([750,795]);
    expect(parseLocalTimeRange("01:15 TO 02:00",795)).toEqual([795,840]);
  });
  it("honors explicit afternoon times", () => {
    expect(parseLocalTimeRange("1:15 PM TO 2:00 PM",795)).toEqual([795,840]);
  });
  it("rejects missing and invalid times instead of inventing a slot", () => {
    expect(() => parseLocalTimeRange("09:30",null)).toThrow();
    expect(() => parseLocalTimeRange("09:70 TO 10:15",null)).toThrow();
    expect(() => parseLocalTimeRange("09:30 TO 09:30",null)).toThrow();
  });
});
