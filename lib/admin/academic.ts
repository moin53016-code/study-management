import { z } from "zod";
import { weeklySlotInputSchema } from "@/lib/validation/schemas";

export const shortCode = z.string().transform(v => v.normalize("NFKC").trim().toUpperCase()).pipe(z.string().min(1).max(24).regex(/^[A-Z0-9]+(?:[- ][A-Z0-9]+)*$/, "Use a short academic code"));
export const academicKey = z.object({ department: shortCode, course: shortCode, semester: z.number().int().min(1).max(8), batch: z.enum(["A","B"]) });
export const masterKey = academicKey.extend({ batch: z.enum(["A","B","Both"]) });
export const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => { const d = new Date(v+"T00:00:00Z"); return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === v; }, "Invalid calendar date");
export const masterInput = masterKey.extend({ semesterStart: calendarDate, effectiveFrom: calendarDate, slots: z.array(weeklySlotInputSchema).min(1).max(500), replaceSpecific: z.boolean().default(false) }).superRefine((v,ctx)=>{
 if(v.effectiveFrom<v.semesterStart) ctx.addIssue({code:"custom",path:["effectiveFrom"],message:"Effective date cannot precede semester start"});
 for(const [i,s] of v.slots.entries()){
 if(s.dayOfWeek<1||s.dayOfWeek>6)ctx.addIssue({code:"custom",path:["slots",i],message:"Only Monday through Saturday are supported"});
 const tag=normalizeBatch(s.batchSection);
 if(tag===undefined||(v.batch!=="Both"&&tag!==null&&tag!==v.batch))ctx.addIssue({code:"custom",path:["slots",i,"batchSection"],message:"Use A, B or Both and match the selected batch"});
 }
 for(const batch of (v.batch==="Both"?["A","B"] as const:[v.batch])){
 const slots=v.slots.filter(s=>appliesToBatch(s.batchSection,batch));
 if(!slots.length)ctx.addIssue({code:"custom",path:["slots"],message:"No classes for batch "+batch});
 for(let i=0;i<slots.length;i++)for(let j=i+1;j<slots.length;j++){const a=slots[i],b=slots[j];if(a.dayOfWeek===b.dayOfWeek&&a.startTime<b.endTime&&b.startTime<a.endTime)ctx.addIssue({code:"custom",path:["slots"],message:"Overlapping classes for batch "+batch+": "+a.subjectName+" / "+b.subjectName});}
 }
});
export type AcademicKey = z.infer<typeof academicKey>;
export type MasterInput = z.infer<typeof masterInput>;
export type MasterVersion = {id:string; batch:"A"|"B"|"Both"; effectiveFrom:string; semesterStart:string; version:number; replaceSpecific:boolean};
export function chooseMaster<T extends MasterVersion>(versions:T[],batch:"A"|"B",date:string):T|undefined {
 const eligible=versions.filter(v=>v.effectiveFrom<=date&&(v.batch===batch||v.batch==="Both")).sort((a,b)=>b.effectiveFrom.localeCompare(a.effectiveFrom)||b.version-a.version);
 const common=eligible.find(v=>v.batch==="Both");
 const specific=eligible.find(v=>v.batch===batch);
 if(common?.replaceSpecific&&specific&&common.effectiveFrom>=specific.effectiveFrom&&common.version>specific.version)return common;
 return specific??common;
}

export function normalizeBatch(value:string|null|undefined):"A"|"B"|null|undefined{const s=(value??"").trim().toUpperCase();if(["","BOTH","ALL","A+B","A/B"].includes(s))return null;if(["A","BATCH A"].includes(s))return "A";if(["B","BATCH B"].includes(s))return "B";return undefined;}
export function appliesToBatch(value:string|null|undefined,batch:"A"|"B"){const tag=normalizeBatch(value);return tag===null||tag===batch;}
