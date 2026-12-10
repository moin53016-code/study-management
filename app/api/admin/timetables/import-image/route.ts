import { NextRequest, NextResponse } from "next/server";

import { adminIdentity, adminJson, sameOrigin } from "@/lib/admin/auth";

import { privateHeaders } from "@/lib/auth/account-binding";

import {
  courseLabelSchema,
  extractTimetableFromImage,
  locateTimetableColumns,
  OcrProviderError,
} from "@/lib/ocr/provider";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

const SUPPORTED_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

export async function POST(req: NextRequest) {
  try {
    if (!sameOrigin(req)) return adminJson({error:"Forbidden"},403);
    if (!await adminIdentity(req)) return adminJson({error:"Unauthorized"},401);
    const headers = privateHeaders();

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
          error: "Prepared image must be 3 MB or smaller.",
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

    if(formData.get("mode")==="locate") {
      const result=await locateTimetableColumns({base64Image,mimeType:file.type,courseLabel:courseResult.data});
      return NextResponse.json(result,{headers});
    }
    const result = await extractTimetableFromImage({
      base64Image,
      mimeType: file.type,
      courseLabel: courseResult.data,
    });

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

    return adminJson({error:"Admin import unavailable"},503);
  }
}