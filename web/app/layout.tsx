import { cookies } from "next/headers";
import type { Metadata, Viewport } from "next";
import NavigationFeedback from "@/components/NavigationFeedback";
import RequestFeedback from "@/components/RequestFeedback";
import PwaRegister from "@/components/PwaRegister";
import { ColorModeProvider } from "@/components/ColorMode";
import "./globals.css";
import "./interface.css";
import "./classic.css";
import "./navigation.css";

export const metadata: Metadata = {
  title: "FIMO — Trans Jogja",
  appleWebApp: { capable: true, title: "FIMO", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#177245",
  viewportFit: "cover",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const rawTheme = cookieStore.get("oms-theme")?.value;
  const mode = rawTheme === "dark" || rawTheme === "system" ? rawTheme : "light";
  return (
    <html lang="id" data-theme={mode === "dark" ? "dark" : "light"} suppressHydrationWarning={mode === "system"}>
      <head>
        {mode === "system" && <script dangerouslySetInnerHTML={{ __html:
          'if(matchMedia("(prefers-color-scheme: dark)").matches)document.documentElement.dataset.theme="dark"'
        }} />}
        <link rel="preload" href="/fonts/urbanist.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
      </head>
      <body>
        <ColorModeProvider initial={mode}>{children}</ColorModeProvider>
        <RequestFeedback /><NavigationFeedback /><PwaRegister />
      </body>
    </html>
  );
}
