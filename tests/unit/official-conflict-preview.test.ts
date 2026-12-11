import {describe,it,expect} from "vitest";
import {compareTimetables,type ReviewSlot} from "@/lib/official-timetable/conflict-preview";
const slot:ReviewSlot={subjectName:"DBMS",dayOfWeek:1,startTime:"09:30",endTime:"10:15",classType:"theory"};
describe("official timetable read-only comparison",()=>{
 it("recognizes identical slots",()=>expect(compareTimetables([slot],[{...slot,subjectName:" dbms "}])).toEqual({unchanged:1,personalOnly:[],officialOnly:[]}));
 it("reports changed times on both sides",()=>{const next={...slot,startTime:"10:15",endTime:"11:00"};expect(compareTimetables([slot],[next])).toEqual({unchanged:0,personalOnly:[slot],officialOnly:[next]});});
 it("reports personal additions without deleting them",()=>expect(compareTimetables([slot],[]).personalOnly).toEqual([slot]));
 it("reports official additions",()=>expect(compareTimetables([],[slot]).officialOnly).toEqual([slot]));
});
