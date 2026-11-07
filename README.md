# Story Weaving

A single ongoing story that grows one sentence at a time, contributed by
whoever's looking at the page. Live, public, and (within a chapter) forever —
once a chapter hits 150 sentences it's archived and a new one begins.

![Story Weaving screenshot](docs/screenshot.png)

## Stack

- **Next.js (App Router)** on Vercel — Fluid Compute, Node.js runtime (not Edge; see below)
- **Neon Postgres** via the Vercel Marketplace, accessed with **Drizzle ORM** over `pg` (`node-postgres`)
- **Server-Sent Events** for live updates — no WebSockets, no separate real-time service

## Repo structure

```
src/
  app/
    page.tsx                    # current chapter — server component, fetches initial state
    layout.tsx, globals.css     # typewriter font + paper texture theme
    archive/
      page.tsx                  # list of all chapters (read-only)
      [chapterNumber]/page.tsx  # a single archived chapter (read-only)
    api/
      story/route.ts            # GET current chapter + its sentences
      story/stream/route.ts     # GET, text/event-stream — live updates (polling-based, see below)
      sentences/route.ts        # POST a new sentence
      presence/route.ts         # POST "I'm typing" heartbeat, for the "someone is writing…" hint
  components/
    StoryView.tsx                # client component: form, SSE subscription, cooldown UI
    TypewriterSentence.tsx       # per-character reveal animation for newly-arrived sentences
  db/
    schema.ts                    # Drizzle schema: stories, sentences
    index.ts                     # lazy pg Pool + Drizzle client (safe for `next build`)
    storyService.ts              # all the logic that actually matters — see "Concurrency" below
    __tests__/                   # tests run against a real (disposable) Neon database
  lib/
    validation.ts                # length/punctuation/HTML/profanity/spam checks
    ipHash.ts                     # salted IP hashing — we never store raw IPs
    presence.ts                   # in-memory "who's typing" tracking
drizzle/                          # generated SQL migrations
drizzle.config.ts
```

## Data model

```
stories
  id              uuid, pk
  chapter_number  int
  created_at      timestamptz
  is_current      boolean        -- partial UNIQUE index: at most one row can be true
  sentence_count  int            -- authoritative counter; doubles as "next seq"

sentences
  id              uuid, pk
  story_id        uuid, fk -> stories.id
  seq             int            -- 1, 2, 3... within a story; UNIQUE (story_id, seq)
  body            varchar(280)
  author_name     varchar(40), nullable
  created_at      timestamptz
  ip_hash         text           -- salted hash, never the raw IP
```

Two indexes carry the actual guarantees, not application code:

- `stories_one_current_idx` — a **partial unique index** on `is_current WHERE is_current = true`.
  Postgres itself refuses a second "current" chapter to ever exist, even if the
  application had a bug that tried to create one.
- `sentences_story_seq_idx` — a **unique index** on `(story_id, seq)`. Even if the
  locking below were somehow bypassed, two sentences racing onto the same `seq`
  would fail at the database, not silently overwrite each other.

## Concurrency

This is the part worth being able to explain, so here's the full reasoning,
not just the code.

**The problem.** Two visitors submit a sentence for the same chapter within
milliseconds of each other. Both read "sentence_count = 41" before either
writes. Without coordination, both compute `seq = 42`, both insert, and you
either get a unique-constraint error (best case) or, with a less careful
schema, two sentences silently claiming the same position — lost ordering,
which is the one thing this app can't get wrong.

**The fix: a row lock, not a queue or a distributed lock.** `appendSentence`
in `src/db/storyService.ts` does this inside a single transaction:

```sql
BEGIN;
SELECT * FROM stories WHERE is_current = true FOR UPDATE;  -- (1)
-- ... check the 10s same-author cooldown against the actual last sentence ...
INSERT INTO sentences (story_id, seq, body, ...) VALUES (..., sentence_count + 1, ...);
UPDATE stories SET sentence_count = sentence_count + 1 [, is_current = false] WHERE id = ...;
[INSERT INTO stories (chapter_number + 1, is_current = true) ...]              -- (2)
COMMIT;
```

1. `SELECT ... FOR UPDATE` takes a row-level lock on the current story. Every
   concurrent submission to that chapter has to acquire this same lock, so
   Postgres itself serializes them — the second transaction simply blocks at
   this line until the first commits or rolls back. This is the entire
   mechanism. No application-level mutex, no Redis lock, no retry loop.
2. Because the lock is held for the whole transaction, the `seq` value
   (`sentence_count + 1`) is read and used atomically — nobody else can be
   looking at a stale `sentence_count` while this transaction is open. Chapter
   rollover (closing the current chapter at 150 sentences and opening the
   next one) happens inside the same transaction, before the lock is
   released, so no sentence can land in a chapter that's simultaneously being
   closed.

**Why this scales fine for this use case.** The lock is scoped to one row —
one chapter — not the whole table. It's held only for the few milliseconds of
one insert-and-bump, not across a network round trip to a user's browser. For
a feature that is *by design* a single serial stream (one sentence at a time,
in order), a brief queue-of-one at the database is the correct amount of
contention, not a bottleneck to engineer around.

**What's deliberately outside the lock:** input validation (length,
punctuation, spam) and the 60-second global per-IP rate limit both run
*before* the transaction starts, so a doomed-to-fail request (bad input, or
someone posting too fast) never holds the row lock at all. Only requests that
have already passed those cheap checks compete for the lock.

