import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Montserrat, Manrope, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const montserrat = Montserrat({
  subsets: ["latin", "cyrillic"],
  weight: ["600", "700", "800", "900"],
  variable: "--font-display",
});

const manrope = Manrope({
  subsets: ["latin", "cyrillic"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin", "cyrillic"],
  weight: ["500", "600", "700"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: "TopKino — Все фильмы и сериалы онлайн в 4K",
  description:
    "Смотрите лучшие фильмы и сериалы онлайн в высоком качестве. Трейлеры на главной, подборки по жанрам, фильтры по рейтингу и новизне.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="ru"
      className={`${montserrat.variable} ${manrope.variable} ${jetbrainsMono.variable} dark`}
    >
      <body className="min-h-screen bg-[#000000] text-[#F8FAFC] antialiased selection:bg-[#E50914] selection:text-white">
        {children}
      </body>
    </html>
  );
}
