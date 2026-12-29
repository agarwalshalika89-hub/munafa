"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useBolo } from "./bolo";
import { BrandIcon, type IconName } from "./brand-icon";

type Tab = { href: string; label: string; icon: IconName };

const LEFT: Tab[] = [
  { href: "/aaj", label: "Aaj", icon: "home" },
  { href: "/khata", label: "Khata", icon: "khata" },
];
const RIGHT: Tab[] = [
  { href: "/samjho", label: "Samjho", icon: "insights" },
  { href: "/profile", label: "Profile", icon: "profile" },
];

/** The bar is a fixed 80px, so its insides are in px. Labels grow with the vendor's text size until they fill their fifth of the bar. */
const LABEL = "munafa-tab bar-label whitespace-nowrap";

export function BottomBar() {
  const pathname = usePathname();
  const tab = (t: Tab) => <TabLink key={t.href} tab={t} active={pathname === t.href} />;
  return (
    <nav
      aria-label="Munafa"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto grid h-[var(--munafa-nav)] max-w-[480px] grid-cols-5">
        {LEFT.map(tab)}
        <BoloButton current={pathname === "/bolo"} />
        {RIGHT.map(tab)}
      </div>
    </nav>
  );
}

function TabLink({ tab, active }: { tab: Tab; active: boolean }) {
  return (
    <Link
      href={tab.href}
      aria-current={active ? "page" : undefined}
      className={`relative flex touch-manipulation flex-col items-center gap-[2px] pt-[14px] active:bg-mint ${
        active ? "text-evergreen" : "text-muted hover:text-ink"
      }`}
    >
      <BrandIcon name={tab.icon} className="h-[24px] w-[24px]" />
      <span className={LABEL}>{tab.label}</span>
      {active && <span aria-hidden="true" className="absolute bottom-[5px] h-[3px] w-[24px] rounded-full bg-evergreen" />}
    </Link>
  );
}

/** The only filled gold circle on the screen. Tap to speak, tap again to stop. */
function BoloButton({ current }: { current: boolean }) {
  const { recording, disabled, press } = useBolo();
  const label = recording ? "Rokein" : "Bolo";
  return (
    <button
      type="button"
      onClick={press}
      disabled={current && disabled && !recording}
      aria-current={current ? "page" : undefined}
      className="group flex touch-manipulation flex-col items-center gap-[2px] text-evergreen disabled:opacity-60"
    >
      <span className="-mt-[16px] flex h-[var(--munafa-mic)] w-[var(--munafa-mic)] shrink-0 items-center justify-center rounded-full bg-gold ring-4 ring-white transition-transform group-active:scale-95 motion-reduce:transition-none">
        <BrandIcon name={recording ? "stop" : "mic"} className="h-[28px] w-[28px]" />
      </span>
      <span className={LABEL}>{label}</span>
    </button>
  );
}
