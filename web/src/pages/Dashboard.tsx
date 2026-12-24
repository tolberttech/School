import { Link } from "react-router";
import { className, METHOD_NAMES, money, TERM_NAMES, type Currency, type PaymentMethod, type Term } from "@shared/domain";
import { useMe } from "../session";
import { AttendanceTrend, MonthBars } from "../ui/charts";
import { Empty, fmtDate, Head, Load, Meter, phoneText, useGet } from "../ui/kit";

type Cls = { id: string; level: number; section: string; students: number; marked: number; here: number };
type Dash = {
  today: string; girls: number; boys: number; classes: Cls[]; trend: { date: string; rate: number }[];
  absent: { id: string; name: string; level: number; section: string; guardianName: string; guardianPhone: string }[];
  marking: { classSubjectId: string; level: number; section: string; subject: string; teacher: string | null; term: Term; entered: number; students: number }[];
  fees: null | { expected: number; paid: number; months: { month: string; total: number }[]; recent: { id: string; amount: number; currency: Currency; method: PaymentMethod; paidOn: string; name: string }[] };
};

export default function Dashboard() {
  const { user, school } = useMe();
  const q = useGet<Dash>("/dashboard");
  const d = q.data;
  const total = d ? d.girls + d.boys : 0;
  const marked = d?.classes.reduce((n, c) => n + c.marked, 0) ?? 0;
  const here = d?.classes.reduce((n, c) => n + c.here, 0) ?? 0;
  const full = d?.classes.filter((c) => c.students > 0) ?? [];
  const left = full.filter((c) => c.marked < c.students);
  const due = d?.marking.filter((m) => m.students > 0 && m.entered < m.students) ?? [];
  const teacher = user.role === "teacher";
  const canAdd = user.role === "admin" || user.role === "registrar";

  return (
    <>
      <Head title="Today" sub={d && fmtDate(d.today, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} />
      <Load q={q}>{d && (total === 0 ? (
        <div className="panel">{canAdd
          ? <Empty title="Your classes are ready for students" action={<div className="row"><Link className="btn primary" to="/app/students/import">Paste a class list</Link><Link className="btn" to="/app/students/new">Add one student</Link></div>}>Bring in a list from a spreadsheet, or add students one at a time. Then invite your teachers under Staff.</Empty>
          : <Empty title={teacher ? "No students in your classes yet" : "No students yet"}>{teacher ? "Your administrator assigns you to classes and subjects. They will appear here." : "Students appear here once the registrar adds them."}</Empty>}</div>
      ) : <>
        <dl className="figures">
          <div><dt>{teacher ? "Students in your classes" : "Students enrolled"}</dt><dd>{total.toLocaleString("en-US")}</dd><dd>{d.girls} girls, {d.boys} boys</dd></div>
          {user.role !== "bursar" && <div><dt>In class today</dt><dd>{marked ? `${Math.round((here / marked) * 100)}%` : "Not taken"}</dd><dd>{marked ? `${here} of ${marked} marked so far` : "No roll taken yet today"}</dd></div>}
          {user.role !== "bursar" && <div><dt>Rolls taken</dt><dd>{full.length - left.length} of {full.length}</dd><dd>{left.length ? `Waiting on ${className(left[0]!)}${left.length > 1 ? ` and ${left.length - 1} more` : ""}` : "Every class is marked"}</dd></div>}
          {d.fees && <div><dt>Fees collected</dt><dd>{money(Math.round(d.fees.paid / 100) * 100, school.currency)}</dd><dd>{d.fees.expected > 0 ? `${Math.round((d.fees.paid / d.fees.expected) * 100)}% of ${money(d.fees.expected, school.currency)}` : "No fees set yet"}</dd></div>}
        </dl>
        <div className="dash">
          <div>
            {left.length > 0 && user.role !== "bursar" && (
              <section className="panel"><header><h2>Rolls still to take</h2></header>
                <ul className="list">{left.map((c) => (
                  <li key={c.id}><span className="grow"><strong>{className(c)}</strong> <span className="muted">{c.students} students</span></span>
                    <Link className="btn" to={`/app/attendance?class=${c.id}`}>Take roll</Link></li>
                ))}</ul></section>
            )}
            {d.fees && d.fees.months.length > 0 && (
              <section className="panel"><header><h2>Fees collected by month</h2><Link to="/app/fees">See balances</Link></header>
                <div className="body"><MonthBars data={d.fees.months} currency={school.currency} /></div></section>
            )}
            {d.trend.length > 1 && (
              <section className="panel"><header><h2>Attendance, last {d.trend.length} school days</h2></header>
                <div className="body"><AttendanceTrend data={d.trend} /></div></section>
            )}
            {due.length > 0 && (
              <section className="panel"><header><h2>Marks still to enter</h2><span className="muted">{due.length} {due.length === 1 ? "sheet" : "sheets"}</span></header>
                <ul className="list">{due.slice(0, 8).map((m) => (
                  <li key={m.classSubjectId + m.term}><span className="grow"><Link to={`/app/marks?sheet=${m.classSubjectId}&term=${m.term}`}><strong>{m.subject}</strong></Link>, {className(m)}
                    <span className="small muted" style={{ display: "block" }}>{TERM_NAMES[m.term]}{!teacher && ` · ${m.teacher ?? "No teacher assigned"}`}</span></span>
                    <span style={{ width: 84 }}><span className="small num">{m.entered} of {m.students}</span><Meter value={m.entered} of={m.students} label={`${m.entered} of ${m.students} entered`} /></span></li>
                ))}</ul>
                {due.length > 8 && <p className="body muted small" style={{ borderTop: "1px solid var(--line)", paddingBottom: 14 }}>And {due.length - 8} more.</p>}</section>
            )}
          </div>
          <div>
            {user.role !== "bursar" && marked > 0 && (
              <section className="panel"><header><h2>Absent today</h2><span className="tag bad">{d.absent.length}</span></header>
                {d.absent.length ? <ul className="list">{d.absent.map((a) => (
                  <li key={a.id}><span className="grow"><Link to={`/app/students/${a.id}`}><strong>{a.name}</strong></Link><span className="small muted" style={{ display: "block" }}>{className(a)}</span></span>
                    {a.guardianPhone && <a className="small nowrap" href={`tel:${a.guardianPhone}`} aria-label={`Call ${a.guardianName || "guardian"}`}>{phoneText(a.guardianPhone)}</a>}</li>
                ))}</ul> : <p className="body muted">Nobody is marked absent.</p>}</section>
            )}
            {d.fees && d.fees.recent.length > 0 && (
              <section className="panel"><header><h2>Latest payments</h2></header>
                <ul className="list">{d.fees.recent.map((p) => (
                  <li key={p.id}><span className="grow"><Link to={`/app/receipts/${p.id}`}><strong>{p.name}</strong></Link><span className="small muted" style={{ display: "block" }}>{fmtDate(p.paidOn)} · {METHOD_NAMES[p.method]}</span></span>
                    <strong className="num">{money(p.amount, p.currency)}</strong></li>
                ))}</ul></section>
            )}
          </div>
        </div>
      </>)}</Load>
    </>
  );
}
