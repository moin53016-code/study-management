import {NextRequest,NextResponse} from "next/server";
import {requireAuthenticatedUser,handleApiError} from "@/lib/auth/require-user";
import {privateHeaders} from "@/lib/auth/account-binding";
import {getDb} from "@/lib/db/client";
import {activatePendingOfficial,syncOfficialSemester} from "@/lib/official-timetable/student-sync";
export const dynamic="force-dynamic";
export async function POST(req:NextRequest){
 try{
  const auth=await requireAuthenticatedUser(req),db=getDb();
  const active=async()=> (await db.query<{id:string}>("SELECT id FROM semesters WHERE user_id=$1 AND status='active' LIMIT 1",[auth.userId])).rows[0];
  let row=await active();
  let status:string;
  if(!row){await activatePendingOfficial(db,auth.userId);row=await active();status=row?"updated":"waiting";}
  else status=(await syncOfficialSemester(db,auth.userId,row.id))??"waiting";
  return NextResponse.json({status},{headers:privateHeaders(auth.userId)});
 }catch(e){return handleApiError(e);}
}
