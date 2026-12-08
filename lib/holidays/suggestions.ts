export interface HolidaySuggestion {
  title: string;
  date: string; // YYYY-MM-DD
  type: string;
  regionNote: string;
}

export interface HolidaySuggestionResult {
  configured: boolean;
  provider: string;
  message?: string;
  suggestions: HolidaySuggestion[];
}

export async function fetchHolidaySuggestions(params: {
  country: string;
  year: number;
  region?: string;
}): Promise<HolidaySuggestionResult> {
  const provider = (process.env.HOLIDAY_PROVIDER ?? "none").toLowerCase();
  const apiKey = process.env.CALENDARIFIC_API_KEY ?? "";

  if (provider !== "calendarific" || !apiKey) {
    return {
      configured: false,
      provider,
      message:
        "No external festival/holiday calendar provider is configured (set HOLIDAY_PROVIDER=calendarific and CALENDARIFIC_API_KEY). Add holidays manually below.",
      suggestions: [],
    };
  }

  const url = new URL("https://calendarific.com/api/v2/holidays");
  url.searchParams.set("api_key", apiKey);
  url.searchParams.set("country", params.country.toUpperCase());
  url.searchParams.set("year", String(params.year));
  if (params.region) {
    url.searchParams.set("location", params.region);
  }

  const res = await fetch(url.toString());
  if (!res.ok) {
    throw new Error(`Holiday provider returned HTTP ${res.status}`);
  }
  const data = await res.json();
  const holidays = Array.isArray(data?.response?.holidays)
    ? data.response.holidays
    : [];

  const suggestions: HolidaySuggestion[] = holidays.map(
    (h: Record<string, unknown>) => {
      const dateObj = (h.date as Record<string, unknown> | undefined)?.iso;
      const iso = typeof dateObj === "string" ? dateObj.slice(0, 10) : "";
      const types = Array.isArray(h.type) ? h.type.join(", ") : "Public/Festival";
      return {
        title: String(h.name ?? "Holiday"),
        date: iso,
        type: types,
        regionNote: params.region
          ? `${params.country.toUpperCase()} (${params.region})`
          : params.country.toUpperCase(),
      };
    }
  ).filter((s: HolidaySuggestion) => /^\d{4}-\d{2}-\d{2}$/.test(s.date));

  return {
    configured: true,
    provider,
    suggestions,
  };
}
