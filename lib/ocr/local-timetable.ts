import type { OcrExtractionResponse, OcrSlot } from "./provider";

const DAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const normalize = (s: string) => s.normalize("NFKC").toUpperCase().replace(/[‐-—−]/g, "-").replace(/\s+/g, " ").replace(/\s*-\s*/g, "-").trim();
type Word = { text: string; x: number; y: number; w: number; h: number; confidence: number };

function words(tsv: string): Word[] {
  return tsv.split("\n").slice(1).flatMap(line => {
    const p = line.split("\t");
    if (p[0] !== "5" || !p[11]?.trim()) return [];
    return [{ text: p[11].trim(), x: Number(p[6]), y: Number(p[7]), w: Number(p[8]), h: Number(p[9]), confidence: Number(p[10]) }];
  });
}

function runs(length: number, test: (i: number) => boolean): number[] {
  const result: number[] = [];
  for (let i = 0; i < length; i++) {
    if (!test(i)) continue;
    const start = i;
    while (i + 1 < length && test(i + 1)) i++;
    result.push(Math.round((start + i) / 2));
  }
  return result;
}

function fail(message = "Local OCR could not verify the complete timetable grid. Try a clearer, straight photo or select the daily tables manually."): never {
  throw new Error(message);
}

export type GridPoint = { x: number; y: number };
export type DailyGrid = [GridPoint, GridPoint, GridPoint, GridPoint];

// Invert the same bilinear mapping used by rectify, rather than assuming
// the selected header lies on a horizontal top edge.
export function gridColumnPosition(grid: DailyGrid, point: GridPoint): number {
  const [a,b,c,d] = grid;
  let u=0.5, v=0.1;
  for(let i=0;i<12;i++) {
    const x=(1-v)*((1-u)*a.x+u*b.x)+v*((1-u)*d.x+u*c.x)-point.x;
    const y=(1-v)*((1-u)*a.y+u*b.y)+v*((1-u)*d.y+u*c.y)-point.y;
    if(Math.hypot(x,y)<1e-7) break;
    const xu=(1-v)*(b.x-a.x)+v*(c.x-d.x), yu=(1-v)*(b.y-a.y)+v*(c.y-d.y);
    const xv=(1-u)*(d.x-a.x)+u*(c.x-b.x), yv=(1-u)*(d.y-a.y)+u*(c.y-b.y);
    const det=xu*yv-xv*yu;
    if(Math.abs(det)<1e-10) return fail("Invalid table outline.");
    u-=(x*yv-y*xv)/det; v-=(xu*y-yu*x)/det;
  }
  if(!Number.isFinite(u)||!Number.isFinite(v)||u<=0||u>=1||v<0||v>1) return fail("Select a course header inside the table.");
  return u;
}

async function withDeadline<T>(task: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([task,new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>reject(new Error("Local OCR timed out. Try a clearer image or manual table selection.")),Math.max(1,ms));
    })]);
  } finally { if(timer!==undefined) clearTimeout(timer); }
}

/** Rectify a manually outlined table, using normalized image coordinates. */
function rectify(source: HTMLCanvasElement, corners: DailyGrid): HTMLCanvasElement {
  const [tl,tr,br,bl] = corners.map(p => ({ x:p.x*source.width, y:p.y*source.height }));
  const dist = (a: GridPoint,b: GridPoint) => Math.hypot(a.x-b.x,a.y-b.y);
  const width = Math.round(Math.max(dist(tl,tr),dist(bl,br)));
  const height = Math.round(Math.max(dist(tl,bl),dist(tr,br)));
  if (width < 100 || height < 40 || tr.x <= tl.x || br.x <= bl.x || bl.y <= tl.y || br.y <= tr.y) return fail("Invalid table corners. Select top-left, top-right, bottom-right, bottom-left.");
  const out = document.createElement("canvas");
  out.width=width; out.height=height;
  const src=source.getContext("2d")!.getImageData(0,0,source.width,source.height);
  const ctx=out.getContext("2d")!;
  const dst=ctx.createImageData(width,height);
  for(let y=0;y<height;y++) {
    const v=y/(height-1);
    for(let x=0;x<width;x++) {
      const u=x/(width-1);
      const sx=Math.max(0,Math.min(source.width-1,Math.round((1-v)*((1-u)*tl.x+u*tr.x)+v*((1-u)*bl.x+u*br.x))));
      const sy=Math.max(0,Math.min(source.height-1,Math.round((1-v)*((1-u)*tl.y+u*tr.y)+v*((1-u)*bl.y+u*br.y))));
      const i=(y*width+x)*4,j=(sy*source.width+sx)*4;
      dst.data[i]=src.data[j]; dst.data[i+1]=src.data[j+1]; dst.data[i+2]=src.data[j+2]; dst.data[i+3]=255;
    }
  }
  ctx.putImageData(dst,0,0);
  return out;
}

