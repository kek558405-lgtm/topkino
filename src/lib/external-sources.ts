import { db } from "@/db";
import {
  episodes,
  mediaItems,
  reviews,
  type Episode,
  type MediaItem,
  type NewMediaItem,
} from "@/db/schema";
import { VIDEO_STREAMS } from "@/db/seed-data";
import { toSafeImageUrl, toStreamProxyUrl } from "@/lib/proxy-url";
import { eq, or } from "drizzle-orm";

export type ExternalSourceId =
  | "all"
  | "yts"
  | "tvmaze"
  | "archive"
  | "imdb"
  | "kinosfera";

export interface DiscoverParams {
  tab: "movie" | "series" | "all";
  source: ExternalSourceId;
  genre: string;
  minRating: number;
  yearFrom?: number;
  yearTo?: number;
  sort: "newest" | "rating" | "popular" | "title";
  search: string;
  page: number;
  limit: number;
}

export interface DiscoverResult {
  items: MediaItem[];
  page: number;
  hasMore: boolean;
  activeSources: string[];
}

// Bidirectional genre mapping: Russian UI <-> External APIs
const RU_TO_YTS_GENRE: Record<string, string> = {
  Фантастика: "Sci-Fi",
  Боевик: "Action",
  Триллер: "Thriller",
  Драма: "Drama",
  Детектив: "Mystery",
  Фэнтези: "Fantasy",
  Приключения: "Adventure",
  Комедия: "Comedy",
  Криминал: "Crime",
  Анимация: "Animation",
};

const EN_TO_RU_GENRE: Record<string, string> = {
  "sci-fi": "Фантастика",
  "science-fiction": "Фантастика",
  "science fiction": "Фантастика",
  scifi: "Фантастика",
  action: "Боевик",
  war: "Боевик",
  western: "Боевик",
  martial: "Боевик",
  thriller: "Триллер",
  horror: "Триллер",
  suspense: "Триллер",
  drama: "Драма",
  romance: "Драма",
  biography: "Драма",
  history: "Драма",
  mystery: "Детектив",
  espionage: "Детектив",
  noir: "Детектив",
  fantasy: "Фэнтези",
  supernatural: "Фэнтези",
  adventure: "Приключения",
  comedy: "Комедия",
  family: "Комедия",
  crime: "Криминал",
  animation: "Анимация",
  anime: "Анимация",
};

const RU_TO_ARCHIVE_SUBJECT: Record<string, string> = {
  Фантастика: "sci-fi OR science fiction",
  Боевик: "action OR adventure",
  Триллер: "thriller OR suspense OR horror",
  Драма: "drama",
  Детектив: "mystery OR detective OR film noir",
  Фэнтези: "fantasy",
  Приключения: "adventure",
  Комедия: "comedy",
  Криминал: "crime OR noir",
  Анимация: "animation OR cartoon",
};

export function mapExternalGenresToRu(rawGenres: string[] | undefined): string[] {
  if (!Array.isArray(rawGenres) || rawGenres.length === 0) {
    return ["Драма"];
  }
  const mapped = new Set<string>();
  for (const g of rawGenres) {
    const clean = String(g).trim().toLowerCase();
    if (EN_TO_RU_GENRE[clean]) {
      mapped.add(EN_TO_RU_GENRE[clean]);
    } else {
      for (const [key, ru] of Object.entries(EN_TO_RU_GENRE)) {
        if (clean.includes(key)) {
          mapped.add(ru);
          break;
        }
      }
    }
  }
  if (mapped.size === 0) {
    mapped.add("Драма");
  }
  return Array.from(mapped).slice(0, 4);
}

