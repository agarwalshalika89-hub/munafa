import type { Metadata } from "next";
import { BoloChat } from "@/components/bolo";
import { ScreenHeader } from "@/components/screen-header";

export const metadata: Metadata = { title: "Bolo" };

export default function BoloPage() {
  return (
    <div className="flex h-[calc(100dvh-var(--app-bar))] flex-col">
      <ScreenHeader right={<h1 className="munafa-heading">Bolo</h1>} />
      <main className="mx-auto flex min-h-0 w-full max-w-[480px] flex-1 flex-col bg-[#efeae2] text-neutral-900 [&>div>div:last-child]:pb-5">
        <BoloChat />
      </main>
    </div>
  );
}
