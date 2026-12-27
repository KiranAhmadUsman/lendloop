import type { Metadata } from "next";
import { MyListings } from "@/components/my-listings";

export const metadata: Metadata = { title: "My listings | LendLoop" };

// AccountGate shows this page only after sign-in is confirmed in the browser,
// so there is nothing for Next.js to render ahead of time.
export const instant = false;

export default function Page() {
  return <MyListings />;
}
