import type { SiteContent } from "./types";

/** Seeded defaults — used until Supabase is configured, and by Admin > Reset.
 *  Stats/prices are placeholders: replace from the admin panel before launch. */
export const DEFAULT_CONTENT: SiteContent = {
  brand: { name: "Menova", accent: "#ea481d", trialDays: 30, announcement: "", logoUrl: "" },
  hero: {
    badge: "Watch how it works",
    titleLine1: "Create your store.",
    titleLine2: "Automate your",
    accentWord: "growth.",
    subtitle:
      "Menova is an all-in-one eCommerce platform to manage your store, products, orders, customers, analytics and landing pages — built for Bangladesh businesses.",
    cta: "Start for free",
  },
  stats: [
    { value: "250+", label: "Stores launched with Menova" },
    { value: "৳10L+", label: "Sales processed through our platform" },
    { value: "45%", label: "Less manual work with automation" },
  ],
  steps: [
    { title: "Create your account", text: "Sign up free in a minute — no card needed to start your trial." },
    { title: "Set up your store", text: "Pick a design, then add products, payment and delivery options." },
    { title: "Start selling online", text: "Share your store link and manage every order from one dashboard." },
  ],
  features: {
    leftTitle: "Store setup, done right",
    leftText: "Launch with products, local payments, courier delivery and your own branding — bKash and Pathao ready from day one.",
    rightTitle: "Connect your business tools",
    rightText: "Payments, couriers, marketing and analytics plug into Menova without extra code.",
    integrations: ["bKash", "Nagad", "Rocket", "Pathao", "Steadfast", "WhatsApp", "Visa", "Stripe", "Google Ads", "SEO"],
  },
  pricing: {
    heading: "Flexible plans for every stage",
    sub: "Start small, scale fast, and manage your online business with powerful tools built for modern eCommerce.",
    plans: [
      { id: "starter", name: "Starter", description: "For solo builders and early teams.", monthlyBdt: 0, usd: 0, popular: false,
        features: ["1 store", "100 orders/month", "1 user", "50 products", "Standard support", "Custom domain", "Theme variants", "Site builder"] },
      { id: "growth", name: "Growth", description: "For teams that need more control.", monthlyBdt: 599, usd: 5, popular: true,
        features: ["1 store", "500 orders/month", "3 users", "50 products", "Standard support", "Custom domain", "Theme variants", "Marketing pixels & GTM"] },
      { id: "commercial", name: "Commercial", description: "Balance between growth and enterprise.", monthlyBdt: 1199, usd: 10, popular: false,
        features: ["1 store", "1,000 orders/month", "5 users", "1,000 products", "Priority support", "Custom domain", "Theme customization", "Marketing pixels & GTM", "Site builder"] },
      { id: "enterprise", name: "Enterprise", description: "For scaling teams and advanced needs.", monthlyBdt: 2499, usd: 20, popular: false,
        features: ["5 stores", "2,000 orders/month", "10 users", "5,000 products", "Priority support", "Custom domain", "Theme customization", "Marketing pixels & GTM", "Site builder"] },
    ],
  },
  faqs: [
    { q: "Is there a free trial?", a: "Yes. Every new account starts with a free trial — no payment, no card and no hidden charges needed to start." },
    { q: "Which payment methods can my store accept?", a: "Menova is built for Bangladesh: bKash, Nagad and Rocket for local payments, plus card payments. EPS Payment Gateway support is being added." },
    { q: "Can I use my own domain?", a: "Yes, custom domains are supported on paid plans. Connect your domain from store settings in a few clicks." },
    { q: "Which couriers are integrated?", a: "Pathao and Steadfast are integrated for delivery booking and tracking sync." },
    { q: "Do I need coding skills?", a: "No. Menova is designed so you can build, customize and grow your store without writing code." },
    { q: "How do I get support?", a: "Reach us from the contact button or WhatsApp — standard support on Starter/Growth, priority support on Commercial/Enterprise." },
  ],
  footer: {
    address: "Dhaka, Bangladesh",
    phone: "+8801XXXXXXXXX",
    email: "hello@menova.example",
    whatsapp: "",
    facebook: "",
    youtube: "",
    linkedin: "",
  },
  support: {
    greeting: "Assalamu alaikum! 👋 I'm Menova Support. Ask me about pricing, the free trial, bKash/Nagad payment or delivery — English, Bangla or Banglish, jekono vabe.",
    fallback: "I couldn't find an exact answer for that. Our team can help — leave your name and phone number below and we'll contact you shortly. You can also ask me about pricing, free trial, bKash/Nagad payment or Pathao/Steadfast delivery.",
  },
};
