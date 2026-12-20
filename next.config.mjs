/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    // Serve modern web formats only — faster loading everywhere.
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      // Admin-uploaded images live in Supabase Storage (menova-images bucket).
      { protocol: "https", hostname: "*.supabase.co", pathname: "/storage/v1/object/public/**" },
    ],
  },
};
export default nextConfig;
