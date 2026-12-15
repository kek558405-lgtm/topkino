import React from "react";
import Link from "next/link";
import { Film, ArrowLeft } from "lucide-react";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#000000] px-4 text-center text-[#F8FAFC]">
      <img
        src="/logo-cat.svg"
        alt="TopKino — логотип с котом"
        className="mb-5 h-20 w-20 rounded-3xl border border-white/15 shadow-[0_10px_40px_rgba(229,9,20,0.35)]"
      />
      <span className="mb-3 font-display text-2xl font-black tracking-[0.2em] text-[#E50914]">
        TOPKINO
      </span>
      <h1 className="font-display text-3xl font-extrabold text-white">
        Кадр не найден (404)
      </h1>
      <p className="mt-2 max-w-md text-sm text-zinc-400">
        Запрашиваемый фильм или сериал не найден. Вернитесь на главную страницу
        каталога, чтобы выбрать кино для просмотра.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#E50914] px-6 py-3 text-sm font-bold text-white transition hover:bg-[#ff2b36]"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>Вернуться в каталог</span>
      </Link>
    </div>
  );
}
