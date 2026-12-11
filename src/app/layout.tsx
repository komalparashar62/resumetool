import type { Metadata } from "next";
import "./globals.css";
import { Toaster } from "@/components/ui";

export const metadata: Metadata = { title: "CareerOS", description: "Private, evidence-grounded career workspace" };
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a href="#main" className="skip-link">
          Skip to main content
        </a>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