/** Estimate horizontal grid tilt separately for each day. */
function deskewDay(source: HTMLCanvasElement, top: number, bottom: number): HTMLCanvasElement {
  const w=source.width, h=bottom-top;
  if (h<40) return fail();
  const data=source.getContext("2d")!.getImageData(0,top,w,h).data;
  let bestSlope=0, bestScore=-1;
  for(let k=-12;k<=12;k++) {
    const slope=k*0.004;
    const projection=new Uint32Array(h+Math.ceil(w*0.1)+4);
    const offset=Math.ceil(w*0.05)+1;
    for(let x=0;x<w;x+=5) for(let y=0;y<h;y+=2) {
      if(data[(y*w+x)*4]<128) projection[Math.round(y-slope*(x-w/2))+offset]++;
    }
    const score=Array.from(projection).sort((a,b)=>b-a).slice(0,16).reduce((sum,n)=>sum+n*n,0);
    if(score>bestScore) {bestScore=score;bestSlope=slope;}
  }
  const margin=Math.ceil(w*0.025)+4;
  const out=document.createElement("canvas");
  out.width=w;out.height=h+margin*2;
  const ctx=out.getContext("2d")!;
  ctx.fillStyle="white";ctx.fillRect(0,0,w,out.height);
  ctx.setTransform(1,-bestSlope,0,1,0,margin+bestSlope*w/2);
  ctx.drawImage(source,0,top,w,h,0,0,w,h);
  ctx.resetTransform();
  return out;
}

export function parseLocalTimeRange(text: string, previous: number | null): [number, number] {
  const matches = [...text.matchAll(/\b(\d{1,2})\s*[:.]\s*(\d{2})\s*(AM|PM)?\b/gi)];
  if (matches.length !== 2) return fail();
  let last = previous;
  const times = matches.map(m => {
    let h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59 || (m[3] && (h < 1 || h > 12))) return fail();
    if (m[3]) h = h % 12 + (m[3].toUpperCase() === "PM" ? 12 : 0);
    let value = h * 60 + min;
    // This importer supports daytime college grids. Infer the noon transition
    // only from chronological printed rows, never from a fixed slot template.
    if (!m[3] && last !== null && value < last && h < 12) value += 720;
    if (last === null && (value < 7 * 60 || value > 12 * 60)) return fail();
    if (last !== null && value < last || value > 20 * 60) return fail();
    last = value;
    return value;
  });
  if (times[1] <= times[0] || times[1] - times[0] > 180) return fail();
  return [times[0], times[1]];
}
const hhmm = (n: number) => String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0");

