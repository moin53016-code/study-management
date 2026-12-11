import {NextRequest,NextResponse} from "next/server";
import {requireAuthenticatedUser,handleApiError} from "@/lib/auth/require-user";
import {privateHeaders} from "@/lib/auth/account-binding";
import {getDb} from "@/lib/db/client";
import {DomainError} from "@/lib/db/repositories";
import {academicKey} from "@/lib/official-timetable/academic";
export const dynamic="force-dynamic";
export async function GET(req:NextRequest){try{
 const auth=await requireAuthenticatedUser(req);
 const row=(await getDb().query("SELECT department,course,semester_number,batch,official_master_id FROM semesters WHERE user_id=$1 AND status='active' LIMIT 1",[auth.userId])).rows[0];
 const key=row?academicKey.safeParse({department:row.department,course:row.course,semester:row.semester_number,batch:row.batch}):null;
 return NextResponse.json({needsAcademicDetails:!!row&&!key?.success,officialLinked:!!row?.official_master_id},{headers:privateHeaders(auth.userId)});
 }catch(e){return handleApiError(e);}}
export async function POST(req:NextRequest){try{
 const auth=await requireAuthenticatedUser(req);
 const key=academicKey.parse(await req.json());
 await getDb().transaction(async tx=>{
 await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))",[auth.userId]);
 const row=(await tx.query("SELECT id,department,course,semester_number,batch FROM semesters WHERE user_id=$1 AND status='active' FOR UPDATE",[auth.userId])).rows[0];
 if(!row)throw new DomainError("No active semester",404);
 if(academicKey.safeParse({department:row.department,course:row.course,semester:row.semester_number,batch:row.batch}).success)throw new DomainError("Academic details already linked",409);
 await tx.query("UPDATE semesters SET department=$2,course=$3,semester_number=$4,batch=$5,updated_at=now() WHERE id=$1 AND user_id=$6",[row.id,key.department,key.course,key.semester,key.batch,auth.userId]);
 await tx.query("UPDATE profiles SET department=$2,course=$3,batch_section=$4,updated_at=now() WHERE auth_user_id=$1",[auth.userId,key.department,key.course,key.batch]);
 });
 return NextResponse.json({ok:true},{headers:privateHeaders(auth.userId)});
 }catch(e){return handleApiError(e);}}
