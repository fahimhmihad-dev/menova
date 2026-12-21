import type { Metadata } from "next";
import MenovaAI from "@/components/MenovaAI";

export const metadata: Metadata = {
  title: "Menova AI — Born To Build",
  description:
    "Menova AI: free AI chat for business ideas, Facebook captions, coding help and more — 500 free messages every day.",
  alternates: { canonical: "/ai" },
};

export default function AiPage() {
  return <MenovaAI />;
}
