import { Printer } from "lucide-react";
import { useState } from "react";
import { useParams } from "react-router";
import { className, METHOD_NAMES, money, type PaymentMethod } from "@shared/domain";
import { api } from "../api";
import { useMe } from "../session";
import { ErrorNote, Field, fmtDate, Head, Load, Modal, onSubmit, phoneText, useAction, useGet } from "../ui/kit";

export default function Receipt() {
  const { id } = useParams();
  const { user, school } = useMe();
  const q = useGet(`/payments/${id}`);
  const p = q.data;
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState("");
  const { busy, error, run } = useAction();
  return (
    <Load q={q}>{p && <>
      <Head title={`Receipt ${String(p.receiptNo).padStart(5, "0")}`} back={[`/app/students/${p.studentId}`, p.name]}>
        <button className="btn primary" onClick={() => window.print()}><Printer size={18} aria-hidden />Print</button>
        {user.role === "admin" && !p.voided && <button className="btn danger" onClick={() => setVoiding(true)}>Void receipt</button>}</Head>
      <article className="card receipt"><div className="cloth" aria-hidden /><div className="in">
        <div className="card-head"><h2>{school.name}</h2><p>{[school.city, `${school.county} County`].filter(Boolean).join(", ")}</p>{school.phone && <p>{phoneText(school.phone)}</p>}</div>
        {p.voided && <p className="note bad" style={{ textAlign: "center" }}><strong>VOID</strong>: {p.voidReason}</p>}
        <p className="sum num" style={p.voided ? { textDecoration: "line-through" } : undefined}>{money(p.amount, p.currency)}</p>
        <dl><dt>Receipt number</dt><dd>{String(p.receiptNo).padStart(5, "0")}</dd><dt>Date</dt><dd>{fmtDate(p.paidOn)}</dd><dt>Student</dt><dd>{p.name} ({p.studentNo})</dd><dt>Class</dt><dd>{className(p)}, {p.year}</dd>
          <dt>Method</dt><dd>{METHOD_NAMES[p.method as PaymentMethod]}</dd>{p.reference && <><dt>Reference</dt><dd>{p.reference}</dd></>}
          {p.currency !== school.currency && <><dt>Exchange rate</dt><dd>L${p.rate / 100} to US$1</dd><dt>Credited</dt><dd>{money(p.credited, school.currency)}</dd></>}
          {!p.voided && <><dt>{p.balanceAfter < 0 ? "Credit after this" : "Balance after this"}</dt><dd>{money(Math.abs(p.balanceAfter), school.currency)}</dd></>}
          <dt>Received by</dt><dd>{p.receivedBy}</dd></dl>
      </div></article>
      {voiding && <Modal title="Void this receipt?" onClose={() => setVoiding(false)}><form className="stack" onSubmit={onSubmit(async () => { if (await run(() => api(`/payments/${id}/void`, "POST", { reason }), "Receipt voided.")) setVoiding(false); })}>
        <p>The payment stops counting toward the balance. The receipt stays on record, marked void. This cannot be undone.</p>
        <Field label="Reason"><input required maxLength={200} placeholder="Entered for the wrong student" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <ErrorNote>{error}</ErrorNote><button className="btn danger" disabled={busy}>Void receipt</button></form></Modal>}
    </>}</Load>
  );
}
