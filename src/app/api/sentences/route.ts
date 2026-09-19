import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import { appendSentence } from "@/db/storyService";
import { hashIp, getClientIp } from "@/lib/ipHash";

export async function POST(req: NextRequest) {
  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const { body, authorName } = (payload ?? {}) as { body?: unknown; authorName?: unknown };
  const ip = getClientIp(req.headers);
  const ipHash = hashIp(ip);

  const db = getDb();
  const result = await appendSentence(db, { rawBody: body, rawAuthorName: authorName, ipHash });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json(
    {
      sentence: {
        id: result.sentence.id,
        seq: result.sentence.seq,
        body: result.sentence.body,
        authorName: result.sentence.authorName,
        createdAt: result.sentence.createdAt,
      },
      chapterCompleted: result.chapterCompleted,
    },
    { status: 201 }
  );
}
