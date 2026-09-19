import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { testDb, closeTestDb, resetTables } from "./testDb";
import { stories } from "../schema";
import { loadStoryService } from "./helpers";

beforeEach(async () => {
  await resetTables();
});

afterAll(async () => {
  await closeTestDb();
});

describe("chapter rollover", () => {
  it("closes the chapter at the configured length and opens a fresh one", async () => {
    const CHAPTER_LENGTH = 5;
    const { appendSentence } = await loadStoryService({ chapterLength: CHAPTER_LENGTH, rateLimitMs: 0, cooldownMs: 0 });

    let lastResult;
    for (let i = 0; i < CHAPTER_LENGTH; i++) {
      lastResult = await appendSentence(testDb, {
        rawBody: `Sentence ${i + 1}.`,
        rawAuthorName: null,
        ipHash: `ip-${i}`,
      });
      expect(lastResult.ok).toBe(true);
    }

    expect(lastResult!.ok && lastResult!.chapterCompleted).toBe(1);

    const allStories = await testDb.select().from(stories);
    expect(allStories).toHaveLength(2);

    const closed = allStories.find((s) => s.chapterNumber === 1)!;
    expect(closed.isCurrent).toBe(false);
    expect(closed.sentenceCount).toBe(CHAPTER_LENGTH);

    const open = allStories.find((s) => s.chapterNumber === 2)!;
    expect(open.isCurrent).toBe(true);
    expect(open.sentenceCount).toBe(0);

    const next = await appendSentence(testDb, {
      rawBody: "A brand new beginning.",
      rawAuthorName: null,
      ipHash: "ip-next",
    });
    expect(next.ok).toBe(true);
    if (next.ok) {
      expect(next.sentence.seq).toBe(1);
      expect(next.sentence.storyId).toBe(open.id);
      expect(next.chapterCompleted).toBeNull();
    }
  });

  it("does not roll over one sentence early", async () => {
    const CHAPTER_LENGTH = 3;
    const { appendSentence } = await loadStoryService({ chapterLength: CHAPTER_LENGTH, rateLimitMs: 0, cooldownMs: 0 });

    for (let i = 0; i < CHAPTER_LENGTH - 1; i++) {
      const result = await appendSentence(testDb, {
        rawBody: `Sentence ${i + 1}.`,
        rawAuthorName: null,
        ipHash: `ip-${i}`,
      });
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.chapterCompleted).toBeNull();
    }

    const allStories = await testDb.select().from(stories);
    expect(allStories).toHaveLength(1);
    expect(allStories[0].isCurrent).toBe(true);
    expect(allStories[0].sentenceCount).toBe(CHAPTER_LENGTH - 1);
  });

  it("never lets two stories be current at once, even under concurrent rollover-triggering writes", async () => {
    const CHAPTER_LENGTH = 4;
    const { appendSentence } = await loadStoryService({ chapterLength: CHAPTER_LENGTH, rateLimitMs: 0, cooldownMs: 0 });

    // Prime the chapter to one sentence away from rollover, then fire the
    // last few submissions concurrently — only one of them can be the
    // 4th (rollover-triggering) write, and the FOR UPDATE lock decides
    // which, serializing the rest behind it.
    for (let i = 0; i < CHAPTER_LENGTH - 2; i++) {
      await appendSentence(testDb, { rawBody: `Setup ${i + 1}.`, rawAuthorName: null, ipHash: `setup-${i}` });
    }

    const results = await Promise.all([
      appendSentence(testDb, { rawBody: "Racer one.", rawAuthorName: null, ipHash: "racer-1" }),
      appendSentence(testDb, { rawBody: "Racer two.", rawAuthorName: null, ipHash: "racer-2" }),
    ]);

    expect(results.every((r) => r.ok)).toBe(true);

    const currentStories = await testDb.select().from(stories).where(eq(stories.isCurrent, true));
    expect(currentStories).toHaveLength(1);
  });
});
