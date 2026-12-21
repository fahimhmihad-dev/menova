export interface Plan {
  id: string;
  name: string;
  description: string;
  monthlyBdt: number; // legacy field from old subscription model — ignored, never rendered
  usd: number; // legacy field — ignored, never rendered
  popular: boolean;
  features: string[];
}

export interface Faq {
  q: string;
  a: string;
}

export interface SiteContent {
  /** trialDays: legacy field — ignored (no trial/subscription model). */
  brand: { name: string; accent: string; trialDays: number; announcement: string; logoUrl?: string };
  hero: { badge: string; titleLine1: string; titleLine2: string; accentWord: string; subtitle: string; cta: string };
  stats: { value: string; label: string }[];
  steps: { title: string; text: string }[];
  features: { leftTitle: string; leftText: string; rightTitle: string; rightText: string; integrations: string[] };
  pricing: { heading: string; sub: string; plans: Plan[] }; // "pricing" key kept for stored-content compatibility; UI calls these Packages
  faqs: Faq[];
  footer: { address: string; phone: string; email: string; whatsapp: string; facebook: string; youtube: string; linkedin: string };
  /** About Us (optional for backward compatibility with saved content). */
  about?: {
    heading: string; headingBn: string; body: string; bodyBn: string;
    services: string[]; servicesBn: string[];
    values: { title: string; text: string; titleBn: string; textBn: string }[];
  };
  /** Support chatbot (optional for backward compatibility with saved content). */
  support?: { greeting: string; fallback: string };
}

export interface Lead {
  id: string;
  kind: "newsletter" | "signup" | "contact" | "chatbot";
  name?: string;
  email?: string;
  phone?: string;
  message?: string;
  plan?: string;
  created_at: string;
}
