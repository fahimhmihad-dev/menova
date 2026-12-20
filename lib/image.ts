/** Client-side image optimisation for every future upload.
 *  Any image the admin picks (PNG/JPG/etc.) is resized to a max dimension
 *  and converted to WebP in the browser BEFORE upload, so the site only
 *  ever stores/serves fast web-format images. */

export interface OptimizedImage {
  file: File; // WebP file ready to upload
  previewUrl: string; // object URL for instant preview (revoke when done)
  width: number;
  height: number;
  originalBytes: number;
  optimizedBytes: number;
}

export interface OptimizeOptions {
  maxDimension?: number; // longest side, default 1600
  quality?: number; // WebP quality 0–1, default 0.82
}

export async function optimizeImageToWebP(
  input: File,
  { maxDimension = 1600, quality = 0.82 }: OptimizeOptions = {}
): Promise<OptimizedImage> {
  if (!input.type.startsWith("image/")) throw new Error("Please choose an image file.");
  const bitmap = await createImageBitmap(input).catch(() => null);
  const img = bitmap ?? (await loadViaImgElement(input));
  const srcW = "width" in img ? img.width : 0;
  const srcH = "height" in img ? img.height : 0;
  const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not supported in this browser.");
  ctx.drawImage(img as CanvasImageSource, 0, 0, width, height);
  if (bitmap) bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
  if (!blob) throw new Error("WebP conversion failed in this browser.");
  const name = input.name.replace(/\.[^.]+$/, "") + ".webp";
  const file = new File([blob], name, { type: "image/webp" });
  return {
    file,
    previewUrl: URL.createObjectURL(file),
    width,
    height,
    originalBytes: input.size,
    optimizedBytes: file.size,
  };
}

function loadViaImgElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Could not read that image.")); };
    img.src = url;
  });
}

/** Optimize then upload to /api/upload (admin only). Returns the public URL. */
export async function uploadImage(input: File, options?: OptimizeOptions): Promise<{ url: string; optimized: OptimizedImage }> {
  const optimized = await optimizeImageToWebP(input, options);
  const form = new FormData();
  form.append("file", optimized.file);
  const res = await fetch("/api/upload", { method: "POST", body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Upload failed.");
  return { url: data.url as string, optimized };
}
