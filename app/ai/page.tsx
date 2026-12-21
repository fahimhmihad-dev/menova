import type { Metadata } from "next";
import MenovaAI from "@/components/MenovaAI";
import "katex/dist/katex.min.css";

export const metadata: Metadata = {
  title: "Menova AI — Born To Build",
  description:
    "Menova AI: free AI chat for business ideas, Facebook captions, coding help and more — 500 free messages every day.",
  alternates: { canonical: "/ai" },
  manifest: "/ai-manifest.webmanifest",
  applicationName: "Menova AI",
  appleWebApp: { capable: true, title: "Menova AI", statusBarStyle: "default" },
};

export default function AiPage() {
  return <MenovaAI />;
}
