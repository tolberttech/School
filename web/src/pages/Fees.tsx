import { Search } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { className, levelName, METHOD_NAMES, money, type Currency, type PaymentMethod } from "@shared/domain";
import { api } from "../api";
import { useMe } from "../session";
import { Empty, ErrorNote, Field, fmtDate, Head, LevelOptions, Load, Modal, onSubmit, phoneText, toCents, today, useAction, useGet } from "../ui/kit";
import { PaymentForm } from "../ui/PaymentForm";

type Balance = { enrollmentId: string; studentId: string; studentNo: string; name: string; guardianName: string; guardianPhone: string; classId: string; level: number; section: string; billed: number; discount: number; paid: number; balance: number };
type Item = { id: string; name: string; amount: number; fromLevel: number; toLevel: number };
type Payment = { id: string; receiptNo: number; amount: number; currency: Currency; credited: number; method: PaymentMethod; reference: string; paidOn: string; voided: boolean; receivedBy: string | null; name: string };

function Balances() {
  const { school } = useMe();
  const q = useGet<Balance[]>("/fees/balances");
  const [text, setText] = useState("");
  const [cls, setCls] = useState("");
  const [owing, setOwing] = useState(true);
  const [limit, setLimit] = useState(60);
  const [pay, setPay] = useState<Balance | null>(null);
  const all = q.data ?? [];
  const t = text.toLowerCase();
  const rows = all.filter((b) => (!owing || b.balance > 0) && (!cls || b.classId === cls) && (!t || b.name.toLowerCase().includes(t) || b.studentNo.includes(t)));
  const sum = (k: "billed" | "discount" | "paid" | "balance") => all.reduce((n, b) => n + Math.max(0, b[k]), 0);
  const m = (c: number) => money(c, school.currency);
  const classes = [...new Map(all.map((b) => [b.classId, b])).values()];
  return (
    <Load q={q}><div className="stack">
      <dl className="figures">
        <div><dt>Expected this year</dt><dd>{m(sum("billed") - sum("discount"))}</dd><dd>{sum("discount") ? `after ${m(sum("discount"))} in discounts` : "no discounts given"}</dd></div>
        <div><dt>Collected</dt><dd>{m(sum("paid"))}</dd></div>
        <div><dt>Still owed</dt><dd>{m(sum("balance"))}</dd><dd>{all.filter((b) => b.balance > 0).length} students</dd></div></dl>
      <div className="row">
        <div className="grow" style={{ position: "relative", minWidth: 200 }}><Search size={18} aria-hidden style={{ position: "absolute", left: 12, top: 13, color: "var(--ink-2)" }} /><input className="input" type="search" aria-label="Find a student" placeholder="Name or number" style={{ paddingLeft: 38 }} value={text} onChange={(e) => setText(e.target.value)} /></div>
        <select className="input" style={{ width: "auto" }} aria-label="Class" value={cls} onChange={(e) => setCls(e.target.value)}><option value="">All classes</option>{classes.map((c) => <option key={c.classId} value={c.classId}>{className(c)}</option>)}</select>
        <label className="check"><input type="checkbox" checked={owing} onChange={(e) => setOwing(e.target.checked)} />Only those who owe</label></div>
      <div className="panel">{!rows.length ? <Empty title={all.length ? "Nobody matches" : "No students yet"}>{all.length ? "Change the search, or include students who have paid." : "Balances appear once students are enrolled."}</Empty> : <>
        <div className="table-wrap"><table><thead><tr><th>Student</th><th className="hide-s">Guardian</th><th className="r hide-s">Paid</th><th className="r">Balance</th><th><span className="sr">Action</span></th></tr></thead>
          <tbody>{rows.slice(0, limit).map((b) => (
            <tr key={b.enrollmentId}><td><Link className="main" to={`/app/students/${b.studentId}`}>{b.name}</Link><span className="sub">{className(b)}</span></td>
              <td className="hide-s">{b.guardianName}{b.guardianPhone && <span className="sub num">{phoneText(b.guardianPhone)}</span>}</td><td className="r hide-s">{m(b.paid)}</td>
              <td className="r"><strong>{b.balance < 0 ? `${m(-b.balance)} credit` : b.balance === 0 ? "Paid" : m(b.balance)}</strong></td>
              <td className="r"><button className="btn" onClick={() => setPay(b)} aria-label={`Record payment from ${b.name}`}>Pay</button></td></tr>
          ))}</tbody></table></div>
        {rows.length > limit && <div className="savebar"><span className="muted">Showing {limit} of {rows.length}</span><button className="btn" onClick={() => setLimit(limit + 100)}>Show more</button></div>}</>}</div>
      {pay && <Modal title={`Payment from ${pay.name}`} onClose={() => setPay(null)}><PaymentForm enrollmentId={pay.enrollmentId} balance={pay.balance} /></Modal>}
    </div></Load>
  );
}

