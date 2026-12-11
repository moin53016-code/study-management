import {describe,it,expect} from "vitest";
import {officialRetryDelay} from "@/lib/official-timetable/retry-policy";
describe("official sync retry",()=>{it("backs off and caps at five minutes",()=>expect([1,2,3,4,5,10].map(officialRetryDelay)).toEqual([30000,60000,120000,240000,300000,300000]));});
