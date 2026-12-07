import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

  return {
    rules: [
      {
        userAgent: "*",
        allow: [
          "/",
          "/features",
          "/how-it-works",
          "/pricing",
          "/about",
          "/faq",
          "/contact",
          "/privacy",
          "/terms",
        ],
        disallow: ["/dashboard", "/onboarding", "/api", "/login", "/register"],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
