import {describe,it,expect} from "vitest";
import {initialLinkEffectiveDate} from "@/lib/official-timetable/link-policy";
const base={today:"2026-12-11",tomorrow:"2026-12-12",semesterStart:"2026-12-01",masterStart:"2026-12-01",masterEffective:"2026-12-01",hasSchedule:false};
describe("safe initial official link",()=>{
 it("never applies retroactively",()=>expect(initialLinkEffectiveDate(base)).toBe("2026-12-12"));
 it("preserves an existing schedule",()=>expect(initialLinkEffectiveDate({...base,hasSchedule:true})).toBeNull());
 it("rejects a different academic cycle",()=>expect(initialLinkEffectiveDate({...base,masterStart:"2026-11-01"})).toBeNull());
 it("respects a later effective date",()=>expect(initialLinkEffectiveDate({...base,masterEffective:"2026-12-20"})).toBe("2026-12-20"));
});
