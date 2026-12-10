import { describe, expect, it } from "vitest";
import { gridColumnPosition, parseLocalTimeRange, type DailyGrid } from "@/lib/ocr/local-timetable";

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

describe("manual grid coordinate mapping", () => {
  const grid: DailyGrid = [{x:0.1,y:0.1},{x:0.9,y:0.2},{x:0.8,y:0.9},{x:0.2,y:0.8}];
  it("recovers the column coordinate of a point inside a tilted table", () => {
    const u=0.75, v=0.1;
    const [a,b,c,d]=grid;
    const point={x:(1-v)*((1-u)*a.x+u*b.x)+v*((1-u)*d.x+u*c.x),y:(1-v)*((1-u)*a.y+u*b.y)+v*((1-u)*d.y+u*c.y)};
    expect(gridColumnPosition(grid,point)).toBeCloseTo(u,6);
  });
  it("rejects a point outside the selected table", () => {
    expect(()=>gridColumnPosition(grid,{x:0,y:0})).toThrow();
  });
});
