import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getCurrentStoryWithSentences, CHAPTER_LENGTH } from "@/db/storyService";

export async function GET() {
  const db = getDb();
  const { story, sentences } = await getCurrentStoryWithSentences(db);

  return NextResponse.json({
    storyId: story.id,
    chapterNumber: story.chapterNumber,
    chapterLength: CHAPTER_LENGTH,
    sentenceCount: sentences.length,
    sentences: sentences.map((s) => ({
      id: s.id,
      seq: s.seq,
      body: s.body,
      authorName: s.authorName,
      createdAt: s.createdAt,
    })),
  });
}
