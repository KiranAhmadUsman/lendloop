import { AccountGate } from "@/components/account";

export default function AccountLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-10">
      <AccountGate>{children}</AccountGate>
    </main>
  );
}
