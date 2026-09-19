import { NextRequest, NextResponse } from "next/server";
import { hashIp, getClientIp } from "@/lib/ipHash";
import { markTyping, isAnyoneElseTyping } from "@/lib/presence";

export async function POST(req: NextRequest) {
  const ipHash = hashIp(getClientIp(req.headers));
  markTyping(ipHash);
  return NextResponse.json({ othersTyping: isAnyoneElseTyping(ipHash) });
}
