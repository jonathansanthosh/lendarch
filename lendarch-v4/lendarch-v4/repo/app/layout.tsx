import type { Metadata } from "next";
import { Fraunces, Outfit } from "next/font/google";
import { Shell } from "@/components/Shell";
import "./globals.css";

const serif = Fraunces({ subsets: ["latin"], variable: "--font-serif" });
const sans = Outfit({ subsets: ["latin"], variable: "--font-sans" });

export const metadata: Metadata = {
  title: "LendArch",
  description: "Autonomous mortgage underwriting desk",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${serif.variable} ${sans.variable}`} style={{ fontFamily: "var(--font-sans), Outfit, sans-serif" }}>
        <style>{`:root { --serif: var(--font-serif), Fraunces, serif; --sans: var(--font-sans), Outfit, sans-serif; }`}</style>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
