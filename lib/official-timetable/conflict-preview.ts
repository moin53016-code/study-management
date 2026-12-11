export type ReviewSlot = {subjectName:string;dayOfWeek:number;startTime:string;endTime:string;classType:string;room?:string|null;batchSection?:string|null};
function signature(s:ReviewSlot) {
 return JSON.stringify([s.dayOfWeek,s.startTime,s.endTime,s.subjectName.trim().toUpperCase(),s.classType,(s.room??"").trim()]);
}
export function compareTimetables(personal:ReviewSlot[],official:ReviewSlot[]) {
 const old=new Map(personal.map(s=>[signature(s),s]));
 const next=new Map(official.map(s=>[signature(s),s]));
 const personalOnly=[...old].filter(([k])=>!next.has(k)).map(([,s])=>s);
 const officialOnly=[...next].filter(([k])=>!old.has(k)).map(([,s])=>s);
 return {unchanged:[...old.keys()].filter(k=>next.has(k)).length,personalOnly,officialOnly};
}
