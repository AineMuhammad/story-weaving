const MAX_LENGTH = 280;
const MAX_AUTHOR_LENGTH = 40;
const ENDING_PUNCTUATION = /[.!?…"'”’]$/;

// Small, explicit list — good enough to stop the obvious cases without
// pretending to be a real moderation system. Swap for a real provider
// (e.g. a moderation API) if this ever needs to hold up in production.
const BLOCKED_WORDS = [
  "fuck",
  "shit",
  "bitch",
  "cunt",
  "asshole",
  "nigger",
  "faggot",
];

const SPAM_PATTERNS = [
  /https?:\/\//i,
  /www\./i,
  /\b\S+@\S+\.\S+\b/, // email addresses
  /(.)\1{6,}/, // any character repeated 7+ times, e.g. "aaaaaaa"
];

export type ValidationResult =
  | { ok: true; body: string; authorName: string | null }
  | { ok: false; reason: string };

function stripHtml(input: string): string {
  return input.replace(/<[^>]*>/g, "");
}

export function validateSentence(rawBody: unknown, rawAuthorName: unknown): ValidationResult {
  if (typeof rawBody !== "string") {
    return { ok: false, reason: "Sentence is required." };
  }

  const body = stripHtml(rawBody).trim().replace(/\s+/g, " ");

  if (body.length === 0) {
    return { ok: false, reason: "Sentence cannot be empty." };
  }
  if (body.length > MAX_LENGTH) {
    return { ok: false, reason: `Sentence must be ${MAX_LENGTH} characters or fewer.` };
  }
  if (!ENDING_PUNCTUATION.test(body)) {
    return { ok: false, reason: "Sentence must end in punctuation (. ! or ?)." };
  }

  const lower = body.toLowerCase();
  if (BLOCKED_WORDS.some((word) => lower.includes(word))) {
    return { ok: false, reason: "Sentence contains language that isn't allowed here." };
  }
  if (SPAM_PATTERNS.some((pattern) => pattern.test(body))) {
    return { ok: false, reason: "Sentence looks like spam (links, emails, or repeated characters aren't allowed)." };
  }

  let authorName: string | null = null;
  if (typeof rawAuthorName === "string") {
    const trimmed = stripHtml(rawAuthorName).trim().replace(/\s+/g, " ");
    if (trimmed.length > 0) {
      if (trimmed.length > MAX_AUTHOR_LENGTH) {
        return { ok: false, reason: `Name must be ${MAX_AUTHOR_LENGTH} characters or fewer.` };
      }
      authorName = trimmed;
    }
  }

  return { ok: true, body, authorName };
}
