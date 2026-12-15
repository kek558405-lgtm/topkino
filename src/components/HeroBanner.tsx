"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { MediaItem } from "@/db/schema";
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Bookmark,
  Check,
  Maximize2,
  Film,
  Tv,
  Sparkles,
  Star,
  Clock,
  Layers,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { formatDuration, formatTimecode, formatVotes } from "@/lib/client-id";

export type CatalogTab = "movie" | "series" | "all" | "favorites";

interface HeroBannerProps {
  activeTab: CatalogTab;
  onTabChange: (tab: CatalogTab) => void;
  banners: MediaItem[];
  favoriteSlugs: string[];
  onToggleFavorite: (item: MediaItem) => void;
  onOpenTrailerModal: (item: MediaItem) => void;
}

export function HeroBanner({
  activeTab,
  onTabChange,
  banners,
  favoriteSlugs,
  onToggleFavorite,
  onOpenTrailerModal,
}: HeroBannerProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isPlayingTrailer, setIsPlayingTrailer] = useState(true);
  const [isMuted, setIsMuted] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [videoReady, setVideoReady] = useState(false);
  const [cinemaFocus, setCinemaFocus] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  // Reset banner index when switching between Movies and Series tabs
  useEffect(() => {
    setSelectedIndex(0);
  }, [activeTab]);

  const safeIndex = banners.length > 0 ? selectedIndex % banners.length : 0;
  const activeItem = banners[safeIndex] ?? null;

  useEffect(() => {
    setVideoReady(false);
    setCurrentTime(0);
    setDuration(0);
    setIsPlayingTrailer(true);

    const video = videoRef.current;
    if (!video || !activeItem) return;

    video.currentTime = 0;
    video.muted = isMuted;
    const playPromise = video.play();
    if (playPromise !== undefined) {
      playPromise.catch(() => {
        // Fallback: browser autoplay policy requires muted first
        video.muted = true;
        setIsMuted(true);
        video.play().catch(() => {
          setIsPlayingTrailer(false);
        });
      });
    }
  }, [activeItem?.id]);

  const toggleTrailerPlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => {});
      setIsPlayingTrailer(true);
    } else {
      video.pause();
      setIsPlayingTrailer(false);
    }
  };

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    const nextMuted = !isMuted;
    video.muted = nextMuted;
    setIsMuted(nextMuted);
    if (video.paused) {
      video.play().catch(() => {});
      setIsPlayingTrailer(true);
    }
  };

  const handleScrub = (e: React.MouseEvent<HTMLDivElement>) => {
    const video = videoRef.current;
    if (!video || !duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    video.currentTime = ratio * duration;
    setCurrentTime(ratio * duration);
  };

  const handlePrevBanner = () => {
    if (banners.length <= 1) return;
    setSelectedIndex((prev) => (prev - 1 + banners.length) % banners.length);
  };

  const handleNextBanner = () => {
    if (banners.length <= 1) return;
    setSelectedIndex((prev) => (prev + 1) % banners.length);
  };

  if (!activeItem) {
    return null;
  }

  const isFav = favoriteSlugs.includes(activeItem.slug);
  const progressPct =
    duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <section className="relative w-full min-h-[660px] lg:min-h-[760px] overflow-hidden border-b border-white/10 bg-[#000000]">
      {/* Backdrop image fallback + smooth transition */}
      <img
        src={activeItem.backdropUrl}
        alt={activeItem.title}
        className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ${
          videoReady ? "opacity-35" : "opacity-85"
        }`}
      />

      {/* Live Inline Trailer Video inside the Hero Banner */}
      <video
        ref={videoRef}
        key={activeItem.trailerUrl + "_" + activeItem.id}
        src={activeItem.trailerUrl}
        poster={activeItem.backdropUrl}
        autoPlay
        loop
        muted={isMuted}
        playsInline
        onLoadedMetadata={(e) => {
          setDuration(e.currentTarget.duration || 0);
          setVideoReady(true);
        }}
        onCanPlay={() => setVideoReady(true)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onPlay={() => setIsPlayingTrailer(true)}
        onPause={() => setIsPlayingTrailer(false)}
        className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ${
          videoReady ? "opacity-95" : "opacity-0"
        }`}
      />

      {/* Multi-directional obsidian cinema vignette masks */}
      <div
        className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ${
          cinemaFocus ? "opacity-35" : "opacity-100"
        }`}
      >
        <div className="absolute inset-0 bg-gradient-to-r from-[#000000] via-[#000000]/75 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#000000] via-[#000000]/25 to-[#000000]/60" />
      </div>

      {/* Main Content Container */}
      <div className="relative z-10 mx-auto flex min-h-[660px] lg:min-h-[760px] max-w-[1440px] flex-col justify-between px-4 pt-24 pb-8 sm:px-8 lg:pt-28 lg:pb-12">
        {/* Top Row: Prominent Mode Switcher (Фильмы / Сериалы / Все) + Live Trailer Indicator */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#141414]/85 p-1.5 backdrop-blur-xl shadow-2xl">
            <button
              type="button"
              onClick={() => onTabChange("movie")}
              className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-all cursor-pointer ${
                activeTab === "movie"
                  ? "bg-[#E50914] text-white shadow-[0_0_20px_rgba(229,20,20,0.45)]"
                  : "text-zinc-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              <Film className="h-4 w-4" />
              <span>Фильмы</span>
            </button>
            <button
              type="button"
              onClick={() => onTabChange("series")}
              className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-all cursor-pointer ${
                activeTab === "series"
                  ? "bg-[#E50914] text-white shadow-[0_0_20px_rgba(229,20,20,0.45)]"
                  : "text-zinc-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              <Tv className="h-4 w-4" />
              <span>Сериалы</span>
            </button>
            <button
              type="button"
              onClick={() => onTabChange("all")}
              className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-all cursor-pointer ${
                activeTab === "all"
                  ? "bg-[#E50914] text-white shadow-[0_0_20px_rgba(229,9,20,0.45)]"
                  : "text-zinc-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              <Sparkles className="h-4 w-4" />
              <span className="hidden sm:inline">Все премьеры</span>
              <span className="sm:hidden">Все</span>
            </button>
          </div>

          {/* Right badge: Live Trailer Status + Focus Mode */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setCinemaFocus((v) => !v)}
              className="hidden sm:inline-flex items-center gap-2 rounded-full border border-white/15 bg-[#141414]/80 px-3.5 py-1.5 text-xs font-medium text-zinc-200 backdrop-blur-md transition hover:border-[#E50914]/60 hover:text-white cursor-pointer"
              title="Скрыть или показать затемнение для обзора трейлера"
            >
              <Maximize2 className="h-3.5 w-3.5 text-[#E50914]" />
              <span>{cinemaFocus ? "Показать описание" : "Чистый кадр трейлера"}</span>
            </button>

            <div className="inline-flex items-center gap-2.5 rounded-full border border-[#E50914]/35 bg-[#141414]/85 px-3.5 py-1.5 backdrop-blur-md">
              <div className="flex h-3.5 items-end gap-0.5">
                <span
                  className={`w-1 rounded-full bg-[#E50914] h-3.5 origin-bottom ${
                    isPlayingTrailer ? "animate-eq-1" : "scale-y-30"
                  }`}
                />
                <span
                  className={`w-1 rounded-full bg-[#E50914] h-3.5 origin-bottom ${
                    isPlayingTrailer ? "animate-eq-2" : "scale-y-50"
                  }`}
                />
                <span
                  className={`w-1 rounded-full bg-[#E50914] h-3.5 origin-bottom ${
                    isPlayingTrailer ? "animate-eq-3" : "scale-y-40"
                  }`}
                />
              </div>
              <span className="text-xs font-semibold tracking-wide text-[#F8FAFC]">
                {activeItem.type === "series"
                  ? "ТРЕЙЛЕР СЕРИАЛА В БАННЕРЕ"
                  : "ТРЕЙЛЕР ФИЛЬМА В БАННЕРЕ"}
              </span>
            </div>
          </div>
        </div>

        {/* Center-Bottom Split: Left Editorial Info + Right Trailer Controller & Spotlight Switcher */}
        <div className="mt-8 grid grid-cols-1 items-end gap-8 lg:grid-cols-12">
          {/* Left Column: Featured Movie / Series Spotlight Details */}
          <div
            className={`lg:col-span-7 space-y-5 transition-opacity duration-500 ${
              cinemaFocus ? "opacity-20 hover:opacity-100" : "opacity-100"
            }`}
          >
            {/* Badges Row */}
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-[#E50914] px-2.5 py-1 text-xs font-bold tracking-wider uppercase text-white shadow-lg shadow-[#E50914]/30">
                {activeItem.type === "series" ? "Премьера сериала" : "Главный фильм"}
              </span>

              <span className="inline-flex items-center gap-1 rounded-md bg-red-600/20 border border-red-500/35 px-2.5 py-1 font-mono-num text-xs font-bold text-red-400">
                <Star className="h-3.5 w-3.5 fill-red-500 text-red-500" />
                {activeItem.rating.toFixed(1)}
                <span className="text-red-300/70 font-normal ml-0.5">
                  ({formatVotes(activeItem.votesCount)})
                </span>
              </span>

              <span className="rounded-md border border-white/15 bg-white/10 px-2.5 py-1 font-mono-num text-xs font-semibold text-zinc-100">
                {activeItem.releaseYear}
              </span>

              <span className="rounded-md border border-[#E50914]/40 bg-[#E50914]/15 px-2.5 py-1 font-mono-num text-xs font-bold text-[#E50914]">
                {activeItem.quality}
              </span>

              <span className="rounded-md border border-white/15 bg-black/50 px-2 py-1 font-mono-num text-xs font-semibold text-zinc-300">
                {activeItem.ageRating}
              </span>

              {activeItem.type === "series" ? (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-red-500/35 bg-red-600/15 px-2.5 py-1 text-xs font-semibold text-red-300">
                  <Layers className="h-3.5 w-3.5" />
                  {activeItem.seasonsCount} сезона • {activeItem.episodesCount} серий
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-black/40 px-2.5 py-1 text-xs font-medium text-zinc-200">
                  <Clock className="h-3.5 w-3.5 text-[#E50914]" />
                  {formatDuration(activeItem.durationMinutes)}
                </span>
              )}
            </div>

            {/* Title & Original Title */}
            <div className="space-y-1.5">
              <h1 className="font-display text-3xl font-extrabold tracking-tight text-white sm:text-5xl lg:text-[54px] lg:leading-[1.08] drop-shadow-[0_6px_28px_rgba(0,0,0,0.85)]">
                {activeItem.title}
              </h1>
              <p className="text-sm font-medium tracking-wide text-zinc-400 sm:text-base">
                {activeItem.originalTitle} • {activeItem.country} • Реж.{" "}
                <span className="text-zinc-200">{activeItem.director}</span>
              </p>
            </div>

            {/* Genres Pills */}
            <div className="flex flex-wrap items-center gap-2">
              {activeItem.genres.map((genre) => (
                <span
                  key={genre}
                  className="rounded-full border border-white/15 bg-white/8 px-3 py-1 text-xs font-medium text-zinc-200 backdrop-blur-sm"
                >
                  {genre}
                </span>
              ))}
            </div>

            {/* Tagline & Synopsis */}
            <div className="max-w-2xl space-y-2">
              <p className="text-sm font-semibold italic text-[#E50914]">
                «{activeItem.tagline}»
              </p>
              <p className="line-clamp-3 text-sm leading-relaxed text-zinc-200/90 sm:text-base">
                {activeItem.description}
              </p>
            </div>

            {/* Primary CTA Buttons */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href={`/watch/${activeItem.slug}`}
                className="inline-flex items-center gap-2.5 rounded-xl bg-[#E50914] px-6 py-3.5 text-sm font-bold text-white shadow-[0_10px_30px_rgba(229,20,20,0.38)] transition-all hover:bg-[#ff2b36] hover:scale-[1.02] active:scale-[0.99]"
              >
                <Play className="h-5 w-5 fill-white" />
                <span>
                  {activeItem.type === "series"
                    ? "Смотреть сериал (1 сезон)"
                    : "Смотреть фильм онлайн"}
                </span>
              </Link>

              <button
                type="button"
                onClick={() => onOpenTrailerModal(activeItem)}
                className="inline-flex items-center gap-2.5 rounded-xl border border-white/20 bg-white/10 px-5 py-3.5 text-sm font-semibold text-white backdrop-blur-md transition hover:border-[#E50914]/70 hover:bg-white/15 cursor-pointer"
              >
                <Film className="h-4 w-4 text-[#E50914]" />
                <span>Трейлер на весь экран</span>
              </button>

              <button
                type="button"
                onClick={toggleMute}
                className={`inline-flex items-center gap-2 rounded-xl border px-4 py-3.5 text-sm font-semibold backdrop-blur-md transition cursor-pointer ${
                  !isMuted
                    ? "border-[#E50914] bg-[#E50914]/20 text-[#E50914]"
                    : "border-white/20 bg-[#141414]/80 text-zinc-200 hover:border-white/40 hover:text-white"
                }`}
                title={isMuted ? "Включить звук трейлера" : "Выключить звук трейлера"}
              >
                {isMuted ? (
                  <>
                    <VolumeX className="h-4 w-4" />
                    <span>Звук трейлера</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-4 w-4" />
                    <span>Звук включён</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => onToggleFavorite(activeItem)}
                className={`inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-3.5 text-sm font-semibold backdrop-blur-md transition cursor-pointer ${
                  isFav
                    ? "border-red-500/50 bg-red-600/20 text-red-400"
                    : "border-white/20 bg-[#141414]/80 text-zinc-200 hover:border-white/40 hover:text-white"
                }`}
                title={isFav ? "В избранном" : "Сохранить в избранное"}
              >
                {isFav ? (
                  <>
                    <Check className="h-4 w-4" />
                    <span className="hidden sm:inline">В избранном</span>
                  </>
                ) : (
                  <>
                    <Bookmark className="h-4 w-4" />
                    <span className="hidden sm:inline">Буду смотреть</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Right Column: Interactive Banner Trailer Dock + Featured Carousel Selector */}
          <div className="lg:col-span-5 space-y-4">
            {/* Inline Trailer Control Card */}
            <div className="rounded-2xl border border-white/15 bg-[#141414]/85 p-4 backdrop-blur-xl shadow-2xl">
              <div className="flex items-center justify-between gap-3 mb-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={toggleTrailerPlay}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E50914] text-white transition hover:bg-[#ff2b36] cursor-pointer"
                    aria-label={isPlayingTrailer ? "Пауза трейлера" : "Запустить трейлер"}
                  >
                    {isPlayingTrailer ? (
                      <Pause className="h-4 w-4 fill-white" />
                    ) : (
                      <Play className="h-4 w-4 fill-white ml-0.5" />
                    )}
                  </button>
                  <div className="min-w-0">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#E50914]">
                      Официальный трейлер ({activeItem.quality})
                    </p>
                    <p className="truncate text-xs text-zinc-300">
                      {activeItem.title} ({activeItem.releaseYear})
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono-num text-xs text-zinc-400">
                    {formatTimecode(currentTime)} /{" "}
                    {duration ? formatTimecode(duration) : "0:30"}
                  </span>
                  <button
                    type="button"
                    onClick={toggleMute}
                    className="rounded-lg border border-white/10 bg-white/5 p-2 text-zinc-200 hover:border-[#E50914]/50 hover:text-[#E50914] transition cursor-pointer"
                    aria-label="Переключить звук"
                  >
                    {isMuted ? (
                      <VolumeX className="h-4 w-4" />
                    ) : (
                      <Volume2 className="h-4 w-4 text-[#E50914]" />
                    )}
                  </button>
                </div>
              </div>

              {/* Interactive Scrubbing Timeline */}
              <div
                onClick={handleScrub}
                className="group relative h-2 w-full cursor-pointer rounded-full bg-white/15 overflow-hidden"
                title="Перемотать трейлер"
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#E50914] to-[#F40612] transition-all duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            {/* Spotlight Switcher Thumbnails (Switch between Featured Movies or Featured Series) */}
            {banners.length > 1 && (
              <div className="rounded-2xl border border-white/10 bg-[#141414]/75 p-3.5 backdrop-blur-xl">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    {activeTab === "series"
                      ? "Топ сериалов в баннере"
                      : activeTab === "movie"
                      ? "Топ фильмов в баннере"
                      : "Главные премьеры недели"}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handlePrevBanner}
                      className="rounded-lg border border-white/10 bg-white/5 p-1 text-zinc-300 hover:bg-white/15 hover:text-white cursor-pointer"
                      aria-label="Предыдущий баннер"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={handleNextBanner}
                      className="rounded-lg border border-white/10 bg-white/5 p-1 text-zinc-300 hover:bg-white/15 hover:text-white cursor-pointer"
                      aria-label="Следующий баннер"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {banners.slice(0, 4).map((bItem, idx) => {
                    const isCurrent = bItem.id === activeItem.id;
                    return (
                      <button
                        key={bItem.id}
                        type="button"
                        onClick={() => setSelectedIndex(idx)}
                        className={`group relative overflow-hidden rounded-xl border text-left transition-all cursor-pointer ${
                          isCurrent
                            ? "border-[#E50914] ring-2 ring-[#E50914]/40 scale-[1.02]"
                            : "border-white/10 opacity-70 hover:opacity-100 hover:border-white/30"
                        }`}
                      >
                        <div className="aspect-video w-full overflow-hidden bg-zinc-900">
                          <img
                            src={bItem.backdropUrl}
                            alt={bItem.title}
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent" />
                        </div>
                        <div className="absolute inset-x-2 bottom-1.5">
                          <p className="truncate text-[11px] font-bold text-white leading-tight">
                            {bItem.title}
                          </p>
                          <p className="font-mono-num text-[10px] text-[#E50914]">
                            ★ {bItem.rating.toFixed(1)} • {bItem.releaseYear}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
