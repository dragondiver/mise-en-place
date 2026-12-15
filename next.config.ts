import createNextIntlPlugin from "next-intl/plugin";
import type { NextConfig } from "next";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  // `next dev` schreibt sonst den Block „nextjs-agent-upgrade“ in AGENTS.md
  // (#324). Anweisungen in AGENTS.md kommen von uns, nicht von der Next-CLI.
  // Mit `false` entfernt Next einen vorhandenen Block beim Start sogar wieder.
  experimental: {
    agentUpgrade: false,
  },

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

  // Sicherheits-Header (#48). Bewusst ohne CSP-Direktiven für Skripte und
  // Styles: Next.js rendert Inline-Skripte, die ohne Nonce nur mit
  // `unsafe-inline` durchkämen — und ein script-src mit `unsafe-inline`
  // schützt vor keinem XSS, es sieht nur so aus.
  //
  // Eine echte, nonce-basierte CSP wäre technisch machbar: `src/proxy.ts`
  // existiert bereits (next-intl plus Auth-Gate) und könnte pro Anfrage
  // einen Nonce erzeugen. Der Preis ist das Argument dagegen — ein Nonce
  // ist per Definition pro Anfrage verschieden, also müssten alle heute
  // statisch vorgerenderten Seiten dynamisch werden. Für eine Familien-App
  // ist das der falsche Tausch; wenn XSS hier je zum Thema wird, ist der
  // Weg dahin aber offen.
  //
  // Was unten steht, wirkt ohne Nonce und ohne Nebenwirkung.
  // Der App-Router liefert keine Verzeichnisse mit fuehrendem Punkt aus,
  // die OAuth-Metadaten muessen aber unter /.well-known/... stehen (RFC 8414
  // und RFC 9728). Deshalb hier umgeschrieben statt dort abgelegt.
  //
  // Die Protected-Resource-Metadaten gibt es in zwei Formen: an der Wurzel
  // und mit dem Ressourcenpfad dahinter. Welche ein Client anfragt, ist
  // nicht vorhersagbar — also beide.
  rewrites() {
    return [
      {
        source: "/.well-known/oauth-authorization-server",
        destination: "/api/oauth/metadata/authorization-server",
      },
      {
        source: "/.well-known/oauth-authorization-server/:path*",
        destination: "/api/oauth/metadata/authorization-server",
      },
      {
        source: "/.well-known/oauth-protected-resource",
        destination: "/api/oauth/metadata/protected-resource",
      },
      {
        source: "/.well-known/oauth-protected-resource/:path*",
        destination: "/api/oauth/metadata/protected-resource",
      },
    ];
  },

  headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // Kein Einbetten in fremde Seiten — schützt vor Clickjacking.
          // frame-ancestors ist der moderne Weg, X-Frame-Options der für
          // ältere Browser; beide sagen dasselbe.
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Content-Security-Policy",
            value: [
              "frame-ancestors 'none'",
              // Kein untergeschobenes <base href> kann relative URLs
              // (Formular-Ziele, Skript-Pfade) umbiegen.
              "base-uri 'self'",
              // Keine Flash-/Java-Objekte — die App hat keine.
              "object-src 'none'",
              // Formulare können nur an die eigene Herkunft senden.
              "form-action 'self'",
            ].join("; "),
          },
          // Browser sollen den Content-Type nicht raten. Relevant für
          // hochgeladene Dateien: verhindert, dass ein als Bild getarntes
          // Skript als Skript ausgeführt wird.
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Beim Klick auf einen externen Link wandert nur die Herkunft
          // mit, nicht der volle Pfad — Rezept-IDs bleiben für sich.
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      // Die Zustimmungsseite des MCP-Connectors braucht ein weiteres
      // form-action als der Rest der App.
      //
      // Chrome prueft form-action nicht nur gegen das Ziel des Formulars,
      // sondern auch gegen das Ziel der WEITERLEITUNG danach. Die Seite
      // postet an /api/oauth/authorize (das waere 'self'), und der
      // Endpunkt antwortet mit einem 303 zurueck zum OAuth-Client — bei
      // claude.ai also nach https://claude.ai/... Mit 'self' allein
      // verwirft Chrome diese Weiterleitung stumm: der Knopf "Zugriff
      // erlauben" tut dann scheinbar nichts, obwohl der Code serverseitig
      // laengst erzeugt ist. Die Fehlermeldung nennt dabei irrefuehrend
      // die urspruengliche Action-URL.
      //
      // Die Ziele sind nicht vorhersagbar (Clients registrieren sich per
      // DCR selbst), deshalb hier schema-weit statt als Hostliste. Das
      // gibt nichts preis: wohin wirklich weitergeleitet wird, entscheidet
      // /api/oauth/authorize, und der Endpunkt laesst ausschliesslich die
      // beim Client hinterlegten redirect_uris zu — alles andere endet mit
      // 400, ohne Weiterleitung. Diese CSP ist die zweite Schranke, nicht
      // die erste. Die Seite enthaelt ausserdem genau ein Formular, unser
      // eigenes.
      {
        source: "/:locale(de|en)/oauth/authorize",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Content-Security-Policy",
            value: [
              "frame-ancestors 'none'",
              "base-uri 'self'",
              "object-src 'none'",
              "form-action 'self' https: http://localhost:* http://127.0.0.1:*",
            ].join("; "),
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
