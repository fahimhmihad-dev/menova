import type { Metadata } from "next";
import "./globals.css";
import Splash from "@/components/Splash";

const SITE_URL = "https://menovabuilds.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Menova — Born To Build | eCommerce Website & Online Store Builder in Bangladesh",
  description: "Menova builds eCommerce websites for Bangladesh businesses — online store, landing page or custom site, with bKash/Nagad payment and Pathao/Steadfast delivery. No monthly subscription: price confirmed after discussing your project.",
  alternates: { canonical: "/" },
  icons: {
    icon: [
      { url: "/brand/icon.webp", type: "image/webp" },
      { url: "/brand/icon.png", type: "image/png" },
    ],
    apple: "/brand/apple-icon.png",
  },
  openGraph: {
    title: "Menova — Born To Build",
    description: "We build your store. You grow your business.",
    url: SITE_URL,
    siteName: "Menova",
    type: "website",
    images: [{ url: "/brand/logo-stacked.webp", alt: "Menova — Born To Build" }],
  },
};

// Default theme is always light, regardless of device preference.
// Only an explicit toggle choice saved in localStorage overrides it.
const themeScript = `(function(){try{var t=localStorage.getItem("menova-theme");if(t!=="dark"&&t!=="light"){t="light";}document.documentElement.dataset.theme=t;document.documentElement.style.colorScheme=t;}catch(e){document.documentElement.dataset.theme="light";}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body><Splash />{children}</body>
    </html>
  );
}
