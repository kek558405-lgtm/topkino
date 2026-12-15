import { NextRequest } from "next/server";
import { db } from "@/db";
import { mediaItems, reviews } from "@/db/schema";
import { eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const mediaId = Number(body.mediaId);
    const authorName = String(body.authorName || "Зритель TopKino").trim();
    const comment = String(body.comment || "").trim();
    const rating = Math.min(10, Math.max(1, Math.round(Number(body.rating) || 9)));

    if (Number.isNaN(mediaId) || !comment) {
      return Response.json(
        { error: "Напишите текст отзыва" },
        { status: 400 }
      );
    }

    const [created] = await db
      .insert(reviews)
      .values({
        mediaId,
        authorName: authorName || "Зритель TopKino",
        rating,
        comment,
      })
      .returning();

    const item = await db.query.mediaItems.findFirst({
      where: eq(mediaItems.id, mediaId),
    });

    let updatedRating = item?.rating ?? rating;
    let updatedVotes = (item?.votesCount ?? 0) + 1;

    if (item) {
      const nextRating = Number(
        (
          (item.rating * Math.min(item.votesCount, 200) + rating) /
          (Math.min(item.votesCount, 200) + 1)
        ).toFixed(1)
      );
      updatedRating = nextRating;
      await db
        .update(mediaItems)
        .set({
          rating: nextRating,
          votesCount: updatedVotes,
        })
        .where(eq(mediaItems.id, mediaId));
    }

    return Response.json(
      {
        review: created,
        rating: updatedRating,
        votesCount: updatedVotes,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/reviews error:", error);
    return Response.json(
      { error: "Не удалось отправить отзыв" },
      { status: 500 }
    );
  }
}
