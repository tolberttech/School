import { Check } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { ATTENDANCE, convert, money, PRODUCT_NAME, type AttendanceStatus } from "@shared/domain";
import { overall, semesterAverage } from "@shared/grading";
import { store } from "../offline";
import { Mark } from "../ui/kit";

const RULES = { passMark: 70, examWeight: 50 };
type Line = { subject: string; m: [string, string, string, string] };

function TryCard() {
  const [lines, setLines] = useState<Line[]>([
    { subject: "English", m: ["84", "79", "88", "81"] },
    { subject: "Mathematics", m: ["72", "66", "75", "64"] },
    { subject: "General Science", m: ["78", "81", "77", "85"] },
    { subject: "Civics", m: ["90", "86", "91", "88"] },
  ]);
  const avg = lines.map(({ m }) => {
    const [p1, p2, p3, e1] = m.map((v) => (v === "" ? null : Number(v)));
    return semesterAverage({ p1, p2, p3, e1 }, 1, RULES);
  });
  const set = (r: number, c: number, v: string) => {
    if (!/^\d{0,3}$/.test(v) || Number(v) > 100) return;
    setLines((ls) => ls.map((l, i) => (i === r ? { ...l, m: l.m.map((x, j) => (j === c ? v : x)) as Line["m"] } : l)));
  };
  return (
    <div>
      <div className="card" style={{ color: "var(--ink)" }}>
        <div className="cloth" aria-hidden />
        <div className="in">
          <div className="row between" style={{ marginBottom: 10 }}><h2>Musu Kollie</h2><span className="muted">Grade 7 A</span></div>
          <table className="marksheet">
            <thead><tr><th>Subject</th><th>1st</th><th>2nd</th><th>3rd</th><th>Exam</th><th>Avg.</th></tr></thead>
            <tbody>{lines.map((l, r) => (
              <tr key={l.subject}><td>{l.subject}</td>
                {l.m.map((v, c) => (
                  <td key={c}><input className={`input mark ${v !== "" && Number(v) < 70 ? "fail" : ""}`} inputMode="numeric" value={v}
                    aria-label={`${l.subject}, ${["1st period", "2nd period", "3rd period", "exam"][c]}`}
                    onFocus={(e) => e.target.select()} onChange={(e) => set(r, c, e.target.value)} /></td>
                ))}
                <td className="avg"><Mark v={avg[r]} pass={70} /></td></tr>
            ))}</tbody>
            <tfoot><tr><th colSpan={5}>First semester average</th><td><Mark v={overall(avg)} pass={70} /></td></tr></tfoot>
          </table>
        </div>
      </div>
      <p className="try">Change a mark. Anything under 70 turns to red ink.</p>
    </div>
  );
}

const LETTER: Record<AttendanceStatus, string> = { present: "P", absent: "A", late: "L", excused: "E" };
function TryRoll() {
  const [roll, setRoll] = useState<[string, AttendanceStatus][]>([
    ["Blessing Cooper", "present"], ["Varney Kamara", "present"], ["Hawa Mulbah", "absent"], ["Saah Nyanfor", "late"],
  ]);
  const here = roll.filter(([, s]) => s === "present" || s === "late").length;
  return (
    <div className="panel">
      <header><h3>Grade 4, today</h3><span className="tag warn">No network: saved on this phone</span></header>
      <ul className="roll" style={{ marginTop: 12 }}>
        {roll.map(([name, st], i) => (
          <li key={name}><span className="no">{i + 1}</span><span>{name}</span>
            <span className="marks" role="radiogroup" aria-label={name}>
              {ATTENDANCE.map((s) => (
                <label key={s} className={s} title={s}><input type="radio" name={`try-${i}`} aria-label={s} checked={st === s}
                  onChange={() => setRoll((r) => r.map((x, j) => (j === i ? [x[0], s] : x)))} />{LETTER[s]}</label>
              ))}
            </span></li>
        ))}
      </ul>
      <p className="savebar muted">{here} of {roll.length} in class</p>
    </div>
  );
}

function TryReceipt() {
  const [lrd, setLrd] = useState("9500");
  const cents = Number(lrd.replace(/\D/g, "") || 0) * 100;
  return (
    <div className="card receipt"><div className="cloth" aria-hidden /><div className="in">
      <div className="row between"><h3>Receipt 00214</h3><span className="muted">Example</span></div>
      <div className="field" style={{ margin: "16px 0" }}>
        <label htmlFor="lrd">Paid in Liberian dollars</label>
        <input id="lrd" className="input num" inputMode="numeric" value={lrd} maxLength={9} onChange={(e) => setLrd(e.target.value.replace(/\D/g, ""))} />
      </div>
      <dl>
        <dt>Rate that day</dt><dd>L$190 to US$1</dd>
        <dt>Paid by</dt><dd>Orange Money</dd>
        <dt>Credited to fees</dt><dd>{money(convert(cents, "LRD", "USD", 19000), "USD")}</dd>
      </dl>
    </div></div>
  );
}

