import { sql } from "drizzle-orm";
import {
  pgTable,
  uuid,
  integer,
  boolean,
  timestamp,
  varchar,
  text,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const stories = pgTable("stories", {
  id: uuid("id").defaultRandom().primaryKey(),
  chapterNumber: integer("chapter_number").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  isCurrent: boolean("is_current").notNull().default(true),
  // Denormalized counter, updated atomically under a row lock. Doubles as the
  // next sentence's `seq` value — see README's "Concurrency" section.
  sentenceCount: integer("sentence_count").notNull().default(0),
}, (table) => [
  // Only one chapter may be "current" at a time; enforced by a partial
  // unique index rather than application logic.
  uniqueIndex("stories_one_current_idx").on(table.isCurrent).where(sql`is_current = true`),
]);

export const sentences = pgTable("sentences", {
  id: uuid("id").defaultRandom().primaryKey(),
  storyId: uuid("story_id").notNull().references(() => stories.id),
  seq: integer("seq").notNull(),
  body: varchar("body", { length: 280 }).notNull(),
  authorName: varchar("author_name", { length: 40 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  ipHash: text("ip_hash").notNull(),
}, (table) => [
  uniqueIndex("sentences_story_seq_idx").on(table.storyId, table.seq),
  index("sentences_ip_created_idx").on(table.ipHash, table.createdAt),
]);
