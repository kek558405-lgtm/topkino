import { NextRequest } from "next/server";
import { decodeProxyTarget } from "@/lib/proxy-url";

export const dynamic = "force-dynamic";

const FALLBACK_POSTER =
  "https://images.pexels.com/photos/7672879/pexels-photo-7672879.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=1200&w=800";

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("u") || "";
  const targetUrl = decodeProxyTarget(token);

  if (!targetUrl) {
    return Response.redirect(FALLBACK_POSTER, 302);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7500);

  try {
    const upstream = await fetch(targetUrl, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
      },
    });

    if (!upstream.ok || !upstream.body) {
      return Response.redirect(FALLBACK_POSTER, 302);
    }

    const contentType =
      upstream.headers.get("content-type") || "image/jpeg";

    return new Response(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=86400, s-maxage=86400",
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch {
    return Response.redirect(FALLBACK_POSTER, 302);
  } finally {
    clearTimeout(timer);
  }
}
