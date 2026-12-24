import { useState } from "react";
import { useNavigate } from "react-router";
import { convert, METHOD_NAMES, money, PAYMENT_METHODS, type Currency, type PaymentMethod } from "@shared/domain";
import { api } from "../api";
import { useMe } from "../session";
import { ErrorNote, Field, onSubmit, Segmented, toCents, today, useAction } from "./kit";

// randomUUID needs https; the fallback keeps payments working on a school's own local network.
const newKey = () => crypto.randomUUID?.() ?? "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
  (+c ^ (crypto.getRandomValues(new Uint8Array(1))[0]! & (15 >> (+c / 4)))).toString(16));

export function PaymentForm({ enrollmentId, balance }: { enrollmentId: string; balance: number }) {
  const { school } = useMe();
  const nav = useNavigate();
  const [f, setF] = useState({ amount: "", currency: school.currency as Currency, rate: String(school.rate / 100), method: "cash" as PaymentMethod, reference: "", paidOn: today() });
  // One key for this form: pressing the button again after a dropped connection cannot take the money twice.
  const [clientKey] = useState(newKey);
  const { busy, error, setError, run } = useAction();
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const cents = toCents(f.amount), rate = toCents(f.rate);
  const credit = cents > 0 && rate >= 100 ? convert(cents, f.currency, school.currency, rate) : null;
  const after = credit == null ? null : balance - credit;
  return (
    <form className="stack" onSubmit={onSubmit(async () => {
      if (!(cents > 0)) return setError("Enter the amount received, like 2,500.");
      if (!(rate >= 100)) return setError("Enter the exchange rate, like 190.");
      let id = "";
      if (await run(async () => { id = (await api("/payments", "POST", { ...f, enrollmentId, amount: cents, rate, clientKey })).id; }, "Payment recorded.")) nav(`/app/receipts/${id}`);
    })}>
      <p>{balance > 0 ? <>Balance due: <strong>{money(balance, school.currency)}</strong></> : balance === 0 ? "Nothing is due." : <>Already in credit by {money(-balance, school.currency)}.</>}</p>
      <Segmented label="Paid in" value={f.currency} options={[["LRD", "Liberian dollars"], ["USD", "US dollars"]]} onChange={(currency) => set({ currency })} />
      <div className="grid-2">
        <Field label="Amount received"><input required autoFocus inputMode="decimal" autoComplete="off" value={f.amount} onChange={(e) => set({ amount: e.target.value })} /></Field>
        {f.currency !== school.currency && <Field label="L$ to US$1 today"><input required inputMode="decimal" value={f.rate} onChange={(e) => set({ rate: e.target.value })} /></Field>}
      </div>
      <div className="grid-2">
        <Field label="Method"><select value={f.method} onChange={(e) => set({ method: e.target.value as PaymentMethod })}>{PAYMENT_METHODS.map((m) => <option key={m} value={m}>{METHOD_NAMES[m]}</option>)}</select></Field>
        <Field label="Date paid"><input required type="date" max={today()} value={f.paidOn} onChange={(e) => set({ paidOn: e.target.value })} /></Field>
      </div>
      {f.method !== "cash" && <Field label={f.method === "bank" ? "Deposit slip number" : "Transaction number"}><input required maxLength={80} value={f.reference} onChange={(e) => set({ reference: e.target.value })} /></Field>}
      {credit != null && <p className="note" role="status">Credits <strong>{money(credit, school.currency)}</strong>. {after! > 0 ? `${money(after!, school.currency)} still due.` : after === 0 ? "Paid in full." : `That is ${money(-after!, school.currency)} more than is due, kept as credit.`}</p>}
      <ErrorNote>{error}</ErrorNote>
      <button className="btn primary wide" disabled={busy}>{busy ? "Recording…" : "Record payment"}</button>
    </form>
  );
}
