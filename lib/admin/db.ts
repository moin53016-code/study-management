import "server-only";
import { Pool } from "pg";
import { createPoolDbClient, type DbClient } from "@/lib/db/client";
let db:DbClient|undefined;
export function getAdminDb():DbClient {
 if(db)return db;
 const connectionString=process.env.ADMIN_DATABASE_URL;
 if(!connectionString||connectionString===process.env.DATABASE_URL)throw new Error("Separate ADMIN_DATABASE_URL required");
 db=createPoolDbClient(new Pool({connectionString,max:5,connectionTimeoutMillis:5000,ssl:connectionString.includes("localhost")?undefined:{rejectUnauthorized:true}}));
 return db;
}
