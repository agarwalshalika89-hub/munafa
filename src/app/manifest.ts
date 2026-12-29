import type { MetadataRoute } from "next";

/** Makes Munafa installable. The installed app opens on Home (/aaj) with no browser bar. */
export default function manifest(): MetadataRoute.Manifest {
  const icon = (size: number, file: string, purpose: "any" | "maskable") => ({
    src: `/brand/logos/${file}`,
    sizes: `${size}x${size}`,
    type: "image/png",
    purpose,
  });
  return {
    id: "/aaj",
    name: "Munafa",
    short_name: "Munafa",
    description: "Aaj kitna bacha?",
    start_url: "/aaj",
    scope: "/",
    display: "standalone",
    theme_color: "#004C39",
    background_color: "#004C39",
    // The symbol sits inside the maskable safe zone, so the same art serves both.
    icons: [
      icon(192, "store-192.png", "any"),
      icon(512, "store-512.png", "any"),
      icon(192, "store-192.png", "maskable"),
      icon(512, "store-512.png", "maskable"),
    ],
  };
}
