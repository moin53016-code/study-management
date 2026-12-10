import type { OcrExtractionResponse, OcrSlot } from "./provider";

const DAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const normalize = (s: string) => s.normalize("NFKC").toUpperCase().replace(/[‐-—−]/g, "-").replace(/\s*-\s*/g, "-").trim();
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

function fail(): never {
  throw new Error("Local OCR could not verify the complete timetable grid.");
}

function timeRange(text: string, previous: number | null): [number, number] {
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

/** Strict local attempt. Unverified grids fall back to the existing AI importer. */
export async function extractLocalTimetable(file: File, course: string, progress?: (message: string) => void): Promise<OcrExtractionResponse> {
  const { createWorker, PSM } = await import("tesseract.js");
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const scale = Math.min(2.5, 2600 / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) { bitmap.close(); return fail(); }
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const { width: w, height: h } = canvas;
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
  const dark = (x: number, y: number) => gray[y * w + x] < threshold;
  for (let i = 0; i < gray.length; i++) {
    const v = Math.max(0, Math.min(255, (gray[i] - threshold) * 3 + 128));
    image.data[i*4] = image.data[i*4+1] = image.data[i*4+2] = v;
  }
  ctx.putImageData(image, 0, 0);
  progress?.("Loading local OCR engine...");
  const worker = await createWorker("eng");
  const deadline = Date.now() + 90000;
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
      await worker.setParameters({ tessedit_pageseg_mode: mode });
      const { data } = await worker.recognize(crop, {}, { text: true, tsv: true });
      return { text: data.text.trim(), confidence: data.confidence, words: words(data.tsv ?? "").map(v => ({...v, x: x + (v.x-6)/zoom, y: y+(v.y-6)/zoom, w:v.w/zoom,h:v.h/zoom})) };
    }
    const overview = await read(0, 0, w, h, PSM.SPARSE_TEXT);
    const headings = DAYS.map(day => {
      const hits = overview.words.filter(v => normalize(v.text) === day && v.confidence >= 70);
      if (hits.length !== 1) return fail();
      return hits[0];
    });
    if (headings.some((v,i) => i > 0 && v.y <= headings[i-1].y)) return fail();
    const slots: OcrSlot[] = [];
    for (let d = 0; d < 6; d++) {
      progress?.("Reading " + DAYS[d] + " locally...");
      const top = Math.max(0, Math.floor(headings[d].y + headings[d].h));
      const bottom = d < 5 ? Math.floor(headings[d+1].y) : h;
      const horizontal = runs(bottom-top, j => {
        let n = 0;
        for (let x = 0; x < w; x += 2) if (dark(x,top+j)) n++;
        return n >= w * 0.30;
      }).map(y => y+top);
      if (horizontal.length < 5 || horizontal.length > 24) return fail();
      const [a,b] = horizontal;
      if (b-a < 8) return fail();
      const vertical = runs(w, x => {
        let n = 0;
        for (let y = a+2; y < b-2; y++) if (dark(x,y)) n++;
        return n >= (b-a-4)*0.85;
      });
      if (vertical.length < 3 || vertical.length > 30 || vertical.some((v,i) => i > 0 && v-vertical[i-1] < 15)) return fail();
      const header = await read(vertical[0]+2,a+2,vertical[vertical.length-1]-vertical[0]-4,b-a-4,PSM.SPARSE_TEXT);
      const labels = vertical.slice(0,-1).map((x,i) => {
        const ws = header.words.filter(v => v.x+v.w/2 > x && v.x+v.w/2 < vertical[i+1]);
        return { text: normalize(ws.map(v=>v.text).join(" ")), confidence: Math.min(...ws.map(v=>v.confidence)) };
      });
      if (labels[0].text !== "TIME" || labels[0].confidence < 70) return fail();
      const matches = labels.flatMap((v,i) => v.text === normalize(course) && v.confidence >= 80 ? [i] : []);
      if (matches.length !== 1 || matches[0] === 0) return fail();
      const col = matches[0];
      const pad = 3;
      let previous: number | null = null;
      for (let i = 1; i < horizontal.length-1; i++) {
        const y = horizontal[i], end = horizontal[i+1];
        if (end-y < 10) return fail();
        const time = await read(vertical[0]+pad,y+pad,vertical[1]-vertical[0]-2*pad,end-y-2*pad,PSM.SINGLE_BLOCK);
        if (time.confidence < 65) return fail();
        const [start,finish] = timeRange(time.text,previous);
        previous = finish;
        // Recess rows have merged cells. Confirm the printed recess label.
        const boundary = (x: number) => {
          let n=0;
          for(let yy=y+pad;yy<end-pad;yy++) if ([-2,-1,0,1,2].some(dx=>x+dx>=0 && x+dx<w && dark(x+dx,yy))) n++;
          return n/(end-y-2*pad) >= 0.7;
        };
        if (!boundary(vertical[col]) || !boundary(vertical[col+1])) {
          const row = await read(vertical[1]+pad,y+pad,vertical[vertical.length-1]-vertical[1]-2*pad,end-y-2*pad,PSM.SINGLE_LINE);
          if (!/^(RECESS|LUNCH|BREAK)$/i.test(row.text.trim()) || row.confidence < 75) return fail();
          continue;
        }
        const x = vertical[col]+pad, cw = vertical[col+1]-vertical[col]-2*pad, ch = end-y-2*pad;
        let ink = 0;
        for(let yy=y+pad;yy<end-pad;yy++) for(let xx=x;xx<x+cw;xx++) if(dark(xx,yy)) ink++;
        if (ink < cw*ch*0.001) continue;
        const cell = await read(x,y+pad,cw,ch,PSM.SINGLE_BLOCK);
        const subject = cell.text.replace(/\s+/g," ").trim();
        if (cell.confidence < 80 || !/^[A-Z0-9][A-Z0-9 .&/()_-]{1,79}$/i.test(subject)) return fail();
        const practical = /\bLAB\b|\bPRACTICAL\b/i.test(subject);
        const last = slots[slots.length-1];
        if (practical && last?.dayOfWeek === d+1 && last.subjectName === subject && last.endTime === hhmm(start)) last.endTime = hhmm(finish);
        else slots.push({ subjectName: subject, dayOfWeek:d+1, startTime:hhmm(start), endTime:hhmm(finish), classType:practical?"practical":"theory", room:null,batchSection:null,uncertain:true,note:"Local OCR: compare this subject and time with the original image." });
      }
      if (previous === null) return fail();
    }
    if (!slots.length) return fail();
    return { configured:true,provider:"local",courseLabel:normalize(course),slots,discardedCount:0,invalidCount:0,rejectedSlots:[],batchesDetected:[],warnings:[] };
  } finally { await worker.terminate(); }
}
