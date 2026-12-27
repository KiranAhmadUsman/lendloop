import type { Metadata } from "next";
import { AllLoans } from "@/components/loans";

export const metadata: Metadata = { title: "All loans | LendLoop" };

// AccountGate shows this page only after sign-in is confirmed in the browser,
// so there is nothing for Next.js to render ahead of time.
export const instant = false;

export default function Page() {
  return <AllLoans />;
}
