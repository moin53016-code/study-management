import { NextRequest } from "next/server";
import { z } from "zod";
import { ADMIN_COOKIE, adminIdentity, adminJson, loginAdmin, logoutAdmin, sameOrigin } from "@/lib/admin/auth";
export const runtime="nodejs";
export async function GET(req:NextRequest){try{return adminJson({authenticated:!!await adminIdentity(req)});}catch{return adminJson({error:"Admin service unavailable"},503);}}
export async function POST(req:NextRequest){
 try{
 if(!sameOrigin(req))return adminJson({error:"Forbidden"},403);
 const body=z.object({email:z.string().trim().email().max(254).transform(v=>v.toLowerCase()),password:z.string().min(1).max(256)}).safeParse(await req.json());
 if(!body.success)return adminJson({error:"Invalid credentials"},400);
 const token=await loginAdmin(body.data.email,body.data.password);
 if(!token)return adminJson({error:"Invalid credentials or too many attempts"},401);
 const response=adminJson({authenticated:true});
 response.cookies.set(ADMIN_COOKIE,token,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"strict",path:"/",maxAge:28800});
 return response;
 }catch{return adminJson({error:"Admin service unavailable"},503);}
}
export async function DELETE(req:NextRequest){try{if(!sameOrigin(req))return adminJson({error:"Forbidden"},403);await logoutAdmin(req);const response=adminJson({authenticated:false});response.cookies.delete(ADMIN_COOKIE);return response;}catch{return adminJson({error:"Admin service unavailable"},503);}}
