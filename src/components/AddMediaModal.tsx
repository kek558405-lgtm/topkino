"use client";

import React, { useState } from "react";
import { ALL_GENRES } from "@/lib/genres";
import type { MediaItem } from "@/db/schema";
import { X, Plus, Film, Tv } from "lucide-react";

interface AddMediaModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (newItem: MediaItem) => void;
}

export function AddMediaModal({
  isOpen,
  onClose,
  onCreated,
}: AddMediaModalProps) {
  const [type, setType] = useState<"movie" | "series">("movie");
  const [title, setTitle] = useState("");
  const [originalTitle, setOriginalTitle] = useState("");
  const [imdbId, setImdbId] = useState("");
  const [releaseYear, setReleaseYear] = useState(2026);
  const [rating, setRating] = useState(8.7);
  const [director, setDirector] = useState("");
  const [description, setDescription] = useState("");
  const [selectedGenres, setSelectedGenres] = useState<string[]>([
    "Фантастика",
    "Триллер",
  ]);
  const [isFeaturedBanner, setIsFeaturedBanner] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  if (!isOpen) return null;

  const toggleGenre = (genre: string) => {
    setSelectedGenres((prev) =>
      prev.includes(genre)
        ? prev.length > 1
          ? prev.filter((g) => g !== genre)
          : prev
        : [...prev, genre]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError("Введите название фильма или сериала");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          title: title.trim(),
          originalTitle: originalTitle.trim() || title.trim(),
          imdbId: imdbId.trim() || undefined,
          releaseYear,
          rating,
          director: director.trim() || "Кристофер Уэст",
          description: description.trim(),
          genres: selectedGenres,
          isFeaturedBanner,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Ошибка сохранения");
      } else if (data.item) {
        onCreated(data.item);
        setTitle("");
        setOriginalTitle("");
        setDescription("");
        onClose();
      }
    } catch {
      setError("Не удалось подключиться к серверу");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl border border-white/15 bg-[#141414] p-6 shadow-2xl my-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-center justify-between">
          <h3 className="font-display text-lg font-bold text-white">
            Добавить фильм или сериал в каталог
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setType("movie")}
              className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-sm font-bold transition cursor-pointer ${
                type === "movie"
                  ? "border-[#E50914] bg-[#E50914]/20 text-[#E50914]"
                  : "border-white/10 bg-white/5 text-zinc-300"
              }`}
            >
              <Film className="h-4 w-4" />
              <span>Фильм</span>
            </button>
            <button
              type="button"
              onClick={() => setType("series")}
              className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-sm font-bold transition cursor-pointer ${
                type === "series"
                  ? "border-[#E50914] bg-[#E50914]/20 text-[#E50914]"
                  : "border-white/10 bg-white/5 text-zinc-300"
              }`}
            >
              <Tv className="h-4 w-4" />
              <span>Сериал</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">
                Название (на русском) *
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Например: Звёздный Рубеж"
                className="w-full rounded-xl border border-white/15 bg-[#000000] px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-[#E50914] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">
                IMDb ID (для подключения всех серверов)
              </label>
              <input
                type="text"
                value={imdbId}
                onChange={(e) => setImdbId(e.target.value)}
                placeholder="Например: tt0816692"
                className="w-full rounded-xl border border-white/15 bg-[#000000] px-3.5 py-2.5 font-mono-num text-sm text-white placeholder-zinc-500 focus:border-[#E50914] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">
                Год выпуска
              </label>
              <input
                type="number"
                min={1950}
                max={2027}
                value={releaseYear}
                onChange={(e) => setReleaseYear(Number(e.target.value))}
                className="w-full rounded-xl border border-white/15 bg-[#000000] px-3.5 py-2.5 font-mono-num text-sm text-white focus:border-[#E50914] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">
                Рейтинг (1–10)
              </label>
              <input
                type="number"
                step={0.1}
                min={1}
                max={10}
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
                className="w-full rounded-xl border border-white/15 bg-[#000000] px-3.5 py-2.5 font-mono-num text-sm text-white focus:border-[#E50914] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">
                Режиссёр
              </label>
              <input
                type="text"
                value={director}
                onChange={(e) => setDirector(e.target.value)}
                placeholder="Имя режиссёра"
                className="w-full rounded-xl border border-white/15 bg-[#000000] px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-[#E50914] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">
              Жанры
            </label>
            <div className="flex flex-wrap gap-1.5">
              {ALL_GENRES.map((genre) => {
                const active = selectedGenres.includes(genre);
                return (
                  <button
                    key={genre}
                    type="button"
                    onClick={() => toggleGenre(genre)}
                    className={`rounded-full px-3 py-1 text-xs font-medium transition cursor-pointer ${
                      active
                        ? "bg-[#E50914] text-white font-bold"
                        : "border border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10"
                    }`}
                  >
                    {genre}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-400">
              Описание сюжета
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Краткое описание фильма или сериала..."
              className="w-full rounded-xl border border-white/15 bg-[#000000] px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-[#E50914] focus:outline-none"
            />
          </div>

          <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={isFeaturedBanner}
              onChange={(e) => setIsFeaturedBanner(e.target.checked)}
              className="h-4 w-4 accent-[#E50914]"
            />
            <span>Показывать также в главном промо-баннере с трейлером</span>
          </label>

          {error && (
            <p className="rounded-lg bg-red-600/15 border border-red-600/30 px-3 py-2 text-xs text-red-400">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-white/15 px-4 py-2.5 text-sm font-medium text-zinc-300 hover:bg-white/5 cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-[#E50914] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#ff2b36] disabled:opacity-50 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>{submitting ? "Сохранение..." : "Добавить в каталог"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
