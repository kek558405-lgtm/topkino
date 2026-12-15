import React from "react";
import { db } from "@/db";
import { mediaItems } from "@/db/schema";
import { ensureCatalogSeeded } from "@/db/seed";
import { discoverInfiniteMedia } from "@/lib/external-sources";
import { CatalogExplorer } from "@/components/CatalogExplorer";
import type { CatalogTab } from "@/components/HeroBanner";

export const dynamic = "force-dynamic";

interface HomePageProps {
  searchParams: Promise<{
    tab?: string;
    genre?: string;
  }>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  await ensureCatalogSeeded();
  const resolvedParams = await searchParams;

  const tabParam = resolvedParams?.tab;
  const initialTab: CatalogTab =
    tabParam === "series" ||
    tabParam === "movie" ||
    tabParam === "all" ||
    tabParam === "favorites"
      ? tabParam
      : "movie";

  const initialGenre = resolvedParams?.genre || "all";

  const bannerItems = await db.select().from(mediaItems);

  const apiTab: "movie" | "series" | "all" =
    initialTab === "series"
      ? "series"
      : initialTab === "movie"
      ? "movie"
      : "all";

  const initialDiscovery = await discoverInfiniteMedia({
    tab: apiTab,
    source: "all",
    genre: initialGenre,
    minRating: 0,
    sort: "newest",
    search: "",
    page: 1,
    limit: 24,
  });

  return (
    <CatalogExplorer
      bannerItems={bannerItems}
      initialItems={initialDiscovery.items}
      initialHasMore={initialDiscovery.hasMore}
      initialActiveSources={initialDiscovery.activeSources}
      initialTab={initialTab}
      initialGenre={initialGenre}
    />
  );
}
