import { NextRequest, NextResponse } from "next/server";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/client";
import { addHoliday, getSemesterOwned } from "@/lib/db/repositories";
import { mapHolidayRow } from "@/lib/db/mappers";
import { holidayInputSchema } from "@/lib/validation/schemas";
import { fetchHolidaySuggestions } from "@/lib/holidays/suggestions";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const mode = req.nextUrl.searchParams.get("mode");
    if (mode === "suggestions") {
      const country = req.nextUrl.searchParams.get("country") ?? "IN";
      const year = Number(
        req.nextUrl.searchParams.get("year") ?? new Date().getFullYear()
      );
      const region = req.nextUrl.searchParams.get("region") ?? undefined;
      const result = await fetchHolidaySuggestions({ country, year, region });
      return NextResponse.json(result);
    }

    const semesterId = req.nextUrl.searchParams.get("semesterId");
    if (!semesterId) {
      return NextResponse.json(
        { error: "semesterId is required" },
        { status: 400 }
      );
    }
    const db = getDb();
    await getSemesterOwned(db, auth.userId, semesterId);
    const res = await db.query(
      `SELECT * FROM holidays WHERE user_id = $1 AND semester_id = $2 AND deleted_at IS NULL ORDER BY start_date ASC`,
      [auth.userId, semesterId]
    );
    return NextResponse.json({ holidays: res.rows.map(mapHolidayRow) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const parsed = holidayInputSchema.parse(await req.json());
    const db = getDb();
    const res = await addHoliday(db, auth.userId, parsed);
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
