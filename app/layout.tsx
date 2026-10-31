import type { ReactNode } from "react";
import { Press_Start_2P, VT323 } from "next/font/google";
import "./globals.css";

// Pixel fonts: Press Start 2P for headings and tags, VT323 for running text.
const title = Press_Start_2P({ weight: "400", subsets: ["latin"], variable: "--font-title" });
const body = VT323({ weight: "400", subsets: ["latin"], variable: "--font-body" });

export const metadata = { title: "Agent HQ" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${title.variable} ${body.variable}`}>
      <body>{children}</body>
    </html>
  );
}
