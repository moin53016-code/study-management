export function officialRetryDelay(failures:number):number {
 return Math.min(300000,30000*2**Math.max(0,Math.min(4,failures-1)));
}
