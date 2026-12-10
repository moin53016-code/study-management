import {NextRequest,NextResponse} from "next/server";
import {requireAuthenticatedUser,handleApiError} from "@/lib/auth/require-user";
import {privateHeaders} from "@/lib/auth/account-binding";
import {academicKey} from "@/lib/official-timetable/academic";
import {lookupOfficial} from "@/lib/official-timetable/lookup";
export async function GET(req:NextRequest){try{
 const auth=await requireAuthenticatedUser(req);
 const p=req.nextUrl.searchParams;
 const key=academicKey.parse({department:p.get("department"),course:p.get("course"),semester:Number(p.get("semester")),batch:p.get("batch")});
 const date=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 const master=await lookupOfficial(key,date);
 return NextResponse.json({master},{headers:privateHeaders(auth.userId)});
 }catch(e){return handleApiError(e);}}
