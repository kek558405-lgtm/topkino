import { NextRequest } from "next/server";
import { toSafeImageUrl, toStreamProxyUrl } from "@/lib/proxy-url";

export const dynamic = "force-dynamic";

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export interface ResolvedStreamOption {
  id: string;
  name: string;
  badge: string;
  kind: "hls" | "mp4" | "iframe";
  url: string;
  durationSeconds?: number;
}

export interface ResolvedEpisodeMeta {
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  durationMinutes: number;
  thumbnailUrl?: string;
}

interface VeoveoEpisodeVariant {
  id: number;
  title?: string | null;
  duration?: number | null;
  filepath?: string | null;
  previewImageFilepath?: string | null;
}

interface VeoveoEpisode {
  id: number;
  title?: string | null;
  order?: number | null;
  m3u8MasterFilePath?: string | null;
  season?: { id?: number; order?: number | null } | null;
  episodeVariants?: VeoveoEpisodeVariant[] | null;
}

interface VeoveoContentDetails {
  id: number;
  title?: string | null;
  originalTitle?: string | null;
  description?: string | null;
  duration?: number | null;
  posterUrl?: string | null;
}

// Short cache (4 minutes) so episode switching is instant while signed CDN tokens stay fresh
const veoveoSessionCache = new Map<
  string,
  {
    expiresAt: number;
    iframeUrl: string;
    content: VeoveoContentDetails | null;
    episodes: VeoveoEpisode[];
  }
>();

async function fetchJsonWithTimeout<T>(
  url: string,
  headers: Record<string, string> = {},
  timeoutMs = 8500
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": BROWSER_UA,
        Accept: "application/json",
        ...headers,
      },
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function lookupImdbByTitle(
  title: string,
  year: number | null,
  type: "movie" | "series"
): Promise<string | null> {
  const clean = title.trim().toLowerCase();
  if (!clean) return null;
  const firstChar = /^[a-z0-9]$/.test(clean[0]) ? clean[0] : "x";
  const data = await fetchJsonWithTimeout<{
    d?: Array<{ id?: string; l?: string; y?: number; qid?: string }>;
  }>(
    `https://v3.sg.media-imdb.com/suggestion/${firstChar}/${encodeURIComponent(
      clean
    )}.json`,
    {},
    6000
  );
  const list = data?.d ?? [];
  const candidates = list.filter((item) => item.id?.startsWith("tt"));
  if (candidates.length === 0) return null;

  const matched =
    candidates.find((c) => {
      const isTv = c.qid === "tvSeries" || c.qid === "tvMiniSeries";
      if (type === "series" && !isTv) return false;
      if (type === "movie" && isTv) return false;
      if (year && c.y && Math.abs(c.y - year) <= 1) return true;
      return false;
    }) || candidates[0];

  return matched?.id ?? null;
}

async function loadVeoveoByImdb(imdbId: string) {
  const now = Date.now();
  const cached = veoveoSessionCache.get(imdbId);
  if (cached && cached.expiresAt > now) {
    return cached;
  }

  const playersRes = await fetchJsonWithTimeout<{
    data?: Array<{ type?: string; iframeUrl?: string }>;
  }>(`https://fbphdplay.top/api/players?imdb=${encodeURIComponent(imdbId)}`);

  const veoEntry = playersRes?.data?.find(
    (p) => p.type?.toLowerCase() === "veoveo" && p.iframeUrl
  );
  if (!veoEntry?.iframeUrl) return null;

  const iframeUrl = veoEntry.iframeUrl;
  let parsedIframe: URL;
  try {
    parsedIframe = new URL(iframeUrl);
  } catch {
    return null;
  }
  const movieId = parsedIframe.searchParams.get("movie_id");
  if (!movieId) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8500);
  let html = "";
  try {
    const resp = await fetch(iframeUrl, {
      signal: controller.signal,
      headers: {
        "User-Agent": BROWSER_UA,
        "Sec-Fetch-Dest": "iframe",
      },
      cache: "no-store",
    });
    if (!resp.ok) return null;
    html = await resp.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }

  const hdrsMatch = html.match(/window\.REQUEST_HEADERS=(\{.*?\});/);
  const baseMatch = html.match(/window\.ENV_BASE_URL='([^']+)'/);
  if (!hdrsMatch) return null;

  let reqHeaders: Record<string, string> = {};
  try {
    reqHeaders = JSON.parse(hdrsMatch[1]);
  } catch {
    return null;
  }

  const envBase =
    baseMatch?.[1] ||
    `${parsedIframe.origin}/balancer-api/proxy/playlists`;

  const apiHeaders: Record<string, string> = {
    Referer: iframeUrl,
    "X-Has-Token": "true",
    ...reqHeaders,
  };

  const [content, episodes] = await Promise.all([
    fetchJsonWithTimeout<VeoveoContentDetails>(
      `${envBase}/catalog-api/contents/${encodeURIComponent(movieId)}`,
      apiHeaders,
      8500
    ),
    fetchJsonWithTimeout<VeoveoEpisode[]>(
      `${envBase}/catalog-api/episodes?content-id=${encodeURIComponent(
        movieId
      )}`,
      apiHeaders,
      9500
    ),
  ]);

  if (!Array.isArray(episodes) || episodes.length === 0) {
    return null;
  }

  const entry = {
    expiresAt: now + 240_000,
    iframeUrl,
    content,
    episodes,
  };
  veoveoSessionCache.set(imdbId, entry);
  return entry;
}

