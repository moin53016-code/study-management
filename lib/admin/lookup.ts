import "server-only";
import {getAdminDb} from "./db";
import {chooseMaster,type AcademicKey,type MasterVersion} from "./academic";
import {weeklySlotInputSchema} from "@/lib/validation/schemas";
import {z} from "zod";
export async function lookupOfficial(key:AcademicKey, date:string, semesterStart?:string){
 const result=await getAdminDb().query<{id:string;batch:"A"|"B"|"Both";effective_from:string;semester_start:string;version:string;replace_specific:boolean;slots:unknown}>("SELECT id,batch,effective_from::text,semester_start::text,version,replace_specific,slots FROM master_timetable_versions WHERE department=$1 AND course=$2 AND semester=$3 AND batch IN ($4,'Both') AND ($5::date IS NULL OR semester_start=$5::date) ORDER BY semester_start DESC,version DESC",[key.department,key.course,key.semester,key.batch,semesterStart??null]);
 const cycle=semesterStart??result.rows[0]?.semester_start;
 const versions=result.rows.filter(r=>r.semester_start===cycle).map(r=>({id:r.id,batch:r.batch,effectiveFrom:r.effective_from,semesterStart:r.semester_start,version:Number(r.version),replaceSpecific:r.replace_specific,slots:r.slots}));
 const chosen=chooseMaster(versions,key.batch,date)??(versions.length&&cycle&&date<cycle?chooseMaster(versions,key.batch,cycle):undefined);
 if(!chosen)return null;
 const slots=z.array(weeklySlotInputSchema).parse(chosen.slots).filter(s=>!s.batchSection||["BOTH","ALL",key.batch,"BATCH "+key.batch].includes(s.batchSection.trim().toUpperCase()));
 return {...chosen,slots};
}
