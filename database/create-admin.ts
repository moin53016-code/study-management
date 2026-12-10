import {randomBytes,scryptSync} from "node:crypto";
import {Pool} from "pg";
async function main(){
 const connectionString=process.env.ADMIN_DATABASE_URL?.trim();
 const email=process.env.ADMIN_BOOTSTRAP_EMAIL?.trim().toLowerCase();
 const password=process.env.ADMIN_BOOTSTRAP_PASSWORD;
 if(!connectionString||!email||!password||password.length<16||password.length>256||!/^\S+@\S+\.\S+$/.test(email))throw new Error("Configure admin database, valid email and password of 16–256 characters.");
 if(!process.env.DATABASE_URL)throw new Error("Student DATABASE_URL required for isolation check.");
 const url=new URL(connectionString),student=new URL(process.env.DATABASE_URL);
 if(url.hostname.replace("-pooler.",".")===student.hostname.replace("-pooler.",".")&&url.pathname===student.pathname)throw new Error("Separate database required.");
 const pool=new Pool({connectionString,max:1,connectionTimeoutMillis:10000,ssl:["localhost","127.0.0.1","[::1]"].includes(url.hostname)?undefined:{rejectUnauthorized:true}});
 try{
 const check=await pool.query("SELECT to_regclass('public.admin_accounts') AS admins,to_regclass('public.profiles') AS profiles");
 if(!check.rows[0]?.admins||check.rows[0]?.profiles)throw new Error("Run admin migration on separate database first.");
 const salt=randomBytes(16).toString("hex");
 const hash=scryptSync(password,salt,64).toString("hex");
 const result=await pool.query("INSERT INTO admin_accounts(email,password_hash) VALUES($1,$2) ON CONFLICT(email) DO NOTHING RETURNING id",[email,salt+":"+hash]);
 console.log(result.rowCount?"Admin account created.":"Account already exists; password unchanged.");
 }finally{await pool.end();}
}
main().catch(()=>{console.error("Admin provisioning failed. Check database configuration and bootstrap credentials.");process.exitCode=1;});
