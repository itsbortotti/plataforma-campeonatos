import type { Metadata, Viewport } from "next";
import { Bebas_Neue, DM_Sans, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/ThemeProvider";
import { BrandProvider } from "@/components/BrandProvider";
import { Toaster } from "@/components/ui/sonner";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import { PWAInstallPrompt } from "@/components/PWAInstallPrompt";
import { apiGet } from "@/lib/api-server";
import {
  DEFAULT_BRAND,
  LEAGUE_APPLE_TOUCH_ICON,
  LEAGUE_ICON_192,
  LEAGUE_ICON_512,
  LEAGUE_LOGO_ALT,
  LEAGUE_OG_IMAGE,
  type SystemBrand,
} from "@/lib/brand";
import { OG_SIZE, SITE_URL } from "@/lib/seo";

/**
 * O layout continua dinâmico para o build Docker não depender da API no ar.
 * Leituras públicas anônimas usam revalidate/tags em `api.ts`; súmula e admin não.
 */
export const dynamic = "force-dynamic";

const display = Bebas_Neue({
  weight: "400",
  variable: "--font-display",
  subsets: ["latin"],
});

const sans = DM_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

async function loadBrand(): Promise<SystemBrand> {
  try {
    const settings = await apiGet<SystemBrand>("/api/settings");
    return { ...DEFAULT_BRAND, ...settings };
  } catch {
    return DEFAULT_BRAND;
  }
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#15244F",
};

export async function generateMetadata(): Promise<Metadata> {
  const brand = await loadBrand();
  const title = `${brand.siteName} — ${brand.tagline}`;
  const description = brand.description ?? brand.tagline;
  return {
    metadataBase: new URL(SITE_URL),
    title: {
      default: title,
      template: `%s · ${brand.siteName}`,
    },
    description,
    applicationName: brand.siteName,
    alternates: { canonical: "/" },
    appleWebApp: {
      capable: true,
      statusBarStyle: "black-translucent",
      title: brand.siteName,
    },
    icons: {
      icon: [
        { url: "/favicon.ico", sizes: "48x48" },
        { url: LEAGUE_ICON_192, sizes: "192x192", type: "image/png" },
        { url: LEAGUE_ICON_512, sizes: "512x512", type: "image/png" },
      ],
      apple: [{ url: LEAGUE_APPLE_TOUCH_ICON, sizes: "180x180" }],
    },
    openGraph: {
      type: "website",
      locale: "pt_BR",
      url: "/",
      siteName: brand.siteName,
      title,
      description,
      images: [
        {
          url: LEAGUE_OG_IMAGE,
          width: OG_SIZE.width,
          height: OG_SIZE.height,
          alt: LEAGUE_LOGO_ALT,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [LEAGUE_OG_IMAGE],
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const brand = await loadBrand();

  return (
    <html
      lang="pt-BR"
      className={`${display.variable} ${sans.variable} ${jetbrainsMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="theme-color" content="#15244F" />
      </head>
      <body className="min-h-full flex flex-col font-sans">
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem
          disableTransitionOnChange
        >
          <BrandProvider value={brand}>
            {children}
            <Toaster position="bottom-right" />
            <ServiceWorkerRegister />
            <PWAInstallPrompt />
          </BrandProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
