import createNextIntlPlugin from "next-intl/plugin";
import type { NextConfig } from "next";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  images: {
    // Nur die eigenen R2-Buckets. Kein Catch-all: `hostname: "**"` stand
    // hier neben diesen Mustern und hob sie auf — jeder konnte beliebige
    // externe Bilder über /_next/image durch die App proxyen und auf
    // unsere Rechnung optimieren lassen.
    //
    // Fremde Bilder (Rezepte per URL-Import behalten das og:image der
    // Quellseite) laufen bewusst nicht durch den Optimizer: alle
    // Render-Stellen setzen `unoptimized` und liefern die Original-URL
    // direkt aus. Wer hier ein Muster ergänzen will, sollte erst prüfen,
    // ob nicht `unoptimized` die richtige Antwort ist.
    remotePatterns: [
      { protocol: "https" as const, hostname: "*.r2.dev" },
      { protocol: "https" as const, hostname: "pub-*.r2.dev" },
    ],
  },
};

export default withNextIntl(nextConfig);