**Clock safety.** The rate limit and cooldown windows are compared using the
database's own `now()` in the SQL itself (`created_at > now() - interval
'...'`), not `Date.now()` on the app server compared against a timestamp
fetched over the network. That avoids any drift between the app server's
clock and the database's.

Tests in `src/db/__tests__/concurrency.test.ts` fire 2 and then 10 genuinely
simultaneous `appendSentence` calls (via `Promise.all`, against the real
database, not a mock) and assert every one succeeds with a distinct,
gap-free `seq` — i.e. the lock, not luck, produced the ordering.

## Live updates

The spec calls for "SSE, simpler than WebSockets on Vercel's serverless
model." `/api/story/stream` is implemented as **server-side polling wrapped
in an SSE response**, not Postgres `LISTEN`/`NOTIFY`:

- `LISTEN`/`NOTIFY` needs a dedicated, long-lived, session-level (unpooled)
  connection per connected client. That doesn't scale against Neon's pooled
  connection budget if more than a handful of people have the page open at
  once.
- Polling a small, indexed query (`sentences WHERE story_id = ? AND seq >
  ?`) every 1.5 seconds is trivially connection-pool-friendly, and — unlike
  an in-memory pub/sub — stays correct no matter how many separate serverless
  instances happen to be running, since every instance is reading the same
  source of truth.

Each SSE connection closes itself before Vercel's function duration limit
would cut it off mid-write, so clients get a clean `EventSource` reconnect
instead of a hard failure.

## Rate limiting & anti-hijack cooldown

Two independent checks in `appendSentence`, both enforced server-side (never
trust the client-side cooldown countdown — it's a UX hint, not security):

- **60s global limit per IP**: at most one sentence from a given `ip_hash`,
  regardless of chapter. Checked with a plain indexed read before the
  transaction even opens.
- **10s same-author cooldown**: you specifically can't post twice in a row
  as the *last two sentences of the current chapter*, even if the global
  limit were shorter or absent. This is checked inside the transaction,
  against the actual current last sentence (not a value read before the
  lock was acquired), which is what actually prevents one visitor from
  grabbing two consecutive turns during a race.

In production the 60s window always dominates the 10s one, so the cooldown
mostly matters as defense-in-depth and as the mechanism that's independently
testable (`src/db/__tests__/rateLimit.test.ts` disables each check via env
vars to exercise the other in isolation).

## Content validation (`src/lib/validation.ts`)

Max 280 characters, must end in `.`, `!`, `?`, or a closing quote/ellipsis,
HTML tags stripped, a small blocklist for profanity, and pattern-based spam
rejection (links, emails, repeated characters). This is intentionally simple
— it's a content filter, not a moderation platform. Swap it for a real
moderation API before this goes anywhere near strangers on the open internet.

## Running locally

```bash
npm install
npm run dev
```

Environment variables (`DATABASE_URL`, etc.) come from the Neon integration
provisioned through the Vercel Marketplace — see `.env.local`, populated by
`vercel env pull`.

## Database migrations

Schema lives in `src/db/schema.ts`; migrations are generated, not hand-written:

```bash
npm run db:generate   # writes a new SQL file into drizzle/
npm run db:push       # applies the current schema directly (dev convenience)
```

## Tests

```bash
npm test
```

Tests run against the **real** Neon database from `DATABASE_URL` — this is
deliberate. The whole point of the concurrency tests is to prove genuine
row-locking behavior under real concurrent connections, which a mock or an
in-memory Postgres substitute can't demonstrate honestly. `resetTables()` in
`src/db/__tests__/testDb.ts` truncates `stories`/`sentences` before every
test, so **never point this at a database holding real story data** — use a
dev/throwaway database (a Neon branch is a good fit if you want isolation
without a second project).

Covers:

- **Concurrency** (`concurrency.test.ts`) — 2 and 10 simultaneous submissions,
  asserting gap-free, non-duplicated `seq` ordering.
- **Chapter rollover** (`rollover.test.ts`) — closes at exactly the configured
  length (not one early or late), opens a fresh chapter at `seq = 1`, and
  never leaves two chapters marked current even under a rollover-triggering
  race.
- **Rate limiting & cooldown** (`rateLimit.test.ts`) — the 60s per-IP limit
  and the 10s same-chapter-author cooldown, each verified independently by
  disabling the other via env var overrides (`CHAPTER_LENGTH`,
  `RATE_LIMIT_WINDOW_MS`, `SAME_AUTHOR_COOLDOWN_MS` — see
  `src/db/__tests__/helpers.ts`), so tests run in seconds instead of sleeping
  through the real 60-second window.

## Known limitations

- The "someone is writing…" presence indicator (`src/lib/presence.ts`) is an
  in-memory map, scoped to a single Fluid Compute instance. It's a
  best-effort nice-to-have, not something anything else depends on — under
  real traffic spread across instances it will sometimes miss a concurrent
  typer. Correctness-critical state (rate limits, cooldowns, ordering) all
  lives in Postgres, never in memory.
- The profanity/spam filter is a short static list and a few regexes — good
  enough to stop the obvious cases, not a moderation system.

## Deployment

Deployed on Vercel with the Neon Postgres integration connected through the
Vercel Marketplace (`vercel integration add neon`), which provisions the
database and injects `DATABASE_URL` and friends automatically — no manual
connection-string wrangling.

## License

Commercial license — see [LICENSE.md](LICENSE.md). Not for redistribution or resale as source code.