function stripHtml(html: string | null | undefined): string {
  if (!html) return "";
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

// Fast in-memory TTL cache to keep infinite scroll snappy and avoid rate limits
const apiCache = new Map<string, { expiresAt: number; value: unknown }>();

async function cachedFetchJson<T>(
  url: string,
  timeoutMs = 8500,
  ttlSeconds = 300
): Promise<T | null> {
  const now = Date.now();
  const hit = apiCache.get(url);
  if (hit && hit.expiresAt > now) {
    return hit.value as T;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      },
      next: { revalidate: ttlSeconds },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as T;
    apiCache.set(url, { expiresAt: now + ttlSeconds * 1000, value: data });
    return data;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Deterministic negative temporary ID for uncached external items in browse grid
function hashSyntheticId(slug: string): number {
  let h = 0;
  for (let i = 0; i < slug.length; i++) {
    h = (Math.imul(31, h) + slug.charCodeAt(i)) | 0;
  }
  return -Math.abs(h || 1);
}

const FALLBACK_POSTER =
  "https://images.pexels.com/photos/7672879/pexels-photo-7672879.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=1200&w=800";
const FALLBACK_BACKDROP =
  "https://images.pexels.com/videos/34419956/pexels-photo-34419956.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=1080&w=1920";

// ============================================================================
// SOURCE 1: YTS / GLOBAL CINEMA API (79,000+ Full Movies with IMDb IDs)
// ============================================================================
interface YtsMovieRaw {
  id: number;
  imdb_code?: string;
  title?: string;
  title_english?: string;
  year?: number;
  rating?: number;
  runtime?: number;
  genres?: string[];
  summary?: string;
  description_full?: string;
  synopsis?: string;
  yt_trailer_code?: string;
  mpa_rating?: string;
  language?: string;
  medium_cover_image?: string;
  large_cover_image?: string;
  background_image_original?: string;
  background_image?: string;
}

function normalizeYtsMovie(m: YtsMovieRaw): MediaItem {
  const imdbId = m.imdb_code && m.imdb_code.startsWith("tt") ? m.imdb_code : null;
  const slug = imdbId ? `imdb-${imdbId}` : `yts-${m.id}`;
  const releaseYear = m.year || 2024;
  const rating = m.rating && m.rating > 0 ? Number(m.rating.toFixed(1)) : 7.4;
  const desc =
    stripHtml(m.description_full || m.synopsis || m.summary) ||
    `Полнометражный фильм «${m.title || "Cinema"}» (${releaseYear}) доступен для просмотра онлайн в высоком разрешении Full HD / 4K.`;

  return {
    id: hashSyntheticId(slug),
    slug,
    type: "movie",
    title: m.title || m.title_english || "Фильм",
    originalTitle: m.title_english || m.title || "",
    tagline: `Смотреть полный фильм онлайн • IMDb ${rating.toFixed(1)}`,
    description: desc,
    releaseYear,
    rating,
    votesCount: Math.round(rating * 14500),
    ageRating: m.mpa_rating === "R" ? "18+" : "16+",
    durationMinutes: m.runtime && m.runtime > 20 ? m.runtime : 115,
    seasonsCount: null,
    episodesCount: null,
    country: (m.language || "en").toUpperCase(),
    director: "Мировой кинопрокат",
    castList: ["Полный актёрский состав"],
    genres: mapExternalGenresToRu(m.genres),
    quality: "1080p Full HD • Полный фильм",
    posterUrl: toSafeImageUrl(
      m.large_cover_image || m.medium_cover_image || FALLBACK_POSTER
    ),
    backdropUrl: toSafeImageUrl(
      m.background_image_original ||
        m.background_image ||
        m.large_cover_image ||
        FALLBACK_BACKDROP
    ),
    trailerUrl: VIDEO_STREAMS.spaceArk4K,
    videoUrl: VIDEO_STREAMS.spaceFantasyHD,
    imdbId,
    tvmazeId: null,
    archiveId: null,
    youtubeTrailerId: m.yt_trailer_code || null,
    sourceProvider: "yts",
    isFeaturedBanner: false,
    bannerOrder: 0,
    isNewRelease: releaseYear >= 2025,
    createdAt: new Date(),
  };
}

export async function fetchYtsMovies(params: DiscoverParams): Promise<{
  items: MediaItem[];
  hasMore: boolean;
}> {
  const qs = new URLSearchParams();
  // Fetch larger batch when filtering by exact year range so every page stays rich
  const hasYearFilter =
    params.yearFrom !== undefined || params.yearTo !== undefined;
  const apiLimit = hasYearFilter ? 50 : Math.min(48, Math.max(20, params.limit));

  qs.set("limit", String(apiLimit));
  qs.set("page", String(Math.max(1, params.page)));

  if (params.genre !== "all" && RU_TO_YTS_GENRE[params.genre]) {
    qs.set("genre", RU_TO_YTS_GENRE[params.genre]);
  }
  if (params.minRating > 0) {
    qs.set("minimum_rating", String(Math.floor(params.minRating)));
  }
  if (params.search) {
    qs.set("query_term", params.search);
  }

  const sortMap: Record<DiscoverParams["sort"], string> = {
    newest: "year",
    rating: "rating",
    popular: "download_count",
    title: "title",
  };
  qs.set("sort_by", sortMap[params.sort] || "year");
  qs.set("order_by", params.sort === "title" ? "asc" : "desc");

  const url = `https://movies-api.accel.li/api/v2/list_movies.json?${qs.toString()}`;
  const json = await cachedFetchJson<{
    data?: {
      movie_count?: number;
      movies?: YtsMovieRaw[];
    };
  }>(url);

  const rawMovies = json?.data?.movies ?? [];
  const totalCount = json?.data?.movie_count ?? 0;

  let items = rawMovies
    .filter((m) => Boolean(m.imdb_code || m.title))
    .map(normalizeYtsMovie);

  if (params.minRating > 0) {
    items = items.filter((i) => i.rating >= params.minRating);
  }
  if (params.yearFrom !== undefined) {
    items = items.filter((i) => i.releaseYear >= params.yearFrom!);
  }
  if (params.yearTo !== undefined) {
    items = items.filter((i) => i.releaseYear <= params.yearTo!);
  }

  const hasMore =
    rawMovies.length >= Math.min(20, apiLimit) &&
    params.page * apiLimit < Math.max(totalCount, rawMovies.length + 1);

  return { items, hasMore };
}

// ============================================================================
// SOURCE 2: TVMAZE GLOBAL SERIES API (75,000+ Real TV Series + All Episodes)
// ============================================================================
interface TvmazeShowRaw {
  id: number;
  name: string;
  language?: string;
  genres?: string[];
  premiered?: string | null;
  runtime?: number | null;
  averageRuntime?: number | null;
  rating?: { average?: number | null };
  network?: { name?: string; country?: { name?: string } } | null;
  webChannel?: { name?: string; country?: { name?: string } } | null;
  externals?: { imdb?: string | null; thetvdb?: number | null };
  image?: { medium?: string; original?: string } | null;
  summary?: string | null;
}

function normalizeTvmazeShow(show: TvmazeShowRaw): MediaItem {
  const imdbId =
    show.externals?.imdb && show.externals.imdb.startsWith("tt")
      ? show.externals.imdb
      : null;
  const slug = `tvmaze-${show.id}`;
  const releaseYear = show.premiered
    ? Number(show.premiered.slice(0, 4)) || 2023
    : 2023;
  const rating = show.rating?.average
    ? Number(show.rating.average.toFixed(1))
    : 7.6;
  const country =
    show.network?.country?.name ||
    show.webChannel?.country?.name ||
    show.language ||
    "США";
  const studio = show.webChannel?.name || show.network?.name || "TV Series";
  const desc =
    stripHtml(show.summary) ||
    `Сериал «${show.name}» (${releaseYear}) доступен со всеми сезонами и сериями для просмотра онлайн.`;

  return {
    id: hashSyntheticId(slug),
    slug,
    type: "series",
    title: show.name,
    originalTitle: show.name,
    tagline: `Сериал • ${studio} • Все сезоны онлайн`,
    description: desc,
    releaseYear,
    rating,
    votesCount: Math.round(rating * 9200),
    ageRating: "16+",
    durationMinutes: show.averageRuntime || show.runtime || 48,
    seasonsCount: Math.max(1, Math.min(8, new Date().getFullYear() - releaseYear + 1)),
    episodesCount: 16,
    country,
    director: studio,
    castList: ["Основной каст сериала"],
    genres: mapExternalGenresToRu(show.genres),
    quality: "1080p HD • Все серии",
    posterUrl: show.image?.original || show.image?.medium || FALLBACK_POSTER,
    backdropUrl:
      show.image?.original || show.image?.medium || FALLBACK_BACKDROP,
    trailerUrl: VIDEO_STREAMS.neonSpaceCity,
    videoUrl: VIDEO_STREAMS.sciFiCityCelestial,
    imdbId,
    tvmazeId: show.id,
    archiveId: null,
    youtubeTrailerId: null,
    sourceProvider: "tvmaze",
    isFeaturedBanner: false,
    bannerOrder: 0,
    isNewRelease: releaseYear >= 2025,
    createdAt: new Date(),
  };
}

export async function fetchTvmazeSeries(params: DiscoverParams): Promise<{
  items: MediaItem[];
  hasMore: boolean;
}> {
  // Search mode
  if (params.search.trim()) {
    const url = `https://api.tvmaze.com/search/shows?q=${encodeURIComponent(
      params.search.trim()
    )}`;
    const results = await cachedFetchJson<Array<{ show: TvmazeShowRaw }>>(
      url,
      8500
    );
    if (!results) return { items: [], hasMore: false };
    let mapped = results
      .map((r) => r.show)
      .filter((s) => Boolean(s?.image && (s.externals?.imdb || s.id)))
      .map(normalizeTvmazeShow);

    if (params.genre !== "all") {
      mapped = mapped.filter((i) => i.genres.includes(params.genre));
    }
    if (params.minRating > 0) {
      mapped = mapped.filter((i) => i.rating >= params.minRating);
    }
    if (params.yearFrom !== undefined) {
      mapped = mapped.filter((i) => i.releaseYear >= params.yearFrom!);
    }
    if (params.yearTo !== undefined) {
      mapped = mapped.filter((i) => i.releaseYear <= params.yearTo!);
    }

    return { items: mapped, hasMore: false };
  }

  // Infinite browse mode:
  // TVmaze has ~250 shows per API page (page=0..310).
  // For newest/2025-2026 filters on early pages, also blend streaming web schedule so brand-new 2025-2026 series appear immediately!
  const wantsBrandNew =
    (params.yearFrom !== undefined && params.yearFrom >= 2024) ||
    (params.sort === "newest" && params.page === 1 && params.minRating < 8.5);

  let pool: TvmazeShowRaw[] = [];

  if (wantsBrandNew && params.page === 1) {
    const webSched = await cachedFetchJson<
      Array<{ _embedded?: { show?: TvmazeShowRaw }; show?: TvmazeShowRaw }>
    >("https://api.tvmaze.com/schedule/web", 8000, 600);
    if (Array.isArray(webSched)) {
      const seen = new Set<number>();
      for (const ep of webSched) {
        const sh = ep._embedded?.show || ep.show;
        if (sh && !seen.has(sh.id) && sh.image) {
          seen.add(sh.id);
          pool.push(sh);
        }
      }
    }
  }

  // Each TVmaze /shows?page=N has ~240 shows. Slice into chunks of 48 per UI page, or fetch full page if filters are tight.
  const hasStrictFilter =
    params.genre !== "all" ||
    params.minRating >= 8.0 ||
    params.yearFrom !== undefined ||
    params.yearTo !== undefined;

  const tvmazePage = hasStrictFilter
    ? Math.max(0, params.page - 1)
    : Math.floor((params.page - 1) / 4);

  const pageShows = await cachedFetchJson<TvmazeShowRaw[]>(
    `https://api.tvmaze.com/shows?page=${tvmazePage}`,
    10000,
    900
  );

  if (Array.isArray(pageShows)) {
    if (hasStrictFilter) {
      pool = [...pool, ...pageShows];
    } else {
      const chunkIndex = (params.page - 1) % 4;
      const chunkSize = 60;
      const slice = pageShows.slice(
        chunkIndex * chunkSize,
        (chunkIndex + 1) * chunkSize
      );
      pool = [...pool, ...slice];
    }
  }

  let items = pool
    .filter((s) => Boolean(s.image && (s.externals?.imdb || s.id)))
    .map(normalizeTvmazeShow);

  if (params.genre !== "all") {
    items = items.filter((i) => i.genres.includes(params.genre));
  }
  if (params.minRating > 0) {
    items = items.filter((i) => i.rating >= params.minRating);
  }
  if (params.yearFrom !== undefined) {
    items = items.filter((i) => i.releaseYear >= params.yearFrom!);
  }
  if (params.yearTo !== undefined) {
    items = items.filter((i) => i.releaseYear <= params.yearTo!);
  }

  return {
    items: items.slice(0, Math.max(24, params.limit)),
    hasMore: Array.isArray(pageShows) && pageShows.length > 0,
  };
}

// ============================================================================
// SOURCE 3: INTERNET ARCHIVE FULL MP4 MOVIES & CLASSIC TV (Direct MP4 Streams)
// ============================================================================
interface ArchiveDocRaw {
  identifier: string;
  title?: string;
  year?: string | number;
  description?: string | string[];
  avg_rating?: string | number;
  creator?: string | string[];
  subject?: string | string[];
}

function normalizeArchiveDoc(
  doc: ArchiveDocRaw,
  forceType: "movie" | "series" = "movie"
): MediaItem {
  const slug = `archive-${doc.identifier}`;
  const parsedYear = Number(String(doc.year || "").slice(0, 4));
  const releaseYear =
    !Number.isNaN(parsedYear) && parsedYear >= 1910 && parsedYear <= 2027
      ? parsedYear
      : 1965;
  // Archive ratings are 0..5 -> normalize to 10-point scale
  const rawAvg = Number(doc.avg_rating || 4.0);
  const rating = Number(
    Math.min(9.5, Math.max(6.8, rawAvg * 2)).toFixed(1)
  );
  const rawDesc = Array.isArray(doc.description)
    ? doc.description.join(" ")
    : doc.description;
  const subjects = Array.isArray(doc.subject)
    ? doc.subject
    : doc.subject
    ? [doc.subject]
    : ["Drama"];
  const creator = Array.isArray(doc.creator)
    ? doc.creator[0]
    : doc.creator || "Internet Archive Cinema";
  const thumbUrl = toSafeImageUrl(
    `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`
  );

  return {
    id: hashSyntheticId(slug),
    slug,
    type: forceType,
    title: doc.title || doc.identifier,
    originalTitle: doc.title || doc.identifier,
    tagline: "Прямой MP4 поток • Полный метр без ограничений",
    description:
      stripHtml(rawDesc) ||
      `Полная версия из мирового киноархива Internet Archive, доступная для прямого просмотра в плеере сайта.`,
    releaseYear,
    rating,
    votesCount: 18500,
    ageRating: "12+",
    durationMinutes: forceType === "series" ? 45 : 95,
    seasonsCount: forceType === "series" ? 1 : null,
    episodesCount: forceType === "series" ? 6 : null,
    country: "Мировой киноархив",
    director: String(creator),
    castList: ["Классический состав"],
    genres: mapExternalGenresToRu(subjects),
    quality: "Прямой MP4 • Полный фильм",
    posterUrl: thumbUrl,
    backdropUrl: thumbUrl,
    trailerUrl: VIDEO_STREAMS.noirNightCar,
    videoUrl: `https://archive.org/embed/${encodeURIComponent(doc.identifier)}`,
    imdbId: null,
    tvmazeId: null,
    archiveId: doc.identifier,
    youtubeTrailerId: null,
    sourceProvider: "archive",
    isFeaturedBanner: false,
    bannerOrder: 0,
    isNewRelease: releaseYear >= 2025,
    createdAt: new Date(),
  };
}

export async function fetchArchiveCinema(params: DiscoverParams): Promise<{
  items: MediaItem[];
  hasMore: boolean;
}> {
  const isSeries = params.tab === "series";
  const baseCollection = isSeries
    ? "collection:(classic_tv)"
    : "collection:(SciFi_Horror OR Comedy_Films OR Film_Noir OR feature_films)";

  const queryParts = [
    baseCollection,
    "mediatype:(movies)",
    "format:(h.264)",
    "-title:(sex OR adult OR erotic OR porn OR nudity)",
    "-subject:(adult OR erotic OR exploitation)",
  ];

  if (params.genre !== "all" && RU_TO_ARCHIVE_SUBJECT[params.genre]) {
    queryParts.push(`subject:(${RU_TO_ARCHIVE_SUBJECT[params.genre]})`);
  }
  if (params.yearFrom !== undefined || params.yearTo !== undefined) {
    const from = params.yearFrom ?? 1915;
    const to = params.yearTo ?? 2026;
    queryParts.push(`year:[${from} TO ${to}]`);
  }
  if (params.search.trim()) {
    const cleanQ = params.search.trim().replace(/["()]/g, " ");
    queryParts.push(`(title:(${cleanQ}) OR description:(${cleanQ}))`);
  }

  const rows = Math.min(30, Math.max(12, params.limit));
  const qs = new URLSearchParams();
  qs.set("q", queryParts.join(" AND "));
  qs.append("fl[]", "identifier");
  qs.append("fl[]", "title");
  qs.append("fl[]", "year");
  qs.append("fl[]", "description");
  qs.append("fl[]", "avg_rating");
  qs.append("fl[]", "creator");
  qs.append("fl[]", "subject");
  qs.append(
    "sort[]",
    params.sort === "newest"
      ? "year desc"
      : params.sort === "rating"
      ? "avg_rating desc"
      : "downloads desc"
  );
  qs.set("rows", String(rows));
  qs.set("page", String(Math.max(1, params.page)));
  qs.set("output", "json");

  const url = `https://archive.org/advancedsearch.php?${qs.toString()}`;
  const json = await cachedFetchJson<{
    response?: { numFound?: number; docs?: ArchiveDocRaw[] };
  }>(url, 8500);

  const docs = json?.response?.docs ?? [];
  const numFound = json?.response?.numFound ?? 0;

  let items = docs
    .filter((d) => Boolean(d.identifier && d.title))
    .map((d) => normalizeArchiveDoc(d, isSeries ? "series" : "movie"));

  if (params.minRating > 0) {
    items = items.filter((i) => i.rating >= params.minRating);
  }

  return {
    items,
    hasMore: params.page * rows < numFound,
  };
}

// ============================================================================
// SOURCE 4: IMDB GLOBAL SEARCH (10,000,000+ Movies & Series, Cyrillic + Latin)
// ============================================================================
interface ImdbSuggestionItem {
  id: string;
  l: string; // title
  q?: string;
  qid?: string; // 'movie' | 'tvSeries' | 'tvMiniSeries'
  y?: number;
  s?: string; // cast string
  rank?: number;
  i?: { imageUrl?: string };
}

export async function fetchImdbSearch(
  query: string,
  tab: "movie" | "series" | "all"
): Promise<MediaItem[]> {
  const clean = query.trim().toLowerCase();
  if (!clean) return [];

  // IMDb suggestion path uses first char or 'x' for non-ascii (Cyrillic works with 'x'!)
  const firstChar = /^[a-z0-9]$/.test(clean[0]) ? clean[0] : "x";
  const url = `https://v3.sg.media-imdb.com/suggestion/${firstChar}/${encodeURIComponent(
    clean
  )}.json`;

  const json = await cachedFetchJson<{ d?: ImdbSuggestionItem[] }>(url, 6500);
  const rows = json?.d ?? [];

  return rows
    .filter((item) => {
      if (!item.id || !item.id.startsWith("tt")) return false;
      const isTv =
        item.qid === "tvSeries" ||
        item.qid === "tvMiniSeries" ||
        (item.q || "").toLowerCase().includes("series");
      const isMovie =
        item.qid === "movie" ||
        item.qid === "tvMovie" ||
        item.q === "feature" ||
        !item.qid;
      if (tab === "movie") return isMovie && !isTv;
      if (tab === "series") return isTv;
      return isMovie || isTv;
    })
    .map((item) => {
      const isTv =
        item.qid === "tvSeries" ||
        item.qid === "tvMiniSeries" ||
        (item.q || "").toLowerCase().includes("series");
      const slug = `imdb-${item.id}`;
      const year = item.y || 2024;
      const poster = item.i?.imageUrl || FALLBACK_POSTER;
      const estRating = item.rank
        ? Number(
            Math.max(7.2, Math.min(9.2, 9.2 - Math.log10(item.rank + 10) * 0.4)).toFixed(
              1
            )
          )
        : 8.0;

      return {
        id: hashSyntheticId(slug),
        slug,
        type: isTv ? "series" : "movie",
        title: item.l,
        originalTitle: item.l,
        tagline: isTv
          ? `IMDb ${item.id} • Все сезоны и серии онлайн`
          : `IMDb ${item.id} • Полный фильм онлайн`,
        description: `Смотрите ${
          isTv ? "сериал" : "полный фильм"
        } «${item.l}» (${year}) онлайн прямо на сайте через мульти-источниковый плеер TopKino.`,
        releaseYear: year,
        rating: estRating,
        votesCount: 45000,
        ageRating: "16+",
        durationMinutes: isTv ? 50 : 124,
        seasonsCount: isTv ? 2 : null,
        episodesCount: isTv ? 16 : null,
        country: "Мировой каталог IMDb",
        director: "IMDb Global",
        castList: item.s ? item.s.split(",").map((s) => s.trim()) : ["Главные роли"],
        genres: [isTv ? "Драма" : "Приключения", "Триллер"],
        quality: isTv ? "1080p HD • Все серии" : "1080p Full HD • Полный фильм",
        posterUrl: poster,
        backdropUrl: poster,
        trailerUrl: isTv ? VIDEO_STREAMS.neonSpaceCity : VIDEO_STREAMS.spaceArk4K,
        videoUrl: VIDEO_STREAMS.spaceFantasyHD,
        imdbId: item.id,
        tvmazeId: null,
        archiveId: null,
        youtubeTrailerId: null,
        sourceProvider: "imdb",
        isFeaturedBanner: false,
        bannerOrder: 0,
        isNewRelease: year >= 2025,
        createdAt: new Date(),
      } satisfies MediaItem;
    });
}

// ============================================================================
// UNIFIED MULTI-SOURCE AGGREGATOR FOR INFINITE SCROLL
// ============================================================================
export async function discoverInfiniteMedia(
  params: DiscoverParams
): Promise<DiscoverResult> {
  const tasks: Array<
    Promise<{ source: string; items: MediaItem[]; hasMore: boolean }>
  > = [];

  const wantMovies = params.tab === "movie" || params.tab === "all";
  const wantSeries = params.tab === "series" || params.tab === "all";

  // 1. Local PostgreSQL TopKino items on page 1
  if (
    params.page === 1 &&
    (params.source === "all" || params.source === "kinosfera")
  ) {
    tasks.push(
      (async () => {
        const dbRows = await db.select().from(mediaItems);
        const q = params.search.trim().toLowerCase();
        const filtered = dbRows.filter((item) => {
          if (params.source === "kinosfera" && item.sourceProvider !== "kinosfera") {
            return false;
          }
          // Avoid duplicating auto-cached external items on page 1 unless explicitly matched
          if (params.source === "all" && item.sourceProvider !== "kinosfera") {
            return false;
          }
          if (params.tab !== "all" && item.type !== params.tab) return false;
          if (params.genre !== "all" && !item.genres.includes(params.genre)) {
            return false;
          }
          if (item.rating < params.minRating) return false;
          if (params.yearFrom !== undefined && item.releaseYear < params.yearFrom) {
            return false;
          }
          if (params.yearTo !== undefined && item.releaseYear > params.yearTo) {
            return false;
          }
          if (q) {
            const hay = [
              item.title,
              item.originalTitle,
              item.description,
              item.imdbId || "",
              ...item.genres,
            ]
              .join(" ")
              .toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });
        return {
          source: "TopKino 4K",
          items: filtered,
          hasMore: false,
        };
      })()
    );
  }

  // 2. YTS Global Cinema (79,000+ Full Movies)
  if (wantMovies && (params.source === "all" || params.source === "yts")) {
    tasks.push(
      fetchYtsMovies(params).then((r) => ({
        source: "Global Cinema (79K+ фильмов)",
        items: r.items,
        hasMore: r.hasMore,
      }))
    );
  }

  // 3. TVmaze Global Series (75,000+ Full Series)
  if (wantSeries && (params.source === "all" || params.source === "tvmaze")) {
    tasks.push(
      fetchTvmazeSeries(params).then((r) => ({
        source: "TVmaze Global (75K+ сериалов)",
        items: r.items,
        hasMore: r.hasMore,
      }))
    );
  }

  // 4. Internet Archive Direct Full MP4 Movies & Classic TV
  if (params.source === "all" || params.source === "archive") {
    tasks.push(
      fetchArchiveCinema({
        ...params,
        limit: params.source === "archive" ? params.limit : 8,
      }).then((r) => ({
        source: "Internet Archive (Прямой MP4)",
        items: r.items,
        hasMore: r.hasMore,
      }))
    );
  }

  // 5. IMDb Global Search (10M+ Titles in Russian & English when searching or source=imdb)
  if (
    (params.search.trim().length > 0 &&
      params.page === 1 &&
      params.source === "all") ||
    params.source === "imdb"
  ) {
    const imdbQuery =
      params.search.trim() ||
      (params.tab === "series" ? "series 2025" : "movie 2025");
    tasks.push(
      fetchImdbSearch(imdbQuery, params.tab).then((items) => ({
        source: "IMDb Global (10M+ база)",
        items,
        hasMore: false,
      }))
    );
  }

  const settled = await Promise.allSettled(tasks);

  const combined: MediaItem[] = [];
  const seenKeys = new Set<string>();
  const activeSources: string[] = [];
  let anyHasMore = false;

  for (const res of settled) {
    if (res.status === "fulfilled") {
      if (res.value.items.length > 0) {
        activeSources.push(res.value.source);
      }
      if (res.value.hasMore) {
        anyHasMore = true;
      }
      for (const item of res.value.items) {
        const dedupeKey = item.imdbId
          ? `imdb:${item.imdbId}`
          : `slug:${item.slug}`;
        if (!seenKeys.has(dedupeKey)) {
          seenKeys.add(dedupeKey);
          combined.push(item);
        }
      }
    }
  }

  // Sort merged multi-source stream cleanly while keeping curated TopKino items prioritized on page 1 if desired
  combined.sort((a, b) => {
    if (params.sort === "rating") return b.rating - a.rating;
    if (params.sort === "popular") return b.votesCount - a.votesCount;
    if (params.sort === "title") return a.title.localeCompare(b.title, "ru");
    if (b.releaseYear !== a.releaseYear) return b.releaseYear - a.releaseYear;
    return b.rating - a.rating;
  });

  return {
    items: combined,
    page: params.page,
    hasMore: anyHasMore,
    activeSources,
  };
}

// ============================================================================
// UNIVERSAL RESOLVER FOR /watch/[slug] — ENSURES FULL MOVIE & ALL EPISODES
// ============================================================================
async function fetchDirectArchiveMp4Url(
  archiveId: string
): Promise<string | null> {
  const data = await cachedFetchJson<{
    files?: Array<{ name?: string; format?: string; size?: string }>;
  }>(`https://archive.org/metadata/${encodeURIComponent(archiveId)}`, 8500, 3600);

  const files = data?.files ?? [];
  const mp4Files = files.filter(
    (f) =>
      f.name &&
      f.name.toLowerCase().endsWith(".mp4") &&
      !f.name.toLowerCase().includes("sample") &&
      !f.name.toLowerCase().includes("trailer")
  );
  if (mp4Files.length === 0) return null;

  // Prefer fast web-optimized _512kb.mp4 or standard h.264 mp4
  const preferred =
    mp4Files.find((f) => f.name!.endsWith("_512kb.mp4")) || mp4Files[0];
  return `https://archive.org/download/${encodeURIComponent(
    archiveId
  )}/${encodeURIComponent(preferred.name!)}`;
}

interface TvmazeEpisodeRaw {
  id: number;
  season: number;
  number: number | null;
  name: string;
  runtime?: number | null;
  image?: { medium?: string; original?: string } | null;
  summary?: string | null;
}

async function fetchRealSeriesEpisodes(
  mediaId: number,
  tvmazeId: number | null,
  imdbId: string | null,
  fallbackBackdrop: string
): Promise<Episode[]> {
  let resolvedMazeId = tvmazeId;

  if (!resolvedMazeId && imdbId) {
    const lookup = await cachedFetchJson<TvmazeShowRaw>(
      `https://api.tvmaze.com/lookup/shows?imdb=${encodeURIComponent(imdbId)}`,
      7500,
      3600
    );
    if (lookup?.id) {
      resolvedMazeId = lookup.id;
    }
  }

  if (!resolvedMazeId) return [];

  const rawEps = await cachedFetchJson<TvmazeEpisodeRaw[]>(
    `https://api.tvmaze.com/shows/${resolvedMazeId}/episodes`,
    8500,
    3600
  );

  if (!Array.isArray(rawEps) || rawEps.length === 0) return [];

  return rawEps
    .filter((ep) => ep.season >= 1 && (ep.number ?? 0) >= 1)
    .map((ep, idx) => ({
      id: ep.id || idx + 1,
      mediaId,
      seasonNumber: ep.season,
      episodeNumber: ep.number ?? idx + 1,
      title: ep.name || `Серия ${ep.number ?? idx + 1}`,
      description:
        stripHtml(ep.summary) ||
        `Сезон ${ep.season}, серия ${ep.number ?? idx + 1} — смотреть онлайн полностью.`,
      durationMinutes: ep.runtime || 48,
      thumbnailUrl:
        ep.image?.original || ep.image?.medium || fallbackBackdrop,
      videoUrl: VIDEO_STREAMS.neonSpaceCity,
    }));
}

async function buildExternalNewMediaItem(
  identifier: string
): Promise<NewMediaItem | null> {
  const rawImdbMatch = identifier.match(/^(?:imdb-)?(tt\d{6,10})$/i);
  if (rawImdbMatch) {
    const imdbId = rawImdbMatch[1].toLowerCase();

    // 1) Try YTS movie lookup by IMDb ID
    const ytsSearch = await cachedFetchJson<{
      data?: { movies?: YtsMovieRaw[] };
    }>(
      `https://movies-api.accel.li/api/v2/list_movies.json?query_term=${encodeURIComponent(
        imdbId
      )}&limit=1`,
      7500
    );
    const ytsHit = ytsSearch?.data?.movies?.[0];
    if (ytsHit && ytsHit.imdb_code?.toLowerCase() === imdbId) {
      const norm = normalizeYtsMovie(ytsHit);
      const { id: _ignoreId, createdAt: _ignoreCreated, ...insertable } = norm;
      return { ...insertable, slug: `imdb-${imdbId}` };
    }

    // 2) Try TVmaze lookup by IMDb ID (for TV series!)
    const mazeHit = await cachedFetchJson<TvmazeShowRaw>(
      `https://api.tvmaze.com/lookup/shows?imdb=${encodeURIComponent(imdbId)}`,
      7500
    );
    if (mazeHit?.id) {
      const norm = normalizeTvmazeShow(mazeHit);
      const { id: _ignoreId, createdAt: _ignoreCreated, ...insertable } = norm;
      return { ...insertable, slug: `imdb-${imdbId}` };
    }

    // 3) Fallback to IMDb suggestion API lookup by tt ID
    const sugg = await cachedFetchJson<{ d?: ImdbSuggestionItem[] }>(
      `https://v3.sg.media-imdb.com/suggestion/t/${encodeURIComponent(
        imdbId
      )}.json`,
      6500
    );
    const imdbItem = sugg?.d?.find((d) => d.id.toLowerCase() === imdbId);
    if (imdbItem) {
      const isTv =
        imdbItem.qid === "tvSeries" || imdbItem.qid === "tvMiniSeries";
      const poster = imdbItem.i?.imageUrl || FALLBACK_POSTER;
      return {
        slug: `imdb-${imdbId}`,
        type: isTv ? "series" : "movie",
        title: imdbItem.l,
        originalTitle: imdbItem.l,
        tagline: `IMDb ${imdbId} • Полная версия онлайн`,
        description: `Смотрите ${
          isTv ? "все сезоны и серии сериала" : "полный фильм"
        } «${imdbItem.l}» (${
          imdbItem.y || 2024
        }) онлайн на мульти-серверном плеере TopKino.`,
        releaseYear: imdbItem.y || 2024,
        rating: 8.1,
        votesCount: 52000,
        ageRating: "16+",
        durationMinutes: isTv ? 50 : 125,
        seasonsCount: isTv ? 2 : null,
        episodesCount: isTv ? 16 : null,
        country: "Мировой прокат",
        director: "IMDb Cinema",
        castList: imdbItem.s
          ? imdbItem.s.split(",").map((c) => c.trim())
          : ["Главный состав"],
        genres: [isTv ? "Драма" : "Приключения", "Триллер"],
        quality: isTv ? "1080p HD • Все серии" : "1080p Full HD • Полный фильм",
        posterUrl: poster,
        backdropUrl: poster,
        trailerUrl: VIDEO_STREAMS.spaceArk4K,
        videoUrl: VIDEO_STREAMS.spaceFantasyHD,
        imdbId,
        sourceProvider: "imdb",
        isFeaturedBanner: false,
        bannerOrder: 0,
        isNewRelease: (imdbItem.y || 2024) >= 2025,
      };
    }

    // Even if suggestion didn't list metadata, any valid tt... ID can be streamed immediately!
    return {
      slug: `imdb-${imdbId}`,
      type: "movie",
      title: `Кинолента (${imdbId})`,
      originalTitle: imdbId,
      tagline: `Прямой просмотр по IMDb ID ${imdbId}`,
      description:
        "Полная версия доступна для просмотра на встроенных серверах TopKino.",
      releaseYear: 2024,
      rating: 8.0,
      votesCount: 15000,
      ageRating: "16+",
      durationMinutes: 120,
      seasonsCount: null,
      episodesCount: null,
      country: "Мировой каталог",
      director: "IMDb Global",
      castList: ["Актёрский состав"],
      genres: ["Драма", "Приключения"],
      quality: "1080p Full HD",
      posterUrl: FALLBACK_POSTER,
      backdropUrl: FALLBACK_BACKDROP,
      trailerUrl: VIDEO_STREAMS.spaceArk4K,
      videoUrl: VIDEO_STREAMS.spaceFantasyHD,
      imdbId,
      sourceProvider: "imdb",
      isFeaturedBanner: false,
      bannerOrder: 0,
      isNewRelease: false,
    };
  }

  // yts-{id}
  if (identifier.startsWith("yts-")) {
    const ytsId = identifier.slice(4);
    const json = await cachedFetchJson<{
      data?: { movie?: YtsMovieRaw };
    }>(
      `https://movies-api.accel.li/api/v2/movie_details.json?movie_id=${encodeURIComponent(
        ytsId
      )}&with_images=true&with_cast=true`,
      7500
    );
    if (json?.data?.movie?.id) {
      const norm = normalizeYtsMovie(json.data.movie);
      const { id: _ignoreId, createdAt: _ignoreCreated, ...insertable } = norm;
      return { ...insertable, slug: identifier };
    }
  }

  // tvmaze-{id}
  if (identifier.startsWith("tvmaze-")) {
    const mazeId = Number(identifier.slice(7));
    if (!Number.isNaN(mazeId)) {
      const show = await cachedFetchJson<TvmazeShowRaw>(
        `https://api.tvmaze.com/shows/${mazeId}`,
        8000
      );
      if (show?.id) {
        const norm = normalizeTvmazeShow(show);
        const { id: _ignoreId, createdAt: _ignoreCreated, ...insertable } = norm;
        return { ...insertable, slug: identifier };
      }
    }
  }

  // archive-{id}
  if (identifier.startsWith("archive-")) {
    const archiveId = identifier.slice(8);
    const meta = await cachedFetchJson<{
      metadata?: {
        identifier?: string;
        title?: string;
        year?: string;
        description?: string | string[];
        creator?: string | string[];
        subject?: string | string[];
        collection?: string | string[];
      };
    }>(`https://archive.org/metadata/${encodeURIComponent(archiveId)}`, 8500);

    if (meta?.metadata) {
      const m = meta.metadata;
      const directMp4 = await fetchDirectArchiveMp4Url(archiveId);
      const colls = Array.isArray(m.collection)
        ? m.collection.join(" ")
        : String(m.collection || "");
      const isSeries = colls.includes("classic_tv");
      const norm = normalizeArchiveDoc(
        {
          identifier: archiveId,
          title: m.title || archiveId,
          year: m.year,
          description: m.description,
          creator: m.creator,
          subject: m.subject,
          avg_rating: 4.2,
        },
        isSeries ? "series" : "movie"
      );
      const { id: _ignoreId, createdAt: _ignoreCreated, ...insertable } = norm;
      return {
        ...insertable,
        slug: identifier,
        videoUrl: directMp4
          ? toStreamProxyUrl(directMp4)
          : VIDEO_STREAMS.noirNightCar,
      };
    }
  }

  return null;
}

export async function ensureMediaPersistedBySlugOrId(
  identifier: string
): Promise<MediaItem | null> {
  const numericId = Number(identifier);
  if (!Number.isNaN(numericId) && numericId > 0) {
    const byId = await db.query.mediaItems.findFirst({
      where: eq(mediaItems.id, numericId),
    });
    if (byId) return byId;
  }

  const cleanImdb = identifier.match(/^(?:imdb-)?(tt\d{6,10})$/i)?.[1];
  const existing = await db.query.mediaItems.findFirst({
    where: cleanImdb
      ? or(
          eq(mediaItems.slug, identifier),
          eq(mediaItems.slug, `imdb-${cleanImdb}`),
          eq(mediaItems.imdbId, cleanImdb)
        )
      : eq(mediaItems.slug, identifier),
  });

  if (existing) {
    // Ensure Archive item uses server-proxied MP4 stream so regional blocks never interfere
    if (
      existing.archiveId &&
      !existing.videoUrl.startsWith("/api/stream-proxy")
    ) {
      const directMp4 = await fetchDirectArchiveMp4Url(existing.archiveId);
      if (directMp4) {
        const proxiedUrl = toStreamProxyUrl(directMp4);
        const [updated] = await db
          .update(mediaItems)
          .set({ videoUrl: proxiedUrl })
          .where(eq(mediaItems.id, existing.id))
          .returning();
        if (updated) return updated;
      }
    }
    return existing;
  }

  // Dynamically resolve from external sources & persist in PostgreSQL
  const externalInsert = await buildExternalNewMediaItem(identifier);
  if (!externalInsert) return null;

  const [inserted] = await db
    .insert(mediaItems)
    .values(externalInsert)
    .onConflictDoNothing()
    .returning();

  if (inserted) return inserted;

  return (
    (await db.query.mediaItems.findFirst({
      where: eq(mediaItems.slug, externalInsert.slug),
    })) ?? null
  );
}

export async function resolveFullWatchDetails(identifier: string) {
  const item = await ensureMediaPersistedBySlugOrId(identifier);
  if (!item) return null;

  let itemEpisodes: Episode[] = [];

  if (item.type === "series") {
    // Fetch real complete episodes from TVmaze when available!
    const realEpisodes = await fetchRealSeriesEpisodes(
      item.id,
      item.tvmazeId ?? null,
      item.imdbId ?? null,
      item.backdropUrl
    );

    if (realEpisodes.length > 0) {
      itemEpisodes = realEpisodes;
      const seasonsSet = new Set(realEpisodes.map((e) => e.seasonNumber));
      if (
        item.seasonsCount !== seasonsSet.size ||
        item.episodesCount !== realEpisodes.length
      ) {
        await db
          .update(mediaItems)
          .set({
            seasonsCount: seasonsSet.size,
            episodesCount: realEpisodes.length,
          })
          .where(eq(mediaItems.id, item.id))
          .catch(() => {});
        item.seasonsCount = seasonsSet.size;
        item.episodesCount = realEpisodes.length;
      }
    } else {
      const localEps = await db
        .select()
        .from(episodes)
        .where(eq(episodes.mediaId, item.id));
      localEps.sort((a, b) =>
        a.seasonNumber !== b.seasonNumber
          ? a.seasonNumber - b.seasonNumber
          : a.episodeNumber - b.episodeNumber
      );
      itemEpisodes = localEps;
    }
  }

  const itemReviews = await db
    .select()
    .from(reviews)
    .where(eq(reviews.mediaId, item.id));

  itemReviews.sort(
    (a, b) =>
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  return {
    item,
    episodes: itemEpisodes,
    reviews: itemReviews,
  };
}
