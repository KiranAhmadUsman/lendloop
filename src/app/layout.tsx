import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata } from "next";
import { Geist } from "next/font/google";
import Link from "next/link";
import { HeaderAccount, HeaderNav } from "@/components/account";
import { ConvexClientProvider } from "@/components/convex-client-provider";
import "./globals.css";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "LendLoop",
  description: "Borrow what you need. Lend what you don't.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geist.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <ClerkProvider>
          <ConvexClientProvider>
            <header className="border-b border-line">
              <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-x-8 gap-y-2 px-5 py-4">
                <Link href="/" className="text-lg font-semibold">
                  LendLoop
                </Link>
                <div className="order-last w-full sm:order-none sm:w-auto sm:flex-1">
                  <HeaderNav />
                </div>
                <div className="ml-auto">
                  <HeaderAccount />
                </div>
              </div>
            </header>
            {children}
          </ConvexClientProvider>
        </ClerkProvider>
      </body>
    </html>
  );
}
