export function encodeProxyTarget(rawUrl: string): string {
  return Buffer.from(rawUrl, "utf-8").toString("base64url");
}

export function decodeProxyTarget(token: string): string | null {
  try {
    const decoded = Buffer.from(token, "base64url").toString("utf-8");
    if (decoded.startsWith("http://") || decoded.startsWith("https://")) {
      return decoded;
    }
    return null;
  } catch {
    return null;
  }
}

export function toStreamProxyUrl(rawUrl: string): string {
  if (!rawUrl || rawUrl.startsWith("/api/stream-proxy")) {
    return rawUrl;
  }
  return `/api/stream-proxy?u=${encodeProxyTarget(rawUrl)}`;
}

const PROXIED_IMAGE_HOSTS = [
  "yts.pw",
  "yts.mx",
  "yts.lt",
  "archive.org",
  "mvapspdmpg.com",
];

export function toSafeImageUrl(rawUrl: string | null | undefined): string {
  if (!rawUrl) {
    return "https://images.pexels.com/photos/7672879/pexels-photo-7672879.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=1200&w=800";
  }
  if (rawUrl.startsWith("/")) {
    return rawUrl;
  }
  try {
    const parsed = new URL(rawUrl);
    const shouldProxy = PROXIED_IMAGE_HOSTS.some(
      (h) => parsed.hostname === h || parsed.hostname.endsWith(`.${h}`)
    );
    if (shouldProxy) {
      return `/api/image-proxy?u=${encodeProxyTarget(rawUrl)}`;
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}
