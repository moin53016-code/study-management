import { NextRequest } from "next/server";
import { adminIdentity, adminJson, sameOrigin } from "@/lib/admin/auth";
import { getAdminDb } from "@/lib/admin/db";
import { masterInput } from "@/lib/admin/academic";
export const runtime="nodejs";
export async function GET(req:NextRequest){try{if(!await adminIdentity(req))return adminJson({error:"Unauthorized"},401);const result=await getAdminDb().query("SELECT id,department,course,semester,batch,semester_start::text,effective_from::text,version,slots,replace_specific FROM master_timetable_versions ORDER BY version DESC LIMIT 500");return adminJson({timetables:result.rows});}catch{return adminJson({error:"Admin service unavailable"},503);}}
export async function POST(req:NextRequest){try{
 if(!sameOrigin(req))return adminJson({error:"Forbidden"},403);
 const admin=await adminIdentity(req);if(!admin)return adminJson({error:"Unauthorized"},401);
 const parsed=masterInput.safeParse(await req.json());if(!parsed.success)return adminJson({error:parsed.error.issues[0].message},400);
 const v=parsed.data;
 const result=await getAdminDb().transaction(async tx=>{
 await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))",[JSON.stringify([v.department,v.course,v.semester,v.semesterStart])]);
 const row=await tx.query<{id:string}>("INSERT INTO master_timetable_versions(department,course,semester,batch,semester_start,effective_from,slots,replace_specific,created_by) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9) RETURNING id",[v.department,v.course,v.semester,v.batch,v.semesterStart,v.effectiveFrom,JSON.stringify(v.slots),v.batch==="Both"&&v.replaceSpecific,admin.id]);
 await tx.query("INSERT INTO admin_audit_logs(admin_id,action,target) VALUES($1,'publish_timetable',$2)",[admin.id,row.rows[0].id]);return row.rows[0];
 });return adminJson(result,201);
 }catch{return adminJson({error:"Admin service unavailable"},503);}}
