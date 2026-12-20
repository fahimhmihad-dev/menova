import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { getContent, resetContent, saveContent } from "@/lib/store";
import type { SiteContent } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const { content, source } = await getContent();
  return NextResponse.json({ content, source });
}

export async function PUT(req: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { content?: SiteContent; reset?: boolean } | null;
  try {
    const source = body?.reset ? await resetContent() : body?.content ? await saveContent(body.content) : null;
    if (!source) return NextResponse.json({ error: "Missing content" }, { status: 400 });
    const { content } = await getContent();
    return NextResponse.json({ ok: true, source, content });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Save failed" }, { status: 500 });
  }
}
