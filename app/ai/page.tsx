import type { Metadata } from "next";
import MenovaAI from "@/components/MenovaAI";
import "katex/dist/katex.min.css";

export const metadata: Metadata = {
  title: "Menova AI — Born To Build",
  description:
    "Menova AI: free AI chat for business ideas, Facebook captions, coding help and more — 500 free messages every day.",
  alternates: { canonical: "/ai" },
  openGraph: {
    title: "Menova AI — Your AI partner for building your business",
    description:
      "Business ideas, Facebook captions, images, code and translation. Just ask — free to use.",
    url: "https://menovabuilds.vercel.app/ai",
    siteName: "Menova AI",
    type: "website",
    images: [
      {
        url: "https://menovabuilds.vercel.app/brand/ai-og.jpg",
        width: 1200,
        height: 630,
        alt: "Menova AI — Your AI partner for building your business. Free to use.",
        type: "image/jpeg",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Menova AI — Your AI partner for building your business",
    description:
      "Business ideas, Facebook captions, images, code and translation. Just ask — free to use.",
    images: ["https://menovabuilds.vercel.app/brand/ai-og.jpg"],
  },
  manifest: "/ai-manifest.webmanifest",
  applicationName: "Menova AI",
  appleWebApp: { capable: true, title: "Menova AI", statusBarStyle: "default" },
};

export default function AiPage() {
  return <MenovaAI />;
}
