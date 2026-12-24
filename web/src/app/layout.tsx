import type { Metadata } from "next";
import "./globals.css";
import "./polish.css";
export const metadata: Metadata = {
  title: "Outrivo — Your AI sales workspace",
  applicationName: "Outrivo",
  description:
    "Discover public business listings, organize leads, and prepare personalized outreach.",
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-full antialiased">{children}</body>
    </html>
  );
}
