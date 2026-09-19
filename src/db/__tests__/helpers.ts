import { vi } from "vitest";

interface Overrides {
  chapterLength?: number;
  rateLimitMs?: number;
  cooldownMs?: number;
}

/**
 * storyService.ts reads its tunables from env vars at module-load time.
 * `vi.resetModules` + a fresh dynamic import lets each test install its own
 * env vars and get a storyService bound to them, without needing to sleep
 * through the real 60s/10s production windows.
 */
export async function loadStoryService(overrides: Overrides = {}) {
  process.env.CHAPTER_LENGTH = String(overrides.chapterLength ?? 150);
  process.env.RATE_LIMIT_WINDOW_MS = String(overrides.rateLimitMs ?? 60_000);
  process.env.SAME_AUTHOR_COOLDOWN_MS = String(overrides.cooldownMs ?? 10_000);
  vi.resetModules();
  return import("../storyService");
}

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
