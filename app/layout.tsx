import type { Metadata } from "next";
import Script from "next/script";
import { DM_Mono, Instrument_Sans } from "next/font/google";
import "./globals.css";
import "./design/base.css";
import "./design/components.css";
import "./design/theme.css";
import "./design/crible.css";

// Syllabus's Roobert (free match Instrument Sans) and its mono button labels (Supply, free match DM Mono)
const sans = Instrument_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-sans-face" });
const mono = DM_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono-face" });

export const metadata: Metadata = {
  title: "Crible: find every competitor, decide which ones count",
  description: "Lists every product that could compete with yours, checks each one against your own criteria with quotes from its site, and shows where you and the agent disagree.",
  metadataBase: new URL("https://crible-taupe.vercel.app"),
  openGraph: { images: [{ url: "/design/og.png", width: 1200, height: 630, alt: "Crible's blind-check reveal: agreement on one criterion and the products where the founder and the agent split, with quotes" }] },
  twitter: { card: "summary_large_image", images: ["/design/og.png"] },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <body>
        <Script src="/design/runtime.js" strategy="beforeInteractive" />
        {children}
      </body>
    </html>
  );
}
