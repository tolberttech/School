import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { className, DIVISIONS, divisionOf, SUBJECT_PRESETS, type Division } from "@shared/domain";
import { api } from "../api";
import { useMe } from "../session";
import { Empty, ErrorNote, Field, Head, LevelOptions, Load, Modal, onSubmit, useAction, useGet } from "../ui/kit";

type Cls = { id: string; level: number; section: string; sponsor: string | null; students: number; subjects: number };
export default function Classes() {
  const { user, year } = useMe();
  const [params, setParams] = useSearchParams();
  const years = useGet<{ id: string; name: string }[]>("/years");
  const yearId = params.get("year") ?? year!.id;
  const past = yearId !== year!.id;
  const q = useGet<Cls[]>(past ? `/classes?yearId=${yearId}` : "/classes");
  const subjects = useGet<{ id: string; name: string }[]>("/subjects");
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ level: 4, section: "" });
  const { busy, error, run } = useAction();
  const nav = useNavigate();
  const edits = user.role === "admin" || user.role === "registrar";
  const groups = (Object.keys(DIVISIONS) as Division[]).map((d) => [d, q.data?.filter((c) => divisionOf(c.level) === d) ?? []] as const).filter(([, c]) => c.length);
  return (
    <>
      <Head title="Classes" sub={past ? "A past year. Open a class to place its students in the current year." : undefined}>
        {(years.data?.length ?? 0) > 1 && <select className="input" style={{ width: "auto" }} aria-label="Academic year" value={yearId} onChange={(e) => setParams(e.target.value === year!.id ? {} : { year: e.target.value })}>{years.data!.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}</select>}
        {edits && !past && <button className="btn primary" onClick={() => setAdding(true)}>Add class</button>}
      </Head>
      <Load q={q}>{!groups.length ? <div className="panel"><Empty title="No classes here yet">{user.role === "teacher" ? "Your administrator assigns you to classes." : "Add your first class to begin."}</Empty></div> : <div className="stack">
        {groups.map(([d, list]) => (
          <section className="panel" key={d}><header><h2>{DIVISIONS[d]}</h2></header>
            <div className="table-wrap"><table><thead><tr><th>Class</th><th>Sponsor</th><th className="r">Students</th><th className="r hide-s">Subjects</th></tr></thead>
              <tbody>{list.map((c) => (
                <tr key={c.id} className="link" onClick={(e) => { if (!(e.target as HTMLElement).closest("a")) nav(`/app/classes/${c.id}`); }}>
                  <td style={{ width: "32%" }}><Link className="main" to={`/app/classes/${c.id}`}>{className(c)}</Link></td>
                  <td>{c.sponsor ?? <span className="muted">None</span>}</td><td className="r" style={{ width: "15%" }}>{c.students}</td><td className="r hide-s" style={{ width: "15%" }}>{c.subjects}</td></tr>
              ))}</tbody></table></div></section>
        ))}</div>}</Load>
      {adding && <Modal title="Add class" onClose={() => setAdding(false)}><form className="stack" onSubmit={onSubmit(async () => {
        const usual = SUBJECT_PRESETS[divisionOf(f.level)];
        let id = "";
        if (await run(async () => { id = (await api("/classes", "POST", { ...f, subjectIds: subjects.data?.filter((s) => usual.includes(s.name)).map((s) => s.id) ?? [] })).id; }, "Class added.")) nav(`/app/classes/${id}`);
      })}>
        <Field label="Grade"><select value={f.level} onChange={(e) => setF({ ...f, level: Number(e.target.value) })}><LevelOptions /></select></Field>
        <Field label="Section" hint="Leave blank if this grade has one class."><input maxLength={20} placeholder="A" value={f.section} onChange={(e) => setF({ ...f, section: e.target.value })} /></Field>
        <ErrorNote>{error}</ErrorNote><button className="btn primary" disabled={busy}>Add class</button></form></Modal>}
    </>
  );
}
