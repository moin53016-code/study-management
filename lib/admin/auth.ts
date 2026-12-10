import "server-only";
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "./db";
export const ADMIN_COOKIE="study_admin_session";
const hash=(s:string)=>createHash("sha256").update(s).digest("hex");
export function adminJson(body:unknown,status=200){return NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});}
export function sameOrigin(req:NextRequest){return req.headers.get("origin")===new URL(process.env.NEXT_PUBLIC_APP_URL||req.nextUrl.origin).origin&&req.headers.get("sec-fetch-site")!=="cross-site";}
export async function adminIdentity(req:NextRequest){
 const token=req.cookies.get(ADMIN_COOKIE)?.value;
 if(!token||!/^[a-f0-9]{64}$/.test(token))return null;
 const r=await getAdminDb().query<{id:string}>(`SELECT a.id FROM admin_sessions s JOIN admin_accounts a ON a.id=s.admin_id WHERE s.token_hash=$1 AND s.expires_at>now() AND a.enabled`,[hash(token)]);
 return r.rows[0]??null;
}
export async function loginAdmin(email:string,password:string){
 const db=getAdminDb();
 const attempt=await db.query<{attempts:number}>(`INSERT INTO admin_login_attempts(key,attempts,window_start) VALUES($1,1,now()) ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN admin_login_attempts.window_start<now()-interval '15 minutes' THEN 1 ELSE admin_login_attempts.attempts+1 END, window_start=CASE WHEN admin_login_attempts.window_start<now()-interval '15 minutes' THEN now() ELSE admin_login_attempts.window_start END RETURNING attempts`,[hash(email)]);
 if(attempt.rows[0].attempts>8)return null;
 const r=await db.query<{id:string;password_hash:string;enabled:boolean}>("SELECT id,password_hash,enabled FROM admin_accounts WHERE email=$1",[email]);
 const a=r.rows[0];const [salt,digest]=(a?.password_hash??"00000000000000000000000000000000:"+ "0".repeat(128)).split(":");
 if(!/^[a-f0-9]{32}$/.test(salt)||!/^[a-f0-9]{128}$/.test(digest))return null;
 const ok=timingSafeEqual(scryptSync(password,salt,64),Buffer.from(digest,"hex"));
 if(!ok||!a?.enabled)return null;
 const token=randomBytes(32).toString("hex");
 await db.transaction(async tx=>{await tx.query("DELETE FROM admin_login_attempts WHERE key=$1",[hash(email)]);await tx.query("INSERT INTO admin_sessions(token_hash,admin_id,expires_at) VALUES($1,$2,now()+interval '8 hours')",[hash(token),a.id]);});
 return token;
}
export async function logoutAdmin(req:NextRequest){const token=req.cookies.get(ADMIN_COOKIE)?.value;if(token)await getAdminDb().query("DELETE FROM admin_sessions WHERE token_hash=$1",[hash(token)]);}
