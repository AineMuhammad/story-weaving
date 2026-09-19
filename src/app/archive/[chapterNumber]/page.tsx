import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { getChapterByNumber } from "@/db/storyService";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ chapterNumber: string }>;
}

export default async function ChapterPage({ params }: Props) {
  const { chapterNumber } = await params;
  const num = Number(chapterNumber);
  if (!Number.isInteger(num)) notFound();

  const db = getDb();
  const chapter = await getChapterByNumber(db, num);
  if (!chapter) notFound();

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-10">
      <header className="text-center">
        <h1 className="font-typewriter text-3xl tracking-tight text-ink">Chapter {chapter.story.chapterNumber}</h1>
        <p className="mt-1 text-sm text-ink-faded">
          {chapter.sentences.length} sentences &middot; {chapter.story.isCurrent ? "in progress" : "complete"}
        </p>
      </header>

      <div className="rounded-sm border border-ink/10 bg-paper-dark/40 p-6 leading-relaxed">
        {chapter.sentences.length === 0 ? (
          <p className="text-ink-faded italic">This chapter is empty.</p>
        ) : (
          <p className="text-lg">
            {chapter.sentences.map((s) => (
              <span key={s.id}>
                {s.body} {s.authorName && <sup className="text-xs text-ink-faded">— {s.authorName}</sup>}{" "}
              </span>
            ))}
          </p>
        )}
      </div>

      <footer className="text-center text-xs text-ink-faded">
        <Link className="underline decoration-accent" href="/archive">
          Back to the archive
        </Link>
      </footer>
    </div>
  );
}
