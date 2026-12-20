import type { SiteContent } from "./types";

/** Seeded defaults — used until Supabase is configured, and by Admin > Reset.
 *  Stats are placeholders; packages show no prices — price is quoted after contact, based on the client project: replace from the admin panel before launch. */
export const DEFAULT_CONTENT: SiteContent = {
  brand: { name: "Menova", accent: "#ea481d", trialDays: 30, announcement: "", logoUrl: "" },
  hero: {
    badge: "Watch how it works",
    titleLine1: "Create your store.",
    titleLine2: "Automate your",
    accentWord: "growth.",
    subtitle:
      "Menova is an all-in-one eCommerce platform to manage your store, products, orders, customers, analytics and landing pages — built for Bangladesh businesses.",
    cta: "Get a free quote",
  },
  stats: [
    { value: "250+", label: "Stores launched with Menova" },
    { value: "৳10L+", label: "Sales processed through our platform" },
    { value: "45%", label: "Less manual work with automation" },
  ],
  steps: [
    { title: "Contact us", text: "Tell us about your website project and the package you are interested in." },
    { title: "Discuss your project", text: "We review your requirements together and confirm a project-based price for your website." },
    { title: "Launch & start selling", text: "We build and set up your store, then you manage every order from one dashboard." },
  ],
  features: {
    leftTitle: "Store setup, done right",
    leftText: "Launch with products, local payments, courier delivery and your own branding — bKash and Pathao ready from day one.",
    rightTitle: "Connect your business tools",
    rightText: "Payments, couriers, marketing and analytics plug into Menova without extra code.",
    integrations: ["bKash", "Nagad", "Rocket", "Pathao", "Steadfast", "WhatsApp", "Visa", "Stripe", "Google Ads", "SEO"],
  },
  pricing: {
    heading: "Packages for every stage",
    sub: "No monthly subscription. Choose a package, contact us, and we will confirm the price based on your website project.",
    plans: [
      { id: "starter", name: "Starter", description: "For solo builders and early teams.", monthlyBdt: 0, usd: 0, popular: false,
        features: ["1 store", "100 orders", "1 user", "50 products", "Standard support", "Custom domain", "Theme variants", "Site builder"] },
      { id: "growth", name: "Growth", description: "For teams that need more control.", monthlyBdt: 0, usd: 0, popular: true,
        features: ["1 store", "500 orders", "3 users", "50 products", "Standard support", "Custom domain", "Theme variants", "Marketing pixels & GTM"] },
      { id: "commercial", name: "Commercial", description: "Balance between growth and enterprise.", monthlyBdt: 0, usd: 0, popular: false,
        features: ["1 store", "1,000 orders", "5 users", "1,000 products", "Priority support", "Custom domain", "Theme customization", "Marketing pixels & GTM", "Site builder"] },
      { id: "enterprise", name: "Enterprise", description: "For scaling teams and advanced needs.", monthlyBdt: 0, usd: 0, popular: false,
        features: ["5 stores", "2,000 orders", "10 users", "5,000 products", "Priority support", "Custom domain", "Theme customization", "Marketing pixels & GTM", "Site builder"] },
    ],
  },
  faqs: [
    { q: "How does pricing work?", a: "Menova has no monthly subscription. Choose a package and contact us — we discuss your website project first, then confirm the price based on your project requirements and inform you before any work begins." },
    { q: "Which payment methods can my store accept?", a: "Menova is built for Bangladesh: bKash, Nagad and Rocket for local payments, plus card payments. EPS Payment Gateway support is being added." },
    { q: "Can I use my own domain?", a: "Yes, custom domains can be included depending on your package and project. Connect your domain from store settings in a few clicks." },
    { q: "Which couriers are integrated?", a: "Pathao and Steadfast are integrated for delivery booking and tracking sync." },
    { q: "Do I need coding skills?", a: "No. Menova is designed so you can build, customize and grow your store without writing code." },
    { q: "How do I get support?", a: "Reach us from the contact button or WhatsApp — support level depends on your package." },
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
    greeting: "Assalamu alaikum! 👋 I'm Menova Support. Ask me about packages & price, free consultation, bKash/Nagad payment or delivery — English, Bangla or Banglish, jekono vabe.",
    fallback: "I couldn't find an exact answer for that. Our team can help — leave your name and phone number below and we'll contact you shortly. You can also ask me about packages & price, free consultation, bKash/Nagad payment or Pathao/Steadfast delivery.",
  },
};
