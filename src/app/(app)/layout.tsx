import type { Metadata, Viewport } from "next";
import { Noto_Sans_Devanagari } from "next/font/google";
import "../../../public/brand/tokens/munafa.css";
import { BoloProvider } from "@/components/bolo";
import { BottomBar } from "@/components/bottom-bar";

// DM Sans (from the brand tokens) has no Hindi letters; this fills them in.
const devanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  variable: "--font-devanagari",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: { default: "Munafa", template: "%s · Munafa" },
  appleWebApp: { capable: true, title: "Munafa", statusBarStyle: "default" },
  icons: { apple: "/brand/logos/apple-touch-180.png" },
};

export const viewport: Viewport = {
  themeColor: "#004C39",
  colorScheme: "light",
  viewportFit: "cover",
};

/** The app shell: every tab, with the bottom bar fixed below it. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div lang="hi-Latn" className={`munafa-app ${devanagari.variable}`}>
      <BoloProvider>
        {children}
        <BottomBar />
      </BoloProvider>
    </div>
  );
}
