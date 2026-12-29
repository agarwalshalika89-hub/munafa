import type { Metadata } from "next";
import { Placeholder } from "@/components/placeholder";

export const metadata: Metadata = { title: "Samjho" };

export default function SamjhoPage() {
  return <Placeholder title="Samjho" text="Jald aa raha hai: aapke hisaab se kaam ki baatein." />;
}
