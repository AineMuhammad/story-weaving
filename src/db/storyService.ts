import { eq, asc, desc, and, gt, sql } from "drizzle-orm";
import type { Db } from "./index";
import { stories, sentences } from "./schema";
import { validateSentence } from "@/lib/validation";

export const CHAPTER_LENGTH = Number(process.env.CHAPTER_LENGTH ?? 150);
// Configurable so tests can shrink these windows instead of sleeping for
// real minutes; production relies entirely on the defaults.
const GLOBAL_RATE_LIMIT_MS = Number(process.env.RATE_LIMIT_WINDOW_MS ?? 60_000);
const SAME_AUTHOR_COOLDOWN_MS = Number(process.env.SAME_AUTHOR_COOLDOWN_MS ?? 10_000);

export type Sentence = typeof sentences.$inferSelect;
export type Story = typeof stories.$inferSelect;

export type AppendResult =
  | { ok: true; sentence: Sentence; chapterCompleted: number | null }
  | { ok: false; status: 400 | 429; error: string };

/**
 * Ensures a "current" chapter exists, creating chapter 1 if this is the
 * very first run. Idempotent under concurrent callers: the partial unique
 * index on stories.is_current means at most one insert can win a race here,
 * and the loser simply re-reads the row the winner created.
 */
export async function ensureCurrentStory(db: Db): Promise<Story> {
  const [current] = await db.select().from(stories).where(eq(stories.isCurrent, true)).limit(1);
  if (current) return current;

  try {
    const [created] = await db
      .insert(stories)
      .values({ chapterNumber: 1, isCurrent: true, sentenceCount: 0 })
      .returning();
    return created;
  } catch {
    const [current] = await db.select().from(stories).where(eq(stories.isCurrent, true)).limit(1);
    if (!current) throw new Error("Failed to establish a current story");
    return current;
  }
}

export async function getCurrentStoryWithSentences(db: Db) {
  const story = await ensureCurrentStory(db);
  const storySentences = await db
    .select()
    .from(sentences)
    .where(eq(sentences.storyId, story.id))
    .orderBy(asc(sentences.seq));

  return { story, sentences: storySentences };
}

export async function getSentencesSince(db: Db, storyId: string, sinceSeq: number) {
  return db
    .select()
    .from(sentences)
    .where(and(eq(sentences.storyId, storyId), gt(sentences.seq, sinceSeq)))
    .orderBy(asc(sentences.seq));
}

export async function listChapters(db: Db) {
  return db
    .select({
      id: stories.id,
      chapterNumber: stories.chapterNumber,
      createdAt: stories.createdAt,
      isCurrent: stories.isCurrent,
      sentenceCount: stories.sentenceCount,
    })
    .from(stories)
    .orderBy(desc(stories.chapterNumber));
}

export async function getChapterByNumber(db: Db, chapterNumber: number) {
  const [story] = await db.select().from(stories).where(eq(stories.chapterNumber, chapterNumber)).limit(1);
  if (!story) return null;
  const storySentences = await db
    .select()
    .from(sentences)
    .where(eq(sentences.storyId, story.id))
    .orderBy(asc(sentences.seq));
  return { story, sentences: storySentences };
}

interface AppendSentenceInput {
  rawBody: unknown;
  rawAuthorName: unknown;
  ipHash: string;
}

/**
 * The one function in this codebase where correctness actually depends on
 * transaction semantics. See README.md#concurrency for the full write-up;
 * summary:
 *
 *   1. Validate input outside the transaction (cheap, no lock held).
 *   2. Check the global per-IP rate limit (60s) — a plain read, no lock.
 *   3. `SELECT ... FOR UPDATE` the current story row. This is the mutex:
 *      every concurrent submission to the same chapter serializes here.
 *   4. While holding that lock, check the 10s same-author cooldown against
 *      the *actual* last sentence in this chapter (not a value read before
 *      the lock, which could be stale).
 *   5. Compute the new `seq` from the locked row's `sentence_count`, insert,
 *      bump the counter, and roll over to a new chapter if this was the
 *      150th sentence — all before releasing the lock.
 */
export async function appendSentence(db: Db, input: AppendSentenceInput): Promise<AppendResult> {
  const validation = validateSentence(input.rawBody, input.rawAuthorName);
  if (!validation.ok) {
    return { ok: false, status: 400, error: validation.reason };
  }

  // Compared using the database's own clock (`now()`), not the app server's
  // `Date.now()` — this is a network call away from the DB, so comparing a
  // fetched timestamp against a locally-computed "now" is vulnerable to
  // clock skew between the two machines. Letting Postgres do both sides of
  // the comparison in one query sidesteps that entirely.
  const [recentByIp] = await db
    .select({
      withinWindow: sql<boolean>`${sentences.createdAt} > now() - (${GLOBAL_RATE_LIMIT_MS} * interval '1 millisecond')`,
    })
    .from(sentences)
    .where(eq(sentences.ipHash, input.ipHash))
    .orderBy(desc(sentences.createdAt))
    .limit(1);

  if (recentByIp?.withinWindow) {
    return { ok: false, status: 429, error: "You're posting too fast — wait a bit before adding another sentence." };
  }

  // Bootstraps chapter 1 if this is the very first sentence ever submitted.
  // Safe to run outside the transaction below: it has its own race handling
  // (insert-then-catch-unique-violation), and the `FOR UPDATE` select inside
  // the transaction re-reads whichever row ends up current regardless.
  await ensureCurrentStory(db);

  return db.transaction(async (tx) => {
    const [story] = await tx
      .select()
      .from(stories)
      .where(eq(stories.isCurrent, true))
      .for("update")
      .limit(1);

    if (!story) {
      throw new Error("No current story found inside transaction");
    }

    const [lastInStory] = await tx
      .select({
        ipHash: sentences.ipHash,
        withinCooldown: sql<boolean>`${sentences.createdAt} > now() - (${SAME_AUTHOR_COOLDOWN_MS} * interval '1 millisecond')`,
      })
      .from(sentences)
      .where(eq(sentences.storyId, story.id))
      .orderBy(desc(sentences.seq))
      .limit(1);

    if (lastInStory && lastInStory.ipHash === input.ipHash && lastInStory.withinCooldown) {
      return {
        ok: false,
        status: 429,
        error: "Let someone else add the next sentence — wait a few seconds before posting again.",
      };
    }

    const newSeq = story.sentenceCount + 1;

    const [inserted] = await tx
      .insert(sentences)
      .values({
        storyId: story.id,
        seq: newSeq,
        body: validation.body,
        authorName: validation.authorName,
        ipHash: input.ipHash,
      })
      .returning();

    let chapterCompleted: number | null = null;

    if (newSeq >= CHAPTER_LENGTH) {
      await tx
        .update(stories)
        .set({ sentenceCount: newSeq, isCurrent: false })
        .where(eq(stories.id, story.id));

      await tx.insert(stories).values({
        chapterNumber: story.chapterNumber + 1,
        isCurrent: true,
        sentenceCount: 0,
      });

      chapterCompleted = story.chapterNumber;
    } else {
      await tx.update(stories).set({ sentenceCount: newSeq }).where(eq(stories.id, story.id));
    }

    return { ok: true, sentence: inserted, chapterCompleted };
  });
}