function Payments() {
  const [r, setR] = useState({ from: `${today().slice(0, 8)}01`, to: today() });
  const q = useGet<Payment[]>(r.from && r.to ? `/payments?from=${r.from}&to=${r.to}` : null);
  const live = q.data?.filter((p) => !p.voided) ?? [];
  const totals = [...live.reduce((t, p) => t.set(`${p.method}|${p.currency}`, (t.get(`${p.method}|${p.currency}`) ?? 0) + p.amount), new Map<string, number>())].sort();
  return (
    <div className="stack">
      <div className="grid-2" style={{ maxWidth: 460 }}><Field label="From"><input type="date" value={r.from} onChange={(e) => setR({ ...r, from: e.target.value })} /></Field><Field label="To"><input type="date" value={r.to} onChange={(e) => setR({ ...r, to: e.target.value })} /></Field></div>
      <Load q={q}>{totals.length > 0 && <dl className="figures">{totals.map(([k, v]) => { const [m, c] = k.split("|") as [PaymentMethod, Currency]; return <div key={k}><dt>{METHOD_NAMES[m]}</dt><dd style={{ fontSize: "1.375rem" }}>{money(v, c)}</dd></div>; })}</dl>}
        <div className="panel">{!q.data?.length ? <Empty title="No payments in these dates" /> : <div className="table-wrap"><table>
          <thead><tr><th>Receipt</th><th>Student</th><th className="hide-s">Date</th><th className="hide-s">Method</th><th className="hide-s">Received by</th><th className="r">Amount</th></tr></thead>
          <tbody>{q.data.map((p) => <tr key={p.id}><td><Link className="main num" to={`/app/receipts/${p.id}`}>{String(p.receiptNo).padStart(5, "0")}</Link>{p.voided && <span className="sub"><span className="tag bad">Void</span></span>}</td><td>{p.name}</td><td className="hide-s nowrap">{fmtDate(p.paidOn)}</td>
            <td className="hide-s">{METHOD_NAMES[p.method]}{p.reference && <span className="sub num">{p.reference}</span>}</td><td className="hide-s">{p.receivedBy}</td><td className="r" style={p.voided ? { textDecoration: "line-through" } : undefined}>{money(p.amount, p.currency)}</td></tr>)}</tbody></table></div>}</div></Load>
    </div>
  );
}

function Schedule() {
  const { school } = useMe();
  const q = useGet<Item[]>("/fees/items");
  const [edit, setEdit] = useState<null | { id?: string; name: string; amount: string; fromLevel: number; toLevel: number }>(null);
  const { busy, error, setError, run } = useAction();
  const open = (i?: Item) => { setError(""); setEdit(i ? { ...i, amount: String(i.amount / 100) } : { name: "", amount: "", fromLevel: 1, toLevel: 15 }); };
  return (
    <Load q={q}><div className="stack">
      <p className="muted">Each fee is charged once for the year to every student in the grades it covers.</p>
      <div className="panel">{!q.data?.length ? <Empty title="No fees set for this year" action={<button className="btn primary" onClick={() => open()}>Add a fee</button>} /> : <div className="table-wrap"><table><thead><tr><th>Fee</th><th>Grades</th><th className="r">Amount</th><th><span className="sr">Edit</span></th></tr></thead>
        <tbody>{q.data.map((i) => <tr key={i.id}><td><strong>{i.name}</strong></td><td>{i.fromLevel === i.toLevel ? levelName(i.fromLevel) : `${levelName(i.fromLevel)} to ${levelName(i.toLevel)}`}</td><td className="r">{money(i.amount, school.currency)}</td><td className="r"><button className="btn" onClick={() => open(i)} aria-label={`Edit ${i.name}`}>Edit</button></td></tr>)}</tbody></table></div>}</div>
      {!!q.data?.length && <div><button className="btn primary" onClick={() => open()}>Add a fee</button></div>}
      {edit && <Modal title={edit.id ? "Edit fee" : "Add a fee"} onClose={() => setEdit(null)}><form className="stack" onSubmit={onSubmit(async () => {
        const { id, ...f } = edit; const amount = toCents(f.amount);
        if (!(amount > 0)) return setError("Enter an amount, like 150.");
        if (await run(() => api(`/fees/items${id ? `/${id}` : ""}`, id ? "PUT" : "POST", { name: f.name, amount, fromLevel: f.fromLevel, toLevel: f.toLevel }), "Fee saved.")) setEdit(null);
      })}>
        <Field label="Name"><input required maxLength={60} placeholder="Tuition" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
        <Field label={`Amount for the year (${school.currency === "USD" ? "US$" : "L$"})`}><input required inputMode="decimal" value={edit.amount} onChange={(e) => setEdit({ ...edit, amount: e.target.value })} /></Field>
        <div className="grid-2"><Field label="From"><select value={edit.fromLevel} onChange={(e) => setEdit({ ...edit, fromLevel: Number(e.target.value) })}><LevelOptions /></select></Field><Field label="To"><select value={edit.toLevel} onChange={(e) => setEdit({ ...edit, toLevel: Number(e.target.value) })}><LevelOptions /></select></Field></div>
        {edit.id && <p className="note warn">Changes apply to every student in these grades straight away, including their balances.</p>}
        <ErrorNote>{error}</ErrorNote>
        <div className="actions"><button className="btn primary" disabled={busy}>Save fee</button>{edit.id && <button type="button" className="btn danger" disabled={busy} onClick={async () => { if (confirm(`Remove "${edit.name}" from every student's bill?`) && await run(() => api(`/fees/items/${edit.id}`, "DELETE"), "Fee removed.")) setEdit(null); }}>Remove fee</button>}</div></form></Modal>}
    </div></Load>
  );
}

export default function Fees() {
  const [params] = useSearchParams();
  const tab = params.get("tab") ?? "balances";
  return (
    <><Head title="Fees" />
      <nav className="tabs" aria-label="Fees" style={{ marginBottom: 20 }}>{[["balances", "Balances"], ["payments", "Payments"], ["schedule", "Fee schedule"]].map(([k, l]) => <Link key={k} to={`/app/fees?tab=${k}`} className={tab === k ? "active" : ""} aria-current={tab === k ? "page" : undefined}>{l}</Link>)}</nav>
      {tab === "payments" ? <Payments /> : tab === "schedule" ? <Schedule /> : <Balances />}</>
  );
}
