import { useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { COUNTIES, PRODUCT_NAME } from "@shared/domain";
import { api } from "../api";
import { useSession, type Me } from "../session";
import { ErrorNote, Field, Load, onSubmit, useAction, useGet } from "../ui/kit";

function Frame({ line, children }: { line: string; children: ReactNode }) {
  return (
    <div className="auth">
      <aside className="panel-side on-blue"><Link className="brand" to="/"><img src="/icon.svg" alt="" />{PRODUCT_NAME}</Link><p className="big">{line}</p><p className="small">School records for Liberia</p></aside>
      <main>{children}</main>
    </div>
  );
}

export function Login() {
  const [f, set] = useState({ identifier: "", password: "" });
  const { enter } = useSession();
  const { busy, error, run } = useAction();
  const nav = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from;
  return (
    <Frame line="Today's roll is waiting.">
      <form className="stack" onSubmit={onSubmit(() => run(async () => { enter(await api<Me>("/auth/login", "POST", f)); nav(from ?? "/app", { replace: true }); }))}>
        <h1>Sign in</h1>
        <Field label="Phone or email"><input autoComplete="username" required value={f.identifier} onChange={(e) => set({ ...f, identifier: e.target.value })} /></Field>
        <Field label="Password" hint="Forgotten it? Your school's administrator can give you a new one."><input type="password" autoComplete="current-password" required value={f.password} onChange={(e) => set({ ...f, password: e.target.value })} /></Field>
        <ErrorNote>{error}</ErrorNote>
        <button className="btn primary wide" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        <p className="muted">New here? <Link to="/signup">Set up your school</Link></p>
      </form>
    </Frame>
  );
}

export function Signup() {
  const [f, set] = useState({ schoolName: "", county: "", name: "", identifier: "", password: "", inviteCode: useSearchParams()[0].get("code") ?? "" });
  const q = useGet<{ mode: "open" | "invite" | "closed" }>("/auth/signup");
  const { enter } = useSession();
  const { busy, error, run } = useAction();
  const nav = useNavigate();
  const on = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => set({ ...f, [k]: e.target.value }) });
  return (
    <Frame line="Start with the school's name. The rest takes five short steps.">
      <Load q={q}>{q.data?.mode === "closed" ? (
        <div className="stack" style={{ width: "min(400px, 100%)" }}><h1>Sign-up is closed</h1><p className="muted">New schools cannot join at the moment. If your school already uses {PRODUCT_NAME}, sign in as usual.</p><Link className="btn primary" to="/login">Sign in</Link></div>
      ) : <form className="stack" onSubmit={onSubmit(() => run(async () => { enter(await api<Me>("/auth/signup", "POST", f)); nav("/setup", { replace: true }); }))}>
        <h1>Set up your school</h1>
        {q.data?.mode === "invite" && <Field label="Invite code" hint="From the person who invited your school."><input required autoComplete="off" autoCapitalize="characters" maxLength={80} {...on("inviteCode")} /></Field>}
        <Field label="School name"><input required maxLength={120} {...on("schoolName")} /></Field>
        <Field label="County"><select required {...on("county")}><option value="" disabled>Choose a county</option>{COUNTIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Your name"><input required autoComplete="name" maxLength={100} {...on("name")} /></Field>
        <Field label="Your phone or email" hint="You will sign in with this."><input required autoComplete="username" placeholder="0770 123 456" {...on("identifier")} /></Field>
        <Field label="Password" hint="At least 8 characters."><input required type="password" minLength={8} autoComplete="new-password" {...on("password")} /></Field>
        <ErrorNote>{error}</ErrorNote>
        <button className="btn primary wide" disabled={busy}>{busy ? "Creating…" : "Create school"}</button>
        <p className="muted">Already set up? <Link to="/login">Sign in</Link></p>
      </form>}</Load>
    </Frame>
  );
}

export function NewPassword() {
  const [f, set] = useState({ current: "", next: "" });
  const { refresh, leave } = useSession();
  const { busy, error, run } = useAction();
  return (
    <Frame line="Choose a password only you know.">
      <form className="stack" onSubmit={onSubmit(() => run(async () => { await api("/auth/password", "POST", f); await refresh(); }))}>
        <h1>Choose your password</h1>
        <p className="muted">You signed in with a temporary password. Replace it to continue.</p>
        <Field label="Temporary password"><input type="password" autoComplete="current-password" required value={f.current} onChange={(e) => set({ ...f, current: e.target.value })} /></Field>
        <Field label="New password" hint="At least 8 characters."><input type="password" autoComplete="new-password" minLength={8} required value={f.next} onChange={(e) => set({ ...f, next: e.target.value })} /></Field>
        <ErrorNote>{error}</ErrorNote>
        <button className="btn primary wide" disabled={busy}>Save password</button>
        <button type="button" className="btn clear" onClick={() => void run(leave)}>Sign out</button>
      </form>
    </Frame>
  );
}
