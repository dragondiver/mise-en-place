import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Mise en Place",
    short_name: "Mise en Place",
    description: "Familienrezepte einfach verwalten",
    start_url: "/",
    display: "standalone",
    background_color: "#f9fafb",
    theme_color: "#ffffff",
    orientation: "portrait",
    icons: [
      {
        src: "/icon-192x192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icon-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    share_target: {
      action: "/api/share",
      method: "GET",
      params: {
        url: "url",
        text: "text",
        title: "title",
      },
    },
  };
}
