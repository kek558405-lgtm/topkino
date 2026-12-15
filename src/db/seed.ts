import { db } from "./index";
import { mediaItems, episodes, reviews } from "./schema";
import { SEED_MEDIA_ITEMS, EPISODE_TEMPLATES } from "./seed-data";
import { resolveFullWatchDetails } from "@/lib/external-sources";
import { count } from "drizzle-orm";

let seedingPromise: Promise<void> | null = null;

export async function ensureCatalogSeeded(): Promise<void> {
  if (seedingPromise) {
    return seedingPromise;
  }

  seedingPromise = (async () => {
    try {
      const [{ value: existingCount }] = await db
        .select({ value: count() })
        .from(mediaItems);

      if (existingCount > 0) {
        return;
      }

      const insertedMedia = await db
        .insert(mediaItems)
        .values(SEED_MEDIA_ITEMS)
        .onConflictDoNothing()
        .returning();

      const allMedia =
        insertedMedia.length > 0
          ? insertedMedia
          : await db.select().from(mediaItems);

      const seriesItems = allMedia.filter((item) => item.type === "series");

      if (seriesItems.length > 0) {
        const episodesToInsert = seriesItems.flatMap((series) =>
          EPISODE_TEMPLATES.map((tpl, idx) => ({
            mediaId: series.id,
            seasonNumber: tpl.seasonNumber,
            episodeNumber: tpl.episodeNumber,
            title: `Эпизод ${tpl.episodeNumber}. ${tpl.suffix}`,
            description: `${series.title}: ${tpl.desc}`,
            durationMinutes: Math.max(
              24,
              series.durationMinutes + ((idx % 3) - 1) * 3
            ),
            thumbnailUrl: idx === 0 ? series.backdropUrl : tpl.thumbUrl,
            videoUrl: idx === 0 ? series.videoUrl : tpl.videoUrl,
          }))
        );

        await db.insert(episodes).values(episodesToInsert);
      }

      const initialReviews = allMedia.slice(0, 12).flatMap((item, idx) => [
        {
          mediaId: item.id,
          authorName: idx % 2 === 0 ? "Александр К." : "Мария Соколова",
          rating: Math.min(10, Math.round(item.rating)),
          comment:
            item.type === "movie"
              ? `Полный фильм «${item.title}» воспроизводится в шикарном качестве 1080p/4K прямо в плеере без перезагрузок!`
              : `Отлично, что у сериала «${item.title}» доступны все сезоны и серии с переключением серверов прямо на странице!`,
        },
        {
          mediaId: item.id,
          authorName: idx % 2 === 0 ? "Дмитрий Волков" : "Екатерина Л.",
          rating: 9,
          comment:
            "Несколько рабочих видеосерверов на выбор, быстрая загрузка и удобный выбор озвучки и субтитров.",
        },
      ]);

      if (initialReviews.length > 0) {
        const [{ value: revCount }] = await db
          .select({ value: count() })
          .from(reviews);
        if (revCount === 0) {
          await db.insert(reviews).values(initialReviews);
        }
      }
    } catch (error) {
      console.error("Error seeding catalog:", error);
      seedingPromise = null;
      throw error;
    }
  })();

  return seedingPromise;
}

export async function getMediaWithDetailsByIdOrSlug(identifier: string) {
  await ensureCatalogSeeded();
  return resolveFullWatchDetails(identifier);
}
