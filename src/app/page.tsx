import { AccountGate, Welcome } from "@/components/account";
import { PublicTools } from "@/components/public-tools";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-12">
      <h1 className="text-balance text-4xl font-semibold tracking-tight sm:text-5xl">
        Borrow what you need. Lend what you don&apos;t.
      </h1>
      <div className="mt-8 min-h-12">
        <AccountGate>
          <Welcome />
        </AccountGate>
      </div>
      <section className="mt-12">
        <h2 className="mb-4 text-xl font-semibold">Tools near you</h2>
        <PublicTools />
      </section>
    </main>
  );
}
