import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { asc, eq } from "drizzle-orm";
import { testDb, closeTestDb, resetTables } from "./testDb";
import { sentences, stories } from "../schema";
import { loadStoryService } from "./helpers";

beforeEach(async () => {
  await resetTables();
});

afterAll(async () => {
  await closeTestDb();
});

describe("appendSentence concurrency", () => {
  it("serializes two simultaneous submissions from different visitors without gaps or duplicate ordering", async () => {
    const { appendSentence } = await loadStoryService();

    const [resultA, resultB] = await Promise.all([
      appendSentence(testDb, { rawBody: "The door creaked open.", rawAuthorName: "Alice", ipHash: "ip-a" }),
      appendSentence(testDb, { rawBody: "Nobody was inside.", rawAuthorName: "Bob", ipHash: "ip-b" }),
    ]);

    expect(resultA.ok).toBe(true);
    expect(resultB.ok).toBe(true);
    if (!resultA.ok || !resultB.ok) return;

    expect(resultA.sentence.seq).not.toBe(resultB.sentence.seq);
    expect([resultA.sentence.seq, resultB.sentence.seq].sort()).toEqual([1, 2]);

    const rows = await testDb.select().from(sentences).orderBy(asc(sentences.seq));
    expect(rows.map((r) => r.seq)).toEqual([1, 2]);
    expect(new Set(rows.map((r) => r.body))).toEqual(new Set(["The door creaked open.", "Nobody was inside."]));

    const [story] = await testDb.select().from(stories).where(eq(stories.isCurrent, true));
    expect(story.sentenceCount).toBe(2);
  });

  it("holds strict, gap-free ordering under higher concurrency (10 simultaneous visitors)", async () => {
    const { appendSentence } = await loadStoryService();

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        appendSentence(testDb, { rawBody: `Sentence number ${i + 1}.`, rawAuthorName: null, ipHash: `ip-${i}` })
      )
    );

    expect(results.every((r) => r.ok)).toBe(true);

    const seqs = results.map((r) => (r.ok ? r.sentence.seq : -1)).sort((a, b) => a - b);
    expect(seqs).toEqual(Array.from({ length: 10 }, (_, i) => i + 1));

    const rows = await testDb.select().from(sentences).orderBy(asc(sentences.seq));
    expect(rows).toHaveLength(10);
    expect(rows.map((r) => r.seq)).toEqual(Array.from({ length: 10 }, (_, i) => i + 1));
    // No two rows can have raced onto the same seq — enforced by both the
    // FOR UPDATE lock and, as a last line of defense, the DB-level unique
    // index on (story_id, seq).
    expect(new Set(rows.map((r) => r.seq)).size).toBe(10);

    const [story] = await testDb.select().from(stories).where(eq(stories.isCurrent, true));
    expect(story.sentenceCount).toBe(10);
  });
});
