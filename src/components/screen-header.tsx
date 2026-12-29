import Image from "next/image";

/** The evergreen band at the top of every tab, with the reverse logo. */
export function ScreenHeader({ right, children }: { right?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="shrink-0 bg-evergreen pt-[env(safe-area-inset-top)] text-white">
      <div className="app-column">
        <div className="flex min-h-16 flex-wrap items-center justify-between gap-x-3 py-3">
          <Image src="/brand/logos/horizontal-reverse.svg" alt="Munafa" width={125} height={30} unoptimized loading="eager" />
          {right}
        </div>
        {children}
      </div>
    </header>
  );
}
