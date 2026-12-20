import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Menova — eCommerce Website & Online Store Builder in Bangladesh",
  description: "Create your store, automate your growth. Menova helps Bangladesh businesses sell online with local payments, courier delivery and one smart dashboard.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
