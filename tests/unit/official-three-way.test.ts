import {describe,it,expect} from "vitest";
import {mergeTimetableDays} from "@/lib/official-timetable/three-way";
const a={subjectName:"DBMS",dayOfWeek:1,startTime:"09:00",endTime:"10:00",classType:"theory"};
const b={...a,dayOfWeek:2};
describe("conservative three-way timetable merge",()=>{
 it("preserves personal changes on a different day",()=>{const p={...a,subjectName:"Personal"},o={...b,subjectName:"Official"};expect(mergeTimetableDays([a,b],[p,b],[a,o])).toEqual({slots:[p,o],conflicts:[]});});
 it("blocks competing changes on the same day",()=>expect(mergeTimetableDays([a],[{...a,subjectName:"Personal"}],[{...a,subjectName:"Official"}]).conflicts).toEqual([1]));
 it("preserves personal deletion when official is unchanged",()=>expect(mergeTimetableDays([a],[],[a]).slots).toEqual([]));
 it("accepts identical changes",()=>{const next={...a,subjectName:"OS"};expect(mergeTimetableDays([a],[next],[next])).toEqual({slots:[next],conflicts:[]});});
});
