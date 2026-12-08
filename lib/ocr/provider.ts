import { z } from "zod";
import { ocrExtractedSlotSchema } from "@/lib/validation/schemas";
import { analyzeTimetableSlots } from "@/features/timetable/validation";

export type OcrSlot = z.infer<typeof ocrExtractedSlotSchema>;

export interface OcrExtractionResponse {
  configured: boolean;
  provider: string;
  message?: string;
  slots: OcrSlot[];
  batchesDetected: string[];
  warnings: ReturnType<typeof analyzeTimetableSlots>;
}

const extractionResponseSchema = z.object({
  slots: z.array(ocrExtractedSlotSchema),
});

const EXTRACTION_SYSTEM_PROMPT = `You extract weekly college timetable slots from an uploaded schedule image.
Return ONLY valid JSON matching:
{
  "slots": [
    {
      "subjectName": "string",
      "dayOfWeek": 0, // 0=Sunday, 1=Monday, 2=Tuesday, 3=Wednesday, 4=Thursday, 5=Friday, 6=Saturday
      "startTime": "HH:mm", // 24-hour format
      "endTime": "HH:mm",   // 24-hour format
      "room": "string or null",
      "classType": "theory" | "practical",
      "batchSection": "string or null",
      "uncertain": boolean, // true if text/time/batch is blurry or ambiguous
      "note": "optional explanation if uncertain"
    }
  ]
}
Rules:
- Never merge different batches or sections into one slot; keep batchSection explicit (e.g. "Batch A", "CSE-2").
- Distinguish theory vs practical/lab clearly.
- Mark uncertain=true whenever any cell is hard to read.`;

export async function extractTimetableFromImage(params: {
  base64Image: string;
  mimeType: string;
}): Promise<OcrExtractionResponse> {
  const provider = (process.env.TIMETABLE_OCR_PROVIDER ?? "none").toLowerCase();
  const apiKey = process.env.TIMETABLE_OCR_API_KEY ?? "";

  if (provider === "none" || !apiKey) {
    return {
      configured: false,
      provider,
      message:
        "No timetable OCR/vision provider is configured on the server (set TIMETABLE_OCR_PROVIDER and TIMETABLE_OCR_API_KEY in .env.local). Manual timetable entry works in full without OCR.",
      slots: [],
      batchesDetected: [],
      warnings: [],
    };
  }

  let rawText = "";
  if (provider === "gemini") {
    const model = process.env.TIMETABLE_OCR_MODEL || "gemini-2.0-flash";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: EXTRACTION_SYSTEM_PROMPT },
              {
                inlineData: {
                  mimeType: params.mimeType,
                  data: params.base64Image,
                },
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: "application/json",
        },
      }),
    });
    if (!res.ok) {
      throw new Error(`OCR provider (Gemini) returned HTTP ${res.status}`);
    }
    const json = await res.json();
    rawText =
      json?.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
  } else if (provider === "openai") {
    const model = process.env.TIMETABLE_OCR_MODEL || "gpt-4o-mini";
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: EXTRACTION_SYSTEM_PROMPT },
          {
            role: "user",
            content: [
              { type: "text", text: "Extract the weekly timetable from this image." },
              {
                type: "image_url",
                image_url: {
                  url: `data:${params.mimeType};base64,${params.base64Image}`,
                },
              },
            ],
          },
        ],
      }),
    });
    if (!res.ok) {
      throw new Error(`OCR provider (OpenAI) returned HTTP ${res.status}`);
    }
    const json = await res.json();
    rawText = json?.choices?.[0]?.message?.content ?? "{}";
  } else {
    return {
      configured: false,
      provider,
      message: `Unsupported TIMETABLE_OCR_PROVIDER "${provider}". Supported values: gemini, openai, none.`,
      slots: [],
      batchesDetected: [],
      warnings: [],
    };
  }

  const parsedJson = JSON.parse(rawText);
  const validated = extractionResponseSchema.parse(parsedJson);
  const batchesDetected = Array.from(
    new Set(
      validated.slots
        .map((s) => (s.batchSection ?? "").trim())
        .filter((b) => b.length > 0)
    )
  );
  const warnings = analyzeTimetableSlots(
    validated.slots.map((s) => ({
      ...s,
      color: "#4f46e5",
    }))
  );

  return {
    configured: true,
    provider,
    slots: validated.slots,
    batchesDetected,
    warnings,
  };
}
