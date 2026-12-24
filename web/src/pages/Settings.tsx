import { useState } from "react";
import { Link } from "react-router";
import { COUNTIES, TERM_NAMES, TERMS, type Term } from "@shared/domain";
import { api } from "../api";
import { useMe, useSession } from "../session";
import { ErrorNote, Field, Head, Modal, onSubmit, toCents, toast, useAction } from "../ui/kit";

function SchoolPanel() {
  const { school } = useMe();
  const { refresh } = useSession();
  const { name, county, city, phone, email, motto, principal } = school;
  const [f, setF] = useState({ name, county, city, phone, email, motto, principal, passMark: String(school.passMark), examWeight: String(school.examWeight), rate: String(school.rate / 100) });
  const { busy, error, setError, run } = useAction();
  const on = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });
  return (
    <section className="panel"><header><h2>School</h2></header><form className="body stack" onSubmit={onSubmit(() => {
      const rate = toCents(f.rate);
      if (!(rate >= 100)) return setError("Enter the exchange rate, like 190.");
      return run(async () => { await api("/school", "PATCH", { ...f, passMark: Number(f.passMark), examWeight: Number(f.examWeight), rate }); await refresh(); }, "School details saved.");
    })}>
      <Field label="School name"><input required maxLength={120} {...on("name")} /></Field>
      <div className="grid-2"><Field label="County"><select {...on("county")}>{COUNTIES.map((c) => <option key={c}>{c}</option>)}</select></Field><Field label="City or town"><input maxLength={80} {...on("city")} /></Field>
        <Field label="Principal"><input maxLength={100} {...on("principal")} /></Field><Field label="Office phone"><input type="tel" maxLength={40} {...on("phone")} /></Field>
        <Field label="Office email"><input type="email" maxLength={120} {...on("email")} /></Field><Field label="Motto"><input maxLength={160} {...on("motto")} /></Field></div>
      <div className="grid-2"><Field label="Pass mark"><input type="number" required min={1} max={100} {...on("passMark")} /></Field><Field label="Exam counts for (%)" hint="Changing this recalculates every average, past years included."><input type="number" required min={0} max={100} {...on("examWeight")} /></Field>
        <Field label="L$ to US$1" hint="Used for new payments. Old receipts keep their own rate."><input required inputMode="decimal" {...on("rate")} /></Field></div>
      <ErrorNote>{error}</ErrorNote><div><button className="btn primary" disabled={busy}>Save school details</button></div></form></section>
  );
}

function YearPanel() {
  const { year } = useMe();
  const { refresh } = useSession();
  const { busy, error, run } = useAction();
  const [f, setF] = useState({ startsOn: year!.startsOn, endsOn: year!.endsOn });
  const [next, setNext] = useState<null | { name: string; startsOn: string; endsOn: string }>(null);
  const flip = (t: Term) => {
    const openTerms = TERMS.filter((x) => (x === t ? !year!.openTerms.includes(x) : year!.openTerms.includes(x)));
    return run(async () => { await api(`/years/${year!.id}`, "PATCH", { openTerms }); await refresh(); }, `${TERM_NAMES[t]} ${openTerms.includes(t) ? "opened" : "closed"}.`);
  };
  const start = () => { const y = Number(year!.startsOn.slice(0, 4)) + 1; setNext({ name: `${y}/${y + 1}`, startsOn: `${y}-09-01`, endsOn: `${y + 1}-06-30` }); };
  return (
    <section className="panel"><header><h2>Academic year {year!.name}</h2></header><div className="body stack">
      <fieldset><legend className="legend">Teachers can enter marks for</legend><div className="grid-2" style={{ gap: 0, marginTop: 6 }}>{TERMS.map((t) => (
        <label className="check" key={t}><input type="checkbox" disabled={busy} checked={year!.openTerms.includes(t)} onChange={() => void flip(t)} />{TERM_NAMES[t]}</label>))}</div></fieldset>
      <form className="stack" onSubmit={onSubmit(() => run(async () => { await api(`/years/${year!.id}`, "PATCH", f); await refresh(); }, "Dates saved."))}>
        <div className="grid-2"><Field label="First day"><input type="date" required value={f.startsOn} onChange={(e) => setF({ ...f, startsOn: e.target.value })} /></Field><Field label="Last day"><input type="date" required value={f.endsOn} onChange={(e) => setF({ ...f, endsOn: e.target.value })} /></Field></div>
        {!next && <ErrorNote>{error}</ErrorNote>}
        <div className="actions"><button className="btn" disabled={busy}>Save dates</button><button type="button" className="btn" onClick={start}>Open the next year</button></div></form>
      {next && <Modal title="Open the next academic year" onClose={() => setNext(null)}><form className="stack" onSubmit={onSubmit(async () => { if (await run(async () => { await api("/years", "POST", next); await refresh(); })) { setNext(null); toast(`${next.name} is open. Place last year's students from Classes.`); } })}>
        <p>Do this once final marks for {year!.name} are in. Classes, subjects, teachers and fees are copied. Students are not moved until you place each class. You cannot return to {year!.name} as the working year.</p>
        <Field label="Name"><input required maxLength={20} value={next.name} onChange={(e) => setNext({ ...next, name: e.target.value })} /></Field>
        <div className="grid-2"><Field label="First day"><input type="date" required value={next.startsOn} onChange={(e) => setNext({ ...next, startsOn: e.target.value })} /></Field><Field label="Last day"><input type="date" required value={next.endsOn} onChange={(e) => setNext({ ...next, endsOn: e.target.value })} /></Field></div>
        <ErrorNote>{error}</ErrorNote><button className="btn primary" disabled={busy}>Open {next.name}</button></form></Modal>}
      <p className="muted small">Placing students for a new year? Go to <Link to="/app/classes">Classes</Link> and choose the past year.</p>
    </div></section>
  );
}

function PasswordPanel() {
  const [f, setF] = useState({ current: "", next: "" });
  const { busy, error, run } = useAction();
  return (
    <section className="panel"><header><h2>Your password</h2></header><form className="body stack" onSubmit={onSubmit(async () => { if (await run(() => api("/auth/password", "POST", f), "Password changed. Other devices are signed out.")) setF({ current: "", next: "" }); })}>
      <div className="grid-2"><Field label="Current password"><input type="password" required autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></Field>
        <Field label="New password" hint="At least 8 characters."><input type="password" required minLength={8} autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></Field></div>
      <ErrorNote>{error}</ErrorNote><div><button className="btn" disabled={busy}>Change password</button></div></form></section>
  );
}

export default function Settings() {
  const { user, year } = useMe();
  return <><Head title="Settings" /><div className="stack" style={{ maxWidth: 760 }}>{user.role === "admin" && <><YearPanel key={year!.id} /><SchoolPanel /></>}<PasswordPanel /></div></>;
}
