import {NextRequest,NextResponse} from "next/server";
import {requireAuthenticatedUser,requireExpectedAccount,handleApiError} from "@/lib/auth/require-user";
import {privateHeaders} from "@/lib/auth/account-binding";
import {getDb} from "@/lib/db/client";
import {academicKey} from "@/lib/official-timetable/academic";
import {lookupOfficial} from "@/lib/official-timetable/lookup";
import {compareTimetables,type ReviewSlot} from "@/lib/official-timetable/conflict-preview";
import {getTodayDateString,addDaysToDateString} from "@/lib/dates/timezone";
export const dynamic="force-dynamic";
export async function GET(req:NextRequest){
 try{
  const auth=await requireAuthenticatedUser(req);
  requireExpectedAccount(req,auth.userId);
  const db=getDb();
  const row=(await db.query("SELECT id,department,course,semester_number,batch,start_date::text,timezone,official_master_id FROM semesters WHERE user_id=$1 AND status='active' LIMIT 1",[auth.userId])).rows[0];
  const respond=(body:object)=>NextResponse.json(body,{headers:privateHeaders(auth.userId)});
  if(!row)return respond({status:"no_semester"});
  const key=academicKey.safeParse({department:row.department,course:row.course,semester:row.semester_number,batch:row.batch});
  if(!key.success)return respond({status:"academic_details_required"});
  const today=getTodayDateString(String(row.timezone));
  const master=await lookupOfficial(key.data,today,String(row.start_date));
  if(!master||!master.slots.length)return respond({status:"waiting"});
  if(master.id===row.official_master_id)return respond({status:"linked"});
  const effectiveFrom=[addDaysToDateString(today,1),master.effectiveFrom,String(row.start_date)].sort().at(-1)!;
  const result=await db.query<{subject_name_snapshot:string;day_of_week:number;start_time:string;end_time:string;class_type:string;room:string|null}>(`SELECT subject_name_snapshot,day_of_week,start_time::text,end_time::text,class_type,room FROM weekly_class_slots WHERE user_id=$1 AND semester_id=$2 AND timetable_version_id=(SELECT id FROM timetable_versions WHERE user_id=$1 AND semester_id=$2 AND effective_from <= $3 ORDER BY effective_from DESC,version_number DESC LIMIT 1)`,[auth.userId,row.id,effectiveFrom]);
  const personal:ReviewSlot[]=result.rows.map(s=>({subjectName:s.subject_name_snapshot,dayOfWeek:s.day_of_week,startTime:s.start_time.slice(0,5),endTime:s.end_time.slice(0,5),classType:s.class_type,room:s.room}));
  return respond({status:"review",effectiveFrom,...compareTimetables(personal,master.slots)});
 }catch(e){return handleApiError(e);}
}
