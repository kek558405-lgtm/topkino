"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { MediaItem, WatchProgress } from "@/db/schema";
import type { ExternalSourceId } from "@/lib/external-sources";
import {
  ALL_GENRES,
  GENRE_COLLECTIONS,
  RATING_FILTERS,
  RECENCY_FILTERS,
  SORT_OPTIONS,
  type SortOptionId,
} from "@/lib/genres";
import { HeroBanner, type CatalogTab } from "./HeroBanner";
import { MediaCard } from "./MediaCard";
import { TrailerModal } from "./TrailerModal";
import { AddMediaModal } from "./AddMediaModal";
import { formatTimecode, getOrCreateClientId } from "@/lib/client-id";
import {
  Film,
  Tv,
  Sparkles,
  Bookmark,
  Search,
  SlidersHorizontal,
  Star,
  Calendar,
  ArrowUpDown,
  RotateCcw,
  Plus,
  Play,
  ChevronRight,
  Clock,
  Flame,
  Globe,
  Loader2,
  Infinity as InfinityIcon,
  ExternalLink,
} from "lucide-react";

interface CatalogExplorerProps {
  bannerItems: MediaItem[];
  initialItems: MediaItem[];
  initialHasMore?: boolean;
  initialActiveSources?: string[];
  initialTab?: CatalogTab;
  initialGenre?: string;
}

const SOURCE_OPTIONS: Array<{
  id: ExternalSourceId;
  label: string;
  hint: string;
}> = [
  {
    id: "all",
    label: "Все источники (∞)",
    hint: "Объединённый бесконечный поток",
  },
  {
    id: "yts",
    label: "Global Cinema (79K+)",
    hint: "79 000+ полнометражных фильмов",
  },
  {
    id: "tvmaze",
    label: "TVmaze Series (75K+)",
    hint: "75 000+ сериалов со всеми сериями",
  },
  {
    id: "archive",
    label: "Archive MP4 (Прямой поток)",
    hint: "Полные фильмы в прямом MP4",
  },
  {
    id: "imdb",
    label: "IMDb Global (10M+)",
    hint: "Поиск по всей мировой базе IMDb",
  },
  {
    id: "kinosfera",
    label: "TopKino 4K",
    hint: "Флагманские премьеры",
  },
];

