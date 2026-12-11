/** Conservative initial link: no personal schedule or historical occurrences may be replaced. */
export function initialLinkEffectiveDate(input:{today:string;tomorrow:string;semesterStart:string;masterStart:string;masterEffective:string;hasSchedule:boolean}):string|null {
 if(input.hasSchedule||input.semesterStart!==input.masterStart)return null;
 return [input.tomorrow,input.semesterStart,input.masterEffective].sort().at(-1)??null;
}
