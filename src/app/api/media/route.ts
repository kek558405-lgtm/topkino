import { NextRequest } from "next/server";
import { db } from "@/db";
import { mediaItems, episodes } from "@/db/schema";
import { ensureCatalogSeeded } from "@/db/seed";
import { EPISODE_TEMPLATES, VIDEO_STREAMS } from "@/db/seed-data";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    await ensureCatalogSeeded();

    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type") || "all";
    const genre = searchParams.get("genre") || "all";
    const minRating = Number(searchParams.get("minRating") || "0");
    const yearFrom = searchParams.get("yearFrom")
      ? Number(searchParams.get("yearFrom"))
      : undefined;
    const yearTo = searchParams.get("yearTo")
      ? Number(searchParams.get("yearTo"))
      : undefined;
    const search = (searchParams.get("search") || "").trim().toLowerCase();
    const sort = searchParams.get("sort") || "newest";

    const allItems = await db.select().from(mediaItems);

    const filtered = allItems.filter((item) => {
      if (type !== "all" && item.type !== type) return false;
      if (genre !== "all" && !item.genres.includes(genre)) return false;
      if (!Number.isNaN(minRating) && item.rating < minRating) return false;
      if (yearFrom !== undefined && item.releaseYear < yearFrom) return false;
      if (yearTo !== undefined && item.releaseYear > yearTo) return false;
      if (search) {
        const haystack = [
          item.title,
          item.originalTitle,
          item.description,
          item.director,
          ...item.castList,
          ...item.genres,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (sort === "rating") return b.rating - a.rating;
      if (sort === "popular") return b.votesCount - a.votesCount;
      if (sort === "title") return a.title.localeCompare(b.title, "ru");
      // Default: newest first, tie-break by rating
      if (b.releaseYear !== a.releaseYear) return b.releaseYear - a.releaseYear;
      return b.rating - a.rating;
    });

    return Response.json({
      items: filtered,
      total: filtered.length,
    });
  } catch (error) {
    console.error("GET /api/media error:", error);
    return Response.json(
      { error: "Не удалось загрузить каталог" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    await ensureCatalogSeeded();
    const body = await request.json();

    const title = String(body.title || "").trim();
    const type = body.type === "series" ? "series" : "movie";
    if (!title) {
      return Response.json(
        { error: "Укажите название фильма или сериала" },
        { status: 400 }
      );
    }

    const slugBase = title
      .toLowerCase()
      .replace(/[^a-zа-яё0-9]+/gi, "-")
      .replace(/^-+|-+$/g, "");
    const slug = `${slugBase || "media"}-${Date.now().toString(36)}`;

    const genres: string[] =
      Array.isArray(body.genres) && body.genres.length > 0
        ? body.genres.map(String)
        : ["Фантастика", "Драма"];

    const releaseYear = Math.min(
      2027,
      Math.max(1950, Number(body.releaseYear) || 2026)
    );
    const rating = Math.min(
      10,
      Math.max(1, Number(Number(body.rating || 8.5).toFixed(1)))
    );

    const defaultPoster =
      type === "movie"
        ? "https://images.pexels.com/photos/7672879/pexels-photo-7672879.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=1200&w=800"
        : "https://images.pexels.com/photos/7688504/pexels-photo-7688504.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=1200&w=800";

    const defaultBackdrop =
      type === "movie"
        ? "https://images.pexels.com/videos/34419956/pexels-photo-34419956.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=1080&w=1920"
        : "https://images.pexels.com/photos/41464886/pexels-photo-41464886.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=1080&w=1920";

    const [created] = await db
      .insert(mediaItems)
      .values({
        slug,
        type,
        title,
        originalTitle: String(body.originalTitle || title).trim(),
        tagline:
          String(body.tagline || "").trim() ||
          "Эксклюзивная премьера в онлайн-кинотеатре TopKino",
        description:
          String(body.description || "").trim() ||
          "Захватывающая история, доступная для просмотра онлайн в высоком разрешении 4K UHD.",
        releaseYear,
        rating,
        votesCount: 12500,
        ageRating: String(body.ageRating || "16+"),
        durationMinutes: Number(body.durationMinutes) || (type === "movie" ? 128 : 48),
        seasonsCount: type === "series" ? Number(body.seasonsCount) || 2 : null,
        episodesCount: type === "series" ? 8 : null,
        country: String(body.country || "Россия, США").trim(),
        director: String(body.director || "Алексей Соколов").trim(),
        castList:
          Array.isArray(body.castList) && body.castList.length > 0
            ? body.castList.map(String)
            : ["Главный состав TopKino"],
        genres,
        quality: "4K UHD",
        posterUrl: String(body.posterUrl || "").trim() || defaultPoster,
        backdropUrl: String(body.backdropUrl || "").trim() || defaultBackdrop,
        trailerUrl:
          String(body.trailerUrl || "").trim() || VIDEO_STREAMS.spaceArk4K,
        videoUrl:
          String(body.videoUrl || "").trim() || VIDEO_STREAMS.spaceFantasyHD,
        imdbId: body.imdbId ? String(body.imdbId).trim() : null,
        sourceProvider: "kinosfera",
        isFeaturedBanner: Boolean(body.isFeaturedBanner),
        bannerOrder: body.isFeaturedBanner ? 5 : 0,
        isNewRelease: releaseYear >= 2025,
      })
      .returning();

    if (created && created.type === "series") {
      const eps = EPISODE_TEMPLATES.map((tpl) => ({
        mediaId: created.id,
        seasonNumber: tpl.seasonNumber,
        episodeNumber: tpl.episodeNumber,
        title: `Эпизод ${tpl.episodeNumber}. ${tpl.suffix}`,
        description: `${created.title}: ${tpl.desc}`,
        durationMinutes: created.durationMinutes,
        thumbnailUrl: tpl.thumbUrl,
        videoUrl: tpl.videoUrl,
      }));
      await db.insert(episodes).values(eps);
    }

    return Response.json({ item: created }, { status: 201 });
  } catch (error) {
    console.error("POST /api/media error:", error);
    return Response.json(
      { error: "Ошибка при добавлении контента" },
      { status: 500 }
    );
  }
}
