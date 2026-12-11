import type {ReviewSlot} from "./conflict-preview";
// Conservative day-level merge: never guess which of two competing edits wins.
function fingerprint(slots:ReviewSlot[]){
 return JSON.stringify(slots.map(s=>JSON.stringify([s.subjectName.trim().toUpperCase(),s.startTime,s.endTime,s.classType,s.room??"",s.batchSection??""])).sort());
}
export function mergeTimetableDays<T extends ReviewSlot>(baseline:T[],personal:T[],official:T[]){
 const slots:T[]=[];const conflicts:number[]=[];
 for(let day=0;day<=6;day++){
  const b=baseline.filter(s=>s.dayOfWeek===day),p=personal.filter(s=>s.dayOfWeek===day),o=official.filter(s=>s.dayOfWeek===day);
  const bs=fingerprint(b),ps=fingerprint(p),os=fingerprint(o);
  if(ps===os||os===bs)slots.push(...p);
  else if(ps===bs)slots.push(...o);
  else {conflicts.push(day);slots.push(...p);}
 }
 return {slots,conflicts};
}
