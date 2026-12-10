import "server-only";
import type {DbClient,DbQueryable} from "@/lib/db/client";
import {createSemester,saveTimetableVersion,DomainError,previewTimetableReconciliation} from "@/lib/db/repositories";
import {getTodayDateString} from "@/lib/dates/timezone";
import {lookupOfficial} from "./lookup";
import {academicKey,type AcademicKey} from "./academic";
function nested(tx:DbQueryable):DbClient{return {query:tx.query.bind(tx),transaction:fn=>fn(tx)};}
export async function createOfficialSemester(db:DbClient,userId:string,key:AcademicKey,input:Parameters<typeof createSemester>[2]){
 const master=await lookupOfficial(key,getTodayDateString(input.timezone));
 if(!master||!master.slots.length)throw new DomainError("No official timetable published for these academic details yet. Please try again after publication.",409,"OFFICIAL_TIMETABLE_PENDING");
 return db.transaction(async tx=>{
 await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))",[userId]);
 const semester=await createSemester(nested(tx),userId,{...input,startDate:master.semesterStart});
 await tx.query("UPDATE semesters SET department=$2,course=$3,semester_number=$4,batch=$5,official_master_id=$6 WHERE id=$1",[semester.id,key.department,key.course,key.semester,key.batch,master.id]);
 await tx.query("UPDATE profiles SET department=$2,course=$3,batch_section=$4 WHERE auth_user_id=$1",[userId,key.department,key.course,key.batch]);
 await saveTimetableVersion(nested(tx),userId,{semesterId:semester.id,effectiveFrom:master.effectiveFrom,slots:master.slots,label:"Official "+master.id});
 return semester;
 });
}
export async function syncOfficialSemester(db:DbClient,userId:string,semesterId:string){
 const row=(await db.query("SELECT * FROM semesters WHERE id=$1 AND user_id=$2 AND status='active'",[semesterId,userId])).rows[0];
 if(!row)return;
 const key=academicKey.safeParse({department:row.department,course:row.course,semester:row.semester_number,batch:row.batch});
 if(!key.success||!row.official_master_id)return;
 const today=getTodayDateString(String(row.timezone));
 const master=await lookupOfficial(key.data,today,String(row.start_date));
 if(!master||master.id===row.official_master_id||!master.slots.length)return;
 await db.transaction(async tx=>{
 const locked=(await tx.query("SELECT official_master_id FROM semesters WHERE id=$1 AND user_id=$2 AND status='active' FOR UPDATE",[semesterId,userId])).rows[0];
 if(!locked||locked.official_master_id!==row.official_master_id)return;
 const versions=await tx.query("SELECT label FROM timetable_versions WHERE semester_id=$1 ORDER BY effective_from DESC",[semesterId]);
 if(versions.rows.some(v=>!String(v.label).startsWith("Official ")))return;
 const effective=master.effectiveFrom<today?today:master.effectiveFrom;
 const preview=await previewTimetableReconciliation(tx,userId,semesterId,effective);
 if(preview.markedAttendanceCount||preview.extraClassesCount)return;
 await saveTimetableVersion(nested(tx),userId,{semesterId,effectiveFrom:effective,slots:master.slots,label:"Official "+master.id});
 await tx.query("UPDATE semesters SET official_master_id=$2 WHERE id=$1",[semesterId,master.id]);
 });
}
