import type { Metadata } from "next";
import { BrowseTools } from "@/components/browse-tools";

export const metadata: Metadata = { title: "Browse tools | LendLoop" };

// AccountGate shows this page only after sign-in is confirmed in the browser,
// so there is nothing for Next.js to render ahead of time.
export const instant = false;

export default function Page() {
  return <BrowseTools />;
}
