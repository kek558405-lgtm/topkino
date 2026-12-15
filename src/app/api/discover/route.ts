import { NextRequest } from "next/server";
import { ensureCatalogSeeded } from "@/db/seed";
import {
  discoverInfiniteMedia,
  type ExternalSourceId,
} from "@/lib/external-sources";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    await ensureCatalogSeeded();

    const { searchParams } = new URL(request.url);
    const rawTab = searchParams.get("tab") || "movie";
    const tab: "movie" | "series" | "all" =
      rawTab === "series" || rawTab === "all" ? rawTab : "movie";

    const rawSource = (searchParams.get("source") || "all") as ExternalSourceId;
    const validSources: ExternalSourceId[] = [
      "all",
      "yts",
      "tvmaze",
      "archive",
      "imdb",
      "kinosfera",
    ];
    const source: ExternalSourceId = validSources.includes(rawSource)
      ? rawSource
      : "all";

    const genre = searchParams.get("genre") || "all";
    const minRating = Number(searchParams.get("minRating") || "0") || 0;
    const yearFrom = searchParams.get("yearFrom")
      ? Number(searchParams.get("yearFrom"))
      : undefined;
    const yearTo = searchParams.get("yearTo")
      ? Number(searchParams.get("yearTo"))
      : undefined;

    const rawSort = searchParams.get("sort") || "newest";
    const sort: "newest" | "rating" | "popular" | "title" =
      rawSort === "rating" || rawSort === "popular" || rawSort === "title"
        ? rawSort
        : "newest";

    const search = (searchParams.get("search") || "").trim();
    const page = Math.max(1, Number(searchParams.get("page") || "1") || 1);
    const limit = Math.min(
      48,
      Math.max(12, Number(searchParams.get("limit") || "24") || 24)
    );

    const result = await discoverInfiniteMedia({
      tab,
      source,
      genre,
      minRating,
      yearFrom,
      yearTo,
      sort,
      search,
      page,
      limit,
    });

    return Response.json(result);
  } catch (error) {
    console.error("GET /api/discover error:", error);
    return Response.json(
      {
        items: [],
        page: 1,
        hasMore: false,
        activeSources: [],
        error: "Не удалось загрузить страницу каталога",
      },
      { status: 500 }
    );
  }
}
