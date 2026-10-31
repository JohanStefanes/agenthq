import type { ReactNode } from "react";
import "./globals.css";

export const metadata = { title: "Agent Board" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta httpEquiv="refresh" content="15" />
      </head>
      <body>{children}</body>
    </html>
  );
}
