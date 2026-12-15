import { NextRequest } from "next/server";
import { db } from "@/db";
import { favorites, mediaItems } from "@/db/schema";
import { ensureMediaPersistedBySlugOrId } from "@/lib/external-sources";
import { and, desc, eq, inArray } from "drizzle-orm";

export const dynamic = "force-dynamic";

async function getClientFavoritesPayload(clientId: string) {
  const rows = await db
    .select()
    .from(favorites)
    .where(eq(favorites.clientId, clientId))
    .orderBy(desc(favorites.createdAt));

  const ids = rows.map((r) => r.mediaId);
  const items =
    ids.length > 0
      ? await db.select().from(mediaItems).where(inArray(mediaItems.id, ids))
      : [];

  return {
    favoriteIds: ids,
    favoriteSlugs: items.map((i) => i.slug),
    favoriteItems: items,
  };
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const clientId = (searchParams.get("clientId") || "").trim();
    if (!clientId) {
      return Response.json({
        favoriteIds: [],
        favoriteSlugs: [],
        favoriteItems: [],
      });
    }

    const payload = await getClientFavoritesPayload(clientId);
    return Response.json(payload);
  } catch (error) {
    console.error("GET /api/favorites error:", error);
    return Response.json({
      favoriteIds: [],
      favoriteSlugs: [],
      favoriteItems: [],
    });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const clientId = String(body.clientId || "").trim();
    let mediaId = Number(body.mediaId);
    const slug = body.slug ? String(body.slug).trim() : "";

    if (!clientId) {
      return Response.json(
        { error: "Не указан идентификатор зрителя" },
        { status: 400 }
      );
    }

    // If external item isn't persisted yet (negative synthetic ID), persist it by slug!
    if ((Number.isNaN(mediaId) || mediaId <= 0) && slug) {
      const persisted = await ensureMediaPersistedBySlugOrId(slug);
      if (!persisted) {
        return Response.json(
          { error: "Не удалось найти или сохранить тайтл" },
          { status: 404 }
        );
      }
      mediaId = persisted.id;
    }

    if (Number.isNaN(mediaId) || mediaId <= 0) {
      return Response.json(
        { error: "Некорректные параметры" },
        { status: 400 }
      );
    }

    const existing = await db
      .select()
      .from(favorites)
      .where(
        and(eq(favorites.clientId, clientId), eq(favorites.mediaId, mediaId))
      );

    let favorited = false;
    if (existing.length > 0) {
      await db
        .delete(favorites)
        .where(
          and(eq(favorites.clientId, clientId), eq(favorites.mediaId, mediaId))
        );
      favorited = false;
    } else {
      await db.insert(favorites).values({ clientId, mediaId });
      favorited = true;
    }

    const payload = await getClientFavoritesPayload(clientId);

    return Response.json({
      favorited,
      ...payload,
    });
  } catch (error) {
    console.error("POST /api/favorites error:", error);
    return Response.json(
      { error: "Ошибка обновления избранного" },
      { status: 500 }
    );
  }
}
