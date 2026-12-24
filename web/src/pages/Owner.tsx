import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { PRODUCT_NAME } from "@shared/domain";
import { api, ApiError } from "../api";
import { Empty, ErrorNote, Field, fmtDate, Head, Load, onSubmit, phoneText, toast, useAction, useGet } from "../ui/kit";

type Invite = { id: string; code: string; note: string; createdAt?: string };
type School = {
  id: string; name: string; county: string; city: string; joined: string; ready: boolean; students: number; staff: number;
  lastSignIn: string | null; admin: string | null; contact: string | null; invite: string | null;
};
const day = (t: string) => fmtDate(t.slice(0, 10));

function ago(t: string | null) {
  if (!t) return "Not recorded";
  const days = Math.floor((Date.now() - new Date(t.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00")).getTime()) / 864e5);
  return days < 1 ? "Today" : days === 1 ? "Yesterday" : days < 30 ? `${days} days ago` : day(t);
}

function Share({ i }: { i: Invite }) {
  const copy = async (text: string, done: string) => {
    try { await navigator.clipboard.writeText(text); toast(done); }
    catch { toast("Could not copy. Press and hold the code to select it.", true); }
  };
  return <>
    <button className="btn" onClick={() => void copy(i.code, "Code copied.")} aria-label={`Copy code for ${i.note}`}>Copy code</button>
    <button className="btn" onClick={() => void copy(`${location.origin}/signup?code=${i.code}`, "Link copied.")} aria-label={`Copy link for ${i.note}`}>Copy link</button>
  </>;
}

function SignIn() {
  const [password, setPassword] = useState("");
  const { busy, error, run } = useAction();
  return (
    <form className="panel" style={{ maxWidth: 420, margin: "48px auto" }} onSubmit={onSubmit(() => run(() => api("/owner/login", "POST", { password })))}>
      <div className="body stack" style={{ paddingTop: 24 }}>
        <h1>Owner's page</h1>
        <p className="muted">For the person who runs {PRODUCT_NAME}. Schools <Link to="/login">sign in here</Link>.</p>
        <Field label="Owner password"><input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <ErrorNote>{error}</ErrorNote>
        <button className="btn primary wide" disabled={busy}>Sign in</button>
      </div>
    </form>
  );
}

function Panel({ d }: { d: { schools: School[]; invites: Invite[] } }) {
  const [note, setNote] = useState("");
  const [made, setMade] = useState<Invite | null>(null);
  const { busy, error, run } = useAction();
  const waiting = d.invites.filter((i) => i.id !== made?.id);
  return (
    <div className="stack" style={{ gap: 24 }}>
      <dl className="figures">
        <div><dt>Schools</dt><dd>{d.schools.length}</dd></div>
        <div><dt>Students</dt><dd>{d.schools.reduce((n, s) => n + s.students, 0).toLocaleString("en-US")}</dd></div>
        <div><dt>Codes not used yet</dt><dd>{d.invites.length}</dd></div>
      </dl>
      <section className="panel"><header><h2>Invite a school</h2></header>
        <div className="body stack">
          <form style={{ display: "flex", gap: 12, alignItems: "end", flexWrap: "wrap" }} onSubmit={onSubmit(() => run(async () => {
            setMade(await api<Invite>("/owner/invites", "POST", { note })); setNote("");
          }))}>
            <div style={{ flex: "1 1 240px", maxWidth: 420 }}><Field label="Who is it for?"><input required maxLength={100} placeholder="School or contact name" value={note} onChange={(e) => setNote(e.target.value)} /></Field></div>
            <button className="btn primary" disabled={busy}>Make a code</button>
          </form>
          <ErrorNote>{error}</ErrorNote>
          {made && d.invites.some((i) => i.id === made.id) && (
            <div className="note row between"><div>Code for {made.note}, good for one school<strong className="num" style={{ display: "block", fontSize: "1.375rem", userSelect: "all" }}>{made.code}</strong></div>
              <div className="row"><Share i={made} /></div></div>
          )}
        </div>
        {waiting.length > 0 && <><header><h3>Waiting to be used</h3></header><ul className="list">{waiting.map((i) => (
          <li key={i.id} style={{ flexWrap: "wrap" }}><span style={{ flex: "1 1 200px" }}><strong>{i.note}</strong><span className="small muted num" style={{ display: "block", userSelect: "all" }}>{i.code}</span></span>
            <span className="row"><Share i={i} /><button className="btn danger" disabled={busy} aria-label={`Cancel code for ${i.note}`}
              onClick={() => { if (confirm(`Cancel the code for ${i.note}?`)) void run(() => api(`/owner/invites/${i.id}`, "DELETE"), "Code cancelled."); }}>Cancel</button></span></li>
        ))}</ul></>}
      </section>
      <section className="panel"><header><h2>Schools</h2></header>
        {!d.schools.length ? <Empty title="No schools yet">Make a code above and send it to your first school.</Empty> : (
          <div className="table-wrap"><table>
            <thead><tr><th>School</th><th className="hide-s">Administrator</th><th className="r">Students</th><th className="r hide-s">Staff</th><th className="hide-s">Joined</th><th>Last sign-in</th></tr></thead>
            <tbody>{d.schools.map((s) => (
              <tr key={s.id}><td><strong>{s.name}</strong>{!s.ready && <> <span className="tag warn">Setup not finished</span></>}<span className="sub">{[s.city, s.county].filter(Boolean).join(", ")}{s.invite && ` · Code for ${s.invite}`}</span></td>
                <td className="hide-s">{s.admin}{s.contact && <span className="sub num">{phoneText(s.contact)}</span>}</td>
                <td className="r">{s.students.toLocaleString("en-US")}</td><td className="r hide-s">{s.staff}</td><td className="hide-s nowrap">{day(s.joined)}</td><td>{ago(s.lastSignIn)}</td></tr>
            ))}</tbody></table></div>
        )}
      </section>
    </div>
  );
}

export default function Owner() {
  const q = useGet("/owner");
  const qc = useQueryClient();
  const out = q.error instanceof ApiError && q.error.status === 401;
  return (
    <><div className="cloth" aria-hidden />
      <main className="page" style={{ margin: "0 auto" }}>
        {out ? <SignIn /> : <>
          <Head title="Owner's page"><button className="btn" onClick={async () => {
            try { await api("/owner/logout", "POST", {}); await qc.resetQueries({ queryKey: ["/owner"] }); } catch (e) { toast((e as Error).message, true); }
          }}>Sign out</button></Head>
          <Load q={q}><Panel d={q.data} /></Load></>}
      </main></>
  );
}
