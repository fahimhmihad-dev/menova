import type { SiteContent } from "./types";

/** Seeded defaults — used until Supabase is configured, and by Admin > Reset.
 *  Stats are placeholders; packages show no prices — price is quoted after contact, based on the client project: replace from the admin panel before launch. */
export const DEFAULT_CONTENT: SiteContent = {
  brand: { name: "Menova", accent: "#ea481d", trialDays: 30, announcement: "", logoUrl: "" },
  hero: {
    badge: "Watch how it works",
    titleLine1: "We build your store.",
    titleLine2: "You grow your",
    accentWord: "business.",
    subtitle:
      "Menova builds eCommerce websites for Bangladesh businesses — online store, landing page or custom site, with bKash/Nagad payment and Pathao/Steadfast delivery set up for you. No monthly subscription: price is confirmed after discussing your project.",
    cta: "Get a free quote",
  },
  stats: [
    { value: "Project-based", label: "No monthly subscription" },
    { value: "Bangla + English", label: "Support in your language" },
    { value: "Client portal", label: "Track every step" },
  ],
  steps: [
    { title: "Contact us", text: "Tell us about your website project and the package you are interested in." },
    { title: "Discuss your project", text: "We review your requirements together and confirm a project-based price for your website." },
    { title: "Launch & start selling", text: "We build and set up your store; you manage orders from your store's own admin, and follow the project from your Menova client portal." },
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
        features: ["Online store website", "Product & category setup", "bKash/Nagad payment setup", "Pathao/Steadfast delivery setup", "Bangla + English", "Client portal", "Standard support"] },
      { id: "growth", name: "Growth", description: "For teams that need more control.", monthlyBdt: 0, usd: 0, popular: true,
        features: ["Everything in Starter", "Landing page included", "Marketing pixels & GTM", "Custom domain setup", "Priority support"] },
      { id: "commercial", name: "Commercial", description: "Balance between growth and enterprise.", monthlyBdt: 0, usd: 0, popular: false,
        features: ["Everything in Growth", "Custom design", "Advanced features as discussed", "Priority support"] },
      { id: "enterprise", name: "Enterprise", description: "For scaling teams and advanced needs.", monthlyBdt: 0, usd: 0, popular: false,
        features: ["Custom website / web app", "Multiple projects as discussed", "Dedicated support"] },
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
    phone: "+8809678932287",
    email: "contact@menovabuilds.com",
    whatsapp: "",
    facebook: "",
    youtube: "",
    linkedin: "",
  },
  about: {
    heading: "Born To Build — for Bangladesh businesses",
    headingBn: "Born To Build — বাংলাদেশের ব্যবসার জন্য",
    body: "Menova builds eCommerce websites for Bangladesh businesses, project by project. There is no monthly subscription: you contact us, we discuss your website project, and we confirm the price based on your requirements before any work begins. From store setup to payments and courier delivery, we build it with you — and you follow every step from your client portal.",
    bodyBn: "Menova বাংলাদেশের ব্যবসার জন্য প্রজেক্টভিত্তিক ই-কমার্স ওয়েবসাইট তৈরি করে। কোনো মাসিক সাবস্ক্রিপশন নেই: আপনি যোগাযোগ করবেন, আমরা আপনার ওয়েবসাইট প্রজেক্ট নিয়ে আলোচনা করব, এবং কাজ শুরুর আগেই প্রয়োজন অনুযায়ী দাম জানিয়ে দেব। স্টোর সেটআপ থেকে পেমেন্ট ও কুরিয়ার ডেলিভারি পর্যন্ত সব আমরা আপনার সঙ্গে তৈরি করি — আর ক্লায়েন্ট পোর্টাল থেকে প্রতিটি ধাপ দেখতে পারবেন।",
    services: ["Online store", "Landing page", "Custom website", "bKash / Nagad / EPS payment setup", "Pathao / Steadfast courier setup", "Bangla + English support"],
    servicesBn: ["অনলাইন স্টোর", "ল্যান্ডিং পেজ", "কাস্টম ওয়েবসাইট", "bKash / Nagad / EPS পেমেন্ট সেটআপ", "Pathao / Steadfast কুরিয়ার সেটআপ", "বাংলা + ইংরেজি সাপোর্ট"],
    values: [
      { title: "Honest, project-based pricing", text: "No monthly subscription and no surprise bills. The price is confirmed after discussing your project, before work starts.", titleBn: "সৎ, প্রজেক্টভিত্তিক দাম", textBn: "মাসিক সাবস্ক্রিপশন নেই, হঠাৎ বাড়তি বিলও নেই। কাজ শুরুর আগেই প্রজেক্ট আলোচনা করে দাম নিশ্চিত করা হয়।" },
      { title: "Bangla-first support", text: "Talk to us in Bangla or English — on chat, phone or from your client portal ticket.", titleBn: "বাংলায় সাপোর্ট", textBn: "চ্যাট, ফোন বা ক্লায়েন্ট পোর্টালের টিকিটে — বাংলা বা ইংরেজিতে কথা বলুন।" },
      { title: "Fast-loading websites", text: "Images are optimized to WebP and pages are built light, so your store loads quickly even on mobile data.", titleBn: "দ্রুত লোড হওয়া ওয়েবসাইট", textBn: "ছবি WebP-তে অপ্টিমাইজ করা ও হালকা পেজ — মোবাইল ডেটাতেও স্টোর দ্রুত খুলবে।" },
      { title: "Transparent client portal", text: "See your project stage, quote, payments and support tickets in one place — nothing hidden.", titleBn: "স্বচ্ছ ক্লায়েন্ট পোর্টাল", textBn: "প্রজেক্টের ধাপ, কোট, পেমেন্ট ও সাপোর্ট টিকিট এক জায়গায় — কিছুই লুকানো নয়।" },
    ],
  },
  support: {
    greeting: "Assalamu alaikum! 👋 I'm Menova Support. Ask me about packages & price, free consultation, bKash/Nagad payment or delivery — English, Bangla or Banglish, jekono vabe.",
    fallback: "I couldn't find an exact answer for that. Our team can help — leave your name and phone number below and we'll contact you shortly. You can also ask me about packages & price, free consultation, bKash/Nagad payment or Pathao/Steadfast delivery.",
  },
};
