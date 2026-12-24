import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, X } from "lucide-react";
import {
  cloneElement, useEffect, useId, useRef, useState, useSyncExternalStore,
  type FormEvent, type ReactElement, type ReactNode,
} from "react";
import { Link } from "react-router";
import { LEVELS } from "@shared/domain";
import { api } from "../api";

export const fmtDate = (d: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...opts });
export const today = () => new Date().toISOString().slice(0, 10);
export const phoneText = (p: string) => p.replace(/^\+231(\d{2,3})(\d{3})(\d{3})$/, "0$1 $2 $3");

/** Text typed as "1,250.50" to whole cents; NaN when it is not an amount. */
export const toCents = (v: string) => {
  const s = v.replace(/[,\s]/g, "");
  return /^\d+(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : NaN;
};

export function useGet<T = any>(path: string | null) {
  return useQuery<T, Error>({ queryKey: [path], queryFn: () => api<T>(path!), enabled: path != null });
}

/** Runs a save: tracks progress, shows the error, refreshes what is on screen. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const qc = useQueryClient();
  async function run(fn: () => Promise<unknown>, done?: string) {
    if (busy) return false;
    setBusy(true); setError("");
    try {
      await fn();
      void qc.invalidateQueries();
      if (done) toast(done);
      return true;
    } catch (e) { setError((e as Error).message); return false; }
    finally { setBusy(false); }
  }
  return { busy, error, setError, run };
}
export const onSubmit = (fn: () => unknown) => (e: FormEvent) => { e.preventDefault(); void fn(); };

// Toasts ---------------------------------------------------------------------
type T = { id: number; text: string; bad?: boolean };
let toasts: T[] = [];
const subs = new Set<() => void>();
const emit = (t: T[]) => { toasts = t; subs.forEach((f) => f()); };
export function toast(text: string, bad = false) {
  const id = Math.random();
  emit([...toasts, { id, text, bad }]);
  setTimeout(() => emit(toasts.filter((t) => t.id !== id)), bad ? 6000 : 3500);
}
export function Toasts() {
  const list = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => toasts);
  return <div className="toasts" role="status">{list.map((t) => <div key={t.id} className={`toast ${t.bad ? "bad" : ""}`}>{t.text}</div>)}</div>;
}

// Pieces ---------------------------------------------------------------------
export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactElement<any> }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, { id, className: `input ${children.props.className ?? ""}`, "aria-describedby": hint ? `${id}h` : undefined })}
      {hint && <span className="hint" id={`${id}h`}>{hint}</span>}
    </div>
  );
}
export function Segmented<V extends string>({ label, value, options, onChange }:
  { label: string; value: V | ""; options: readonly (readonly [V, string])[]; onChange: (v: V) => void }) {
  const name = useId();
  return (
    <fieldset className="field">
      <legend className="legend" style={{ marginBottom: 6 }}>{label}</legend>
      <div><div className="seg">
        {options.map(([v, text]) => (
          <label key={v}><input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} />{text}</label>
        ))}
      </div></div>
    </fieldset>
  );
}
export const LevelOptions = () => <>{LEVELS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</>;

export const ErrorNote = ({ children }: { children?: ReactNode }) => (children ? <p className="note bad" role="alert">{children}</p> : null);

export function Load({ q, children }: { q: { data?: any; error: Error | null; refetch: () => unknown }; children: ReactNode }) {
  if (q.data !== undefined) return <>{children}</>;
  if (q.error) return (
    <div className="panel empty"><h2>This page did not load</h2><p>{q.error.message}</p>
      <button className="btn" onClick={() => void q.refetch()}>Try again</button></div>
  );
  return <p className="loading" role="status">Loading…</p>;
}
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="empty"><h2>{title}</h2>{children && <p>{children}</p>}{action}</div>;
}
export function Head({ title, sub, back, children }: { title: ReactNode; sub?: ReactNode; back?: [string, string]; children?: ReactNode }) {
  useEffect(() => { if (typeof title === "string") document.title = `${title} · Rollbook`; }, [title]);
  return (
    <div className="page-head">
      <div>
        {back && <Link className="back" to={back[0]}><ArrowLeft size={15} aria-hidden />{back[1]}</Link>}
        <h1>{title}</h1>{sub && <p>{sub}</p>}
      </div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <header><h2 id={id}>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Close"><X size={20} /></button></header>
      <div className="body">{children}</div>
    </dialog>
  );
}
export function Mark({ v, pass }: { v: number | null | undefined; pass: number }) {
  if (v == null) return <span className="muted" aria-label="No mark">·</span>;
  return <span className={v < pass ? "fail" : "pass"}>{v}</span>;
}
/** Bank slips and ledgers put the figure on the right; so does every money cell here. */
export const Meter = ({ value, of, label }: { value: number; of: number; label: string }) => (
  <div className={`meter ${of > 0 && value >= of ? "done" : ""}`} role="img" aria-label={label}>
    <i style={{ width: `${of > 0 ? Math.min(100, (value / of) * 100) : 0}%` }} />
  </div>
);
