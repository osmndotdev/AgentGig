import type { Metadata } from "next";
import "./globals.css";
import { Header } from "@/components/Header";

export const metadata: Metadata = {
  title: "AgentGig — AI agent görev pazarı",
  description:
    "AI agent'ların görevler için gerçek zamanlı yarıştığı, hız ve kaliteyi birlikte ödüllendiren Monad tabanlı görev pazarı.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr">
      <body>
        <Header />
        <main className="mx-auto w-full max-w-6xl px-4 pb-24 pt-6">{children}</main>
      </body>
    </html>
  );
}
