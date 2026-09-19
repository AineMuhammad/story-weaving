import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { testDb, closeTestDb, resetTables } from "./testDb";
import { loadStoryService, sleep } from "./helpers";

beforeEach(async () => {
  await resetTables();
});

afterAll(async () => {
  await closeTestDb();
});

describe("per-IP rate limit (1 sentence per window, overall)", () => {
  it("rejects a second sentence from the same IP inside the window, allows it once the window passes", async () => {
    // Window is well above real round-trip latency to the DB so the test
    // isn't racing the network — see the cooldown test below for what
    // happens when a window is too tight for that latency.
    const { appendSentence } = await loadStoryService({ rateLimitMs: 1000, cooldownMs: 0 });

    const first = await appendSentence(testDb, { rawBody: "First one.", rawAuthorName: null, ipHash: "ip-x" });
    expect(first.ok).toBe(true);

    const second = await appendSentence(testDb, { rawBody: "Too soon.", rawAuthorName: null, ipHash: "ip-x" });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.status).toBe(429);

    await sleep(1200);

    const third = await appendSentence(testDb, { rawBody: "Now it works.", rawAuthorName: null, ipHash: "ip-x" });
    expect(third.ok).toBe(true);
  });

  it("does not rate-limit a different IP", async () => {
    const { appendSentence } = await loadStoryService({ rateLimitMs: 60_000, cooldownMs: 0 });

    const first = await appendSentence(testDb, { rawBody: "From visitor one.", rawAuthorName: null, ipHash: "ip-1" });
    const second = await appendSentence(testDb, { rawBody: "From visitor two.", rawAuthorName: null, ipHash: "ip-2" });

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
  });
});

describe("same-author cooldown (anti-hijack, scoped to the current chapter's last sentence)", () => {
  it("rejects a same-IP sentence immediately following its own previous one, allows it after the cooldown", async () => {
    const { appendSentence } = await loadStoryService({ rateLimitMs: 0, cooldownMs: 1500 });

    const first = await appendSentence(testDb, { rawBody: "I claim this story.", rawAuthorName: null, ipHash: "ip-hijack" });
    expect(first.ok).toBe(true);

    const second = await appendSentence(testDb, { rawBody: "And another one.", rawAuthorName: null, ipHash: "ip-hijack" });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.status).toBe(429);

    await sleep(1700);

    const third = await appendSentence(testDb, {
      rawBody: "Enough time passed, so this is allowed.",
      rawAuthorName: null,
      ipHash: "ip-hijack",
    });
    expect(third.ok).toBe(true);
  });

  it("does not block a different visitor from posting immediately after", async () => {
    const { appendSentence } = await loadStoryService({ rateLimitMs: 0, cooldownMs: 10_000 });

    const first = await appendSentence(testDb, { rawBody: "Visitor one writes this.", rawAuthorName: null, ipHash: "ip-1" });
    expect(first.ok).toBe(true);

    const second = await appendSentence(testDb, {
      rawBody: "Visitor two continues immediately.",
      rawAuthorName: null,
      ipHash: "ip-2",
    });
    expect(second.ok).toBe(true);
  });
});
