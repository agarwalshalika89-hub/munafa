import Link from "next/link";
import { DEMO_VENDOR_ID } from "@/lib/ledger";

export default function Home() {
  return (
    <main className="p-8">
      <h1 className="text-2xl font-semibold">Munafa</h1>
      <p className="mt-2">Profit ledger for street vendors. Screens coming soon.</p>
      <p className="mt-4">
        <Link className="underline" href="/test">
          Test /api/voice
        </Link>
      </p>
      <p className="mt-2">
        <Link className="underline" href={`/ledger/${DEMO_VENDOR_ID}`}>
          Demo ledger
        </Link>
      </p>
    </main>
  );
}
