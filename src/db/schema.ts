import {
  pgTable,
  serial,
  text,
  integer,
  real,
  boolean,
  timestamp,
  jsonb,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const mediaItems = pgTable("media_items", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  type: text("type").notNull(), // 'movie' | 'series'
  title: text("title").notNull(),
  originalTitle: text("original_title").notNull(),
  tagline: text("tagline").notNull(),
  description: text("description").notNull(),
  releaseYear: integer("release_year").notNull(),
  rating: real("rating").notNull(),
  votesCount: integer("votes_count").notNull(),
  ageRating: text("age_rating").notNull(),
  durationMinutes: integer("duration_minutes").notNull(),
  seasonsCount: integer("seasons_count"),
  episodesCount: integer("episodes_count"),
  country: text("country").notNull(),
  director: text("director").notNull(),
  castList: jsonb("cast_list").$type<string[]>().notNull(),
  genres: jsonb("genres").$type<string[]>().notNull(),
  quality: text("quality").notNull(),
  posterUrl: text("poster_url").notNull(),
  backdropUrl: text("backdrop_url").notNull(),
  trailerUrl: text("trailer_url").notNull(),
  videoUrl: text("video_url").notNull(),
  imdbId: text("imdb_id"),
  tvmazeId: integer("tvmaze_id"),
  archiveId: text("archive_id"),
  youtubeTrailerId: text("youtube_trailer_id"),
  sourceProvider: text("source_provider").default("kinosfera").notNull(),
  isFeaturedBanner: boolean("is_featured_banner").default(false).notNull(),
  bannerOrder: integer("banner_order").default(0).notNull(),
  isNewRelease: boolean("is_new_release").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const episodes = pgTable("episodes", {
  id: serial("id").primaryKey(),
  mediaId: integer("media_id")
    .notNull()
    .references(() => mediaItems.id, { onDelete: "cascade" }),
  seasonNumber: integer("season_number").notNull(),
  episodeNumber: integer("episode_number").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  durationMinutes: integer("duration_minutes").notNull(),
  thumbnailUrl: text("thumbnail_url").notNull(),
  videoUrl: text("video_url").notNull(),
});

export const favorites = pgTable(
  "favorites",
  {
    id: serial("id").primaryKey(),
    clientId: text("client_id").notNull(),
    mediaId: integer("media_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("favorites_client_media_idx").on(table.clientId, table.mediaId),
  ]
);

export const watchProgress = pgTable(
  "watch_progress",
  {
    id: serial("id").primaryKey(),
    clientId: text("client_id").notNull(),
    mediaId: integer("media_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    seasonNumber: integer("season_number"),
    episodeNumber: integer("episode_number"),
    progressSeconds: integer("progress_seconds").notNull(),
    durationSeconds: integer("duration_seconds").notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("watch_progress_client_media_idx").on(
      table.clientId,
      table.mediaId
    ),
  ]
);

export const reviews = pgTable("reviews", {
  id: serial("id").primaryKey(),
  mediaId: integer("media_id")
    .notNull()
    .references(() => mediaItems.id, { onDelete: "cascade" }),
  authorName: text("author_name").notNull(),
  rating: integer("rating").notNull(),
  comment: text("comment").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type MediaItem = typeof mediaItems.$inferSelect;
export type NewMediaItem = typeof mediaItems.$inferInsert;
export type Episode = typeof episodes.$inferSelect;
export type NewEpisode = typeof episodes.$inferInsert;
export type Favorite = typeof favorites.$inferSelect;
export type WatchProgress = typeof watchProgress.$inferSelect;
export type Review = typeof reviews.$inferSelect;
