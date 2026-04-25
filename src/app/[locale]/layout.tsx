import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import { SessionProvider } from "next-auth/react";
import { NavWrapper } from "@/components/NavWrapper";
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
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#ffffff" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="Mise en Place" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
      </head>
      <body className="bg-stone-50 min-h-screen">
        <div className="w-full overflow-x-hidden">
          <SessionProvider>
            <NextIntlClientProvider messages={messages}>
              <NavWrapper />
              <main
                className="max-w-7xl mx-auto py-6 pb-24 md:pb-8"
                style={{
                  paddingLeft: "max(1rem, env(safe-area-inset-left))",
                  paddingRight: "max(1rem, env(safe-area-inset-right))",
                }}
              >
                {children}
              </main>
            </NextIntlClientProvider>
          </SessionProvider>
        </div>
      </body>
    </html>
  );
}
