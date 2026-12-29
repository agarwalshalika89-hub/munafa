import { ScreenHeader } from "./screen-header";

/** A tab that isn't built yet. */
export function Placeholder({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) {
  return (
    <>
      <ScreenHeader />
      <main className="app-main app-column pt-6">
        <h1 className="munafa-title">{title}</h1>
        <p className="munafa-body mt-2 text-muted">{text}</p>
        {children}
      </main>
    </>
  );
}
