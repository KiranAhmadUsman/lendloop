import type { Metadata } from "next";
import { IncomingRequests } from "@/components/loans";

export const metadata: Metadata = { title: "Incoming requests | LendLoop" };

// AccountGate shows this page only after sign-in is confirmed in the browser,
// so there is nothing for Next.js to render ahead of time.
export const instant = false;

export default function Page() {
  return <IncomingRequests />;
}