async function resolveArchiveDirectMp4(
  archiveId: string | null,
  title: string,
  year: number | null
): Promise<{ mp4Url: string; identifier: string } | null> {
  let targetId = archiveId?.trim() || "";

  if (!targetId && title.trim()) {
    const cleanTitle = title.trim().replace(/["()]/g, " ");
    const yearClause = year ? ` AND year:[${year - 1} TO ${year + 1}]` : "";
    const searchUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
      `title:(${cleanTitle}) AND mediatype:(movies) AND format:(h.264) -title:(trailer OR sample OR sex OR adult)${yearClause}`
    )}&fl[]=identifier&sort[]=downloads+desc&rows=1&page=1&output=json`;

    const searchData = await fetchJsonWithTimeout<{
      response?: { docs?: Array<{ identifier?: string }> };
    }>(searchUrl, {}, 6500);
    targetId = searchData?.response?.docs?.[0]?.identifier || "";
  }

  if (!targetId) return null;

  const meta = await fetchJsonWithTimeout<{
    files?: Array<{ name?: string }>;
  }>(
    `https://archive.org/metadata/${encodeURIComponent(targetId)}`,
    {},
    7500
  );

  const files = meta?.files ?? [];
  const mp4s = files.filter(
    (f) =>
      f.name &&
      f.name.toLowerCase().endsWith(".mp4") &&
      !f.name.toLowerCase().includes("sample") &&
      !f.name.toLowerCase().includes("trailer")
  );

  if (mp4s.length === 0) return null;

  const preferred =
    mp4s.find((f) => f.name!.endsWith("_512kb.mp4")) || mp4s[0];
  const rawMp4 = `https://archive.org/download/${encodeURIComponent(
    targetId
  )}/${encodeURIComponent(preferred.name!)}`;

  return {
    mp4Url: rawMp4,
    identifier: targetId,
  };
}

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    let imdbId = (sp.get("imdb") || "").trim();
    const archiveId = (sp.get("archiveId") || "").trim() || null;
    const title = (sp.get("title") || "").trim();
    const year = sp.get("year") ? Number(sp.get("year")) : null;
    const type: "movie" | "series" =
      sp.get("type") === "series" ? "series" : "movie";
    const season = Math.max(1, Number(sp.get("season") || "1") || 1);
    const episode = Math.max(1, Number(sp.get("episode") || "1") || 1);
    const fallbackVideoUrl = (sp.get("fallbackUrl") || "").trim();

    if (!imdbId && !archiveId && title) {
      imdbId = (await lookupImdbByTitle(title, year, type)) || "";
    }

    const streams: ResolvedStreamOption[] = [];
    let russianTitle: string | null = null;
    let russianDescription: string | null = null;
    let discoveredEpisodes: ResolvedEpisodeMeta[] = [];

    // 1. Primary Native HLS 1080p Multi-Audio Resolver (Russian Dubbing + Subtitles + 1080p/720p)
    if (imdbId) {
      const veo = await loadVeoveoByImdb(imdbId);
      if (veo) {
        if (veo.content?.title) russianTitle = veo.content.title;
        if (veo.content?.description) {
          russianDescription = veo.content.description;
        }

        if (type === "series" && veo.episodes.length > 1) {
          discoveredEpisodes = veo.episodes
            .filter((ep) => (ep.season?.order ?? 1) >= 1)
            .map((ep, idx) => ({
              seasonNumber: ep.season?.order ?? 1,
              episodeNumber: ep.order ?? idx + 1,
              title: ep.title || `${ep.order ?? idx + 1} серия`,
              durationMinutes: Math.max(
                20,
                Math.round(
                  (ep.episodeVariants?.[0]?.duration || 2800) / 60
                )
              ),
              thumbnailUrl: ep.episodeVariants?.[0]?.previewImageFilepath
                ? toSafeImageUrl(ep.episodeVariants[0].previewImageFilepath)
                : undefined,
            }));
        }

        // Match exact episode for series, or first item for movie
        let targetEp: VeoveoEpisode | undefined;
        if (type === "series" && veo.episodes.length > 1) {
          targetEp =
            veo.episodes.find(
              (ep) =>
                (ep.season?.order ?? 1) === season &&
                (ep.order ?? 1) === episode
            ) ||
            veo.episodes.filter((ep) => (ep.season?.order ?? 1) === season)[
              episode - 1
            ] ||
            veo.episodes[0];
        } else {
          targetEp = veo.episodes[0];
        }

        if (targetEp) {
          const rawVariants = (targetEp.episodeVariants || []).filter((v) =>
            Boolean(v.filepath)
          );

          // Prioritize "Оригинал" first because it is Veoveo's Multi-Audio Master HLS (contains RUS Dub, LostFilm, HDrezka, ENG + Subtitles!)
          rawVariants.sort((a, b) => {
            const aMain = /оригинал/i.test(a.title || "") ? 0 : 1;
            const bMain = /оригинал/i.test(b.title || "") ? 0 : 1;
            return aMain - bMain;
          });

          rawVariants.forEach((variant, idx) => {
            const isMainMaster =
              idx === 0 && /оригинал/i.test(variant.title || "");
            streams.push({
              id: `hls-variant-${variant.id || idx}`,
              name: isMainMaster
                ? "Сервер 1 • TopKino HLS 1080p"
                : `Сервер ${idx + 1} • ${variant.title || "Альтернативный поток"}`,
              badge: isMainMaster
                ? "Русский дубляж + Озвучки + Субтитры"
                : "Прямой HLS поток",
              kind: "hls",
              url: toStreamProxyUrl(variant.filepath!),
              durationSeconds: variant.duration || undefined,
            });
          });

          if (rawVariants.length === 0 && targetEp.m3u8MasterFilePath) {
            streams.push({
              id: "hls-master-direct",
              name: "Сервер 1 • TopKino HLS 1080p",
              badge: "Русский дубляж + Субтитры",
              kind: "hls",
              url: toStreamProxyUrl(targetEp.m3u8MasterFilePath),
            });
          }
        }

        // Also offer Veoveo's own sandbox-friendly widget as an optional secondary player UI
        const veoWidgetUrl = new URL(veo.iframeUrl);
        if (type === "series") {
          veoWidgetUrl.searchParams.set("season", String(season));
          veoWidgetUrl.searchParams.set("episode", String(episode));
        }
        streams.push({
          id: "veoveo-widget",
          name: `Веб-плеер Studio HD`,
          badge: "Резервный плеер",
          kind: "iframe",
          url: veoWidgetUrl.toString(),
        });
      }
    }

    // 2. Direct Full-Length MP4 from Internet Archive (proxied with HTTP 206 Byte-Range!)
    if (archiveId || streams.length === 0) {
      const archiveResolved = await resolveArchiveDirectMp4(
        archiveId,
        title,
        year
      );
      if (archiveResolved) {
        streams.unshift({
          id: `archive-mp4-${archiveResolved.identifier}`,
          name: "Прямой MP4 поток (Полный фильм)",
          badge: "Archive Cinema • Без рекламы",
          kind: "mp4",
          url: toStreamProxyUrl(archiveResolved.mp4Url),
        });
      }
    }

    // 3. Guaranteed Native Stream Fallback if title is brand-new unreleased theatrical teaser
    if (streams.length === 0 && fallbackVideoUrl) {
      const safeFallback =
        fallbackVideoUrl.startsWith("https://archive.org/")
          ? toStreamProxyUrl(fallbackVideoUrl)
          : fallbackVideoUrl;
      streams.push({
        id: "native-fallback",
        name: "Промо-поток TopKino 4K",
        badge: "HTML5 Плеер",
        kind: "mp4",
        url: safeFallback,
      });
    }

    return Response.json({
      imdbId: imdbId || null,
      russianTitle,
      russianDescription,
      streams,
      discoveredEpisodes,
    });
  } catch (error) {
    console.error("GET /api/stream-resolve error:", error);
    return Response.json(
      {
        streams: [],
        discoveredEpisodes: [],
        error: "Ошибка подключения к видеосерверу",
      },
      { status: 500 }
    );
  }
}
