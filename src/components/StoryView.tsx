"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { TypewriterSentence } from "./TypewriterSentence";

interface SentenceDTO {
  id: string;
  seq: number;
  body: string;
  authorName: string | null;
  createdAt: string;
}

interface StoryDTO {
  storyId: string;
  chapterNumber: number;
  chapterLength: number;
  sentenceCount: number;
  sentences: SentenceDTO[];
}

interface Props {
  initialStory: StoryDTO;
  initialStoryId: string;
}

const COOLDOWN_MS = 10_000;

export function StoryView({ initialStory, initialStoryId }: Props) {
  const [storyId, setStoryId] = useState(initialStoryId);
  const [chapterNumber, setChapterNumber] = useState(initialStory.chapterNumber);
  const [chapterLength] = useState(initialStory.chapterLength);
  const [sentences, setSentences] = useState<SentenceDTO[]>(initialStory.sentences);
  const [newIds, setNewIds] = useState<Set<string>>(new Set());
  const [body, setBody] = useState("");
  const [authorName, setAuthorName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [completedChapter, setCompletedChapter] = useState<number | null>(null);
  const [othersTyping, setOthersTyping] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const lastSeqRef = useRef(sentences.at(-1)?.seq ?? 0);

  useEffect(() => {
    const es = new EventSource(`/api/story/stream?storyId=${storyId}&sinceSeq=${lastSeqRef.current}`);

    es.addEventListener("sentence", (e) => {
      const sentence = JSON.parse((e as MessageEvent).data) as SentenceDTO;
      lastSeqRef.current = sentence.seq;
      setSentences((prev) => (prev.some((s) => s.id === sentence.id) ? prev : [...prev, sentence]));
      setNewIds((prev) => new Set(prev).add(sentence.id));
    });

    es.addEventListener("chapter-complete", async (e) => {
      const { nextChapterNumber } = JSON.parse((e as MessageEvent).data) as { nextChapterNumber: number };
      setCompletedChapter(chapterNumber);
      es.close();
      const res = await fetch("/api/story");
      const fresh: StoryDTO = await res.json();
      setChapterNumber(nextChapterNumber);
      setSentences(fresh.sentences);
      lastSeqRef.current = fresh.sentences.at(-1)?.seq ?? 0;
      setStoryId(fresh.storyId);
    });

    return () => es.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storyId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [sentences.length]);

  useEffect(() => {
    if (body.trim().length === 0) return;
    const ping = () => {
      fetch("/api/presence", { method: "POST" })
        .then((r) => r.json())
        .then((data) => setOthersTyping(Boolean(data.othersTyping)))
        .catch(() => {});
    };
    ping();
    const id = setInterval(ping, 2000);
    return () => clearInterval(id);
  }, [body]);

  const charsLeft = 280 - body.length;
  const [clockTick, setClockTick] = useState(0);
  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    const id = setInterval(() => setClockTick(Date.now()), 250);
    return () => clearInterval(id);
  }, [cooldownUntil]);
  const cooldownRemaining = Math.max(0, Math.ceil((cooldownUntil - clockTick) / 1000));

  const canSubmit = useMemo(
    () => body.trim().length > 0 && charsLeft >= 0 && !submitting && cooldownRemaining === 0,
    [body, charsLeft, submitting, cooldownRemaining]
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/sentences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body, authorName: authorName || undefined }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Something went wrong.");
        if (res.status === 429) {
          const now = Date.now();
          setCooldownUntil(now + COOLDOWN_MS);
          setClockTick(now);
        }
        return;
      }
      setBody("");
      const now = Date.now();
      setCooldownUntil(now + COOLDOWN_MS);
      setClockTick(now);
      if (!sentences.some((s) => s.id === data.sentence.id)) {
        lastSeqRef.current = data.sentence.seq;
        setSentences((prev) => [...prev, data.sentence]);
        setNewIds((prev) => new Set(prev).add(data.sentence.id));
      }
    } catch {
      setError("Network error — please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-10">
      <header className="text-center">
        <h1 className="font-typewriter text-3xl tracking-tight text-ink">Story Weaving</h1>
        <p className="mt-1 text-sm text-ink-faded">
          Chapter {chapterNumber} &middot; {sentences.length}/{chapterLength} sentences
        </p>
      </header>

      {completedChapter !== null && (
        <div className="rounded border border-accent/40 bg-accent/10 px-4 py-3 text-center text-sm text-ink">
          Chapter {completedChapter} complete —{" "}
          <Link className="underline decoration-accent" href={`/archive/${completedChapter}`}>
            read it in the archive
          </Link>
          . A new chapter has begun below.
        </div>
      )}

      <div
        ref={scrollRef}
        className="max-h-[55vh] overflow-y-auto rounded-sm border border-ink/10 bg-paper-dark/40 p-6 leading-relaxed shadow-inner"
      >
        {sentences.length === 0 ? (
          <p className="text-ink-faded italic">No one has written the first sentence yet. Be the first.</p>
        ) : (
          <p className="text-lg">
            {sentences.map((s) => {
              const isNew = newIds.has(s.id);
              return (
                <span key={s.id} className={isNew ? "sentence-enter" : undefined}>
                  <TypewriterSentence text={s.body} animate={isNew} />{" "}
                  {s.authorName && <sup className="text-xs text-ink-faded">— {s.authorName}</sup>}{" "}
                </span>
              );
            })}
          </p>
        )}
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={280}
          rows={3}
          placeholder="Add the next sentence…"
          className="w-full resize-none rounded-sm border border-ink/20 bg-paper px-3 py-2 font-serif text-base outline-none focus:border-accent"
        />
        <div className="flex flex-wrap items-center gap-3">
          <input
            value={authorName}
            onChange={(e) => setAuthorName(e.target.value)}
            maxLength={40}
            placeholder="Your name (optional)"
            className="flex-1 rounded-sm border border-ink/20 bg-paper px-3 py-1.5 text-sm outline-none focus:border-accent"
          />
          <span className={`text-xs ${charsLeft < 0 ? "text-red-600" : "text-ink-faded"}`}>{charsLeft} left</span>
          <button
            type="submit"
            disabled={!canSubmit}
            className="rounded-sm bg-ink px-4 py-1.5 text-sm text-paper transition disabled:cursor-not-allowed disabled:opacity-40"
          >
            {cooldownRemaining > 0 ? `Wait ${cooldownRemaining}s` : submitting ? "Adding…" : "Add sentence"}
          </button>
        </div>
        <div className="flex min-h-[1.25rem] items-center justify-between text-xs">
          <span className="text-red-600">{error}</span>
          {othersTyping && <span className="italic text-ink-faded">someone else is writing…</span>}
        </div>
      </form>

      <footer className="text-center text-xs text-ink-faded">
        <Link className="underline decoration-accent" href="/archive">
          Read past chapters in the archive
        </Link>
      </footer>
    </div>
  );
}
