import { getDb } from "@/db";
import { getCurrentStoryWithSentences, CHAPTER_LENGTH } from "@/db/storyService";
import { StoryView } from "@/components/StoryView";

export const dynamic = "force-dynamic";

export default async function Home() {
  const db = getDb();
  const { story, sentences } = await getCurrentStoryWithSentences(db);

  return (
    <StoryView
      initialStoryId={story.id}
      initialStory={{
        storyId: story.id,
        chapterNumber: story.chapterNumber,
        chapterLength: CHAPTER_LENGTH,
        sentenceCount: sentences.length,
        sentences: sentences.map((s) => ({
          id: s.id,
          seq: s.seq,
          body: s.body,
          authorName: s.authorName,
          createdAt: s.createdAt.toISOString(),
        })),
      }}
    />
  );
}
