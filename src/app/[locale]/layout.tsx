import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import { SessionProvider } from "next-auth/react";
import { NavBar } from "@/components/NavBar";
import "../globals.css";

export const metadata: Metadata = {
  title: "Mise en Place",
  description: "Familienrezepte einfach verwalten",
};

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const messages = await getMessages();

  return (
    <html lang={locale}>
      <body className="bg-gray-50 min-h-screen">
        <SessionProvider>
          <NextIntlClientProvider messages={messages}>
            <NavBar />
            <main className="max-w-7xl mx-auto px-4 py-6">{children}</main>
          </NextIntlClientProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
