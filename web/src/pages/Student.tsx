import { useState } from "react";
import { Link, useParams } from "react-router";
import { className, METHOD_NAMES, money, type Currency, type PaymentMethod } from "@shared/domain";
import { api } from "../api";
import { useMe } from "../session";
import { ErrorNote, Field, fmtDate, Head, Load, Modal, onSubmit, phoneText, toCents, useAction, useGet } from "../ui/kit";
import { PaymentForm } from "../ui/PaymentForm";

type Account = {
  charges: { id: string; name: string; amount: number }[]; discount: number; discountNote: string; billed: number; paid: number; balance: number;
  payments: { id: string; receiptNo: number; amount: number; currency: Currency; credited: number; method: PaymentMethod; paidOn: string; voidedAt: string | null }[];
};

function AccountPanel({ enrollmentId, name }: { enrollmentId: string; name: string }) {
  const { school } = useMe();
  const q = useGet<Account>(`/fees/account/${enrollmentId}`);
  const [open, setOpen] = useState<"" | "pay" | "discount">("");
  const [disc, setDisc] = useState({ amount: "", note: "" });
  const { busy, error, setError, run } = useAction();
  const a = q.data;
  const m = (c: number) => money(c, school.currency);
  return (
    <Load q={q}>{a && <section className="panel">
      <header><h2>Fees this year</h2><button className="btn primary" onClick={() => setOpen("pay")}>Record payment</button></header>
      <div className="body stack">
        <table><tbody>
          {a.charges.map((c) => <tr key={c.id}><td style={{ paddingLeft: 0 }}>{c.name}</td><td className="r" style={{ paddingRight: 0 }}>{m(c.amount)}</td></tr>)}
          {a.discount > 0 && <tr><td style={{ paddingLeft: 0 }}>Discount: {a.discountNote}</td><td className="r" style={{ paddingRight: 0 }}>{m(-a.discount)}</td></tr>}
          <tr><td style={{ paddingLeft: 0 }}>Paid</td><td className="r" style={{ paddingRight: 0 }}>{m(-a.paid)}</td></tr>
          <tr><td style={{ paddingLeft: 0 }}><strong>{a.balance < 0 ? "Credit" : "Balance"}</strong></td><td className="r" style={{ paddingRight: 0 }}><strong style={{ fontSize: "1.25rem" }}>{m(Math.abs(a.balance))}</strong></td></tr>
        </tbody></table>
        <div><button className="btn" onClick={() => { setDisc({ amount: a.discount ? String(a.discount / 100) : "", note: a.discountNote }); setError(""); setOpen("discount"); }}>{a.discount ? "Change discount" : "Add a discount"}</button></div>
      </div>
      {a.payments.length > 0 && <><header><h3>Payments</h3></header><ul className="list">{a.payments.map((p) => (
        <li key={p.id}><span className="grow"><Link to={`/app/receipts/${p.id}`}>Receipt {String(p.receiptNo).padStart(5, "0")}</Link>{p.voidedAt && <> <span className="tag bad">Void</span></>}<span className="small muted" style={{ display: "block" }}>{fmtDate(p.paidOn)} · {METHOD_NAMES[p.method]}</span></span>
          <span className="num r" style={p.voidedAt ? { textDecoration: "line-through" } : undefined}>{money(p.amount, p.currency)}{p.currency !== school.currency && <span className="small muted" style={{ display: "block" }}>{m(p.credited)}</span>}</span></li>
      ))}</ul></>}
      {open === "pay" && <Modal title={`Payment from ${name}`} onClose={() => setOpen("")}><PaymentForm enrollmentId={enrollmentId} balance={a.balance} /></Modal>}
      {open === "discount" && <Modal title="Discount or scholarship" onClose={() => setOpen("")}>
        <form className="stack" onSubmit={onSubmit(async () => {
          const c = disc.amount.trim() ? toCents(disc.amount) : 0;
          if (isNaN(c)) return setError("Enter an amount, like 50.");
          if (await run(() => api(`/enrollments/${enrollmentId}/discount`, "PATCH", { discount: c, discountNote: disc.note }), "Discount saved.")) setOpen("");
        })}>
          <Field label={`Amount for the year (${school.currency === "USD" ? "US$" : "L$"})`} hint="Leave blank to remove the discount."><input inputMode="decimal" value={disc.amount} onChange={(e) => setDisc({ ...disc, amount: e.target.value })} /></Field>
          <Field label="Reason"><input maxLength={120} placeholder="Staff child, scholarship" value={disc.note} onChange={(e) => setDisc({ ...disc, note: e.target.value })} /></Field>
          <ErrorNote>{error}</ErrorNote><button className="btn primary" disabled={busy}>Save discount</button>
        </form></Modal>}
    </section>}</Load>
  );
}

