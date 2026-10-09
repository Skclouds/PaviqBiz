import type { MetadataRoute } from "next";

/** Makes PaviqBiz installable (Add to Home Screen / Install app). It still needs a connection:
 * there is no offline data, only an offline notice (public/sw.js). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/dashboard",
    name: "PaviqBiz",
    short_name: "PaviqBiz",
    description: "Customers, sales, payments, stock and dues for small Indian businesses.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#ffffff",
    theme_color: "#0d1f4f",
    lang: "en-IN",
    categories: ["business", "finance", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      {
        name: "New sale",
        url: "/sales/new",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }],
      },
      {
        name: "Customers",
        url: "/customers",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }],
      },
    ],
  };
}
