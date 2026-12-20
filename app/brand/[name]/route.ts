import { BRAND_ASSETS } from "@/lib/brand-assets";

/** Serves the embedded Menova logo files at /brand/logo.webp etc.
 *  (Binary assets are embedded in lib/brand-assets.ts because the repo
 *  is pushed as UTF-8 text; URLs and caching behave like static files.) */
export function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  return params.then(({ name }) => {
    const asset = BRAND_ASSETS[name];
    if (!asset) return new Response("Not found", { status: 404 });
    return new Response(Buffer.from(asset.base64, "base64"), {
      headers: {
        "Content-Type": asset.type,
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  });
}
