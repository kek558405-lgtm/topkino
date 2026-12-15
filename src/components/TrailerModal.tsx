"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { MediaItem } from "@/db/schema";
import {
  X,
  Play,
  Star,
  Layers,
  Clock,
  Maximize2,
  Minimize2,
} from "lucide-react";
import { formatDuration } from "@/lib/client-id";

interface TrailerModalProps {
  item: MediaItem | null;
  onClose: () => void;
}

export function TrailerModal({ item, onClose }: TrailerModalProps) {
  const modalVideoBoxRef = useRef<HTMLDivElement | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);

  useEffect(() => {
    setIsExpanded(false);
  }, [item?.id]);

  useEffect(() => {
    if (!item) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isExpanded && !document.fullscreenElement) {
          setIsExpanded(false);
        } else if (!document.fullscreenElement) {
          onClose();
        }
      }
    };
    const onFsChange = () => {
      setIsExpanded(Boolean(document.fullscreenElement));
    };
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("fullscreenchange", onFsChange);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("fullscreenchange", onFsChange);
    };
  }, [item, isExpanded, onClose]);

  if (!item) return null;

  const toggleTrailerFullscreen = async () => {
    if (document.fullscreenElement || isExpanded) {
      setIsExpanded(false);
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {});
      }
      return;
    }

    const box = modalVideoBoxRef.current;
    let entered = false;
    if (box && typeof box.requestFullscreen === "function") {
      try {
        await box.requestFullscreen();
        entered = Boolean(document.fullscreenElement);
      } catch {
        entered = false;
      }
    }
    if (!entered) {
      setIsExpanded(true);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-0 sm:p-4 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        ref={modalVideoBoxRef}
        className={
          isExpanded
            ? "fixed inset-0 z-[9999] flex h-[100dvh] w-[100dvw] flex-col justify-between bg-black"
            : "relative w-full max-w-5xl overflow-hidden rounded-2xl border border-white/15 bg-[#141414] shadow-[0_25px_80px_rgba(0,0,0,0.9)]"
        }
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div className="flex items-center justify-between border-b border-white/10 bg-[#141414]/95 px-5 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <span className="rounded-md bg-[#E50914]/20 border border-[#E50914]/40 px-2.5 py-0.5 text-xs font-bold text-[#E50914]">
              ТРЕЙЛЕР • {item.quality}
            </span>
            <h3 className="truncate font-display text-base font-bold text-white sm:text-lg">
              {item.title} ({item.releaseYear})
            </h3>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTrailerFullscreen}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E50914]/45 bg-[#E50914]/15 px-3 py-2 text-xs font-bold text-[#E50914] transition hover:bg-[#E50914] hover:text-white cursor-pointer"
              title={isExpanded ? "Свернуть" : "Развернуть на весь экран"}
            >
              {isExpanded ? (
                <>
                  <Minimize2 className="h-4 w-4" />
                  <span className="hidden sm:inline">Свернуть</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-4 w-4" />
                  <span className="hidden sm:inline">Во весь экран</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/10 bg-white/5 p-2 text-zinc-400 transition hover:bg-white/15 hover:text-white cursor-pointer"
              aria-label="Закрыть трейлер"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Direct Native MP4 Video Container */}
        <div
          className={
            isExpanded
              ? "relative flex-1 min-h-0 w-full bg-black"
              : "relative aspect-video w-full bg-black"
          }
        >
          <video
            key={item.trailerUrl + "_modal"}
            src={item.trailerUrl}
            poster={item.backdropUrl}
            controls
            autoPlay
            playsInline
            onDoubleClick={(e) => {
              e.preventDefault();
              toggleTrailerFullscreen();
            }}
            className="h-full w-full object-contain"
          />
        </div>

        {/* Bottom Details & CTA */}
        {!isExpanded && (
          <div className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
            <div className="space-y-1.5 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2.5 text-xs text-zinc-300">
                <span className="inline-flex items-center gap-1 font-mono-num font-bold text-red-500">
                  <Star className="h-3.5 w-3.5 fill-red-500" />
                  {item.rating.toFixed(1)}
                </span>
                <span>•</span>
                <span>{item.genres.join(", ")}</span>
                <span>•</span>
                {item.type === "series" ? (
                  <span className="inline-flex items-center gap-1 text-red-400">
                    <Layers className="h-3.5 w-3.5" />
                    {item.seasonsCount ?? 1} сез. ({item.episodesCount ?? 10} сер.)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-[#E50914]" />
                    {formatDuration(item.durationMinutes)}
                  </span>
                )}
              </div>
              <p className="line-clamp-2 text-xs sm:text-sm text-zinc-400">
                {item.description}
              </p>
            </div>

            <Link
              href={`/watch/${item.slug}`}
              onClick={onClose}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#E50914] px-5 py-3 text-sm font-bold text-white shadow-lg shadow-[#E50914]/25 transition hover:bg-[#ff2b36]"
            >
              <Play className="h-4 w-4 fill-white" />
              <span>
                {item.type === "series"
                  ? "Смотреть все серии полностью"
                  : "Смотреть полный фильм"}
              </span>
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
