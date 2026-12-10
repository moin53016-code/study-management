import { NextRequest } from "next/server";
import { z } from "zod";
import { adminIdentity,adminJson,sameOrigin } from "@/lib/admin/auth";
import { getDb } from "@/lib/db/client";
export const runtime="nodejs";
export async function GET(req:NextRequest){try{
 if(!await adminIdentity(req))return adminJson({error:"Unauthorized"},401);
 const q=(req.nextUrl.searchParams.get("q")??"").trim().slice(0,80);
 const page=Math.max(0,Math.min(10000,Number(req.nextUrl.searchParams.get("page"))||0));
 const db=getDb();
 const result=await db.query("SELECT id,display_name,course,department,enabled FROM profiles WHERE ($1='' OR strpos(lower(display_name||' '||course||' '||coalesce(department,'')),lower($1))>0) ORDER BY display_name,id LIMIT 50 OFFSET $2",[q,Math.floor(page)*50]);
 const counts=await db.query("SELECT count(*)::int AS total,count(*) FILTER(WHERE enabled)::int AS active FROM profiles");
 return adminJson({users:result.rows,counts:counts.rows[0]});
 }catch{return adminJson({error:"User directory unavailable"},503);}}
export async function PATCH(req:NextRequest){try{
 if(!sameOrigin(req))return adminJson({error:"Forbidden"},403);
 const admin=await adminIdentity(req);if(!admin)return adminJson({error:"Unauthorized"},401);
 const p=z.object({id:z.string().uuid(),enabled:z.boolean()}).safeParse(await req.json());if(!p.success)return adminJson({error:"Invalid request"},400);
 const changed=await getDb().transaction(async tx=>{
 const r=await tx.query("UPDATE profiles SET enabled=$2,updated_at=now() WHERE id=$1 RETURNING id",[p.data.id,p.data.enabled]);
 if(!r.rows.length)return false;
 if(!p.data.enabled)await tx.query("UPDATE push_subscriptions SET is_active=false WHERE user_id=(SELECT auth_user_id FROM profiles WHERE id=$1)",[p.data.id]);
 await tx.query("INSERT INTO admin_account_actions(admin_id,target_profile_id,action) VALUES($1,$2,$3)",[admin.id,p.data.id,p.data.enabled?"reactivate":"deactivate"]);return true;
 });return changed?adminJson({ok:true}):adminJson({error:"User not found"},404);
 }catch{return adminJson({error:"Account action unavailable"},503);}}
