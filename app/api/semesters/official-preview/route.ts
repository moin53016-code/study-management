import {NextRequest,NextResponse} from "next/server";
import {createHash} from "node:crypto";
import {z} from "zod";
import {requireAuthenticatedUser,requireExpectedAccount,handleApiError} from "@/lib/auth/require-user";
import {privateHeaders} from "@/lib/auth/account-binding";
import {getDb,type DbQueryable} from "@/lib/db/client";
import {DomainError,saveTimetableVersion,previewTimetableReconciliation} from "@/lib/db/repositories";
import {academicKey} from "@/lib/official-timetable/academic";
import {lookupOfficial,lookupOfficialBaseline} from "@/lib/official-timetable/lookup";
import {mergeTimetableDays} from "@/lib/official-timetable/three-way";
import {weeklySlotInputSchema} from "@/lib/validation/schemas";
import {compareTimetables,type ReviewSlot} from "@/lib/official-timetable/conflict-preview";
import {getTodayDateString,addDaysToDateString} from "@/lib/dates/timezone";
export const dynamic="force-dynamic";
async function loadReview(db:DbQueryable,userId:string,lock=false){
 const row=(await db.query("SELECT id,department,course,semester_number,batch,start_date::text,timezone,official_master_id FROM semesters WHERE user_id=$1 AND status='active' LIMIT 1"+(lock?" FOR UPDATE":""),[userId])).rows[0];
 if(!row)return {status:"no_semester"} as const;
 const key=academicKey.safeParse({department:row.department,course:row.course,semester:row.semester_number,batch:row.batch});
 if(!key.success)return {status:"academic_details_required"} as const;
 const today=getTodayDateString(String(row.timezone));
 const master=await lookupOfficial(key.data,today,String(row.start_date));
 if(!master||!master.slots.length)return {status:"waiting"} as const;
 if(master.id===row.official_master_id)return {status:"linked"} as const;
 const semesterId=String(row.id);
 const effectiveFrom=[addDaysToDateString(today,1),master.effectiveFrom,String(row.start_date)].sort().at(-1)!;
 const result=await db.query<{subject_name_snapshot:string;day_of_week:number;start_time:string;end_time:string;class_type:string;room:string|null;batch_section:string|null;color:string}>(`SELECT subject_name_snapshot,day_of_week,start_time::text,end_time::text,class_type,room,batch_section,color FROM weekly_class_slots WHERE user_id=$1 AND semester_id=$2 AND timetable_version_id=(SELECT id FROM timetable_versions WHERE user_id=$1 AND semester_id=$2 AND effective_from <= $3 ORDER BY effective_from DESC,version_number DESC LIMIT 1) ORDER BY id`,[userId,semesterId,effectiveFrom]);
 const personal:ReviewSlot[]=result.rows.map(s=>({subjectName:s.subject_name_snapshot,dayOfWeek:s.day_of_week,startTime:s.start_time.slice(0,5),endTime:s.end_time.slice(0,5),classType:s.class_type,room:s.room,batchSection:s.batch_section}));
 const baseline=row.official_master_id?await lookupOfficialBaseline(key.data,String(row.start_date),String(row.official_master_id)):null;
 const personalSlots=z.array(weeklySlotInputSchema).safeParse(personal.map((s,i)=>({...s,color:result.rows[i].color})));
 const merged=baseline&&personalSlots.success?mergeTimetableDays(baseline,personalSlots.data,master.slots):null;
 const mergeAvailable=!!merged&&!merged.conflicts.length&&merged.slots.length>0;
 const future=await db.query("SELECT id FROM timetable_versions WHERE user_id=$1 AND semester_id=$2 AND effective_from >= $3 LIMIT 1",[userId,semesterId,effectiveFrom]);
 const impact=await previewTimetableReconciliation(db,userId,semesterId,effectiveFrom);
 const blocked=Boolean(future.rows.length||impact.markedAttendanceCount||impact.extraClassesCount);
 const reviewToken=createHash("sha256").update(JSON.stringify([userId,semesterId,key.data,row.official_master_id,effectiveFrom,master.id,master.slots,baseline,result.rows,impact,future.rows])).digest("hex");
 return {status:"review" as const,semesterId,master,effectiveFrom,reviewToken,blocked,merged,mergeAvailable,...compareTimetables(personal,master.slots)};
}
export async function GET(req:NextRequest){
 try{
  const auth=await requireAuthenticatedUser(req);
  requireExpectedAccount(req,auth.userId);
  const review=await loadReview(getDb(),auth.userId);
  const body=review.status==="review"?{status:review.status,effectiveFrom:review.effectiveFrom,reviewToken:review.reviewToken,blocked:review.blocked,mergeAvailable:review.mergeAvailable,conflictDays:review.merged?.conflicts??[],unchanged:review.unchanged,personalOnly:review.personalOnly,officialOnly:review.officialOnly}:review;
  return NextResponse.json(body,{headers:privateHeaders(auth.userId)});
 }catch(e){return handleApiError(e);}
}
export async function POST(req:NextRequest){
 try{
  const auth=await requireAuthenticatedUser(req);
  const input=z.object({reviewToken:z.string().regex(/^[a-f0-9]{64}$/),choice:z.enum(["official","merge"])}).parse(await req.json());
  await getDb().transaction(async tx=>{
   const review=await loadReview(tx,auth.userId,true);
   if(review.status!=="review"||review.reviewToken!==input.reviewToken)throw new DomainError("Timetable changed. Review the latest version before applying.",409,"STALE_OFFICIAL_REVIEW");
   if(review.blocked)throw new DomainError("Future timetable versions, marked attendance or extra classes require manual review.",409,"OFFICIAL_REVIEW_BLOCKED");
   if(input.choice==="merge"&&(!review.mergeAvailable||!review.merged))throw new DomainError("Safe merge is unavailable. Review conflicting days first.",409,"OFFICIAL_MERGE_CONFLICT");
   const slots=input.choice==="merge"?review.merged!.slots:review.master.slots;
   await saveTimetableVersion({query:tx.query.bind(tx),transaction:fn=>fn(tx)},auth.userId,{semesterId:review.semesterId,effectiveFrom:review.effectiveFrom,slots,label:(input.choice==="merge"?"Merged ":"Official ")+review.master.id});
   await tx.query("UPDATE semesters SET official_master_id=$2,updated_at=now() WHERE id=$1 AND user_id=$3",[review.semesterId,review.master.id,auth.userId]);
  });
  return NextResponse.json({ok:true},{headers:privateHeaders(auth.userId)});
 }catch(e){return handleApiError(e);}
}
