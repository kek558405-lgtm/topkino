import { NextRequest } from "next/server";
import { decodeProxyTarget, toStreamProxyUrl } from "@/lib/proxy-url";

export const dynamic = "force-dynamic";

function resolveAbsoluteUrl(rawRef: string, baseUrl: string): string {
  try {
    return new URL(rawRef.trim(), baseUrl).toString();
  } catch {
    return rawRef.trim();
  }
}

function rewriteM3u8Playlist(playlistText: string, finalBaseUrl: string): string {
  const lines = playlistText.split(/\r?\n/);
  const rewritten: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      rewritten.push("");
      continue;
    }

    // Skip AC3 surround tracks that standard browser MSE cannot decode when AAC tracks exist
    if (
      trimmed.startsWith("#EXT-X-MEDIA:TYPE=AUDIO") &&
      /\bAC3\b/i.test(trimmed)
    ) {
      continue;
    }

    if (trimmed.startsWith("#")) {
      // Rewrite URI="..." attributes inside #EXT-X-MEDIA, #EXT-X-KEY, #EXT-X-MAP, etc.
      const updatedTag = trimmed.replace(
        /URI="([^"]+)"/g,
        (_match, uriValue: string) => {
          const abs = resolveAbsoluteUrl(uriValue, finalBaseUrl);
          return `URI="${toStreamProxyUrl(abs)}"`;
        }
      );
      rewritten.push(updatedTag);
    } else {
      // Variant playlist URL or media segment (.ts / .m4s / .aac / .vtt)
      const abs = resolveAbsoluteUrl(trimmed, finalBaseUrl);
      rewritten.push(toStreamProxyUrl(abs));
    }
  }

  return rewritten.join("\n");
}

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("u") || "";
  const targetUrl = decodeProxyTarget(token);

  if (!targetUrl) {
    return new Response("Invalid stream target", { status: 400 });
  }

  const upstreamHeaders: Record<string, string> = {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    Accept: "*/*",
  };

  const rangeHeader = request.headers.get("range");
  if (rangeHeader) {
    upstreamHeaders["Range"] = rangeHeader;
  }

  try {
    const parsedTarget = new URL(targetUrl);
    upstreamHeaders["Origin"] = parsedTarget.origin;
    upstreamHeaders["Referer"] = `${parsedTarget.origin}/`;
  } catch {
    // Keep default headers
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);

  try {
    const upstream = await fetch(targetUrl, {
      signal: controller.signal,
      redirect: "follow",
      headers: upstreamHeaders,
    });

    if (!upstream.ok && upstream.status !== 206) {
      return new Response(`Upstream error ${upstream.status}`, {
        status: upstream.status,
      });
    }

    const finalUrl = upstream.url || targetUrl;
    const contentType = (
      upstream.headers.get("content-type") || ""
    ).toLowerCase();

    const looksLikeM3u8 =
      contentType.includes("mpegurl") ||
      /\.m3u8(\?|$)/i.test(finalUrl) ||
      /\.m3u8(\?|$)/i.test(targetUrl);

    if (looksLikeM3u8) {
      const rawText = await upstream.text();
      clearTimeout(timer);
      if (rawText.trimStart().startsWith("#EXTM3U")) {
        const rewritten = rewriteM3u8Playlist(rawText, finalUrl);
        return new Response(rewritten, {
          status: 200,
          headers: {
            "Content-Type": "application/vnd.apple.mpegurl; charset=utf-8",
            "Cache-Control": "no-store",
            "Access-Control-Allow-Origin": "*",
          },
        });
      }
      return new Response(rawText, {
        status: 200,
        headers: {
          "Content-Type": contentType || "text/plain; charset=utf-8",
          "Access-Control-Allow-Origin": "*",
        },
      });
    }

    clearTimeout(timer);

    // Binary video/audio/subtitle stream pass-through (.ts, .m4s, .mp4, .vtt)
    const responseHeaders = new Headers();
    const resolvedType =
      contentType && contentType !== "application/octet-stream"
        ? contentType
        : /\.mp4(\?|$)/i.test(finalUrl)
        ? "video/mp4"
        : /\.vtt(\?|$)/i.test(finalUrl)
        ? "text/vtt; charset=utf-8"
        : "video/mp2t";

    responseHeaders.set("Content-Type", resolvedType);
    responseHeaders.set("Access-Control-Allow-Origin", "*");
    responseHeaders.set("Accept-Ranges", "bytes");

    const contentLength = upstream.headers.get("content-length");
    if (contentLength) {
      responseHeaders.set("Content-Length", contentLength);
    }
    const contentRange = upstream.headers.get("content-range");
    if (contentRange) {
      responseHeaders.set("Content-Range", contentRange);
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch (error) {
    clearTimeout(timer);
    console.error("Stream proxy error:", error);
    return new Response("Stream proxy connection failed", { status: 502 });
  }
}
