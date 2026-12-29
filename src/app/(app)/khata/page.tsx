import type { Metadata } from "next";
import Link from "next/link";
import { Placeholder } from "@/components/placeholder";
import { DEMO_VENDOR_ID } from "@/lib/ledger";

export const metadata: Metadata = { title: "Khata" };

export default function KhataPage() {
  return (
    <Placeholder title="Khata" text="Naya khata jald aa raha hai. Tab tak poora hisaab yahan dekhiye.">
      <Link href={`/ledger/${DEMO_VENDOR_ID}`} className="app-button munafa-action mt-5">
        Poora khata dekhein
      </Link>
    </Placeholder>
  );
}
