import type { Metadata } from "next";
import "./globals.css";
import Splash from "@/components/Splash";

export const metadata: Metadata = {
  title: "Menova — Born To Build | eCommerce Website & Online Store Builder in Bangladesh",
  description: "Create your store, automate your growth. Menova helps Bangladesh businesses sell online with local payments, courier delivery and one smart dashboard.",
  icons: {
    icon: [
      { url: "/brand/icon.webp", type: "image/webp" },
      { url: "/brand/icon.png", type: "image/png" },
    ],
    apple: "/brand/apple-icon.png",
  },
  openGraph: {
    title: "Menova — Born To Build",
    description: "Create your store, automate your growth.",
    images: [{ url: "/brand/logo-stacked.webp", alt: "Menova — Born To Build" }],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body><Splash />{children}</body>
    </html>
  );
}
