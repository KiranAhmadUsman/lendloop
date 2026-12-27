"use client";

import { SignInButton, useAuth, UserButton } from "@clerk/nextjs";
import {
  Authenticated,
  AuthLoading,
  Unauthenticated,
  useMutation,
  useQuery,
} from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { api } from "../../convex/_generated/api";

type Me = NonNullable<FunctionReturnType<typeof api.users.me>>;

const MeContext = createContext<Me | null>(null);

/** The signed-in user. Only works inside <AccountGate>. */
export function useMe() {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe must be used inside <AccountGate>");
  return me;
}

export function HeaderAccount() {
  // Uses Clerk's own state, so people can still sign out if Convex refuses.
  const { isSignedIn } = useAuth();
  return (
    <div className="flex h-8 items-center">{isSignedIn && <UserButton />}</div>
  );
}

const links = [
  { href: "/tools", label: "Browse" },
  { href: "/listings", label: "My listings" },
  { href: "/requests", label: "My requests" },
  { href: "/incoming", label: "Incoming requests" },
];

export function HeaderNav() {
  return (
    <Authenticated>
      <NavLinks />
    </Authenticated>
  );
}

function NavLinks() {
  const me = useQuery(api.users.me);
  const pathname = usePathname();
  // Hiding this link is only tidiness. Convex refuses non-admins anyway.
  const shown =
    me?.role === "admin" ? [...links, { href: "/admin", label: "Admin" }] : links;
  return (
    <nav aria-label="Main" className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
      {shown.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={pathname === href ? "page" : undefined}
          className="py-1 text-muted hover:text-foreground aria-[current]:font-semibold aria-[current]:text-foreground"
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

function SignInPrompt() {
  const { isSignedIn } = useAuth();
  if (isSignedIn) {
    return (
      <p role="alert">
        You&apos;re signed in, but LendLoop couldn&apos;t confirm it. Reload the
        page to try again.
      </p>
    );
  }
  return (
    <SignInButton mode="modal">
      <button
        type="button"
        className="rounded-lg bg-accent px-5 py-3 font-medium text-white hover:bg-accent-strong"
      >
        Sign in to lend or borrow
      </button>
    </SignInButton>
  );
}

/**
 * Shows its children once Convex has checked the sign-in token and the user's
 * record exists. Everyone else gets the sign-in button.
 */
export function AccountGate({ children }: { children: ReactNode }) {
  return (
    <>
      <AuthLoading>
        <p className="text-muted">Loading…</p>
      </AuthLoading>
      <Unauthenticated>
        <SignInPrompt />
      </Unauthenticated>
      <Authenticated>
        <AccountSetup>{children}</AccountSetup>
      </Authenticated>
    </>
  );
}

function AccountSetup({ children }: { children: ReactNode }) {
  const ensureUser = useMutation(api.users.ensure);
  const me = useQuery(api.users.me);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    ensureUser({}).catch(() => setFailed(true));
  }, [ensureUser]);

  if (me) return <MeContext value={me}>{children}</MeContext>;
  if (failed) {
    return (
      <p role="alert">
        We couldn&apos;t set up your account. Reload the page to try again.
      </p>
    );
  }
  return <p className="text-muted">Loading…</p>;
}

export function Welcome() {
  const me = useMe();
  return (
    <div className="flex flex-wrap items-center gap-4">
      <p className="text-lg">
        Welcome, <strong>{me.name}</strong>
      </p>
      <Link
        href="/tools"
        className="rounded-lg bg-accent px-5 py-3 font-medium text-white hover:bg-accent-strong"
      >
        Browse tools
      </Link>
    </div>
  );
}
