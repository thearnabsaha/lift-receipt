"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, LogOut, MonitorSmartphone, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { clear as idbClear } from "idb-keyval";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { authClient } from "@/lib/auth-client";
import { validateNewPassword, validateEmail, validateUsername, PASSWORD_MIN } from "@/lib/account";

type Me = { name: string; email: string; username: string | null };
const top = "top-[calc(env(safe-area-inset-top)+0.75rem)] max-h-[calc(100dvh-env(safe-area-inset-top)-1.5rem)] translate-y-0 overflow-y-auto sm:top-1/2 sm:-translate-y-1/2";
const netMsg = "You're offline. Connect to the internet and try again.";
const errText = (e: { message?: string; code?: string } | null | undefined, fallback: string) => {
  if (!e) return fallback;
  if (e.code === "INVALID_PASSWORD") return "Current password is wrong";
  if (e.code === "USERNAME_IS_ALREADY_TAKEN" || e.code === "USERNAME_IS_ALREADY_TAKEN_PLEASE_TRY_ANOTHER") return "That username is taken";
  return e.message || fallback;
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="grid gap-1"><span className="mono-label">{label}</span>{children}</label>;
}

export function AccountSection({ me, Row }: { me: Me; Row: (p: { title: string; desc?: string; children: React.ReactNode }) => React.ReactNode }) {
  const router = useRouter();
  const [dlg, setDlg] = useState<null | "profile" | "password" | "delete">(null);
  const [busy, setBusy] = useState(false); const lock = useRef(false);
  const [err, setErr] = useState<string | null>(null);
  const open = (d: typeof dlg) => { setErr(null); setDlg(d); };
  const run = async (fn: () => Promise<void>) => {
    if (lock.current) return; lock.current = true; setBusy(true); setErr(null);
    try { if (!navigator.onLine) { setErr(netMsg); return; } await fn(); }
    catch { setErr(navigator.onLine ? "Something went wrong. Try again." : netMsg); }
    finally { lock.current = false; setBusy(false); }
  };

  // ---------- profile ----------
  const [p, setP] = useState(me);
  const saveProfile = (e: React.FormEvent) => { e.preventDefault(); run(async () => {
    const name = p.name.trim(); const email = p.email.trim().toLowerCase(); const username = p.username?.trim().toLowerCase() || "";
    if (!name) return setErr("Name can't be empty");
    if (name.length > 60) return setErr("Name is too long (max 60)");
    const ue = username || me.username ? validateUsername(username) : null; if (ue) return setErr(ue);
    const ee = validateEmail(email); if (ee) return setErr(ee);
    const patch: { name?: string; username?: string } = {};
    if (name !== me.name) patch.name = name;
    if (username && username !== (me.username ?? "")) patch.username = username;
    if (Object.keys(patch).length) { const r = await authClient.updateUser(patch); if (r.error) return setErr(errText(r.error, "Couldn't save")); }
    if (email !== me.email.toLowerCase()) {
      const r = await authClient.changeEmail({ newEmail: email });
      if (r.error) return setErr(errText(r.error, "Couldn't change email"));
      const s = await authClient.getSession({ query: { disableCookieCache: true } });
      if (s.data?.user.email !== email) return setErr("That email can't be used. It may belong to another account.");
    }
    toast.success("Profile saved"); setDlg(null); router.refresh();
  }); };

  // ---------- password ----------
  const [pw, setPw] = useState({ cur: "", next: "", again: "", others: true });
  const savePassword = (e: React.FormEvent) => { e.preventDefault(); run(async () => {
    if (!pw.cur) return setErr("Enter your current password");
    const v = validateNewPassword(pw.next, pw.again, pw.cur); if (v) return setErr(v);
    const r = await authClient.changePassword({ currentPassword: pw.cur, newPassword: pw.next, revokeOtherSessions: pw.others });
    if (r.error) return setErr(errText(r.error, "Couldn't change password"));
    setPw({ cur: "", next: "", again: "", others: true }); setDlg(null);
    toast.success(pw.others ? "Password changed. Other devices were signed out." : "Password changed");
  }); };

  // ---------- other sessions ----------
  const signOutOthers = async () => {
    if (!confirm("Sign out of Fortis on every other phone, tablet and browser? This one stays signed in.")) return;
    if (!navigator.onLine) return toast.error(netMsg);
    const r = await authClient.revokeOtherSessions();
    if (r.error) toast.error(errText(r.error, "Couldn't sign out other devices")); else toast.success("Signed out everywhere else (can take up to 5 minutes)");
  };

  // ---------- delete ----------
  const [del, setDel] = useState({ password: "", confirm: "" });
  const deleteAccount = (e: React.FormEvent) => { e.preventDefault(); run(async () => {
    if (del.confirm.trim().toUpperCase() !== "DELETE") return setErr("Type DELETE to confirm");
    if (!del.password) return setErr("Enter your password");
    const r = await authClient.deleteUser({ password: del.password });
    if (r.error) return setErr(errText(r.error, "Couldn't delete the account"));
    // forget everything this device kept for the account: workout draft, offline queues, prefs
    try { localStorage.clear(); sessionStorage.clear(); await idbClear(); } catch {}
    window.location.replace("/");
  }); };

  const signOut = async () => { await authClient.signOut(); router.push("/"); router.refresh(); };

  return (
    <section id="account"><p className="mono-label mb-2">Account</p>
      <div className="rounded-xl border bg-card" data-testid="account">
        <Row title={me.name || "Your profile"} desc={[me.username ? `@${me.username}` : null, me.email].filter(Boolean).join(" · ")}>
          <Button variant="outline" size="sm" className="h-10" onClick={() => { setP({ ...me, username: me.username ?? "" }); open("profile"); }}><Pencil className="size-4" />Edit</Button></Row>
        <Row title="Password" desc={`At least ${PASSWORD_MIN} characters.`}><Button variant="outline" size="sm" className="h-10" onClick={() => open("password")}><KeyRound className="size-4" />Change</Button></Row>
        <Row title="Other devices" desc="Sign out everywhere except here."><Button variant="outline" size="sm" className="h-10" onClick={signOutOthers}><MonitorSmartphone className="size-4" />Sign out others</Button></Row>
        <Row title="Sign out" desc="On this device."><Button variant="outline" size="sm" className="h-10" onClick={signOut}><LogOut className="size-4" />Sign out</Button></Row>
        <Row title="Delete account" desc="Erases your workouts, routines, measurements and settings for good."><Button variant="outline" size="sm" className="h-10 text-destructive" onClick={() => { setDel({ password: "", confirm: "" }); open("delete"); }}><Trash2 className="size-4" />Delete</Button></Row>
      </div>

      <Dialog open={dlg === "profile"} onOpenChange={(o) => !o && !busy && setDlg(null)}>
        <DialogContent className={top}>
          <DialogHeader><DialogTitle>Edit profile</DialogTitle><DialogDescription>Sign in with your username or your email.</DialogDescription></DialogHeader>
          <form onSubmit={saveProfile} noValidate className="grid gap-3">
            <Field label="Name"><Input value={p.name} maxLength={60} onChange={(e) => setP({ ...p, name: e.target.value })} autoComplete="name" className="h-11 text-base" /></Field>
            <Field label="Username"><Input value={p.username ?? ""} maxLength={30} onChange={(e) => setP({ ...p, username: e.target.value })} autoCapitalize="none" autoComplete="username" spellCheck={false} placeholder="optional" className="h-11 text-base" /></Field>
            <Field label="Email"><Input type="email" inputMode="email" value={p.email} onChange={(e) => setP({ ...p, email: e.target.value })} autoCapitalize="none" autoComplete="email" className="h-11 text-base" /></Field>
            {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
            <Button type="submit" className="h-11" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={dlg === "password"} onOpenChange={(o) => !o && !busy && setDlg(null)}>
        <DialogContent className={top}>
          <DialogHeader><DialogTitle>Change password</DialogTitle><DialogDescription>Use at least {PASSWORD_MIN} characters.</DialogDescription></DialogHeader>
          <form onSubmit={savePassword} noValidate className="grid gap-3">
            <input type="text" name="username" autoComplete="username" value={me.username ?? me.email} readOnly hidden />
            <Field label="Current password"><Input type="password" value={pw.cur} onChange={(e) => setPw({ ...pw, cur: e.target.value })} autoComplete="current-password" className="h-11 text-base" /></Field>
            <Field label="New password"><Input type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" minLength={PASSWORD_MIN} maxLength={128} className="h-11 text-base" /></Field>
            <Field label="New password again"><Input type="password" value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} autoComplete="new-password" className="h-11 text-base" /></Field>
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={pw.others} onCheckedChange={(v) => setPw({ ...pw, others: v === true })} />Sign out other devices</label>
            {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
            <Button type="submit" className="h-11" disabled={busy}>{busy ? "Saving…" : "Change password"}</Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={dlg === "delete"} onOpenChange={(o) => !o && !busy && setDlg(null)}>
        <DialogContent className={top}>
          <DialogHeader><DialogTitle>Delete your account?</DialogTitle>
            <DialogDescription>This erases every workout, routine, custom exercise, measurement, API key and setting. It can&apos;t be undone. Download a backup first if you might want your data.</DialogDescription></DialogHeader>
          <form onSubmit={deleteAccount} noValidate className="grid gap-3">
            <input type="text" name="username" autoComplete="username" value={me.username ?? me.email} readOnly hidden />
            <Field label="Password"><Input type="password" value={del.password} onChange={(e) => setDel({ ...del, password: e.target.value })} autoComplete="current-password" className="h-11 text-base" /></Field>
            <Field label="Type DELETE to confirm"><Input value={del.confirm} onChange={(e) => setDel({ ...del, confirm: e.target.value })} autoCapitalize="characters" autoComplete="off" className="h-11 text-base" /></Field>
            {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
            <Button type="submit" variant="destructive" className="h-11" disabled={busy || del.confirm.trim().toUpperCase() !== "DELETE" || !del.password}>{busy ? "Deleting…" : "Delete account forever"}</Button>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
