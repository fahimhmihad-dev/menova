import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase";

/** Admin-only image upload. The browser already resized + converted the
 *  image to WebP (lib/image.ts); here we validate and store it in the
 *  public Supabase Storage bucket "menova-images", returning its URL.
 *  Bucket setup SQL is in supabase/schema.sql. */
const BUCKET = "menova-images";
const MAX_BYTES = 5 * 1024 * 1024;

export async function POST(req: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json(
      { error: "Supabase storage is not configured yet — set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel, then create the menova-images bucket (see supabase/schema.sql)." },
      { status: 503 }
    );
  }
  const supabase = getSupabase();
  if (!supabase) return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "No image file received." }, { status: 400 });
  if (file.type !== "image/webp") {
    return NextResponse.json({ error: "Only WebP images are stored — upload through the admin panel so conversion happens automatically." }, { status: 415 });
  }
  if (file.size === 0 || file.size > MAX_BYTES) {
    return NextResponse.json({ error: "Image must be between 1 byte and 5MB after optimization." }, { status: 413 });
  }

  const safeName = file.name.toLowerCase().replace(/[^a-z0-9.-]+/g, "-").replace(/^-+/, "") || "image.webp";
  const path = `${new Date().toISOString().slice(0, 10)}/${Date.now()}-${safeName}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
    contentType: "image/webp",
    cacheControl: "31536000",
    upsert: false,
  });
  if (error) {
    return NextResponse.json(
      { error: `Storage upload failed: ${error.message}. If the bucket is missing, run the storage section of supabase/schema.sql.` },
      { status: 502 }
    );
  }
  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  return NextResponse.json({ url: data.publicUrl, path });
}
