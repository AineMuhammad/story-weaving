import Link from "next/link";
import { getDb } from "@/db";
import { listChapters } from "@/db/storyService";

export const dynamic = "force-dynamic";

export default async function ArchivePage() {
  const db = getDb();
  const chapters = await listChapters(db);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-10">
      <header className="text-center">
        <h1 className="font-typewriter text-3xl tracking-tight text-ink">Archive</h1>
        <p className="mt-1 text-sm text-ink-faded">Every chapter this story has ever had.</p>
      </header>

      <ul className="flex flex-col gap-2">
        {chapters.map((c) => (
          <li key={c.id}>
            <Link
              href={c.isCurrent ? "/" : `/archive/${c.chapterNumber}`}
              className="flex items-center justify-between rounded-sm border border-ink/10 bg-paper-dark/40 px-4 py-3 transition hover:border-accent"
            >
              <span>
                Chapter {c.chapterNumber}
                {c.isCurrent && <span className="ml-2 text-xs text-accent">— in progress</span>}
              </span>
              <span className="text-sm text-ink-faded">{c.sentenceCount} sentences</span>
            </Link>
          </li>
        ))}
      </ul>

      <footer className="text-center text-xs text-ink-faded">
        <Link className="underline decoration-accent" href="/">
          Back to the current chapter
        </Link>
      </footer>
    </div>
  );
}
