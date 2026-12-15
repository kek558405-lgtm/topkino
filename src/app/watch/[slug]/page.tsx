import React from "react";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { mediaItems } from "@/db/schema";
import { getMediaWithDetailsByIdOrSlug } from "@/db/seed";
import { discoverInfiniteMedia } from "@/lib/external-sources";
import { WatchRoomClient } from "@/components/WatchRoomClient";
import { ne } from "drizzle-orm";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

interface WatchPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({
  params,
}: WatchPageProps): Promise<Metadata> {
  const { slug } = await params;
  const details = await getMediaWithDetailsByIdOrSlug(slug);
  if (!details) {
    return { title: "Не найдено — TopKino" };
  }
  return {
    title: `${details.item.title} (${details.item.releaseYear}) — смотреть онлайн полностью | TopKino`,
    description: details.item.description,
  };
}

export default async function WatchPage({ params }: WatchPageProps) {
  const { slug } = await params;
  const details = await getMediaWithDetailsByIdOrSlug(slug);

  if (!details) {
    notFound();
  }

  const primaryGenre = details.item.genres[0] || "all";
  const [localOthers, externalRecs] = await Promise.all([
    db.select().from(mediaItems).where(ne(mediaItems.id, details.item.id)),
    discoverInfiniteMedia({
      tab: details.item.type === "series" ? "series" : "movie",
      source: "all",
      genre: primaryGenre,
      minRating: 7.0,
      sort: "popular",
      search: "",
      page: 1,
      limit: 12,
    }).catch(() => ({ items: [] })),
  ]);

  const seenSlugs = new Set<string>([details.item.slug]);
  const combinedCandidates = [...externalRecs.items, ...localOthers].filter(
    (c) => {
      if (seenSlugs.has(c.slug)) return false;
      if (details.item.imdbId && c.imdbId === details.item.imdbId) return false;
      seenSlugs.add(c.slug);
      return true;
    }
  );

  const similarItems = combinedCandidates
    .map((candidate) => {
      const sharedGenres = candidate.genres.filter((g) =>
        details.item.genres.includes(g)
      ).length;
      const sameTypeBonus = candidate.type === details.item.type ? 2 : 0;
      return {
        candidate,
        score: sharedGenres * 3 + sameTypeBonus + candidate.rating * 0.2,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((entry) => entry.candidate);

  return (
    <WatchRoomClient
      item={details.item}
      episodes={details.episodes}
      initialReviews={details.reviews}
      similarItems={similarItems}
    />
  );
}
