import { NextRequest } from "next/server";
import { db } from "@/db";
import { mediaItems } from "@/db/schema";
import { getMediaWithDetailsByIdOrSlug } from "@/db/seed";
import { ne } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const details = await getMediaWithDetailsByIdOrSlug(id);

    if (!details) {
      return Response.json(
        { error: "Фильм или сериал не найден" },
        { status: 404 }
      );
    }

    const others = await db
      .select()
      .from(mediaItems)
      .where(ne(mediaItems.id, details.item.id));

    const similar = others
      .map((candidate) => {
        const sharedGenres = candidate.genres.filter((g) =>
          details.item.genres.includes(g)
        ).length;
        const sameTypeBonus = candidate.type === details.item.type ? 2 : 0;
        return {
          candidate,
          score: sharedGenres * 3 + sameTypeBonus + candidate.rating * 0.2,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 8)
      .map((entry) => entry.candidate);

    return Response.json({
      ...details,
      similar,
    });
  } catch (error) {
    console.error("GET /api/media/[id] error:", error);
    return Response.json(
      { error: "Не удалось загрузить страницу просмотра" },
      { status: 500 }
    );
  }
}
