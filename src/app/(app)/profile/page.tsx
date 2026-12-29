import type { Metadata } from "next";
import { Placeholder } from "@/components/placeholder";

export const metadata: Metadata = { title: "Profile" };

export default function ProfilePage() {
  return <Placeholder title="Profile" text="Jald aa raha hai: aapki dukaan aur aapka lakshya." />;
}
