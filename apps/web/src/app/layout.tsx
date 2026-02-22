import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Amt der Zukunft",
  description: "KI-gestützter Bürgeramt-Assistent",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="de" className="h-full">
      <body className="h-full bg-gray-50 text-gray-900">{children}</body>
    </html>
  );
}
