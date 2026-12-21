import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import type { ReactNode } from "react";
import { ThemeProvider } from "@/components/shell/theme-provider";
import { LoginTransitionOverlay } from "@/components/shell/login-transition-overlay";
import { RouteProgressBar } from "@/components/shell/route-progress-bar";
import "@/styles/globals.css";

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-ibm-plex-sans",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-ibm-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "E-Procurement | Calpadia",
  description:
    "Sistem Web E-Procurement internal Calpadia untuk pengelolaan anggaran, katalog, purchase requisition, HPS, dan verifikasi vendor.",
};

const themeInitScript = `
(function() {
  try {
    var saved = localStorage.getItem('calpadia-eproc-theme');
    document.documentElement.dataset.theme = saved === 'dark' ? 'dark' : 'light';
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="id"
      suppressHydrationWarning
      className={`${ibmPlexSans.variable} ${ibmPlexMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <ThemeProvider>
          <RouteProgressBar />
          {children}
          <LoginTransitionOverlay />
        </ThemeProvider>
      </body>
    </html>
  );
}
