"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

/** Only same-origin paths ("/x", never "//host"). */
const safeNext = (v: string | null) => (v && v.startsWith("/") && !v.startsWith("//") ? v : null);
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import { PASSWORD_MIN, validateEmail } from "@/lib/account";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Logo } from "@/components/logo";

export function AuthForm({ mode, next: rawNext }: { mode: "sign-in" | "sign-up"; next?: string | string[] }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const next = safeNext(typeof rawNext === "string" ? rawNext : null);
  const q = next ? `?next=${encodeURIComponent(next)}` : "";
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const password = String(f.get("password"));
    if (loading) return;
    if (!navigator.onLine) return toast.error("You're offline. Connect to the internet to sign in.");
    if (mode === "sign-up") {
      const em = validateEmail(String(f.get("email")).trim()); if (em) return toast.error(em);
      if (password.length < PASSWORD_MIN) return toast.error(`Password needs at least ${PASSWORD_MIN} characters`);
    }
    setLoading(true);
    let res;
    try {
      if (mode === "sign-up") {
        const email = String(f.get("email")).trim().toLowerCase();
        res = await authClient.signUp.email({ email, password, name: String(f.get("name") || "").trim().slice(0, 60) || email.split("@")[0] });
      } else {
        const id = String(f.get("identifier")).trim();
        res = id.includes("@")
          ? await authClient.signIn.email({ email: id.toLowerCase(), password })
          : await authClient.signIn.username({ username: id, password });
      }
    } catch { setLoading(false); return toast.error("Couldn't reach Fortis. Check your connection and try again."); }
    setLoading(false);
    if (res.error) return toast.error(res.error.status === 401 || /invalid/i.test(res.error.message ?? "") ? "Wrong username/email or password" : res.error.message ?? "Something went wrong");
    router.push(next ?? "/workout"); router.refresh();
  };
  return (
    <div className="flex min-h-dvh items-center justify-center px-5">
      <div className="receipt w-full max-w-sm rounded-xl border px-6 py-9 shadow-[0_1px_3px_#0000001a]">
        <div className="flex justify-center"><Logo /></div>
        <h1 className="mt-5 text-center text-2xl font-semibold tracking-tight">{mode === "sign-in" ? "Welcome back" : "Create your account"}</h1>
        <p className="mono-label mt-1 text-center">{mode === "sign-in" ? "Sign in to keep logging" : "Free. No card. Ever."}</p>
        <form method="post" onSubmit={submit} className="mt-6 space-y-3">
          {mode === "sign-up" && <div className="space-y-1.5"><Label htmlFor="name">Name</Label><Input id="name" name="name" autoComplete="name" maxLength={60} className="text-base" /></div>}
          {mode === "sign-up" ? (
            <div className="space-y-1.5"><Label htmlFor="email">Email</Label><Input id="email" name="email" type="email" inputMode="email" required autoComplete="email" autoCapitalize="none" className="text-base" /></div>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="identifier">Username or email</Label>
              <Input id="identifier" name="identifier" type="text" required autoComplete="username" autoCapitalize="none" spellCheck={false} className="text-base" />
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              required
              {...(mode === "sign-up" ? { minLength: 8 } : {})}
              autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
              maxLength={128}
              className="text-base"
            />
            {mode === "sign-up" && <p className="text-xs text-muted-foreground">At least {PASSWORD_MIN} characters.</p>}
          </div>
          <Button type="submit" className="h-10 w-full active:translate-y-px" disabled={loading}>{loading ? "…" : mode === "sign-in" ? "Sign in" : "Create account"}</Button>
        </form>
        <div className="tear my-5" />
        <p className="text-center text-sm text-muted-foreground">
          {mode === "sign-in" ? <>New here? <Link className="text-foreground underline" href={`/sign-up${q}`}>Create an account</Link></> : <>Have an account? <Link className="text-foreground underline" href={`/sign-in${q}`}>Sign in</Link></>}
        </p>
      </div>
    </div>
  );
}
