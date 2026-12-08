import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/client";
import {
  applyBackupRestore,
  previewBackupRestore,
} from "@/lib/backup/service";

const restoreReqSchema = z.object({
  action: z.enum(["preview", "apply"]),
  mode: z.enum(["merge", "replace"]).default("merge"),
  confirmCrossAccount: z.boolean().default(false),
  payload: z.unknown(),
});

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const parsed = restoreReqSchema.parse(await req.json());
    const db = getDb();

    if (parsed.action === "preview") {
      const preview = await previewBackupRestore(db, auth.userId, parsed.payload);
      return NextResponse.json({ preview });
    }

    const result = await applyBackupRestore(db, auth.userId, parsed.payload, {
      mode: parsed.mode,
      confirmCrossAccount: parsed.confirmCrossAccount,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}