const WHO: [string, boolean[]][] = [
  ["Take attendance", [true, true, true, false]],
  ["Enter marks", [true, true, false, false]],
  ["Print report cards", [true, true, true, false]],
  ["Add and move students", [true, false, true, false]],
  ["Receive fees", [true, false, false, true]],
  ["Void a receipt", [true, false, false, false]],
];

export default function Landing() {
  const known = store.get("me") != null;
  return (
    <div className="land">
      <header className="hero on-blue">
        <div className="wrap">
          <nav aria-label="Site">
            <Link className="brand" to="/"><img src="/icon.svg" alt="" />{PRODUCT_NAME}</Link>
            <div className="row" style={{ flexWrap: "nowrap", gap: 4 }}>
              {known ? <Link className="btn gold" to="/app">Open my school</Link>
                : <><Link className="plain" to="/login">Sign in</Link><Link className="btn gold hide-s" to="/signup">Set up your school</Link></>}
            </div>
          </nav>
          <div className="hero-grid">
            <div>
              <h1>Every mark, every fee, every child on the roll.</h1>
              <p className="lead">{PRODUCT_NAME} runs the records of a Liberian school, from nursery to Grade 12. It opens on an ordinary phone, and attendance still works when the network drops.</p>
              <Link className="btn gold" to="/signup">Set up your school</Link>
            </div>
            <TryCard />
          </div>
        </div>
        <div className="cloth" aria-hidden />
      </header>
      <main>
        <section><div className="wrap split">
          <div className="demo"><TryRoll /></div>
          <div><h2>Take the roll with no signal</h2>
            <p className="txt">A teacher marks the class on a phone that has been online before. If the network is down, the roll waits on the phone and sends itself when the connection returns. The office sees who is absent, with the guardian's number beside each name.</p></div>
        </div></section>
        <section className="tint"><div className="wrap split">
          <div><h2>Fees in Liberian or US dollars</h2>
            <p className="txt">Bill in one currency and accept both. Each receipt keeps the exchange rate from the day it was paid, so a balance never shifts when the rate does. Record cash, Orange Money, MTN MoMo and bank deposits. Receipts are numbered, and a mistake is voided with a reason, never erased.</p></div>
          <div className="demo"><TryReceipt /></div>
        </div></section>
        <section><div className="wrap">
          <h2>From paper to your first roll call</h2>
          <ol className="how">
            <li><strong>Describe the school</strong><p>Name, county, pass mark and how much the semester exam counts.</p></li>
            <li><strong>Choose your grades</strong><p>Tick the grades you teach. The usual subjects are already filled in for you to change.</p></li>
            <li><strong>Bring in students</strong><p>Add them one by one, or paste a list from a spreadsheet.</p></li>
            <li><strong>Invite your staff</strong><p>Each person signs in with a phone number or an email address.</p></li>
          </ol>
        </div></section>
        <section className="tint"><div className="wrap">
          <h2>People see what their job needs</h2>
          <div className="table-wrap"><table className="who">
            <thead><tr><th><span className="sr">Task</span></th><th>Administrator</th><th>Teacher</th><th>Registrar</th><th>Business office</th></tr></thead>
            <tbody>{WHO.map(([task, can]) => (
              <tr key={task}><td>{task}</td>{can.map((c, i) => <td key={i}>{c ? <Check size={20} aria-label="Yes" /> : <span className="sr">No</span>}</td>)}</tr>
            ))}</tbody>
          </table></div>
          <p className="txt">Teachers reach only the classes they sponsor or teach, and print report cards for the classes they sponsor.</p>
        </div></section>
        <section><div className="wrap">
          <h2>Questions schools ask</h2>
          <dl className="faq">
            <div><dt>Does it follow our marking periods?</dt><dd>Yes. Six marking periods and two semester exams, with semester and yearly averages and class position. You set the pass mark and the weight of the exam.</dd></div>
            <div><dt>What works without a network?</dt><dd>Taking attendance. Marks you have typed are also kept on the device until you save them. Fees need a connection, so two people never issue the same receipt number.</dd></div>
            <div><dt>Can we change marks after they are entered?</dt><dd>Teachers can while a marking period is open. Once you close it, only an administrator can.</dd></div>
            <div><dt>What happens at the end of the year?</dt><dd>Open the new year and your classes, subjects and fees carry over. Then promote, retain or graduate each class. Past report cards stay available.</dd></div>
          </dl>
        </div></section>
        <section className="end on-blue"><div className="wrap"><h2>Have your classes ready before the next marking period.</h2><Link className="btn gold" to="/signup">Set up your school</Link></div></section>
      </main>
      <div className="cloth" aria-hidden />
      <footer><div className="wrap row between"><span>{PRODUCT_NAME}, school records for Liberia</span><Link to="/login">Sign in</Link></div></footer>
    </div>
  );
}
