import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";

import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";

import { privateHeaders } from "@/lib/auth/account-binding";

import {
  courseLabelSchema,
  extractTimetableFromImage,
  OcrProviderError,
  type OcrExtractionResponse,
} from "@/lib/ocr/provider";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const SUPPORTED_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

// Bounded, account-scoped warm-instance cache; never cache failed extractions.
const cache = new Map<string, { expires: number; result: OcrExtractionResponse }>();
const inFlight = new Map<string, Promise<OcrExtractionResponse>>();
const CACHE_TTL = 30 * 60 * 1000;

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const headers = privateHeaders(auth.userId);

    const formData = await req.formData();

    const file = formData.get("image");

    const courseResult = courseLabelSchema.safeParse(
      formData.get("courseLabel")
    );

    if (!courseResult.success) {
      return NextResponse.json(
        {
          error:
            "Enter the exact course or division label from your timetable, for example BCA-4.",
          code: "OCR_COURSE_REQUIRED",
        },
        {
          status: 400,
          headers,
        }
      );
    }

    if (!(file instanceof File)) {
      return NextResponse.json(
        {
          error: "Please attach a timetable image.",
          code: "OCR_IMAGE_REQUIRED",
        },
        {
          status: 400,
          headers,
        }
      );
    }

    if (!SUPPORTED_IMAGE_TYPES.has(file.type)) {
      return NextResponse.json(
        {
          error:
            "Only PNG, JPEG and WEBP images are supported.",
          code: "OCR_UNSUPPORTED_IMAGE",
        },
        {
          status: 400,
          headers,
        }
      );
    }

    if (file.size === 0) {
      return NextResponse.json(
        {
          error: "The selected image is empty.",
          code: "OCR_EMPTY_IMAGE",
        },
        {
          status: 400,
          headers,
        }
      );
    }

    if (file.size > MAX_IMAGE_BYTES) {
      return NextResponse.json(
        {
          error: "Image must be 5 MB or smaller.",
          code: "OCR_IMAGE_TOO_LARGE",
        },
        {
          status: 400,
          headers,
        }
      );
    }

    const arrayBuffer = await file.arrayBuffer();

    const base64Image = Buffer.from(arrayBuffer)
      .toString("base64");

    const key = createHash("sha256").update(JSON.stringify([auth.userId, courseResult.data, file.type, "ocr-v1"])).update(Buffer.from(arrayBuffer)).digest("hex");
    const now = Date.now();
    for (const [id, entry] of cache) if (entry.expires <= now) cache.delete(id);
    const cached = cache.get(key);
    let result: OcrExtractionResponse;
    if (cached) {
      result = cached.result;
    } else {
      let task = inFlight.get(key);
      if (!task) {
        task = extractTimetableFromImage({ base64Image, mimeType: file.type, courseLabel: courseResult.data });
        inFlight.set(key, task);
      }
      try {
        result = await task;
        if (result.configured && result.slots.length && !result.invalidCount && !result.discardedCount && !result.slots.some(slot => slot.uncertain)) {
          if (cache.size >= 32) {
            const oldest = cache.keys().next().value;
            if (oldest !== undefined) cache.delete(oldest);
          }
          cache.set(key, { expires: Date.now() + CACHE_TTL, result });
        }
      } finally {
        if (inFlight.get(key) === task) inFlight.delete(key);
      }
    }

    if (!result.configured) {
      return NextResponse.json(result, {
        status: 503,
        headers,
      });
    }

    return NextResponse.json(result, {
      status: 200,
      headers,
    });
  } catch (error) {
    if (error instanceof OcrProviderError) {
      console.warn("[OCR] Import failed", {
        code: error.code,
        status: error.statusCode,
      });

      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
        },
        {
          status: error.statusCode,
          headers: privateHeaders(),
        }
      );
    }

    return handleApiError(error);
  }
}