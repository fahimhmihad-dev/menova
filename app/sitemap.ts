import type { MetadataRoute } from "next";

const BASE = "https://menovabuilds.xyz";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${BASE}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${BASE}/ai`, changeFrequency: "weekly", priority: 0.9 },
    { url: `${BASE}/login`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${BASE}/signup`, changeFrequency: "monthly", priority: 0.5 },
  ];
}
