import {describe,it,expect} from "vitest";
import {academicKey,chooseMaster,calendarDate,appliesToBatch,masterInput} from "@/lib/official-timetable/academic";
describe("official academic matching",()=>{
 it("normalizes typed short codes",()=>expect(academicKey.parse({department:" it ",course:"bca",semester:4,batch:"A"})).toEqual({department:"IT",course:"BCA",semester:4,batch:"A"}));
 it("rejects invalid dates",()=>expect(calendarDate.safeParse("2027-02-30").success).toBe(false));
 const common={id:"common",batch:"Both" as const,effectiveFrom:"2027-01-04",semesterStart:"2027-01-04",version:1,replaceSpecific:false};
 const a={...common,id:"a",batch:"A" as const,effectiveFrom:"2027-01-18",version:2};
 it("applies batch updates only on their effective date",()=>{expect(chooseMaster([common,a],"A","2027-01-17")?.id).toBe("common");expect(chooseMaster([common,a],"A","2027-01-18")?.id).toBe("a");expect(chooseMaster([common,a],"B","2027-01-18")?.id).toBe("common");});
 it("requires explicit common replacement",()=>{const next={...common,id:"next",effectiveFrom:"2027-01-25",version:3};expect(chooseMaster([a,next],"A","2027-01-25")?.id).toBe("a");expect(chooseMaster([a,{...next,replaceSpecific:true}],"A","2027-01-25")?.id).toBe("next");});
});

it("filters common and batch-specific classes",()=>{expect(appliesToBatch("Batch A","A")).toBe(true);expect(appliesToBatch("Batch A","B")).toBe(false);expect(appliesToBatch("Both","B")).toBe(true);expect(appliesToBatch("unknown","A")).toBe(false);});
it("rejects overlapping classes for the same batch",()=>{const slot={subjectName:"DBMS",dayOfWeek:1,startTime:"09:00",endTime:"10:00"};expect(masterInput.safeParse({department:"IT",course:"BCA",semester:4,batch:"Both",semesterStart:"2027-01-04",effectiveFrom:"2027-01-04",slots:[slot,{...slot,subjectName:"OS"}]}).success).toBe(false);});

it("keeps a replaced specific schedule retired after later common updates",()=>{
 const base={id:"a",batch:"A" as const,effectiveFrom:"2027-01-04",semesterStart:"2027-01-04",version:1,replaceSpecific:false};
 const reset={...base,id:"reset",batch:"Both" as const,effectiveFrom:"2027-01-11",version:2,replaceSpecific:true};
 const next={...reset,id:"next",effectiveFrom:"2027-01-18",version:3,replaceSpecific:false};
 expect(chooseMaster([next,base,reset],"A","2027-01-18")?.id).toBe("next");
 const specific={...base,id:"new-a",effectiveFrom:"2027-01-25",version:4};
 expect(chooseMaster([next,base,reset,specific],"A","2027-01-25")?.id).toBe("new-a");
 expect(chooseMaster([next,base,reset,specific],"B","2027-01-25")?.id).toBe("next");
});