export default function Student() {
  const { id } = useParams();
  const { user } = useMe();
  const q = useGet(`/students/${id}`);
  const s = q.data?.student;
  const history: any[] = q.data?.history ?? [];
  const now = history.find((h) => h.isCurrent);
  const att = q.data?.attendance ?? {};
  const days = Object.values(att as Record<string, number>).reduce((a, b) => a + b, 0);
  const edits = user.role === "admin" || user.role === "registrar";
  const age = s?.birthDate ? Math.floor((Date.now() - Date.parse(s.birthDate)) / 31_557_600_000) : null;
  return (
    <Load q={q}>{s && <>
      <Head back={["/app/students", "Students"]} title={[s.firstName, s.middleName, s.lastName].filter(Boolean).join(" ")}
        sub={<>Number {s.studentNo} · {now ? className(now) : "Not placed in a class this year"}{s.status !== "active" && <> · <span className="tag off">{s.status === "withdrawn" ? "Withdrawn" : "Graduated"}</span></>}</>}>
        {edits && <Link className="btn" to={`/app/students/${id}/edit`}>Edit</Link>}
      </Head>
      <div className="dash" style={{ marginTop: 0 }}>
        <div>
          {now && (user.role === "admin" || user.role === "bursar") && <AccountPanel enrollmentId={now.enrollmentId} name={s.firstName} />}
          {user.role !== "bursar" && <section className="panel"><header><h2>Attendance this year</h2></header>
            {days ? <dl className="body" style={{ display: "flex", gap: 32, flexWrap: "wrap" }}>{[["Present", "present"], ["Absent", "absent"], ["Late", "late"], ["Excused", "excused"]].map(([l, k]) => (
              <div key={k}><dt className="small muted">{l}</dt><dd className={k === "absent" && att.absent ? "fail" : ""} style={{ fontSize: "1.5rem", fontWeight: 700 }}>{att[k!] ?? 0}</dd></div>
            ))}</dl> : <p className="body muted">No roll has been taken yet.</p>}</section>}
        </div>
        <div>
          <section className="panel"><header><h2>Guardian</h2></header><div className="body">
            {s.guardianName || s.guardianPhone ? <dl className="kv"><dt>Name</dt><dd>{s.guardianName || "Not given"}{s.guardianRelation && ` (${s.guardianRelation})`}</dd>
              <dt>Phone</dt><dd>{s.guardianPhone ? <a href={`tel:${s.guardianPhone}`}>{phoneText(s.guardianPhone)}</a> : "Not given"}</dd></dl> : <p className="muted">No guardian recorded.</p>}</div></section>
          <section className="panel"><header><h2>Details</h2></header><div className="body"><dl className="kv">
            <dt>Sex</dt><dd>{s.sex === "F" ? "Girl" : "Boy"}</dd>
            <dt>Born</dt><dd>{s.birthDate ? `${fmtDate(s.birthDate)} (${age} years)` : "Not given"}</dd>
            <dt>Home</dt><dd>{[s.address, s.county].filter(Boolean).join(", ") || "Not given"}</dd></dl></div></section>
          {user.role !== "bursar" && <section className="panel"><header><h2>Classes</h2></header><ul className="list">{[...history].reverse().map((h) => (
            <li key={h.enrollmentId}><span className="grow">{h.year}<span className="small muted" style={{ display: "block" }}>{className(h)}</span></span>
              {edits && <Link to={`/app/reports?class=${h.classId}&student=${id}`}>Report card</Link>}</li>
          ))}</ul></section>}
        </div>
      </div>
    </>}</Load>
  );
}
