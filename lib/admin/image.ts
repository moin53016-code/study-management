const MAX_SELECTED_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_REQUEST_IMAGE_BYTES = 3 * 1024 * 1024;

export async function prepareAiImage(file: File): Promise<File> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    throw new Error("Choose a PNG, JPEG or WEBP image.");
  }
  if (!file.size || file.size > MAX_SELECTED_IMAGE_BYTES) {
    throw new Error("Choose a non-empty image up to 20 MB.");
  }
  if (file.size <= MAX_REQUEST_IMAGE_BYTES) return file;
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not prepare image.");
    const initialScale = Math.min(1, 4200 / Math.max(bitmap.width, bitmap.height), Math.sqrt(8_000_000 / (bitmap.width * bitmap.height)));
    for (const factor of [1, 0.85, 0.7, 0.55]) {
      canvas.width = Math.max(1, Math.floor(bitmap.width * initialScale * factor));
      canvas.height = Math.max(1, Math.floor(bitmap.height * initialScale * factor));
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.92, 0.82, 0.72]) {
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
        if (blob && blob.size <= MAX_REQUEST_IMAGE_BYTES) return new File([blob], "timetable.jpg", { type: "image/jpeg" });
      }
    }
    throw new Error("Could not compress the image below 3 MB. Try cropping the photo.");
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}

const DAYS = [
  { value: 1, short: "Mon", label: "Monday" },
  { value: 2, short: "Tue", label: "Tuesday" },
  { value: 3, short: "Wed", label: "Wednesday" },
  { value: 4, short: "Thu", label: "Thursday" },
  { value: 5, short: "Fri", label: "Friday" },
  { value: 6, short: "Sat", label: "Saturday" },
];

export type CropPoint = { x: number; y: number };

export async function isolateCourseColumns(file: File, points: CropPoint[]): Promise<File> {
  if (points.length !== 24) throw new Error("Select TIME and course columns for all six days.");
  if (!file.size || file.size > MAX_SELECTED_IMAGE_BYTES) throw new Error("Choose an image up to 20 MB.");
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  try {
    const rect = (a: CropPoint, b: CropPoint) => ({
      x: Math.round(a.x * bitmap.width), y: Math.round(a.y * bitmap.height),
      w: Math.round((b.x-a.x)*bitmap.width), h: Math.round((b.y-a.y)*bitmap.height),
    });
    const pairs = DAYS.map((day,i) => {
      const time=rect(points[i*4],points[i*4+1]), course=rect(points[i*4+2],points[i*4+3]);
      if ([time,course].some(v=>v.w<12||v.h<30||v.x<0||v.y<0||v.x+v.w>bitmap.width||v.y+v.h>bitmap.height) ||
          time.x+time.w>course.x ||
          Math.abs(time.h-course.h)>Math.max(time.h,course.h)*0.15 ||
          Math.abs(time.y-course.y)>Math.max(time.h,course.h)*0.15) {
        throw new Error(day.label+": select non-overlapping TIME and course columns from header to last row.");
      }
      return {day,time,course};
    });
    for(let i=1;i<pairs.length;i++) {
      if(pairs[i].time.y < pairs[i-1].time.y+pairs[i-1].time.h ||
         pairs[i].course.y < pairs[i-1].course.y+pairs[i-1].course.h) throw new Error("Daily selections overlap or are out of order.");
    }
    const maxWidth=Math.max(...pairs.map(v=>v.time.w+v.course.w));
    const span=(v:typeof pairs[number])=>Math.max(v.time.y+v.time.h,v.course.y+v.course.h)-Math.min(v.time.y,v.course.y);
    const totalHeight=pairs.reduce((n,v)=>n+span(v),0);
    const scale=Math.min(2, 1200/maxWidth, 3900/totalHeight);
    const gap=12, titleHeight=28;
    canvas.width=Math.ceil(maxWidth*scale)+gap*3;
    canvas.height=pairs.reduce((n,v)=>n+Math.ceil(span(v)*scale)+titleHeight+gap, gap);
    const ctx=canvas.getContext("2d");
    if(!ctx) throw new Error("Could not isolate columns.");
    ctx.fillStyle="#fff"; ctx.fillRect(0,0,canvas.width,canvas.height);
    let y=gap;
    for(const {day,time,course} of pairs) {
      ctx.fillStyle="#000";ctx.font="bold 18px sans-serif";ctx.fillText(day.label,gap,y+20);
      y+=titleHeight;
      const top=Math.min(time.y,course.y);
      const height=Math.ceil(span({day,time,course})*scale);
      // Preserve original pixels inside each selected column; no adjacent column is drawn.
      ctx.drawImage(bitmap,time.x,time.y,time.w,time.h,gap,y+(time.y-top)*scale,Math.ceil(time.w*scale),Math.ceil(time.h*scale));
      ctx.drawImage(bitmap,course.x,course.y,course.w,course.h,gap*2+Math.ceil(time.w*scale),y+(course.y-top)*scale,Math.ceil(course.w*scale),Math.ceil(course.h*scale));
      y+=height+gap;
    }
    const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/png"));
    if(!blob) throw new Error("Could not create isolated timetable image.");
    return await prepareAiImage(new File([blob],"isolated-timetable.png",{type:"image/png"}));
  } finally { bitmap.close();canvas.width=canvas.height=0; }
}

