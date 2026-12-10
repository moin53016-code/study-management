import "server-only";
import { Pool } from "pg";
import { createPoolDbClient, type DbClient } from "@/lib/db/client";
let reader:DbClient|undefined;
export function getOfficialReaderDb():DbClient {
 if(reader)return reader;
 const connectionString=process.env.OFFICIAL_TIMETABLE_DATABASE_URL;
 if(!connectionString||connectionString===process.env.DATABASE_URL||connectionString===process.env.ADMIN_DATABASE_URL)throw new Error("Restricted OFFICIAL_TIMETABLE_DATABASE_URL required");
 if(decodeURIComponent(new URL(connectionString).username)!=="study_official_reader")throw new Error("Use the dedicated official timetable reader role");
 reader=createPoolDbClient(new Pool({connectionString,max:3,connectionTimeoutMillis:5000,idleTimeoutMillis:30000,ssl:connectionString.includes("localhost")?undefined:{rejectUnauthorized:true}}));
 return reader;
}
