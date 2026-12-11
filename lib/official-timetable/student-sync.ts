import "server-only";
import type {DbClient,DbQueryable} from "@/lib/db/client";
import {createSemester,saveTimetableVersion,DomainError,previewTimetableReconciliation} from "@/lib/db/repositories";
import {getTodayDateString,addDaysToDateString} from "@/lib/dates/timezone";
import {lookupOfficial} from "./lookup";
import {academicKey,type AcademicKey} from "./academic";
import {initialLinkEffectiveDate} from "./link-policy";
function nested(tx:DbQueryable):DbClient{return {query:tx.query.bind(tx),transaction:fn=>fn(tx)};}
type SemesterInput=Parameters<typeof createSemester>[2];
type PendingRow={department:string;course:string;semester_number:number;batch:"A"|"B";timezone:string;weekly_off_days:number[];target_percent:number};
export async function getPendingOfficial(db:DbQueryable,userId:string){
 return (await db.query<PendingRow>("SELECT department,course,semester_number,batch,timezone,weekly_off_days,target_percent FROM pending_official_semesters WHERE user_id=$1",[userId])).rows[0]??null;
}
export async function createOfficialSemester(db:DbClient,userId:string,key:AcademicKey,input:SemesterInput){
 const master=await lookupOfficial(key,getTodayDateString(input.timezone));
 return db.transaction(async tx=>{
 await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))",[userId]);
 if((await tx.query("SELECT id FROM semesters WHERE user_id=$1 AND status='active'",[userId])).rows.length)throw new DomainError("You already have an active semester.",409,"ACTIVE_SEMESTER_EXISTS");
 await tx.query("UPDATE profiles SET department=$2,course=$3,batch_section=$4 WHERE auth_user_id=$1",[userId,key.department,key.course,key.batch]);
 if(!master||!master.slots.length){
 await tx.query("INSERT INTO pending_official_semesters(user_id,department,course,semester_number,batch,timezone,weekly_off_days,target_percent) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(user_id) DO UPDATE SET department=excluded.department,course=excluded.course,semester_number=excluded.semester_number,batch=excluded.batch,timezone=excluded.timezone,weekly_off_days=excluded.weekly_off_days,target_percent=excluded.target_percent,requested_at=now()",[userId,key.department,key.course,key.semester,key.batch,input.timezone,input.weeklyOffDays,input.targetPercent]);
 return null;
 }
 return activateMaster(tx,userId,key,input,master);
 });
}
async function activateMaster(tx:DbQueryable,userId:string,key:AcademicKey,input:SemesterInput,master:NonNullable<Awaited<ReturnType<typeof lookupOfficial>>>){
 const semester=await createSemester(nested(tx),userId,{...input,startDate:master.semesterStart});
 await tx.query("UPDATE semesters SET department=$2,course=$3,semester_number=$4,batch=$5,official_master_id=$6 WHERE id=$1",[semester.id,key.department,key.course,key.semester,key.batch,master.id]);
 await saveTimetableVersion(nested(tx),userId,{semesterId:semester.id,effectiveFrom:master.effectiveFrom,slots:master.slots,label:"Official "+master.id});
 await tx.query("DELETE FROM pending_official_semesters WHERE user_id=$1",[userId]);
 return semester;
}
export async function activatePendingOfficial(db:DbClient,userId:string){
 const pending=await getPendingOfficial(db,userId);
 if(!pending)return;
 const key=academicKey.parse({department:pending.department,course:pending.course,semester:pending.semester_number,batch:pending.batch});
 const master=await lookupOfficial(key,getTodayDateString(pending.timezone));
 if(!master||!master.slots.length)return;
 await db.transaction(async tx=>{
 await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))",[userId]);
 const current=await getPendingOfficial(tx,userId);
 if(JSON.stringify(current)!==JSON.stringify(pending))return;
 if((await tx.query("SELECT id FROM semesters WHERE user_id=$1 AND status='active'",[userId])).rows.length)return;
 await activateMaster(tx,userId,key,{name:"Semester "+key.semester,startDate:master.semesterStart,timezone:pending.timezone,weeklyOffDays:pending.weekly_off_days,targetPercent:pending.target_percent},master);
 });
}
export async function syncOfficialSemester(db:DbClient,userId:string,semesterId:string){
 const row=(await db.query("SELECT *, start_date::text AS start_date FROM semesters WHERE id=$1 AND user_id=$2 AND status='active'",[semesterId,userId])).rows[0];
 if(!row)return "waiting" as const;
 const key=academicKey.safeParse({department:row.department,course:row.course,semester:row.semester_number,batch:row.batch});
 if(!key.success)return "waiting" as const;
 const today=getTodayDateString(String(row.timezone));
 const master=await lookupOfficial(key.data,today,String(row.start_date));
 if(!master||!master.slots.length)return "waiting" as const;
 if(master.id===row.official_master_id)return "up_to_date" as const;
 if(!row.official_master_id){
  // An existing personal schedule must be reviewed, never silently replaced.
  return db.transaction(async tx=>{
   await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))",[userId]);
   const locked=(await tx.query("SELECT *, start_date::text AS start_date FROM semesters WHERE id=$1 AND user_id=$2 AND status='active' FOR UPDATE",[semesterId,userId])).rows[0];
   if(!locked||locked.official_master_id||locked.start_date!==row.start_date||locked.timezone!==row.timezone)return "waiting" as const;
   const current=academicKey.safeParse({department:locked.department,course:locked.course,semester:locked.semester_number,batch:locked.batch});
   if(!current.success||JSON.stringify(current.data)!==JSON.stringify(key.data))return "waiting" as const;
   const existing=(await tx.query("SELECT EXISTS(SELECT 1 FROM timetable_versions WHERE semester_id=$1) OR EXISTS(SELECT 1 FROM dated_class_occurrences WHERE semester_id=$1) AS has_schedule",[semesterId])).rows[0];
   const effective=initialLinkEffectiveDate({today,tomorrow:addDaysToDateString(today,1),semesterStart:String(row.start_date),masterStart:master.semesterStart,masterEffective:master.effectiveFrom,hasSchedule:existing?.has_schedule!==false});
   if(!effective)return "conflict" as const;
   await saveTimetableVersion(nested(tx),userId,{semesterId,effectiveFrom:effective,slots:master.slots,label:"Official "+master.id});
   await tx.query("UPDATE semesters SET official_master_id=$2 WHERE id=$1 AND user_id=$3",[semesterId,master.id,userId]);
 return "updated" as const;
  });
 }
 return db.transaction(async tx=>{
 const locked=(await tx.query("SELECT official_master_id,department,course,semester_number,batch,start_date::text AS start_date,timezone FROM semesters WHERE id=$1 AND user_id=$2 AND status='active' FOR UPDATE",[semesterId,userId])).rows[0];
 if(!locked||locked.official_master_id!==row.official_master_id||locked.start_date!==row.start_date||locked.timezone!==row.timezone)return "waiting" as const;
 const current=academicKey.safeParse({department:locked.department,course:locked.course,semester:locked.semester_number,batch:locked.batch});
 if(!current.success||JSON.stringify(current.data)!==JSON.stringify(key.data))return "waiting" as const;
 const versions=await tx.query("SELECT label FROM timetable_versions WHERE semester_id=$1 ORDER BY effective_from DESC",[semesterId]);
 if(versions.rows.some(v=>!String(v.label).startsWith("Official ")))return "conflict" as const;
 // Never rewrite today or past occurrences during automatic updates.
 const tomorrow=addDaysToDateString(today,1);
 const effective=master.effectiveFrom<tomorrow?tomorrow:master.effectiveFrom;
 // An official revision already scheduled for the same date can be replaced safely.
 // Keep later schedules and all personal edits protected.
 const future=await tx.query("SELECT id,label,effective_from::text AS effective_from FROM timetable_versions WHERE semester_id=$1 AND user_id=$2 AND effective_from >= $3",[semesterId,userId,effective]);
 if(future.rows.some(v=>v.effective_from!==effective||v.label!=="Official "+locked.official_master_id))return "conflict" as const;
 const preview=await previewTimetableReconciliation(tx,userId,semesterId,effective);
 if(preview.markedAttendanceCount||preview.extraClassesCount)return "conflict" as const;
 await saveTimetableVersion(nested(tx),userId,{semesterId,effectiveFrom:effective,slots:master.slots,label:"Official "+master.id});
 await tx.query("UPDATE semesters SET official_master_id=$2 WHERE id=$1 AND user_id=$3",[semesterId,master.id,userId]);
 return "updated" as const;
 });
}