/** Strict local attempt. Unverified grids are rejected; no external AI service is used. */
export async function extractLocalTimetable(file: File, course: string, progress?: (message: string) => void, grids?: DailyGrid[], selectedColumns?: number[]): Promise<OcrExtractionResponse> {
  const { createWorker, PSM } = await import("tesseract.js");
  progress?.("Preparing image locally...");
  const bitmap = await createImageBitmap(file);
  if(bitmap.width*bitmap.height>48_000_000) {
    bitmap.close();
    return fail("Image resolution exceeds 48 megapixels. Resize the photo before importing.");
  }
  let canvas = document.createElement("canvas");
  // Preserve more small timetable text on high-resolution photos while
  // bounding the working canvas to 8 million pixels (about 32 MB RGBA).
  const scale = Math.min(2.5, 4200 / Math.max(bitmap.width, bitmap.height),
    Math.sqrt(8_000_000 / (bitmap.width * bitmap.height)));
  canvas.width = Math.max(1, Math.floor(bitmap.width * scale));
  canvas.height = Math.max(1, Math.floor(bitmap.height * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  try {
    if (!ctx) return fail("Not enough image processing memory. Try a smaller photo.");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
  if (!ctx) return fail();
  const original = canvas;
  let w = canvas.width, h = canvas.height;
  const image = ctx.getImageData(0, 0, w, h);
  const gray = new Uint8Array(w * h);
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) {
    const p = i * 4;
    gray[i] = Math.round((image.data[p] * 299 + image.data[p+1] * 587 + image.data[p+2] * 114) / 1000);
    hist[gray[i]]++;
  }
  let background = 255, count = 0;
  for (let i = 255; i >= 0; i--) { count += hist[i]; if (count >= gray.length * 0.45) { background = i; break; } }
  const threshold = Math.max(55, background - 45);
  let dark: (x: number, y: number) => boolean;
  for (let i = 0; i < gray.length; i++) {
    const v = Math.max(0, Math.min(255, (gray[i] - threshold) * 3 + 128));
    image.data[i*4] = image.data[i*4+1] = image.data[i*4+2] = v;
  }
  ctx.putImageData(image, 0, 0);
  progress?.("Loading local OCR engine...");
  const deadline = Date.now() + 180000;
  const pendingWorker = createWorker("eng");
  let worker: Awaited<typeof pendingWorker>;
  try { worker = await withDeadline(pendingWorker, 45000); }
  catch(error) {
    void pendingWorker.then(w=>w.terminate()).catch(()=>undefined);
    original.width=original.height=0;
    throw error;
  }
  try {
    async function read(x: number, y: number, width: number, height: number, mode: typeof PSM[keyof typeof PSM]) {
      if (Date.now() > deadline || width < 5 || height < 5) return fail();
      const crop = document.createElement("canvas");
      const zoom = Math.max(1, Math.min(3, 100 / height));
      crop.width = Math.ceil(width * zoom) + 12;
      crop.height = Math.ceil(height * zoom) + 12;
      const c = crop.getContext("2d");
      if (!c) return fail();
      c.fillStyle = "white"; c.fillRect(0, 0, crop.width, crop.height);
      c.drawImage(canvas, x, y, width, height, 6, 6, width * zoom, height * zoom);
      try {
        await withDeadline(worker.setParameters({ tessedit_pageseg_mode: mode }), deadline-Date.now());
        const { data } = await withDeadline(worker.recognize(crop, {}, { text: true, tsv: true }), deadline-Date.now());
        return { text: data.text.trim(), confidence: data.confidence, words: words(data.tsv ?? "").map(v => ({...v, x: x + (v.x-6)/zoom, y: y+(v.y-6)/zoom, w:v.w/zoom,h:v.h/zoom})) };
      } finally { crop.width = crop.height = 0; }
    }
    if (grids && grids.length !== 6) return fail("Select all six daily tables.");
    // Day headings are centered on this college format. Limit overview OCR
    // to the heading strip; subject extraction uses only verified cells.
    const overview = grids ? null : await read(Math.floor(w*0.35), 0, Math.floor(w*0.30), h, PSM.SPARSE_TEXT);
    const headings = overview ? DAYS.map(day => {
      const hits = overview.words.filter(v => normalize(v.text) === day && v.confidence >= 70);
      if (hits.length !== 1) return fail();
      return hits[0];
    }) : [];
    if (headings.some((v,i) => i > 0 && v.y <= headings[i-1].y)) return fail();
    const slots: OcrSlot[] = [];
    const dayCoverage: NonNullable<OcrExtractionResponse["dayCoverage"]> = [];
    for (let d = 0; d < 6; d++) {
      progress?.("Reading " + DAYS[d] + " locally...");
      if (canvas !== original) canvas.width = canvas.height = 0;
      if (grids) {
        if (d > 0 && Math.min(grids[d][0].y,grids[d][1].y) < Math.min(grids[d-1][3].y,grids[d-1][2].y)) return fail("Daily table outlines overlap or are out of order.");
        canvas = rectify(original, grids[d]);
      } else {
        const start = Math.max(0, Math.floor(headings[d].y + headings[d].h));
        const end = d < 5 ? Math.floor(headings[d+1].y) : original.height;
        canvas = deskewDay(original,start,end);
      }
      w=canvas.width; h=canvas.height;
      const pixels=canvas.getContext("2d")!.getImageData(0,0,w,h).data;
      dark=(x,y)=>pixels[(y*w+x)*4]<128;
      const top = 0, bottom = h;
      const horizontal = runs(bottom-top, j => {
        let n = 0;
        for (let x = 0; x < w; x += 2) if (dark(x,top+j)) n++;
        return n >= w * 0.30;
      }).map(y => y+top);
      if (horizontal.length < 5 || horizontal.length > 24) return fail();
      // Require continuous outer table edges across every detected row.
      // Missing horizontal separators must not silently combine class cells.
      const [a,b] = horizontal;
      if (b-a < 8) return fail();
      const vertical = runs(w, x => {
        let n = 0;
        for (let y = a+2; y < b-2; y++) if (dark(x,y)) n++;
        return n >= (b-a-4)*0.85;
      });
      if (vertical.length < 3 || vertical.length > 30 || vertical.some((v,i) => i > 0 && v-vertical[i-1] < 15)) return fail();
      // Cross-check global row detection against the TIME column, where
      // each printed period must have its own separator.
      const left=vertical[0]+4, right=vertical[1]-4;
      const timeRules=runs(h,y=>{
        let hits=0;
        for(let x=left;x<right;x++) if(dark(x,y)) hits++;
        return hits>=0.8*(right-left);
      });
      if(timeRules.some(y=>y>=a && !horizontal.some(rule=>Math.abs(rule-y)<=4))) return fail(DAYS[d]+": a time row separator could not be matched to the grid.");
      const header = await read(vertical[0]+2,a+2,vertical[vertical.length-1]-vertical[0]-4,b-a-4,PSM.SPARSE_TEXT);
      const labels = vertical.slice(0,-1).map((x,i) => {
        const ws = header.words.filter(v => v.x+v.w/2 > x && v.x+v.w/2 < vertical[i+1]);
        return { text: normalize(ws.map(v=>v.text).join(" ")), confidence: Math.min(...ws.map(v=>v.confidence)) };
      });
      if (labels[0].text !== "TIME" || labels[0].confidence < 70) return fail();
      const selectedX = selectedColumns?.[d];
      const matches = selectedX !== undefined ? vertical.slice(0,-1).flatMap((x,i) => selectedX*w > x && selectedX*w < vertical[i+1] ? [i] : []) : labels.flatMap((v,i) => v.text === normalize(course) && v.confidence >= 80 ? [i] : []);
      if (matches.length !== 1 || matches[0] === 0) return fail(DAYS[d] + ": exact course header " + course + " could not be verified. Check the table outline or use a clearer image.");
      const col = matches[0];
      const pad = 3;
      // Independently re-read the isolated header. Never rely on the index
      // or a substring match from the full header OCR.
      const exactHeader = await read(vertical[col]+pad,a+pad,vertical[col+1]-vertical[col]-2*pad,b-a-2*pad,PSM.SINGLE_LINE);
      if (normalize(exactHeader.text) !== normalize(course) || exactHeader.confidence < 70) return fail(DAYS[d] + ": selected course header could not be confirmed.");
      const outerEdge = (x:number,y:number,end:number) => {
        let hits=0;
        for(let yy=y+3;yy<end-3;yy++) if([-3,-2,-1,0,1,2,3].some(dx=>x+dx>=0&&x+dx<w&&dark(x+dx,yy))) hits++;
        return hits/Math.max(1,end-y-6)>=0.7;
      };
      let previous: number | null = null;
      for (let i = 1; i < horizontal.length-1; i++) {
        const y = horizontal[i], end = horizontal[i+1];
        if (end-y < 10 || !outerEdge(vertical[0],y,end) || !outerEdge(vertical[vertical.length-1],y,end)) return fail(DAYS[d]+": incomplete row boundaries.");
        const time = await read(vertical[0]+pad,y+pad,vertical[1]-vertical[0]-2*pad,end-y-2*pad,PSM.SINGLE_BLOCK);
        if (time.confidence < 65) return fail();
        const [start,finish] = parseLocalTimeRange(time.text,previous);
        previous = finish;
        // Recess rows have merged cells. Confirm the printed recess label.
        const boundary = (x: number) => {
          let n=0;
          for(let yy=y+pad;yy<end-pad;yy++) if ([-2,-1,0,1,2].some(dx=>x+dx>=0 && x+dx<w && dark(x+dx,yy))) n++;
          return n/(end-y-2*pad) >= 0.7;
        };
        if (!boundary(vertical[col]) || !boundary(vertical[col+1])) {
          // Only a genuinely merged row may be treated as recess.
          if (vertical.slice(2,-1).some(boundary)) return fail(DAYS[d] + ": uncertain column boundaries at " + hhmm(start));
          const left = Math.floor(vertical[1] + (vertical[vertical.length-1]-vertical[1])*0.25);
          const width = Math.floor((vertical[vertical.length-1]-vertical[1])*0.50);
          const row = await read(left,y+pad,width,end-y-2*pad,PSM.SINGLE_LINE);
          if (!/^(RECESS|LUNCH|BREAK)$/i.test(row.text.trim()) || row.confidence < 75) return fail();
          continue;
        }
        const x = vertical[col]+pad, cw = vertical[col+1]-vertical[col]-2*pad, ch = end-y-2*pad;
        let ink = 0;
        for(let yy=y+pad;yy<end-pad;yy++) for(let xx=x;xx<x+cw;xx++) if(dark(xx,yy)) ink++;
        if (ink < cw*ch*0.001) continue;
        const cell = await read(x,y+pad,cw,ch,PSM.SINGLE_BLOCK);
        const subject = cell.text.replace(/\s+/g," ").trim();
        if (cell.confidence < 65 || !/^[A-Z0-9][A-Z0-9 .&/()_-]{1,79}$/i.test(subject)) return fail(DAYS[d] + ": unreadable class at " + hhmm(start) + ". Use a sharper image.");
        const batchMatch=subject.match(/\bBATCH\s*[-:]?\s*([A-Z]|[1-9][0-9]?)\b/i);
        const batchSection=batchMatch ? batchMatch[1].toUpperCase() : null;
        const practical = /\bLAB\b|\bPRACTICAL\b/i.test(subject);
        const last = slots[slots.length-1];
        if (practical && last?.dayOfWeek === d+1 && last.subjectName === subject && last.batchSection === batchSection && last.endTime === hhmm(start)) last.endTime = hhmm(finish);
        else slots.push({ subjectName: subject, dayOfWeek:d+1, startTime:hhmm(start), endTime:hhmm(finish), classType:practical?"practical":"theory", room:null,batchSection,uncertain:true,note:"Local OCR: compare this subject and time with the original image." });
      }
      if (previous === null) return fail();
      dayCoverage.push({dayOfWeek:d+1,classCount:slots.filter(slot=>slot.dayOfWeek===d+1).length,matchedCourseLabel:normalize(course)});
    }
    if (!slots.length) return fail();
    return { configured:true,provider:"local",courseLabel:normalize(course),dayCoverage,slots,discardedCount:0,invalidCount:0,rejectedSlots:[],batchesDetected:[...new Set(slots.flatMap(slot=>slot.batchSection ? [slot.batchSection] : []))],warnings:[] };
  } finally {
    try { await withDeadline(worker.terminate(), 3000).catch(()=>undefined); }
    finally {
      canvas.width = canvas.height = 0;
      original.width = original.height = 0;
    }
  }
}
