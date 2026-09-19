import type { Metadata } from "next";
import { Special_Elite, Lora } from "next/font/google";
import "./globals.css";

const typewriter = Special_Elite({
  variable: "--font-typewriter",
  subsets: ["latin"],
  weight: "400",
});

const serif = Lora({
  variable: "--font-serif",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Story Weaving",
  description: "A single story, written one sentence at a time, by everyone who visits.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${typewriter.variable} ${serif.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col paper-bg">{children}</body>
    </html>
  );
}
