import { z } from "zod";
import { weeklySlotInputSchema } from "@/lib/validation/schemas";

export const shortCode = z.string().transform(v => v.normalize("NFKC").trim().toUpperCase()).pipe(z.string().min(1).max(24).regex(/^[A-Z0-9]+(?:[- ][A-Z0-9]+)*$/, "Use a short academic code"));
export const academicKey = z.object({ department: shortCode, course: shortCode, semester: z.number().int().min(1).max(8), batch: z.enum(["A","B"]) });
export const masterKey = academicKey.extend({ batch: z.enum(["A","B","Both"]) });
export const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => { const d = new Date(v+"T00:00:00Z"); return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === v; }, "Invalid calendar date");
export const masterInput = masterKey.extend({ semesterStart: calendarDate, effectiveFrom: calendarDate, slots: z.array(weeklySlotInputSchema).min(1).max(500), replaceSpecific: z.boolean().default(false) }).superRefine((v,ctx)=>{
 if(v.effectiveFrom<v.semesterStart) ctx.addIssue({code:"custom",path:["effectiveFrom"],message:"Effective date cannot precede semester start"});
 for(const s of v.slots) if(s.dayOfWeek<1||s.dayOfWeek>6) ctx.addIssue({code:"custom",path:["slots"],message:"Only Monday through Saturday are supported"});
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
