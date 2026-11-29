import type { MetadataRoute } from "next";
import { LEAGUE_ICON_192, LEAGUE_ICON_512 } from "@/lib/brand";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SFL - Super Football League",
    short_name: "SFL",
    description:
      "Site oficial da SFL. Classificação, calendário, elencos e estatísticas.",
    start_url: "/",
    display: "standalone",
    background_color: "#1E1E1C",
    theme_color: "#0a0a0a",
    orientation: "any",
    icons: [
      {
        src: LEAGUE_ICON_192,
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: LEAGUE_ICON_512,
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: LEAGUE_ICON_512,
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
