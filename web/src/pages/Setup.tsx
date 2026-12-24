import { Check, Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { COUNTIES, DIVISIONS, LEVELS, levelName, money, SUBJECT_PRESETS, type Currency, type Division } from "@shared/domain";
import { api } from "../api";
import { store } from "../offline";
import { useMe, useSession } from "../session";
import { ErrorNote, Field, LevelOptions, onSubmit, Segmented, toCents, useAction } from "../ui/kit";

const STEPS = ["Your school", "Year and marks", "Grades", "Subjects", "Fees"];
type Fee = { name: string; amount: string; from: number; to: number };

/** "A, B" → ["A", "B"]; blank means one class with no section. */
const sections = (v: string) => {
  const s = [...new Set(v.split(",").map((x) => x.trim()).filter(Boolean))];
  return s.length ? s : [""];
};

function fresh(me: ReturnType<typeof useMe>) {
  const now = new Date();
  // From June on, a school setting up is preparing for the September ahead.
  const y = now.getUTCMonth() >= 5 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  const { name, county, city, phone, email, motto, principal } = me.school;
  return {
    step: 0,
    school: { name, county, city, phone, email, motto, principal: principal || me.user.name },
    year: { name: `${y}/${y + 1}`, startsOn: `${y}-09-01`, endsOn: `${y + 1}-06-30` },
    passMark: "70", examWeight: "50", currency: "USD" as Currency, rate: "190",
    levels: {} as Record<number, string>,
    subjects: structuredClone(SUBJECT_PRESETS),
    fees: [] as Fee[],
  };
}

export default function Setup() {
  const me = useMe();
  const { refresh } = useSession();
  const key = `setup.${me.user.id}`;
  // Kept on the device after every change, so a power cut costs nothing.
  const [d, setD] = useState(() => store.get<ReturnType<typeof fresh>>(key) ?? fresh(me));
  const [adding, setAdding] = useState<Partial<Record<Division, string>>>({});
  const { busy, error, setError, run } = useAction();
  useEffect(() => { store.set(key, d); }, [d, key]);
  const up = (p: Partial<typeof d>) => setD((x) => ({ ...x, ...p }));
  const go = (step: number) => { setError(""); up({ step }); window.scrollTo(0, 0); };
  const school = (k: keyof typeof d.school) => ({ value: d.school[k], onChange: (e: { target: { value: string } }) => up({ school: { ...d.school, [k]: e.target.value } }) });

  const chosen = LEVELS.filter((l) => d.levels[l.code] !== undefined);
  const divisions = [...new Set(chosen.map((l) => l.division))];
  const classCount = chosen.reduce((n, l) => n + sections(d.levels[l.code]!).length, 0);
  const addSubject = (div: Division) => {
    const name = adding[div]?.trim();
    if (!name) return;
    if (!d.subjects[div].some((s) => s.toLowerCase() === name.toLowerCase())) up({ subjects: { ...d.subjects, [div]: [...d.subjects[div], name] } });
    setAdding({ ...adding, [div]: "" });
  };
  const fee = (i: number, p: Partial<Fee>) => up({ fees: d.fees.map((f, j) => (j === i ? { ...f, ...p } : f)) });

  function next() {
    if (d.step === 1 && d.year.endsOn <= d.year.startsOn) return setError("The year must end after it starts.");
    if (d.step === 1 && !(toCents(d.rate) >= 100)) return setError("Enter the exchange rate, like 190.");
    if (d.step === 2 && !chosen.length) return setError("Tick at least one grade.");
    if (d.step === 3) {
      const bare = divisions.find((v) => !d.subjects[v].length);
      if (bare) return setError(`Add at least one subject for ${DIVISIONS[bare].toLowerCase()}.`);
    }
    if (d.step < 4) return go(d.step + 1);
    const bad = d.fees.find((f) => !f.name.trim() || !(toCents(f.amount) > 0) || f.from > f.to);
    if (bad) return setError(`Check the fee "${bad.name || "without a name"}": it needs a name, an amount, and a first grade before its last.`);
    void run(async () => {
      await api("/setup", "POST", {
        school: { ...d.school, passMark: Number(d.passMark), examWeight: Number(d.examWeight), currency: d.currency, rate: toCents(d.rate) },
        year: d.year,
        classes: chosen.flatMap((l) => sections(d.levels[l.code]!).map((section) => ({ level: l.code, section, subjects: d.subjects[l.division] }))),
        fees: d.fees.map((f) => ({ name: f.name.trim(), amount: toCents(f.amount), fromLevel: f.from, toLevel: f.to })),
      });
      store.del(key);
      await refresh();
    }, "Your school is ready.");
  }

  return (
    <><div className="cloth" aria-hidden />
      <div className="setup">
        <ol className="steps" aria-label="Setup steps">
          {STEPS.map((s, i) => (
            <li key={s} className={i === d.step ? "now" : i < d.step ? "done" : ""} aria-current={i === d.step ? "step" : undefined}>
              <span className="dot">{i < d.step ? <Check size={15} aria-label="Done" /> : i + 1}</span><span>{s}</span></li>
          ))}
        </ol>
        <form className="stack-l" onSubmit={onSubmit(next)}>
          {d.step === 0 && <>
            <div><h1>Tell us about your school</h1><p className="muted">This appears at the top of report cards and receipts.</p></div>
            <div className="stack">
              <Field label="School name"><input required maxLength={120} {...school("name")} /></Field>
              <div className="grid-2">
                <Field label="County"><select required {...school("county")}>{COUNTIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
                <Field label="City or town"><input maxLength={80} {...school("city")} /></Field>
                <Field label="Principal"><input maxLength={100} {...school("principal")} /></Field>
                <Field label="Office phone"><input type="tel" maxLength={40} {...school("phone")} /></Field>
                <Field label="Office email"><input type="email" maxLength={120} {...school("email")} /></Field>
                <Field label="Motto"><input maxLength={160} {...school("motto")} /></Field>
              </div>
            </div></>}
          {d.step === 1 && <>
            <div><h1>Your year and how you mark</h1><p className="muted">Each year has six marking periods and two semester exams.</p></div>
            <div className="grid-2">
              <Field label="Academic year"><input required maxLength={20} value={d.year.name} onChange={(e) => up({ year: { ...d.year, name: e.target.value } })} /></Field>
              <Field label="First day"><input required type="date" value={d.year.startsOn} onChange={(e) => up({ year: { ...d.year, startsOn: e.target.value } })} /></Field>
              <Field label="Last day"><input required type="date" value={d.year.endsOn} onChange={(e) => up({ year: { ...d.year, endsOn: e.target.value } })} /></Field>
            </div>
            <div className="grid-2">
              <Field label="Pass mark" hint="Marks below this print in red."><input required type="number" min={1} max={100} value={d.passMark} onChange={(e) => up({ passMark: e.target.value })} /></Field>
              <Field label="Semester exam counts for (%)" hint={`The three periods count for the other ${100 - Number(d.examWeight || 0)}%.`}><input required type="number" min={0} max={100} value={d.examWeight} onChange={(e) => up({ examWeight: e.target.value })} /></Field>
            </div>
            <div className="grid-2">
              <Segmented label="Bill fees in" value={d.currency} options={[["USD", "US dollars"], ["LRD", "Liberian dollars"]]} onChange={(currency) => up({ currency })} />
              <Field label="Liberian dollars to US$1" hint="Change this whenever the rate moves."><input required inputMode="decimal" value={d.rate} onChange={(e) => up({ rate: e.target.value })} /></Field>
            </div></>}
          {d.step === 2 && <>
            <div><h1>Which grades do you teach?</h1><p className="muted">If a grade has more than one class, list its sections, like A, B. Leave it blank for a single class.</p></div>
            {(Object.keys(DIVISIONS) as Division[]).map((div) => (
              <fieldset key={div}><legend><h2>{DIVISIONS[div]}</h2></legend>
                <div style={{ marginTop: 8 }}>{LEVELS.filter((l) => l.division === div).map((l) => {
                  const on = d.levels[l.code] !== undefined;
                  return (
                    <div className="level-row" key={l.code}>
                      <label className="check"><input type="checkbox" checked={on} onChange={() => {
                        const levels = { ...d.levels };
                        if (on) delete levels[l.code]; else levels[l.code] = "";
                        up({ levels });
                      }} />{l.name}</label>
                      {on && <input className="input" aria-label={`Sections of ${l.name}`} placeholder="Sections, like A, B" maxLength={100} value={d.levels[l.code]} onChange={(e) => up({ levels: { ...d.levels, [l.code]: e.target.value } })} />}
                    </div>
                  );
                })}</div></fieldset>
            ))}
            <p className="muted" role="status">{classCount === 1 ? "1 class" : `${classCount} classes`}</p></>}
          {d.step === 3 && <>
            <div><h1>What do they study?</h1><p className="muted">Remove what you do not teach and add what is missing. You can adjust single classes later.</p></div>
            {divisions.map((div) => (
              <div key={div} className="stack" style={{ gap: 10 }}><h2>{DIVISIONS[div]}</h2>
                <div className="chips">{d.subjects[div].map((s) => (
                  <span className="chip" key={s}>{s}<button type="button" aria-label={`Remove ${s}`} onClick={() => up({ subjects: { ...d.subjects, [div]: d.subjects[div].filter((x) => x !== s) } })}><X size={15} /></button></span>
                ))}</div>
                <div className="row" style={{ flexWrap: "nowrap", maxWidth: 380 }}>
                  <input className="input" aria-label={`Add a subject to ${DIVISIONS[div]}`} placeholder="Another subject" maxLength={60} value={adding[div] ?? ""}
                    onChange={(e) => setAdding({ ...adding, [div]: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addSubject(div); } }} />
                  <button type="button" className="btn" onClick={() => addSubject(div)}>Add</button></div>
              </div>
            ))}</>}
          {d.step === 4 && <>
            <div><h1>What do families pay?</h1><p className="muted">Amounts are for the whole year, in {d.currency === "USD" ? "US" : "Liberian"} dollars. You can skip this and add fees later.</p></div>
            {d.fees.map((f, i) => (
              <div key={i} className="panel"><div className="body stack">
                <div className="grid-2">
                  <Field label="Fee"><input placeholder="Tuition" maxLength={60} value={f.name} onChange={(e) => fee(i, { name: e.target.value })} /></Field>
                  <Field label="Amount for the year" hint={toCents(f.amount) > 0 ? money(toCents(f.amount), d.currency) : undefined}><input inputMode="decimal" value={f.amount} onChange={(e) => fee(i, { amount: e.target.value })} /></Field>
                  <Field label="From"><select value={f.from} onChange={(e) => fee(i, { from: Number(e.target.value) })}><LevelOptions /></select></Field>
                  <Field label="To"><select value={f.to} onChange={(e) => fee(i, { to: Number(e.target.value) })}><LevelOptions /></select></Field>
                </div>
                <div><button type="button" className="btn danger" onClick={() => up({ fees: d.fees.filter((_, j) => j !== i) })}>Remove this fee</button></div>
              </div></div>
            ))}
            <div><button type="button" className="btn" onClick={() => up({ fees: [...d.fees, { name: d.fees.length ? "" : "Tuition", amount: "", from: chosen[0]?.code ?? 1, to: chosen.at(-1)?.code ?? 15 }] })}><Plus size={18} aria-hidden />Add a fee</button></div>
            <p className="note">Ready to create {classCount === 1 ? "1 class" : `${classCount} classes`}, {chosen.length > 1 ? `${levelName(chosen[0]!.code)} to ${levelName(chosen.at(-1)!.code)}` : chosen[0]?.name}, for {d.year.name}.</p></>}
          <ErrorNote>{error}</ErrorNote>
          <div className="actions">
            {d.step > 0 && <button type="button" className="btn" onClick={() => go(d.step - 1)}>Back</button>}
            <button className="btn primary" disabled={busy}>{d.step < 4 ? "Continue" : busy ? "Creating your school…" : "Finish setup"}</button>
          </div>
        </form>
      </div></>
  );
}
