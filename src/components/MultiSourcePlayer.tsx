"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import type { MediaItem } from "@/db/schema";
import type {
  ResolvedEpisodeMeta,
  ResolvedStreamOption,
} from "@/app/api/stream-resolve/route";
import { CinemaPlayer } from "./CinemaPlayer";
import {
  Server,
  SkipForward,
  Sparkles,
  CheckCircle2,
  RefreshCw,
  Film,
  Tv,
  ShieldCheck,
  Loader2,
  Maximize2,
  Minimize2,
} from "lucide-react";

interface MultiSourcePlayerProps {
  item: MediaItem;
  mode: "watch" | "trailer";
  seasonNumber?: number;
  episodeNumber?: number;
  episodeTitle?: string;
  activeVideoUrl: string;
  activePosterUrl: string;
  clientId: string;
  initialProgressSeconds?: number;
  hasNextEpisode?: boolean;
  onNextEpisode?: () => void;
  onDiscoveredMetadata?: (payload: {
    russianTitle?: string | null;
    russianDescription?: string | null;
    episodes?: ResolvedEpisodeMeta[];
  }) => void;
}

export function MultiSourcePlayer({
  item,
  mode,
  seasonNumber = 1,
  episodeNumber = 1,
  episodeTitle,
  activeVideoUrl,
  activePosterUrl,
  clientId,
  initialProgressSeconds = 0,
  hasNextEpisode = false,
  onNextEpisode,
  onDiscoveredMetadata,
}: MultiSourcePlayerProps) {
  const [resolvedStreams, setResolvedStreams] = useState<
    ResolvedStreamOption[]
  >([]);
  const [resolving, setResolving] = useState<boolean>(mode === "watch");
  const [selectedServerId, setSelectedServerId] = useState<string>("");
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const [iframeLoading, setIframeLoading] = useState<boolean>(true);

  const iframeContainerRef = useRef<HTMLDivElement | null>(null);
  const [isIframeNativeFs, setIsIframeNativeFs] = useState<boolean>(false);
  const [isIframeWindowFs, setIsIframeWindowFs] = useState<boolean>(false);
  const isIframeExpanded = isIframeNativeFs || isIframeWindowFs;

  const fetchStreams = useCallback(async () => {
    if (mode === "trailer") {
      const trailerList: ResolvedStreamOption[] = [
        {
          id: "mp4-trailer-4k",
          name: "Трейлер 4K (Прямой поток)",
          badge: "Мгновенный запуск",
          kind: "mp4",
          url: item.trailerUrl,
        },
      ];
      if (item.youtubeTrailerId) {
        trailerList.push({
          id: "yt-trailer",
          name: "YouTube Трейлер",
          badge: "Альтернативный",
          kind: "iframe",
          url: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(
            item.youtubeTrailerId
          )}?autoplay=1&rel=0&modestbranding=1`,
        });
      }
      setResolvedStreams(trailerList);
      setSelectedServerId(trailerList[0].id);
      setResolving(false);
      return;
    }

    setResolving(true);
    try {
      const qs = new URLSearchParams();
      if (item.imdbId) qs.set("imdb", item.imdbId);
      if (item.archiveId) qs.set("archiveId", item.archiveId);
      qs.set("title", item.originalTitle || item.title);
      qs.set("year", String(item.releaseYear));
      qs.set("type", item.type === "series" ? "series" : "movie");
      qs.set("season", String(Math.max(1, seasonNumber)));
      qs.set("episode", String(Math.max(1, episodeNumber)));
      qs.set("fallbackUrl", activeVideoUrl);
      qs.set("_r", String(reloadNonce));

      const res = await fetch(`/api/stream-resolve?${qs.toString()}`);
      const data = await res.json();

      const list: ResolvedStreamOption[] = Array.isArray(data.streams)
        ? data.streams
        : [];

      if (list.length > 0) {
        setResolvedStreams(list);
        setSelectedServerId((prev) =>
          list.some((s) => s.id === prev) ? prev : list[0].id
        );
      } else {
        const fallback: ResolvedStreamOption = {
          id: "fallback-mp4",
          name: "Прямой поток TopKino",
          badge: "HTML5 Видео",
          kind: "mp4",
          url: activeVideoUrl,
        };
        setResolvedStreams([fallback]);
        setSelectedServerId(fallback.id);
      }

      if (onDiscoveredMetadata) {
        onDiscoveredMetadata({
          russianTitle: data.russianTitle,
          russianDescription: data.russianDescription,
          episodes: Array.isArray(data.discoveredEpisodes)
            ? data.discoveredEpisodes
            : undefined,
        });
      }
    } catch {
      const fallback: ResolvedStreamOption = {
        id: "fallback-mp4",
        name: "Прямой поток TopKino",
        badge: "HTML5 Видео",
        kind: "mp4",
        url: activeVideoUrl,
      };
      setResolvedStreams([fallback]);
      setSelectedServerId(fallback.id);
    } finally {
      setResolving(false);
    }
  }, [
    mode,
    item.imdbId,
    item.archiveId,
    item.originalTitle,
    item.title,
    item.releaseYear,
    item.type,
    item.trailerUrl,
    item.youtubeTrailerId,
    seasonNumber,
    episodeNumber,
    activeVideoUrl,
    reloadNonce,
    onDiscoveredMetadata,
  ]);

  useEffect(() => {
    fetchStreams();
  }, [fetchStreams]);

  const activeServer =
    resolvedStreams.find((s) => s.id === selectedServerId) ??
    resolvedStreams[0];

  useEffect(() => {
    setIframeLoading(true);
    setIsIframeWindowFs(false);
  }, [activeServer?.url]);

  // Track native fullscreen changes & Esc key for iframe mode
  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsIframeNativeFs(active);
      if (active) setIsIframeWindowFs(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isIframeWindowFs) {
        setIsIframeWindowFs(false);
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isIframeWindowFs]);

  useEffect(() => {
    if (!isIframeWindowFs) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isIframeWindowFs]);

  const toggleIframeFullscreen = async () => {
    if (isIframeNativeFs || isIframeWindowFs) {
      setIsIframeWindowFs(false);
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {});
      }
      return;
    }

    const el = iframeContainerRef.current;
    let entered = false;
    if (el && typeof el.requestFullscreen === "function") {
      try {
        await el.requestFullscreen();
        entered = Boolean(document.fullscreenElement);
      } catch {
        entered = false;
      }
    }
    if (!entered) {
      setIsIframeWindowFs(true);
    }
  };

  const subtitleLabel =
    mode === "trailer"
      ? "Официальный трейлер"
      : item.type === "series"
      ? `Сезон ${seasonNumber} • Серия ${episodeNumber}${
          episodeTitle ? `: «${episodeTitle}»` : ""
        }`
      : `Полный фильм • ${
          activeServer?.durationSeconds
            ? `${Math.round(activeServer.durationSeconds / 60)} мин`
            : `${item.durationMinutes} мин`
        }`;

  return (
    <div className="space-y-3.5">
      {/* Multi-Source Native Stream Switcher Bar */}
      <div className="rounded-2xl border border-white/12 bg-[#141414]/95 p-3.5 sm:p-4 shadow-xl">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-[#E50914]" />
            <span className="text-xs sm:text-sm font-bold text-white">
              {mode === "trailer"
                ? "Источник трейлера:"
                : item.type === "series"
                ? `Прямые потоки сериала (Сезон ${seasonNumber}, Серия ${episodeNumber}):`
                : "Прямые потоки полного фильма (нативный плеер без блокировок):"}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {activeServer?.kind === "iframe" && (
              <button
                type="button"
                onClick={toggleIframeFullscreen}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E50914]/40 bg-[#E50914]/15 px-2.5 py-1 text-xs font-bold text-[#E50914] transition hover:bg-[#E50914] hover:text-white cursor-pointer"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                <span>На весь экран</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs font-medium text-zinc-300 transition hover:border-[#E50914]/50 hover:text-white cursor-pointer"
              title="Обновить подключение к потоку"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#E50914] ${
                  resolving ? "animate-spin" : ""
                }`}
              />
              <span>Обновить поток</span>
            </button>

            {hasNextEpisode && onNextEpisode && mode === "watch" && (
              <button
                type="button"
                onClick={onNextEpisode}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E50914] px-3 py-1 text-xs font-bold text-white transition hover:bg-[#ff2b36] cursor-pointer"
              >
                <SkipForward className="h-3.5 w-3.5 fill-white" />
                <span>Следующая серия</span>
              </button>
            )}
          </div>
        </div>

        {/* Stream Server Buttons */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {resolving && resolvedStreams.length === 0 ? (
            <div className="inline-flex items-center gap-2 rounded-xl border border-[#E50914]/35 bg-[#000000] px-4 py-2 text-xs font-semibold text-[#E50914]">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Получение прямого HLS 1080p потока и русских озвучек...</span>
            </div>
          ) : (
            resolvedStreams.map((srv) => {
              const isSelected = srv.id === activeServer?.id;
              return (
                <button
                  key={srv.id}
                  type="button"
                  onClick={() => setSelectedServerId(srv.id)}
                  className={`shrink-0 flex items-center gap-2 rounded-xl border px-3.5 py-2 text-left transition-all cursor-pointer ${
                    isSelected
                      ? "border-[#E50914] bg-[#E50914]/20 text-white shadow-[0_0_20px_rgba(229,20,20,0.2)]"
                      : "border-white/10 bg-[#000000] text-zinc-300 hover:border-white/25 hover:text-white"
                  }`}
                >
                  <CheckCircle2
                    className={`h-4 w-4 shrink-0 ${
                      isSelected ? "text-[#E50914]" : "text-zinc-600"
                    }`}
                  />
                  <div>
                    <p className="text-xs font-bold leading-tight">{srv.name}</p>
                    <p
                      className={`text-[10px] leading-tight ${
                        isSelected ? "text-[#E50914]" : "text-zinc-500"
                      }`}
                    >
                      {srv.badge}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Active Player Area */}
      {resolving ? (
        <div className="relative flex aspect-video w-full flex-col items-center justify-center gap-3 overflow-hidden rounded-2xl border border-white/15 bg-[#000000] shadow-[0_25px_70px_rgba(0,0,0,0.85)]">
          <img
            src={activePosterUrl}
            alt={item.title}
            className="absolute inset-0 h-full w-full object-cover opacity-20 blur-sm"
          />
          <Loader2 className="relative z-10 h-12 w-12 animate-spin text-[#E50914]" />
          <div className="relative z-10 text-center px-4">
            <p className="font-display text-sm sm:text-base font-bold text-white">
              Подключение прямого видеопотока «{item.title}»...
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              Загружаем полную версию 1080p с русским дубляжом и субтитрами
            </p>
          </div>
        </div>
      ) : activeServer && activeServer.kind !== "iframe" ? (
        <CinemaPlayer
          mediaId={item.id}
          title={item.title}
          subtitleLabel={subtitleLabel}
          videoUrl={activeServer.url}
          streamKind={activeServer.kind}
          posterUrl={activePosterUrl}
          clientId={clientId}
          seasonNumber={seasonNumber}
          episodeNumber={episodeNumber}
          initialProgressSeconds={initialProgressSeconds}
          hasNextEpisode={hasNextEpisode}
          onNextEpisode={onNextEpisode}
        />
      ) : (
        <div
          ref={iframeContainerRef}
          className={
            isIframeWindowFs
              ? "fixed inset-0 z-[9999] h-[100dvh] w-[100dvw] overflow-hidden bg-black"
              : "relative aspect-video w-full overflow-hidden rounded-2xl border border-white/15 bg-black shadow-[0_25px_70px_rgba(0,0,0,0.85)]"
          }
        >
          {/* Floating Fullscreen Toggle Button for Secondary Iframe Player */}
          <button
            type="button"
            onClick={toggleIframeFullscreen}
            className="absolute top-3.5 right-3.5 z-20 inline-flex items-center gap-1.5 rounded-xl border border-[#E50914]/50 bg-[#000000]/85 px-3 py-1.5 text-xs font-bold text-[#E50914] backdrop-blur-md transition hover:bg-[#E50914] hover:text-white cursor-pointer shadow-lg"
            title={isIframeExpanded ? "Свернуть (Esc)" : "Открыть на весь экран"}
          >
            {isIframeExpanded ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" />
                <span>Свернуть</span>
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" />
                <span>Во весь экран</span>
              </>
            )}
          </button>

          {iframeLoading && (
            <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#000000]/90 backdrop-blur-sm">
              <Loader2 className="h-12 w-12 animate-spin text-[#E50914]" />
              <p className="font-display text-sm font-bold text-white">
                Загрузка резервного веб-плеера...
              </p>
            </div>
          )}

          <iframe
            key={`${activeServer?.url}_${reloadNonce}`}
            src={activeServer?.url}
            title={`${item.title} — ${subtitleLabel}`}
            className="h-full w-full border-0"
            allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
            allowFullScreen
            onLoad={() => setIframeLoading(false)}
          />
        </div>
      )}

      {/* Helpful Status Strip Under Player */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/8 bg-[#141414]/70 px-4 py-2.5 text-xs text-zinc-400">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-red-500" />
          <span>
            {item.type === "series" ? (
              <>
                Прямой нативный <strong className="text-zinc-200">HLS 1080p поток</strong>{" "}
                всех сезонов и серий. Нажмите{" "}
                <strong className="text-[#E50914]">«Во весь экран»</strong>{" "}
                (или клавишу <strong className="text-zinc-200">F</strong> / двойной
                клик по видео) для полноэкранного просмотра.
              </>
            ) : (
              <>
                Воспроизводится{" "}
                <strong className="text-zinc-200">полная версия фильма</strong>.
                Нажмите{" "}
                <strong className="text-[#E50914]">«Во весь экран»</strong>{" "}
                (или клавишу <strong className="text-zinc-200">F</strong> / двойной
                клик) для открытия на полный экран, а{" "}
                <strong className="text-[#E50914]">«Озвучка»</strong> — для выбора
                студии дубляжа.
              </>
            )}
          </span>
        </div>

        <div className="flex items-center gap-2 text-[11px] text-zinc-400">
          {item.imdbId && (
            <span className="rounded-md border border-white/10 bg-black/50 px-2 py-0.5 font-mono-num text-[#E50914]">
              IMDb: {item.imdbId}
            </span>
          )}
          <span className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-black/50 px-2 py-0.5 text-zinc-300">
            {item.type === "series" ? (
              <Tv className="h-3 w-3 text-red-500" />
            ) : (
              <Film className="h-3 w-3 text-[#E50914]" />
            )}
            <Sparkles className="h-3 w-3 text-[#E50914]" />
            <span>Прямой поток</span>
          </span>
        </div>
      </div>
    </div>
  );
}
