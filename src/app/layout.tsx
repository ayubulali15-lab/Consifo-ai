import type { Metadata } from "next";
import "./globals.css";
import "./auth/auth.css";
import "./auth/audit.css";

export const metadata: Metadata = {
  title: "Consifo AI — One AI Platform. Every Business.",
  description:
    "A thoughtful workspace for managing your business presence, customer feedback, content and everyday workflows.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
