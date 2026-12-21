import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/theme-provider";
import { ToastProvider } from "@/components/ui/toast";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: {
    default: "ApplyX AI — Your AI-Powered Career Copilot",
    template: "%s | ApplyX AI",
  },
  description:
    "Centralize your job search with factual AI resume tailoring, explainable job matching, One-Click Apply preparation, cover letters, application tracking, and interview prep.",
  keywords: [
    "AI job application",
    "One-Click Apply",
    "AI resume builder",
    "job match analyzer",
    "application tracker",
    "interview preparation",
  ],
  openGraph: {
    type: "website",
    locale: "en_US",
    url: appUrl,
    siteName: "ApplyX AI",
    title: "ApplyX AI — Apply Smarter. Get Hired Faster.",
    description:
      "Your AI-powered career copilot for factual resume tailoring, job compatibility analysis, One-Click Apply packs, and application tracking.",
  },
  twitter: {
    card: "summary_large_image",
    title: "ApplyX AI — Your AI-Powered Career Copilot",
    description:
      "Manage your entire job search with factual AI resume tailoring, explainable matching, and user-approved One-Click Apply workflows.",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        name: "ApplyX AI",
        url: appUrl,
        description: "AI-powered job search and application management platform.",
      },
      {
        "@type": "WebSite",
        name: "ApplyX AI",
        url: appUrl,
      },
      {
        "@type": "SoftwareApplication",
        name: "ApplyX AI",
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        description:
          "Centralized job search copilot with resume parsing, explainable job matching, tailored resume generation, and One-Click Apply preparation.",
      },
    ],
  };

  return (
    <html lang="en" suppressHydrationWarning className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen font-sans">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <ThemeProvider>
          <ToastProvider>{children}</ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