export function CatalogExplorer({
  bannerItems,
  initialItems,
  initialHasMore = true,
  initialActiveSources = [
    "TopKino 4K",
    "Global Cinema (79K+ фильмов)",
    "Internet Archive (Прямой MP4)",
  ],
  initialTab = "movie",
  initialGenre = "all",
}: CatalogExplorerProps) {
  const router = useRouter();

  const [bannersPool, setBannersPool] = useState<MediaItem[]>(bannerItems);
  const [feedItems, setFeedItems] = useState<MediaItem[]>(initialItems);
  const [page, setPage] = useState<number>(1);
  const [hasMore, setHasMore] = useState<boolean>(initialHasMore);
  const [isLoadingInitial, setIsLoadingInitial] = useState<boolean>(false);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [activeSources, setActiveSources] =
    useState<string[]>(initialActiveSources);

  const [activeTab, setActiveTab] = useState<CatalogTab>(initialTab);
  const [selectedSource, setSelectedSource] = useState<ExternalSourceId>("all");
  const [selectedGenre, setSelectedGenre] = useState<string>(initialGenre);
  const [ratingFilterId, setRatingFilterId] = useState<string>("all");
  const [recencyFilterId, setRecencyFilterId] = useState<string>("all");
  const [sortBy, setSortBy] = useState<SortOptionId>("newest");
  const [searchInput, setSearchInput] = useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = useState<string>("");

  const [clientId, setClientId] = useState<string>("");
  const [favoriteSlugs, setFavoriteSlugs] = useState<string[]>([]);
  const [favoriteItems, setFavoriteItems] = useState<MediaItem[]>([]);
  const [progressList, setProgressList] = useState<WatchProgress[]>([]);
  const [progressMediaItems, setProgressMediaItems] = useState<MediaItem[]>([]);

  const [trailerModalItem, setTrailerModalItem] = useState<MediaItem | null>(
    null
  );
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const isFirstMountRef = useRef<boolean>(true);

  // Debounce search input for smooth global API querying
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 380);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Load persistent viewer favorites & watch progress from PostgreSQL
  useEffect(() => {
    const cid = getOrCreateClientId();
    setClientId(cid);
    if (!cid) return;

    fetch(`/api/favorites?clientId=${encodeURIComponent(cid)}`)
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.favoriteSlugs)) setFavoriteSlugs(d.favoriteSlugs);
        if (Array.isArray(d.favoriteItems)) setFavoriteItems(d.favoriteItems);
      })
      .catch(() => {});

    fetch(`/api/progress?clientId=${encodeURIComponent(cid)}`)
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.progress)) setProgressList(d.progress);
        if (Array.isArray(d.items)) setProgressMediaItems(d.items);
      })
      .catch(() => {});
  }, []);

  const progressMap = useMemo(() => {
    const map = new Map<number, WatchProgress>();
    for (const p of progressList) {
      map.set(p.mediaId, p);
    }
    return map;
  }, [progressList]);

  const handleToggleFavorite = async (targetItem: MediaItem) => {
    const cid = clientId || getOrCreateClientId();
    const alreadyFav = favoriteSlugs.includes(targetItem.slug);

    // Optimistic UI update
    setFavoriteSlugs((prev) =>
      alreadyFav
        ? prev.filter((s) => s !== targetItem.slug)
        : [...prev, targetItem.slug]
    );
    setFavoriteItems((prev) =>
      alreadyFav
        ? prev.filter((i) => i.slug !== targetItem.slug)
        : [targetItem, ...prev]
    );

    try {
      const res = await fetch("/api/favorites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId: cid,
          mediaId: targetItem.id > 0 ? targetItem.id : undefined,
          slug: targetItem.slug,
        }),
      });
      const data = await res.json();
      if (Array.isArray(data.favoriteSlugs)) {
        setFavoriteSlugs(data.favoriteSlugs);
      }
      if (Array.isArray(data.favoriteItems)) {
        setFavoriteItems(data.favoriteItems);
      }
    } catch {
      // Keep optimistic state on transient error
    }
  };

  const activeRatingOption =
    RATING_FILTERS.find((r) => r.id === ratingFilterId) ?? RATING_FILTERS[0];
  const activeRecencyOption =
    RECENCY_FILTERS.find((r) => r.id === recencyFilterId) ?? RECENCY_FILTERS[0];

  // Build query string for /api/discover
  const buildDiscoverUrl = useCallback(
    (targetPage: number) => {
      const qs = new URLSearchParams();
      const apiTab =
        activeTab === "series"
          ? "series"
          : activeTab === "movie"
          ? "movie"
          : "all";

      // Automatically switch incompatible single source when tab changes
      let effectiveSource = selectedSource;
      if (apiTab === "series" && effectiveSource === "yts") {
        effectiveSource = "all";
      }
      if (apiTab === "movie" && effectiveSource === "tvmaze") {
        effectiveSource = "all";
      }

      qs.set("tab", apiTab);
      qs.set("source", effectiveSource);
      qs.set("genre", selectedGenre);
      qs.set("minRating", String(activeRatingOption.minRating));
      if (activeRecencyOption.yearFrom !== undefined) {
        qs.set("yearFrom", String(activeRecencyOption.yearFrom));
      }
      if (activeRecencyOption.yearTo !== undefined) {
        qs.set("yearTo", String(activeRecencyOption.yearTo));
      }
      qs.set("sort", sortBy);
      if (debouncedSearch) {
        qs.set("search", debouncedSearch);
      }
      qs.set("page", String(targetPage));
      qs.set("limit", "24");
      return `/api/discover?${qs.toString()}`;
    },
    [
      activeTab,
      selectedSource,
      selectedGenre,
      activeRatingOption.minRating,
      activeRecencyOption.yearFrom,
      activeRecencyOption.yearTo,
      sortBy,
      debouncedSearch,
    ]
  );

  // Refetch Page 1 whenever Tab, Source, Genre, Rating, Recency, Sort, or Search changes
  useEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      return;
    }
    if (activeTab === "favorites") {
      return;
    }

    let cancelled = false;
    setIsLoadingInitial(true);
    setPage(1);

    fetch(buildDiscoverUrl(1))
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (Array.isArray(data.items)) {
          setFeedItems(data.items);
          setHasMore(Boolean(data.hasMore));
          if (Array.isArray(data.activeSources)) {
            setActiveSources(data.activeSources);
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoadingInitial(false);
      });

    return () => {
      cancelled = true;
    };
  }, [buildDiscoverUrl, activeTab]);

  // Load Next Page for Infinite Scroll
  const loadNextPage = useCallback(async () => {
    if (
      isLoadingMore ||
      isLoadingInitial ||
      !hasMore ||
      activeTab === "favorites"
    ) {
      return;
    }

    const nextPage = page + 1;
    setIsLoadingMore(true);

    try {
      const res = await fetch(buildDiscoverUrl(nextPage));
      const data = await res.json();
      if (Array.isArray(data.items) && data.items.length > 0) {
        setFeedItems((prev) => {
          const existingKeys = new Set(
            prev.map((i) => (i.imdbId ? `imdb:${i.imdbId}` : `slug:${i.slug}`))
          );
          const fresh = (data.items as MediaItem[]).filter((item) => {
            const key = item.imdbId
              ? `imdb:${item.imdbId}`
              : `slug:${item.slug}`;
            if (existingKeys.has(key)) return false;
            existingKeys.add(key);
            return true;
          });
          return [...prev, ...fresh];
        });
        setPage(nextPage);
        setHasMore(Boolean(data.hasMore));
      } else {
        setHasMore(false);
      }
    } catch {
      // Allow retry on next scroll
    } finally {
      setIsLoadingMore(false);
    }
  }, [
    isLoadingMore,
    isLoadingInitial,
    hasMore,
    activeTab,
    page,
    buildDiscoverUrl,
  ]);

  // IntersectionObserver for hands-free infinite scroll
  useEffect(() => {
    const el = loadMoreSentinelRef.current;
    if (!el || activeTab === "favorites" || !hasMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          loadNextPage();
        }
      },
      { rootMargin: "550px" }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [loadNextPage, activeTab, hasMore]);

  // Spotlight Banners dynamically reflect the active tab (Movie Banner vs Series Banner)
  const activeBanners = useMemo(() => {
    const targetType =
      activeTab === "series"
        ? "series"
        : activeTab === "movie"
        ? "movie"
        : "all";

    const featured = bannersPool
      .filter((item) => {
        if (!item.isFeaturedBanner) return false;
        if (targetType !== "all" && item.type !== targetType) return false;
        return true;
      })
      .sort((a, b) => a.bannerOrder - b.bannerOrder);

    if (featured.length > 0) return featured;

    return bannersPool
      .filter((item) => targetType === "all" || item.type === targetType)
      .slice(0, 4);
  }, [bannersPool, activeTab]);

  // Items displayed in the grid (Infinite Feed vs Favorites)
  const displayedItems = useMemo(() => {
    if (activeTab !== "favorites") {
      return feedItems;
    }
    const q = searchInput.trim().toLowerCase();
    return favoriteItems.filter((item) => {
      if (selectedGenre !== "all" && !item.genres.includes(selectedGenre)) {
        return false;
      }
      if (item.rating < activeRatingOption.minRating) return false;
      if (q) {
        const hay = `${item.title} ${item.originalTitle} ${item.genres.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    activeTab,
    feedItems,
    favoriteItems,
    selectedGenre,
    activeRatingOption.minRating,
    searchInput,
  ]);

  const hasActiveFilters =
    selectedSource !== "all" ||
    selectedGenre !== "all" ||
    ratingFilterId !== "all" ||
    recencyFilterId !== "all" ||
    searchInput.trim().length > 0 ||
    sortBy !== "newest";

  const resetFilters = () => {
    setSelectedSource("all");
    setSelectedGenre("all");
    setRatingFilterId("all");
    setRecencyFilterId("all");
    setSearchInput("");
    setDebouncedSearch("");
    setSortBy("newest");
  };

  // Detect direct IMDb ID entered in search box (e.g. tt0816692)
  const directImdbMatch = searchInput.trim().match(/^(tt\d{6,10})$/i)?.[1];

  // Continue watching items enriched with media details from PostgreSQL
  const continueWatchingItems = useMemo(() => {
    const allKnown = [...progressMediaItems, ...bannersPool, ...feedItems];
    const byId = new Map<number, MediaItem>();
    for (const m of allKnown) {
      if (m.id > 0 && !byId.has(m.id)) byId.set(m.id, m);
    }

    return progressList
      .map((prog) => {
        const media = byId.get(prog.mediaId);
        if (!media) return null;
        if (activeTab === "movie" && media.type !== "movie") return null;
        if (activeTab === "series" && media.type !== "series") return null;
        return { media, prog };
      })
      .filter(
        (entry): entry is { media: MediaItem; prog: WatchProgress } =>
          entry !== null
      );
  }, [progressList, progressMediaItems, bannersPool, feedItems, activeTab]);

  // Genre shelves built from currently loaded multi-source pool
  const genreShelves = useMemo(() => {
    const pool = [...bannersPool, ...feedItems].filter((item) => {
      if (activeTab === "movie") return item.type === "movie";
      if (activeTab === "series") return item.type === "series";
      return true;
    });
    const deduped: MediaItem[] = [];
    const seen = new Set<string>();
    for (const item of pool) {
      const k = item.imdbId ? `imdb:${item.imdbId}` : item.slug;
      if (!seen.has(k)) {
        seen.add(k);
        deduped.push(item);
      }
    }

    return GENRE_COLLECTIONS.map((col) => {
      const shelfItems = deduped
        .filter((item) => item.genres.includes(col.genre))
        .sort((a, b) => b.rating - a.rating);
      return {
        ...col,
        items: shelfItems,
      };
    }).filter((shelf) => shelf.items.length >= 3);
  }, [bannersPool, feedItems, activeTab]);

  const tabTitleLabel =
    activeTab === "movie"
      ? "Фильмы со всех источников"
      : activeTab === "series"
      ? "Сериалы со всех источников"
      : activeTab === "favorites"
      ? "Моё избранное"
      : "Все фильмы и сериалы мира";

  return (
    <div className="min-h-screen bg-[#000000] text-[#F8FAFC]">
      {/* Sticky Translucent Cinema Navigation Bar */}
      <header className="fixed inset-x-0 top-0 z-40 border-b border-white/10 bg-[#000000]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-18 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-8">
          {/* Logo */}
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => {
                setActiveTab("movie");
                resetFilters();
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="flex items-center gap-2.5 text-left cursor-pointer"
            >
              <img
                src="/logo-cat.svg"
                alt="TopKino — логотип с котом"
                className="h-10 w-10 rounded-xl border border-white/15 shadow-lg shadow-[#E50914]/30"
              />
              <div>
                <span className="font-display text-xl font-black tracking-[0.16em] text-[#E50914] drop-shadow-[0_2px_10px_rgba(229,9,20,0.45)]">
                  TOPKINO
                </span>
                <span className="hidden xl:block text-[10px] font-medium uppercase tracking-widest text-zinc-400 -mt-1">
                  Все источники • Полные версии
                </span>
              </div>
            </button>

            {/* Primary Navigation Tabs */}
            <nav className="hidden md:flex items-center gap-1">
              <button
                type="button"
                onClick={() => setActiveTab("movie")}
                className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition cursor-pointer ${
                  activeTab === "movie"
                    ? "bg-white/12 text-[#E50914]"
                    : "text-zinc-300 hover:bg-white/5 hover:text-white"
                }`}
              >
                <Film className="h-4 w-4" />
                <span>Фильмы</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("series")}
                className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition cursor-pointer ${
                  activeTab === "series"
                    ? "bg-white/12 text-[#E50914]"
                    : "text-zinc-300 hover:bg-white/5 hover:text-white"
                }`}
              >
                <Tv className="h-4 w-4" />
                <span>Сериалы</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("all")}
                className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition cursor-pointer ${
                  activeTab === "all"
                    ? "bg-white/12 text-[#E50914]"
                    : "text-zinc-300 hover:bg-white/5 hover:text-white"
                }`}
              >
                <Sparkles className="h-4 w-4" />
                <span>Весь мир (∞)</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("favorites")}
                className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition cursor-pointer ${
                  activeTab === "favorites"
                    ? "bg-white/12 text-[#E50914]"
                    : "text-zinc-300 hover:bg-white/5 hover:text-white"
                }`}
              >
                <Bookmark className="h-4 w-4" />
                <span>Моё кино</span>
                {favoriteSlugs.length > 0 && (
                  <span className="rounded-full bg-[#E50914] px-1.5 py-0.2 font-mono-num text-[11px] font-bold text-white">
                    {favoriteSlugs.length}
                  </span>
                )}
              </button>
            </nav>
          </div>

          {/* Global Multi-Source Search & Add Media Action */}
          <div className="flex items-center gap-2.5">
            <div className="relative w-48 sm:w-72 lg:w-88">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && directImdbMatch) {
                    router.push(`/watch/imdb-${directImdbMatch}`);
                  }
                }}
                placeholder="Любой фильм, сериал или tt0816692..."
                className="w-full rounded-xl border border-white/15 bg-[#141414]/90 py-2 pl-9 pr-3 text-xs sm:text-sm text-white placeholder-zinc-500 transition focus:border-[#E50914] focus:outline-none"
              />
            </div>

            {directImdbMatch && (
              <Link
                href={`/watch/imdb-${directImdbMatch}`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#E50914] px-3 py-2 text-xs font-bold text-white hover:bg-[#ff2b36]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Смотреть {directImdbMatch}</span>
              </Link>
            )}

            <button
              type="button"
              onClick={() => setIsAddModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E50914]/40 bg-[#E50914]/15 px-3 py-2 text-xs sm:text-sm font-bold text-[#E50914] transition hover:bg-[#E50914] hover:text-white cursor-pointer"
              title="Добавить новый фильм или сериал"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">Добавить</span>
            </button>
          </div>
        </div>
      </header>

      {/* Hero Spotlight Banner with Embedded Live Trailer (switches dynamically between Movies & Series!) */}
      {activeTab !== "favorites" && (
        <HeroBanner
          activeTab={activeTab}
          onTabChange={(nextTab) => setActiveTab(nextTab)}
          banners={activeBanners}
          favoriteSlugs={favoriteSlugs}
          onToggleFavorite={handleToggleFavorite}
          onOpenTrailerModal={(item) => setTrailerModalItem(item)}
        />
      )}

      {/* Main Content Container */}
      <main
        className={`mx-auto max-w-[1440px] space-y-10 px-4 pb-20 sm:px-8 ${
          activeTab === "favorites" ? "pt-26" : "pt-10"
        }`}
      >
        {/* Mobile Quick Tab Bar */}
        <div className="flex md:hidden items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {(
            [
              { id: "movie", label: "Фильмы" },
              { id: "series", label: "Сериалы" },
              { id: "all", label: "Все источники (∞)" },
              { id: "favorites", label: `Моё кино (${favoriteSlugs.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`shrink-0 rounded-full px-4 py-2 text-xs font-bold transition cursor-pointer ${
                activeTab === t.id
                  ? "bg-[#E50914] text-white"
                  : "border border-white/10 bg-[#141414] text-zinc-300"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Continue Watching Shelf */}
        {continueWatchingItems.length > 0 && !searchInput && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Clock className="h-5 w-5 text-[#E50914]" />
                <h2 className="font-display text-xl font-bold text-white">
                  Продолжить просмотр
                </h2>
              </div>
              <span className="text-xs text-zinc-400">
                История просмотра синхронизирована
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {continueWatchingItems.slice(0, 4).map(({ media, prog }) => {
                const pct =
                  prog.durationSeconds > 0
                    ? Math.min(
                        100,
                        Math.max(
                          8,
                          (prog.progressSeconds / prog.durationSeconds) * 100
                        )
                      )
                    : 15;
                return (
                  <Link
                    key={media.slug}
                    href={`/watch/${media.slug}`}
                    className="group relative overflow-hidden rounded-2xl border border-white/10 bg-[#141414] transition hover:border-[#E50914]/60"
                  >
                    <div className="relative aspect-video w-full overflow-hidden">
                      <img
                        src={media.backdropUrl || media.posterUrl}
                        alt={media.title}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-transparent" />
                      <div className="absolute inset-0 flex items-center justify-center opacity-90 group-hover:scale-110 transition">
                        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#E50914] text-white shadow-lg">
                          <Play className="h-5 w-5 fill-white ml-0.5" />
                        </div>
                      </div>
                      <div className="absolute inset-x-3 bottom-2.5 flex items-end justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate font-display text-sm font-bold text-white">
                            {media.title}
                          </p>
                          <p className="font-mono-num text-[11px] text-zinc-300">
                            {media.type === "series" && prog.seasonNumber
                              ? `Сезон ${prog.seasonNumber}, Серия ${
                                  prog.episodeNumber ?? 1
                                } • `
                              : ""}
                            {formatTimecode(prog.progressSeconds)}
                          </p>
                        </div>
                      </div>
                      <div className="absolute inset-x-0 bottom-0 h-1 bg-white/20">
                        <div
                          className="h-full bg-[#E50914]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        {/* ================== MULTI-SOURCE + GENRES + RATING & RECENCY FILTER PANEL ================== */}
        <section
          id="catalog-filters"
          className="rounded-2xl border border-white/10 bg-[#141414]/90 p-5 sm:p-6 shadow-2xl space-y-5"
        >
          {/* Header of Filter Panel */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div className="flex items-center gap-2.5">
              <SlidersHorizontal className="h-5 w-5 text-[#E50914]" />
              <div>
                <h2 className="font-display text-lg sm:text-xl font-bold text-white">
                  {tabTitleLabel}
                </h2>
                <p className="text-xs text-zinc-400">
                  Бесконечная подгрузка из мировых каталогов • Полный фильм и все
                  серии прямо на сайте
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-red-600/30 bg-red-600/10 px-3 py-1.5 font-mono-num text-xs font-semibold text-red-400">
                <InfinityIcon className="h-4 w-4" />
                <span>Загружено: {displayedItems.length}</span>
                {hasMore && activeTab !== "favorites" && (
                  <span className="text-red-300/80">• автоподгрузка ↓</span>
                )}
              </span>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-600/35 bg-red-600/15 px-3 py-1.5 text-xs font-semibold text-red-400 transition hover:bg-red-600/25 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Сбросить фильтры</span>
                </button>
              )}
            </div>
          </div>

          {/* 0. MULTI-SOURCE SELECTOR ("Со всех источников") */}
          {activeTab !== "favorites" && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-400">
                  <Globe className="h-3.5 w-3.5 text-[#E50914]" />
                  <span>Источники фильмов и сериалов</span>
                </span>
                {activeSources.length > 0 && (
                  <span className="text-[11px] text-zinc-400">
                    Активны:{" "}
                    <strong className="text-zinc-200">
                      {activeSources.join(" • ")}
                    </strong>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {SOURCE_OPTIONS.map((src) => {
                  const disabled =
                    (activeTab === "series" && src.id === "yts") ||
                    (activeTab === "movie" && src.id === "tvmaze");
                  if (disabled) return null;

                  const active = selectedSource === src.id;
                  return (
                    <button
                      key={src.id}
                      type="button"
                      onClick={() => setSelectedSource(src.id)}
                      title={src.hint}
                      className={`shrink-0 rounded-xl border px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                        active
                          ? "border-[#E50914] bg-[#E50914]/20 text-[#E50914]"
                          : "border-white/10 bg-[#000000] text-zinc-300 hover:border-white/25 hover:text-white"
                      }`}
                    >
                      {src.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 1. GENRE PILLS (Разделение на жанры) */}
          <div className="space-y-2">
            <span className="block text-xs font-bold uppercase tracking-wider text-zinc-400">
              Разделение по жанрам
            </span>
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              <button
                type="button"
                onClick={() => setSelectedGenre("all")}
                className={`shrink-0 inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs sm:text-sm font-semibold transition cursor-pointer ${
                  selectedGenre === "all"
                    ? "bg-[#E50914] text-white shadow-md shadow-[#E50914]/25"
                    : "border border-white/10 bg-[#181818] text-zinc-300 hover:border-white/25 hover:text-white"
                }`}
              >
                <span>Все жанры</span>
              </button>

              {ALL_GENRES.map((genre) => {
                const isSelected = selectedGenre === genre;
                return (
                  <button
                    key={genre}
                    type="button"
                    onClick={() =>
                      setSelectedGenre(isSelected ? "all" : genre)
                    }
                    className={`shrink-0 inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs sm:text-sm font-semibold transition cursor-pointer ${
                      isSelected
                        ? "bg-[#E50914] text-white shadow-md shadow-[#E50914]/25"
                        : "border border-white/10 bg-[#181818] text-zinc-300 hover:border-white/25 hover:text-white"
                    }`}
                  >
                    <span>{genre}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. RATING + RECENCY + SORT CONTROLS */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 pt-1">
            {/* Rating Filter */}
            <div className="lg:col-span-5 space-y-2">
              <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-400">
                <Star className="h-3.5 w-3.5 text-[#E50914]" />
                <span>Фильтр рейтинга</span>
              </label>
              <div className="flex flex-wrap gap-1.5">
                {RATING_FILTERS.map((rf) => {
                  const active = ratingFilterId === rf.id;
                  return (
                    <button
                      key={rf.id}
                      type="button"
                      onClick={() => setRatingFilterId(rf.id)}
                      className={`rounded-xl px-3 py-2 font-mono-num text-xs font-bold transition cursor-pointer ${
                        active
                          ? "bg-red-600 text-zinc-950 shadow-md shadow-red-600/25"
                          : "border border-white/10 bg-[#000000] text-zinc-300 hover:border-red-500/40 hover:text-white"
                      }`}
                    >
                      {rf.id === "all" ? "Любой" : `★ ${rf.shortLabel}`}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Recency / Release Year Filter */}
            <div className="lg:col-span-4 space-y-2">
              <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-400">
                <Calendar className="h-3.5 w-3.5 text-[#E50914]" />
                <span>Фильтр новизны (год выхода)</span>
              </label>
              <select
                value={recencyFilterId}
                onChange={(e) => setRecencyFilterId(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-[#000000] px-3.5 py-2.5 text-xs sm:text-sm font-medium text-white focus:border-[#E50914] focus:outline-none cursor-pointer"
              >
                {RECENCY_FILTERS.map((rec) => (
                  <option key={rec.id} value={rec.id}>
                    {rec.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Sort Selector */}
            <div className="lg:col-span-3 space-y-2">
              <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-400">
                <ArrowUpDown className="h-3.5 w-3.5 text-[#E50914]" />
                <span>Сортировка</span>
              </label>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOptionId)}
                className="w-full rounded-xl border border-white/15 bg-[#000000] px-3.5 py-2.5 text-xs sm:text-sm font-medium text-white focus:border-[#E50914] focus:outline-none cursor-pointer"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Quick Presets */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs text-zinc-500 mr-1">Быстрый выбор:</span>
            <button
              type="button"
              onClick={() => {
                setRecencyFilterId(
                  recencyFilterId === "new_2025_2026" ? "all" : "new_2025_2026"
                );
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                recencyFilterId === "new_2025_2026"
                  ? "bg-[#E50914] text-white"
                  : "border border-white/10 bg-white/5 text-zinc-300 hover:border-[#E50914]/50"
              }`}
            >
              <Flame className="h-3.5 w-3.5" />
              <span>Новинки 2025–2026</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setRatingFilterId(ratingFilterId === "8.0" ? "all" : "8.0");
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                ratingFilterId === "8.0"
                  ? "bg-red-600 text-zinc-950"
                  : "border border-white/10 bg-white/5 text-zinc-300 hover:border-red-500/50"
              }`}
            >
              <Star className="h-3.5 w-3.5" />
              <span>Высокий рейтинг 8.0+</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectedSource(
                  selectedSource === "archive" ? "all" : "archive"
                );
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                selectedSource === "archive"
                  ? "bg-red-500 text-zinc-950"
                  : "border border-white/10 bg-white/5 text-zinc-300 hover:border-red-500/50"
              }`}
            >
              <Play className="h-3 w-3 fill-current" />
              <span>Прямой MP4 полный метр</span>
            </button>
          </div>
        </section>

        {/* ================== GENRE SHELVES (Подборки по жанрам) ================== */}
        {selectedGenre === "all" &&
          !searchInput &&
          activeTab !== "favorites" &&
          genreShelves.length > 0 && (
            <div className="space-y-10">
              <div className="space-y-1">
                <span className="text-xs font-bold uppercase tracking-widest text-[#E50914]">
                  Быстрые подборки по жанрам
                </span>
                <h2 className="font-display text-2xl font-extrabold text-white">
                  Жанровые витрины:{" "}
                  {activeTab === "series"
                    ? "сериалы"
                    : activeTab === "movie"
                    ? "фильмы"
                    : "кино и сериалы"}
                </h2>
              </div>

              {genreShelves.slice(0, 4).map((shelf) => (
                <section key={shelf.genre} className="space-y-4">
                  <div className="flex flex-wrap items-end justify-between gap-2">
                    <div>
                      <h3 className="font-display text-lg sm:text-xl font-bold text-white">
                        {shelf.title}
                      </h3>
                      <p className="text-xs sm:text-sm text-zinc-400">
                        {shelf.subtitle}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedGenre(shelf.genre);
                        document
                          .getElementById("infinite-catalog-grid")
                          ?.scrollIntoView({ behavior: "smooth" });
                      }}
                      className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-[#E50914] hover:underline cursor-pointer"
                    >
                      <span>Открыть бесконечную ленту «{shelf.genre}»</span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 sm:gap-5">
                    {shelf.items.slice(0, 6).map((item) => (
                      <MediaCard
                        key={`${shelf.genre}-${item.slug}`}
                        item={item}
                        isFavorite={favoriteSlugs.includes(item.slug)}
                        progress={
                          item.id > 0 ? progressMap.get(item.id) : undefined
                        }
                        onToggleFavorite={handleToggleFavorite}
                        onOpenTrailer={(m) => setTrailerModalItem(m)}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}

        {/* ================== INFINITE MULTI-SOURCE CATALOG GRID ================== */}
        <section id="infinite-catalog-grid" className="space-y-5 pt-2">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="font-display text-2xl font-extrabold text-white">
                {selectedGenre !== "all"
                  ? `${tabTitleLabel} — жанр «${selectedGenre}»`
                  : debouncedSearch
                  ? `Результаты поиска «${debouncedSearch}» со всех источников`
                  : `${tabTitleLabel}: бесконечная лента`}
              </h2>
              <p className="text-sm text-zinc-400">
                Прокручивайте страницу вниз — новые фильмы и сериалы
                подгружаются бесконечно. Внутри каждого тайтла доступен полный
                просмотр на нескольких серверах.
              </p>
            </div>
          </div>

          {isLoadingInitial ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 sm:gap-5">
              {Array.from({ length: 12 }).map((_, idx) => (
                <div key={idx} className="space-y-2.5 animate-pulse">
                  <div className="aspect-[2/3] w-full rounded-xl bg-white/8 border border-white/5" />
                  <div className="h-4 w-3/4 rounded bg-white/10" />
                  <div className="h-3 w-1/2 rounded bg-white/5" />
                </div>
              ))}
            </div>
          ) : displayedItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-white/10 bg-[#141414]/60 px-6 py-16 text-center">
              <Film className="mb-3 h-12 w-12 text-zinc-600" />
              <h3 className="font-display text-lg font-bold text-white">
                {activeTab === "favorites" && favoriteSlugs.length === 0
                  ? "В вашем списке избранного пока пусто"
                  : "По заданным фильтрам на этой странице ничего не найдено"}
              </h3>
              <p className="mt-1.5 max-w-md text-sm text-zinc-400">
                {activeTab === "favorites" && favoriteSlugs.length === 0
                  ? "Добавляйте любые фильмы и сериалы из бесконечной ленты в «Моё кино», чтобы вернуться к ним в один клик."
                  : "Попробуйте выбрать «Все источники», снизить порог рейтинга или сбросить фильтр года."}
              </p>
              <button
                type="button"
                onClick={() => {
                  if (activeTab === "favorites" && favoriteSlugs.length === 0) {
                    setActiveTab("movie");
                  } else {
                    resetFilters();
                  }
                }}
                className="mt-5 rounded-xl bg-[#E50914] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#ff2b36] cursor-pointer"
              >
                {activeTab === "favorites" && favoriteSlugs.length === 0
                  ? "Перейти к фильмам"
                  : "Сбросить ограничения"}
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 sm:gap-5">
                {displayedItems.map((item) => (
                  <MediaCard
                    key={item.slug}
                    item={item}
                    isFavorite={favoriteSlugs.includes(item.slug)}
                    progress={
                      item.id > 0 ? progressMap.get(item.id) : undefined
                    }
                    onToggleFavorite={handleToggleFavorite}
                    onOpenTrailer={(m) => setTrailerModalItem(m)}
                  />
                ))}
              </div>

              {/* Infinite Scroll Sentinel + Manual Load More Button */}
              {activeTab !== "favorites" && (
                <div
                  ref={loadMoreSentinelRef}
                  className="flex flex-col items-center justify-center gap-3 py-10"
                >
                  {isLoadingMore ? (
                    <div className="inline-flex items-center gap-3 rounded-2xl border border-[#E50914]/35 bg-[#141414] px-6 py-3.5 text-sm font-semibold text-[#E50914] shadow-lg">
                      <Loader2 className="h-5 w-5 animate-spin" />
                      <span>
                        Подгружаем страницу {page + 1} со всех источников...
                      </span>
                    </div>
                  ) : hasMore ? (
                    <button
                      type="button"
                      onClick={loadNextPage}
                      className="inline-flex items-center gap-2.5 rounded-2xl border border-[#E50914]/45 bg-[#141414] px-7 py-3.5 text-sm font-bold text-[#E50914] transition hover:bg-[#E50914] hover:text-white cursor-pointer shadow-lg"
                    >
                      <InfinityIcon className="h-5 w-5" />
                      <span>
                        Загрузить ещё фильмы и сериалы (страница {page + 1})
                      </span>
                    </button>
                  ) : (
                    <p className="text-xs text-zinc-500">
                      Все доступные результаты по текущему запросу загружены (
                      {displayedItems.length} тайтлов)
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-white/10 bg-[#000000] py-10">
        <div className="mx-auto flex max-w-[1440px] flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-8 text-xs text-zinc-500">
          <div className="flex items-center gap-2">
            <span className="flex items-center gap-2">
              <img
                src="/logo-cat.svg"
                alt="TopKino"
                className="h-6 w-6 rounded-md border border-white/10"
              />
              <span className="font-display font-black tracking-[0.16em] text-[#E50914]">
                TOPKINO
              </span>
            </span>
            <span>
              • Объединённый каталог фильмов и сериалов со всех открытых мировых
              источников
            </span>
          </div>
          <div className="flex flex-wrap gap-4">
            <button
              type="button"
              onClick={() => {
                setActiveTab("movie");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="hover:text-white cursor-pointer"
            >
              Фильмы
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("series");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="hover:text-white cursor-pointer"
            >
              Сериалы
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("all");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="hover:text-white cursor-pointer"
            >
              Все источники
            </button>
          </div>
        </div>
      </footer>

      {/* Trailer Modal */}
      <TrailerModal
        item={trailerModalItem}
        onClose={() => setTrailerModalItem(null)}
      />

      {/* Add Media Modal */}
      <AddMediaModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onCreated={(newItem) => {
          setBannersPool((prev) => [newItem, ...prev]);
          setFeedItems((prev) => [newItem, ...prev]);
          setActiveTab(newItem.type === "series" ? "series" : "movie");
        }}
      />
    </div>
  );
}
