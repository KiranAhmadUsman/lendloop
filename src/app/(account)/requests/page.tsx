import type { Metadata } from "next";
import { MyRequests } from "@/components/loans";

export const metadata: Metadata = { title: "My requests | LendLoop" };

// AccountGate shows this page only after sign-in is confirmed in the browser,
// so there is nothing for Next.js to render ahead of time.
export const instant = false;

export default function Page() {
  return <MyRequests />;
}
