"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { Episode, MediaItem, Review, WatchProgress } from "@/db/schema";
import { MultiSourcePlayer } from "./MultiSourcePlayer";
import { MediaCard } from "./MediaCard";
import { TrailerModal } from "./TrailerModal";
import {
  formatDuration,
  formatVotes,
  getOrCreateClientId,
} from "@/lib/client-id";
import {
  ArrowLeft,
  Play,
  Film,
  Tv,
  Bookmark,
  Check,
  Star,
  Clock,
  Layers,
  MessageSquare,
  Send,
  User,
} from "lucide-react";

interface WatchRoomClientProps {
  item: MediaItem;
  episodes: Episode[];
  initialReviews: Review[];
  similarItems: MediaItem[];
}

export function WatchRoomClient({
  item,
  episodes,
  initialReviews,
  similarItems,
}: WatchRoomClientProps) {
  const [displayTitle, setDisplayTitle] = useState<string>(item.title);
  const [displayDescription, setDisplayDescription] = useState<string>(
    item.description
  );
  const [episodePool, setEpisodePool] = useState<Episode[]>(episodes);

  const seasons = useMemo(() => {
    const set = new Set<number>();
    for (const ep of episodePool) set.add(ep.seasonNumber);
    if (set.size === 0 && item.type === "series") {
      const count = Math.max(1, item.seasonsCount || 2);
      for (let i = 1; i <= count; i++) set.add(i);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [episodePool, item.type, item.seasonsCount]);

  const [selectedSeason, setSelectedSeason] = useState<number>(
    seasons[0] ?? 1
  );
  const [selectedEpisodeNumber, setSelectedEpisodeNumber] = useState<number>(
    episodePool[0]?.episodeNumber ?? 1
  );
  const [playerMode, setPlayerMode] = useState<"watch" | "trailer">("watch");

  const [clientId, setClientId] = useState<string>("");
  const [favoriteSlugs, setFavoriteSlugs] = useState<string[]>([]);
  const [savedProgress, setSavedProgress] = useState<WatchProgress | null>(
    null
  );

  const [reviewsList, setReviewsList] = useState<Review[]>(initialReviews);
  const [currentRating, setCurrentRating] = useState<number>(item.rating);
  const [currentVotes, setCurrentVotes] = useState<number>(item.votesCount);

  const [authorName, setAuthorName] = useState("");
  const [userScore, setUserScore] = useState(9);
  const [commentText, setCommentText] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);

  const [trailerModalItem, setTrailerModalItem] = useState<MediaItem | null>(
    null
  );

  useEffect(() => {
    const cid = getOrCreateClientId();
    setClientId(cid);
    if (!cid) return;

    fetch(`/api/favorites?clientId=${encodeURIComponent(cid)}`)
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.favoriteSlugs)) setFavoriteSlugs(d.favoriteSlugs);
      })
      .catch(() => {});

    fetch(`/api/progress?clientId=${encodeURIComponent(cid)}`)
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.progress)) {
          const found = d.progress.find(
            (p: WatchProgress) => p.mediaId === item.id
          );
          if (found) {
            setSavedProgress(found);
            if (
              item.type === "series" &&
              found.seasonNumber &&
              found.episodeNumber
            ) {
              setSelectedSeason(found.seasonNumber);
              setSelectedEpisodeNumber(found.episodeNumber);
            }
          }
        }
      })
      .catch(() => {});
  }, [item.id, item.type]);

  const seasonEpisodes = useMemo(() => {
    return episodePool.filter((ep) => ep.seasonNumber === selectedSeason);
  }, [episodePool, selectedSeason]);

  const currentEpisode = useMemo(() => {
    if (item.type !== "series") return null;
    return (
      episodePool.find(
        (ep) =>
          ep.seasonNumber === selectedSeason &&
          ep.episodeNumber === selectedEpisodeNumber
      ) ?? null
    );
  }, [item.type, episodePool, selectedSeason, selectedEpisodeNumber]);

  const nextEpisodeCoords = useMemo(() => {
    if (item.type !== "series") return null;
    if (episodePool.length > 0) {
      const idx = episodePool.findIndex(
        (ep) =>
          ep.seasonNumber === selectedSeason &&
          ep.episodeNumber === selectedEpisodeNumber
      );
      if (idx >= 0 && idx + 1 < episodePool.length) {
        return {
          seasonNumber: episodePool[idx + 1].seasonNumber,
          episodeNumber: episodePool[idx + 1].episodeNumber,
        };
      }
      return null;
    }
    if (selectedEpisodeNumber < 12) {
      return {
        seasonNumber: selectedSeason,
        episodeNumber: selectedEpisodeNumber + 1,
      };
    }
    return null;
  }, [item.type, episodePool, selectedSeason, selectedEpisodeNumber]);

  const handleDiscoveredMetadata = useCallback(
    (payload: {
      russianTitle?: string | null;
      russianDescription?: string | null;
      episodes?: Array<{
        seasonNumber: number;
        episodeNumber: number;
        title: string;
        durationMinutes: number;
        thumbnailUrl?: string;
      }>;
    }) => {
      if (payload.russianTitle && item.sourceProvider !== "kinosfera") {
        setDisplayTitle(payload.russianTitle);
      }
      if (payload.russianDescription && item.sourceProvider !== "kinosfera") {
        setDisplayDescription(payload.russianDescription);
      }
      if (
        payload.episodes &&
        payload.episodes.length > 0 &&
        episodePool.length === 0
      ) {
        setEpisodePool(
          payload.episodes.map((ep, idx) => ({
            id: idx + 1,
            mediaId: item.id,
            seasonNumber: ep.seasonNumber,
            episodeNumber: ep.episodeNumber,
            title: ep.title,
            description: `Сезон ${ep.seasonNumber}, серия ${ep.episodeNumber} — смотреть онлайн в 1080p с русской озвучкой.`,
            durationMinutes: ep.durationMinutes,
            thumbnailUrl: ep.thumbnailUrl || item.backdropUrl,
            videoUrl: item.videoUrl,
          }))
        );
      }
    },
    [item.sourceProvider, item.id, item.backdropUrl, item.videoUrl, episodePool.length]
  );

  const handleSelectNextEpisode = () => {
    if (!nextEpisodeCoords) return;
    setSelectedSeason(nextEpisodeCoords.seasonNumber);
    setSelectedEpisodeNumber(nextEpisodeCoords.episodeNumber);
    setPlayerMode("watch");
  };

  const handleToggleFavorite = async (targetItem: MediaItem) => {
    const cid = clientId || getOrCreateClientId();
    const already = favoriteSlugs.includes(targetItem.slug);
    setFavoriteSlugs((prev) =>
      already
        ? prev.filter((s) => s !== targetItem.slug)
        : [...prev, targetItem.slug]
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
      if (Array.isArray(data.favoriteSlugs)) setFavoriteSlugs(data.favoriteSlugs);
    } catch {}
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    setSubmittingReview(true);
    try {
      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mediaId: item.id,
          authorName: authorName.trim() || "Зритель TopKino",
          rating: userScore,
          comment: commentText.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok && data.review) {
        setReviewsList((prev) => [data.review, ...prev]);
        if (data.rating) setCurrentRating(data.rating);
        if (data.votesCount) setCurrentVotes(data.votesCount);
        setCommentText("");
      }
    } catch {
    } finally {
      setSubmittingReview(false);
    }
  };

  const isFav = favoriteSlugs.includes(item.slug);
  const backHref = item.type === "series" ? "/?tab=series" : "/?tab=movie";

  const activeVideoUrl =
    playerMode === "trailer"
      ? item.trailerUrl
      : currentEpisode && currentEpisode.videoUrl.endsWith(".mp4")
      ? currentEpisode.videoUrl
      : item.videoUrl;

  const activePosterUrl =
    currentEpisode?.thumbnailUrl || item.backdropUrl || item.posterUrl;

  const resumeSeconds =
    playerMode === "watch" &&
    savedProgress &&
    (item.type === "movie" ||
      (savedProgress.seasonNumber === selectedSeason &&
        savedProgress.episodeNumber === selectedEpisodeNumber))
      ? savedProgress.progressSeconds
      : 0;

  return (
    <div className="min-h-screen bg-[#000000] text-[#F8FAFC]">
      {/* Top Cinema Navigation Bar */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#000000]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-8">
          <div className="flex items-center gap-4">
            <Link
              href={backHref}
              className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-zinc-200 transition hover:border-[#E50914] hover:text-white"
            >
              <ArrowLeft className="h-4 w-4 text-[#E50914]" />
              <span>
                {item.type === "series" ? "К сериалам" : "К фильмам"}
              </span>
            </Link>

            <Link href="/" className="hidden sm:flex items-center gap-2">
              <img
                src="/logo-cat.svg"
                alt="TopKino"
                className="h-8 w-8 rounded-lg border border-white/15"
              />
              <span className="font-display text-lg font-black tracking-[0.16em] text-[#E50914]">
                TOPKINO
              </span>
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/?tab=movie"
              className="hidden md:inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-zinc-300 hover:bg-white/10 hover:text-white"
            >
              <Film className="h-3.5 w-3.5" />
              <span>Фильмы</span>
            </Link>
            <Link
              href="/?tab=series"
              className="hidden md:inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-zinc-300 hover:bg-white/10 hover:text-white"
            >
              <Tv className="h-3.5 w-3.5" />
              <span>Сериалы</span>
            </Link>

            <button
              type="button"
              onClick={() => handleToggleFavorite(item)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                isFav
                  ? "border-red-500/50 bg-red-600/20 text-red-400"
                  : "border-white/15 bg-white/5 text-zinc-200 hover:border-white/35"
              }`}
            >
              {isFav ? (
                <>
                  <Check className="h-4 w-4" />
                  <span>В избранном</span>
                </>
              ) : (
                <>
                  <Bookmark className="h-4 w-4" />
                  <span>В избранное</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] space-y-8 px-4 py-8 sm:px-8">
        {/* Player Mode Bar + Title Header */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-md bg-[#E50914]/20 border border-[#E50914]/40 px-2.5 py-0.5 font-bold text-[#E50914]">
                {item.type === "series"
                  ? "ПОЛНЫЙ СЕРИАЛ ОНЛАЙН"
                  : "ПОЛНЫЙ ФИЛЬМ ОНЛАЙН"}
              </span>
              <span className="font-mono-num text-zinc-400">
                {item.releaseYear} • {item.country} • {item.ageRating}
              </span>
            </div>
            <h1 className="font-display text-2xl sm:text-4xl font-extrabold text-white">
              {displayTitle}
            </h1>
          </div>

          {/* Switch between Full Movie/Episode and Official Trailer */}
          <div className="inline-flex self-start rounded-xl border border-white/15 bg-[#141414] p-1">
            <button
              type="button"
              onClick={() => setPlayerMode("watch")}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs sm:text-sm font-bold transition cursor-pointer ${
                playerMode === "watch"
                  ? "bg-[#E50914] text-white"
                  : "text-zinc-300 hover:text-white"
              }`}
            >
              <Play className="h-4 w-4 fill-current" />
              <span>
                {item.type === "series"
                  ? "Смотреть сериал"
                  : "Смотреть полный фильм"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setPlayerMode("trailer")}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs sm:text-sm font-bold transition cursor-pointer ${
                playerMode === "trailer"
                  ? "bg-[#E50914] text-white"
                  : "text-zinc-300 hover:text-white"
              }`}
            >
              <Film className="h-4 w-4" />
              <span>Трейлер</span>
            </button>
          </div>
        </div>

        {/* Multi-Source Full Movie & Full Series Player */}
        <MultiSourcePlayer
          item={item}
          mode={playerMode}
          seasonNumber={selectedSeason}
          episodeNumber={selectedEpisodeNumber}
          episodeTitle={currentEpisode?.title}
          activeVideoUrl={activeVideoUrl}
          activePosterUrl={activePosterUrl}
          clientId={clientId}
          initialProgressSeconds={resumeSeconds}
          hasNextEpisode={Boolean(nextEpisodeCoords) && playerMode === "watch"}
          onNextEpisode={handleSelectNextEpisode}
          onDiscoveredMetadata={handleDiscoveredMetadata}
        />

        {/* ================== SERIES SEASON & EPISODE SELECTOR ================== */}
        {item.type === "series" && (
          <section className="rounded-2xl border border-white/10 bg-[#141414] p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
              <div className="flex items-center gap-2.5">
                <Layers className="h-5 w-5 text-[#E50914]" />
                <div>
                  <h2 className="font-display text-lg sm:text-xl font-bold text-white">
                    Все сезоны и серии ({episodePool.length || "полный доступ"})
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Выберите сезон и серию — плеер сразу переключит поток на
                    нужный эпизод
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {seasons.map((seasonNum) => (
                  <button
                    key={seasonNum}
                    type="button"
                    onClick={() => {
                      setSelectedSeason(seasonNum);
                      const firstEp = episodePool.find(
                        (e) => e.seasonNumber === seasonNum
                      );
                      setSelectedEpisodeNumber(firstEp?.episodeNumber ?? 1);
                      setPlayerMode("watch");
                    }}
                    className={`rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition cursor-pointer ${
                      selectedSeason === seasonNum
                        ? "bg-[#E50914] text-white shadow-md shadow-[#E50914]/25"
                        : "border border-white/10 bg-[#000000] text-zinc-300 hover:border-white/30"
                    }`}
                  >
                    Сезон {seasonNum}
                  </button>
                ))}
              </div>
            </div>

            {seasonEpisodes.length > 0 ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 max-h-[540px] overflow-y-auto pr-1">
                {seasonEpisodes.map((ep) => {
                  const isCurrent =
                    selectedSeason === ep.seasonNumber &&
                    selectedEpisodeNumber === ep.episodeNumber &&
                    playerMode === "watch";
                  return (
                    <button
                      key={`${ep.seasonNumber}-${ep.episodeNumber}-${ep.id}`}
                      type="button"
                      onClick={() => {
                        setSelectedSeason(ep.seasonNumber);
                        setSelectedEpisodeNumber(ep.episodeNumber);
                        setPlayerMode("watch");
                      }}
                      className={`group flex flex-col overflow-hidden rounded-xl border text-left transition-all cursor-pointer ${
                        isCurrent
                          ? "border-[#E50914] bg-[#181818] ring-2 ring-[#E50914]/35"
                          : "border-white/10 bg-[#000000] hover:border-white/30"
                      }`}
                    >
                      <div className="relative aspect-video w-full overflow-hidden bg-zinc-900">
                        <img
                          src={ep.thumbnailUrl || item.backdropUrl}
                          alt={ep.title}
                          loading="lazy"
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
                        <span className="absolute top-2.5 left-2.5 rounded-md bg-black/75 px-2 py-0.5 font-mono-num text-[11px] font-bold text-white">
                          С{ep.seasonNumber}:Э{ep.episodeNumber}
                        </span>
                        <span className="absolute bottom-2 right-2.5 font-mono-num text-[11px] text-zinc-200">
                          {ep.durationMinutes} мин
                        </span>
                        {isCurrent && (
                          <span className="absolute top-2.5 right-2.5 rounded-md bg-[#E50914] px-2 py-0.5 text-[10px] font-extrabold text-white">
                            ИДЁТ СЕЙЧАС
                          </span>
                        )}
                      </div>
                      <div className="p-3.5 space-y-1">
                        <p className="truncate font-display text-sm font-bold text-white group-hover:text-[#E50914]">
                          {ep.episodeNumber}. {ep.title}
                        </p>
                        <p className="line-clamp-2 text-xs text-zinc-400">
                          {ep.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              /* Fallback interactive episode grid if an IMDb mini-series has no TVmaze episode metadata */
              <div className="flex flex-wrap gap-2">
                {Array.from({ length: 12 }).map((_, i) => {
                  const epNum = i + 1;
                  const active = selectedEpisodeNumber === epNum;
                  return (
                    <button
                      key={epNum}
                      type="button"
                      onClick={() => {
                        setSelectedEpisodeNumber(epNum);
                        setPlayerMode("watch");
                      }}
                      className={`rounded-xl border px-4 py-2.5 font-mono-num text-xs font-bold transition cursor-pointer ${
                        active
                          ? "border-[#E50914] bg-[#E50914] text-white"
                          : "border-white/10 bg-[#000000] text-zinc-300 hover:border-white/30"
                      }`}
                    >
                      Серия {epNum}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* ================== DETAILS + REVIEWS TWO-COLUMN LAYOUT ================== */}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Left 7 Cols: Synopsis, Cast, Metadata */}
          <div className="lg:col-span-7 space-y-6 rounded-2xl border border-white/10 bg-[#141414] p-6">
            <div className="flex flex-col gap-6 sm:flex-row">
              <img
                src={item.posterUrl}
                alt={item.title}
                className="h-64 w-44 shrink-0 rounded-xl border border-white/10 object-cover shadow-xl"
              />
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-red-600/20 border border-red-500/40 px-3 py-1 font-mono-num text-sm font-extrabold text-red-400">
                    <Star className="h-4 w-4 fill-red-500 text-red-500" />
                    {currentRating.toFixed(1)}
                    <span className="text-xs font-normal text-red-300/75">
                      ({formatVotes(currentVotes)} оценок)
                    </span>
                  </span>

                  <span className="rounded-lg border border-[#E50914]/40 bg-[#E50914]/15 px-2.5 py-1 font-mono-num text-xs font-bold text-[#E50914]">
                    {item.quality}
                  </span>

                  <span className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-zinc-300">
                    <Clock className="h-3.5 w-3.5 text-[#E50914]" />
                    {item.type === "series"
                      ? `${seasons.length} сез. • ~${item.durationMinutes} мин серия`
                      : formatDuration(item.durationMinutes)}
                  </span>
                </div>

                <div>
                  <p className="text-sm text-zinc-400">{item.originalTitle}</p>
                  <p className="mt-1 text-sm font-semibold italic text-[#E50914]">
                    «{item.tagline}»
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {item.genres.map((genre) => (
                    <Link
                      key={genre}
                      href={`/?tab=${item.type}&genre=${encodeURIComponent(
                        genre
                      )}`}
                      className="rounded-full border border-white/15 bg-[#000000] px-3.5 py-1 text-xs font-semibold text-zinc-200 transition hover:border-[#E50914] hover:text-[#E50914]"
                    >
                      {genre}
                    </Link>
                  ))}
                </div>

                <div className="space-y-1.5 text-xs sm:text-sm text-zinc-300">
                  <p>
                    <span className="text-zinc-500">Режиссёр / Студия:</span>{" "}
                    <strong className="text-white">{item.director}</strong>
                  </p>
                  <p>
                    <span className="text-zinc-500">Страна / Каталог:</span>{" "}
                    {item.country}
                  </p>
                  <p>
                    <span className="text-zinc-500">В ролях:</span>{" "}
                    {item.castList.join(", ")}
                  </p>
                </div>
              </div>
            </div>

            <div className="border-t border-white/10 pt-4 space-y-2">
              <h3 className="font-display text-base font-bold text-white">
                О сюжете
              </h3>
              <p className="text-sm sm:text-base leading-relaxed text-zinc-300">
                {displayDescription}
              </p>
            </div>
          </div>

          {/* Right 5 Cols: Viewer Reviews & Rating Form */}
          <div className="lg:col-span-5 space-y-5 rounded-2xl border border-white/10 bg-[#141414] p-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-5 w-5 text-[#E50914]" />
                <h3 className="font-display text-lg font-bold text-white">
                  Отзывы зрителей ({reviewsList.length})
                </h3>
              </div>
            </div>

            <form
              onSubmit={handleReviewSubmit}
              className="space-y-3 rounded-xl border border-white/10 bg-[#000000] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  type="text"
                  value={authorName}
                  onChange={(e) => setAuthorName(e.target.value)}
                  placeholder="Ваше имя"
                  className="w-44 rounded-lg border border-white/10 bg-[#141414] px-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:border-[#E50914] focus:outline-none"
                />

                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-zinc-400">Оценка:</span>
                  <select
                    value={userScore}
                    onChange={(e) => setUserScore(Number(e.target.value))}
                    className="rounded-lg border border-white/15 bg-[#141414] px-2.5 py-1.5 font-mono-num text-xs font-bold text-[#E50914] focus:outline-none"
                  >
                    {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => (
                      <option key={n} value={n}>
                        ★ {n} / 10
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <textarea
                rows={2}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Поделитесь впечатлениями о просмотре..."
                className="w-full rounded-lg border border-white/10 bg-[#141414] p-2.5 text-xs sm:text-sm text-white placeholder-zinc-500 focus:border-[#E50914] focus:outline-none"
              />

              <button
                type="submit"
                disabled={submittingReview || !commentText.trim()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#E50914] py-2 text-xs font-bold text-white transition hover:bg-[#ff2b36] disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                <span>
                  {submittingReview ? "Отправка..." : "Оставить отзыв и оценку"}
                </span>
              </button>
            </form>

            <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
              {reviewsList.length === 0 ? (
                <p className="text-xs text-zinc-500 py-4 text-center">
                  Станьте первым зрителем, оставившим отзыв к этому тайтлу!
                </p>
              ) : (
                reviewsList.map((rev) => (
                  <div
                    key={rev.id}
                    className="rounded-xl border border-white/8 bg-[#000000]/75 p-3.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-200">
                        <User className="h-3.5 w-3.5 text-[#E50914]" />
                        {rev.authorName}
                      </span>
                      <span className="rounded-md bg-red-600/15 px-2 py-0.5 font-mono-num text-xs font-bold text-red-500">
                        ★ {rev.rating}/10
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-zinc-300">
                      {rev.comment}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* ================== SIMILAR MOVIES & SERIES ================== */}
        {similarItems.length > 0 && (
          <section className="space-y-4 pt-4 border-t border-white/10">
            <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white">
              Похожие {item.type === "series" ? "сериалы" : "фильмы"} со всех
              источников
            </h2>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 sm:gap-5">
              {similarItems.slice(0, 6).map((sim) => (
                <MediaCard
                  key={sim.slug}
                  item={sim}
                  isFavorite={favoriteSlugs.includes(sim.slug)}
                  onToggleFavorite={handleToggleFavorite}
                  onOpenTrailer={(m) => setTrailerModalItem(m)}
                />
              ))}
            </div>
          </section>
        )}
      </main>

      <TrailerModal
        item={trailerModalItem}
        onClose={() => setTrailerModalItem(null)}
      />
    </div>
  );
}
