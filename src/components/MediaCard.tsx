"use client";

import React, { useState } from "react";
import Link from "next/link";
import type { MediaItem, WatchProgress } from "@/db/schema";
import { Play, Film, Bookmark, Check, Star, Layers } from "lucide-react";
import { formatDuration } from "@/lib/client-id";

interface MediaCardProps {
  item: MediaItem;
  isFavorite: boolean;
  progress?: WatchProgress;
  onToggleFavorite: (item: MediaItem) => void;
  onOpenTrailer: (item: MediaItem) => void;
}

const SOURCE_LABELS: Record<string, { label: string; color: string }> = {
  yts: {
    label: "Global HD",
    color: "border-red-500/35 bg-red-600/20 text-red-300",
  },
  tvmaze: {
    label: "TVmaze",
    color: "border-red-500/35 bg-red-600/20 text-red-300",
  },
  archive: {
    label: "MP4 Архив",
    color: "border-red-500/35 bg-red-600/20 text-red-300",
  },
  imdb: {
    label: "IMDb",
    color: "border-red-500/40 bg-red-600/20 text-red-300",
  },
  kinosfera: {
    label: "4K Премьера",
    color: "border-[#E50914]/40 bg-[#E50914]/20 text-[#E50914]",
  },
};

const POSTER_FALLBACK =
  "https://images.pexels.com/photos/7672879/pexels-photo-7672879.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=1200&w=800";

export function MediaCard({
  item,
  isFavorite,
  progress,
  onToggleFavorite,
  onOpenTrailer,
}: MediaCardProps) {
  const [imgSrc, setImgSrc] = useState(item.posterUrl || POSTER_FALLBACK);

  const ratingBadgeClass =
    item.rating >= 8.5
      ? "bg-red-600 text-zinc-950 shadow-red-600/30"
      : item.rating >= 7.8
      ? "bg-[#E50914] text-zinc-950 shadow-[#E50914]/30"
      : "bg-zinc-800/95 text-zinc-100 border border-white/15";

  const watchedPct =
    progress && progress.durationSeconds > 0
      ? Math.min(
          100,
          Math.max(4, (progress.progressSeconds / progress.durationSeconds) * 100)
        )
      : 0;

  const sourceMeta =
    SOURCE_LABELS[item.sourceProvider] ?? SOURCE_LABELS.kinosfera;

  return (
    <div className="group relative flex flex-col">
      {/* Poster Container */}
      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl border border-white/10 bg-[#141414] transition-all duration-300 group-hover:-translate-y-1.5 group-hover:border-[#E50914]/55 group-hover:shadow-[0_18px_40px_rgba(0,0,0,0.85)]">
        <Link href={`/watch/${item.slug}`} className="block h-full w-full">
          <img
            src={imgSrc}
            alt={item.title}
            loading="lazy"
            onError={() => {
              if (imgSrc !== POSTER_FALLBACK) setImgSrc(POSTER_FALLBACK);
            }}
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#000000] via-transparent to-black/35 opacity-80 transition-opacity duration-300 group-hover:opacity-95" />
        </Link>

        {/* Top-left Rating Badge */}
        <div
          className={`pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono-num text-xs font-extrabold shadow-lg ${ratingBadgeClass}`}
        >
          <Star className="h-3 w-3 fill-current" />
          <span>{item.rating.toFixed(1)}</span>
        </div>

        {/* Top-right New / Source / Type Badges */}
        <div className="pointer-events-none absolute top-2.5 right-2.5 flex flex-col items-end gap-1">
          {item.releaseYear >= 2025 && (
            <span className="rounded-md bg-[#E50914] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white shadow">
              Новинка
            </span>
          )}
          <span
            className={`rounded-md border px-2 py-0.5 text-[10px] font-bold backdrop-blur-md ${sourceMeta.color}`}
          >
            {sourceMeta.label}
          </span>
        </div>

        {/* Bottom-left Full Movie / Series Pill (visible before hover) */}
        <div className="pointer-events-none absolute bottom-2.5 left-2.5 transition-opacity duration-200 group-hover:opacity-0">
          <span className="rounded-md border border-white/15 bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-zinc-200 backdrop-blur-md">
            {item.type === "series" ? "Все сезоны" : "Полный фильм"}
          </span>
        </div>

        {/* Hover Overlay Actions */}
        <div className="pointer-events-none absolute inset-0 flex flex-col justify-end p-3 opacity-0 transition-opacity duration-200 group-hover:opacity-100 bg-gradient-to-t from-black/95 via-black/60 to-transparent">
          <p className="mb-2.5 line-clamp-3 text-[11px] leading-relaxed text-zinc-200">
            {item.description}
          </p>

          <div className="pointer-events-auto flex items-center gap-1.5">
            <Link
              href={`/watch/${item.slug}`}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#E50914] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#ff2b36]"
            >
              <Play className="h-3.5 w-3.5 fill-white" />
              <span>Смотреть</span>
            </Link>

            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onOpenTrailer(item);
              }}
              className="flex items-center justify-center rounded-lg border border-white/20 bg-white/10 p-2 text-white transition hover:border-[#E50914] hover:text-[#E50914] cursor-pointer"
              title="Смотреть трейлер"
            >
              <Film className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onToggleFavorite(item);
              }}
              className={`flex items-center justify-center rounded-lg border p-2 transition cursor-pointer ${
                isFavorite
                  ? "border-red-500/50 bg-red-600/25 text-red-400"
                  : "border-white/20 bg-white/10 text-white hover:border-white/40"
              }`}
              title={isFavorite ? "Убрать из избранного" : "В избранное"}
            >
              {isFavorite ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Bookmark className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Watch Progress Bar */}
        {watchedPct > 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1.5 bg-white/20">
            <div
              className="h-full bg-[#E50914]"
              style={{ width: `${watchedPct}%` }}
            />
          </div>
        )}
      </div>

      {/* Meta below poster */}
      <div className="mt-2.5 space-y-1 px-0.5">
        <Link
          href={`/watch/${item.slug}`}
          className="block truncate font-display text-sm font-bold text-zinc-100 transition group-hover:text-[#E50914]"
        >
          {item.title}
        </Link>
        <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
          <span className="truncate">
            <span className="font-mono-num text-zinc-300">{item.releaseYear}</span>{" "}
            • {item.genres.slice(0, 2).join(", ")}
          </span>
          <span className="shrink-0 font-mono-num text-[11px] text-zinc-500">
            {item.type === "series" ? (
              <span className="inline-flex items-center gap-0.5 text-red-500/90">
                <Layers className="h-3 w-3" />
                Сериал
              </span>
            ) : (
              formatDuration(item.durationMinutes)
            )}
          </span>
        </div>
      </div>
    </div>
  );
}
