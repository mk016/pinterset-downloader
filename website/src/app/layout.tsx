import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Pinterest Bulk Saver — Download Pins in Best Quality",
  description:
    "Select and download multiple Pinterest pins in the best available quality. Free Chrome Extension with bulk download, progress tracking, and smart retry.",
  keywords: [
    "Pinterest downloader",
    "bulk download Pinterest",
    "Pinterest image saver",
    "Chrome extension Pinterest",
    "download Pinterest pins",
  ],
  openGraph: {
    title: "Pinterest Bulk Saver",
    description: "Select and download multiple Pinterest pins in best quality",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
