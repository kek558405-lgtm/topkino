import { NextRequest } from "next/server";
import { db } from "@/db";
import { mediaItems, watchProgress } from "@/db/schema";
import { and, desc, eq, inArray } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const clientId = (searchParams.get("clientId") || "").trim();
    if (!clientId) {
      return Response.json({ progress: [], mediaMap: {} });
    }

    const rows = await db
      .select()
      .from(watchProgress)
      .where(eq(watchProgress.clientId, clientId))
      .orderBy(desc(watchProgress.updatedAt));

    const ids = rows.map((r) => r.mediaId);
    const mediaList =
      ids.length > 0
        ? await db.select().from(mediaItems).where(inArray(mediaItems.id, ids))
        : [];

    return Response.json({
      progress: rows,
      items: mediaList,
    });
  } catch (error) {
    console.error("GET /api/progress error:", error);
    return Response.json({ progress: [], items: [] });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const clientId = String(body.clientId || "").trim();
    const mediaId = Number(body.mediaId);
    const progressSeconds = Math.max(
      0,
      Math.floor(Number(body.progressSeconds) || 0)
    );
    const durationSeconds = Math.max(
      1,
      Math.floor(Number(body.durationSeconds) || 1)
    );
    const seasonNumber = body.seasonNumber ? Number(body.seasonNumber) : null;
    const episodeNumber = body.episodeNumber
      ? Number(body.episodeNumber)
      : null;

    if (!clientId || Number.isNaN(mediaId) || mediaId <= 0) {
      return Response.json({ error: "Некорректные данные" }, { status: 400 });
    }

    const existing = await db
      .select()
      .from(watchProgress)
      .where(
        and(
          eq(watchProgress.clientId, clientId),
          eq(watchProgress.mediaId, mediaId)
        )
      );

    if (existing.length > 0) {
      const [updated] = await db
        .update(watchProgress)
        .set({
          progressSeconds,
          durationSeconds,
          seasonNumber,
          episodeNumber,
          updatedAt: new Date(),
        })
        .where(eq(watchProgress.id, existing[0].id))
        .returning();

      return Response.json({ item: updated });
    }

    const [created] = await db
      .insert(watchProgress)
      .values({
        clientId,
        mediaId,
        seasonNumber,
        episodeNumber,
        progressSeconds,
        durationSeconds,
      })
      .returning();

    return Response.json({ item: created });
  } catch (error) {
    console.error("POST /api/progress error:", error);
    return Response.json(
      { error: "Не удалось сохранить прогресс просмотра" },
      { status: 500 }
    );
  }
}
