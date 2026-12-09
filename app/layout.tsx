import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "./globals.css";

export const metadata: Metadata = {
  title: "AAC Project Outcomes Dashboard",
  description: "Active Ageing Centre project monitoring for Tzu Chi Singapore.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{children: React.ReactNode}>) {
  return <html lang="en-SG" suppressHydrationWarning><body>{children}</body></html>;
}
