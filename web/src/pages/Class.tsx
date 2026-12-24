import { X } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { className } from "@shared/domain";
import { api } from "../api";
import { useMe } from "../session";
import { Empty, ErrorNote, Field, Head, Load, useAction, useGet } from "../ui/kit";

type Detail = {
  id: string; level: number; section: string; sponsorId: string | null; sponsor: string | null; year: string; isCurrent: boolean;
  subjects: { id: string; name: string; teacherId: string | null; teacher: string | null }[];
  roster: { id: string; studentNo: string; firstName: string; middleName: string; lastName: string; sex: "F" | "M" }[];
};
export default function ClassPage() {
  const { id } = useParams();
  const { user } = useMe();
  const nav = useNavigate();
  const q = useGet<Detail>(`/classes/${id}`);
  const office = user.role === "admin" || user.role === "registrar";
  const c = q.data;
  const edits = office && !!c?.isCurrent;
  const staff = useGet<{ id: string; name: string; active: boolean; role: string }[]>(office ? "/staff" : null);
  const all = useGet<{ id: string; name: string }[]>(edits ? "/subjects" : null);
  const [name, setName] = useState("");
  const { busy, error, run } = useAction();
  // Keep someone who has left visible where they are still assigned.
  const people = (current: string | null) => staff.data?.filter((s) => (s.active && (s.role === "teacher" || s.role === "admin")) || s.id === current) ?? [];
  const girls = c?.roster.filter((r) => r.sex === "F").length ?? 0;
  const reports = c && (office || c.sponsorId === user.id);
  return (
    <Load q={q}>{c && <>
      <Head title={className(c)} back={["/app/classes", "Classes"]} sub={`${c.year} · ${girls} girls, ${c.roster.length - girls} boys`}>
        {!c.isCurrent && office && <Link className="btn primary" to={`/app/classes/${id}/place`}>Place students in the new year</Link>}
        {reports && <Link className="btn" to={`/app/reports?class=${id}`}>Report cards</Link>}
        {c.isCurrent && c.roster.length > 0 && <Link className="btn" to={`/app/attendance?class=${id}`}>Take roll</Link>}
      </Head>
      <ErrorNote>{error}</ErrorNote>
      <div className="dash" style={{ marginTop: error ? 16 : 0 }}>
        <div><section className="panel"><header><h2>Students</h2>{edits && <Link to={`/app/students/new?class=${id}`}>Add student</Link>}</header>
          {c.roster.length ? <ol className="list">{c.roster.map((r, i) => <li key={r.id}><span className="muted num small" style={{ width: 22 }}>{i + 1}</span><Link className="grow" to={`/app/students/${r.id}`}>{r.lastName}, {r.firstName} {r.middleName}</Link><span className="muted num small">{r.studentNo}</span></li>)}</ol>
            : <Empty title="No students yet" action={edits && <Link className="btn" to="/app/students/import">Import a list</Link>} />}</section></div>
        <div>
          <section className="panel"><header><h2>Class sponsor</h2></header><div className="body">{edits ? (
            <select className="input" aria-label="Class sponsor" disabled={busy} value={c.sponsorId ?? ""} onChange={(e) => void run(() => api(`/classes/${id}`, "PATCH", { sponsorId: e.target.value || null }), "Sponsor saved.")}>
              <option value="">No sponsor</option>{people(c.sponsorId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          ) : <p>{c.sponsor ?? "None"}</p>}</div></section>
          <section className="panel"><header><h2>Subjects and teachers</h2></header><div className="body stack" style={{ gap: 10 }}>
            {c.subjects.map((s) => edits ? (
              <div key={s.id} style={{ display: "flex", alignItems: "end", gap: 4 }}><div className="grow"><Field label={s.name}><select disabled={busy} value={s.teacherId ?? ""} onChange={(e) => void run(() => api(`/class-subjects/${s.id}`, "PATCH", { teacherId: e.target.value || null }), "Teacher saved.")}>
                <option value="">No teacher</option>{people(s.teacherId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field></div>
                <button className="icon-btn" aria-label={`Remove ${s.name}`} title={`Remove ${s.name}`} disabled={busy} onClick={() => void run(() => api(`/class-subjects/${s.id}`, "DELETE"), `${s.name} removed.`)}><X size={18} /></button></div>
            ) : <div key={s.id} className="row between"><span>{s.name}</span><span className="muted">{s.teacher ?? "No teacher"}</span></div>)}
            {!c.subjects.length && <p className="muted">No subjects yet.</p>}
            {edits && <form style={{ display: "flex", gap: 8, marginTop: 8 }} onSubmit={async (e) => {
              e.preventDefault();
              if (name.trim() && await run(async () => { const s = await api("/subjects", "POST", { name }); await api(`/classes/${id}/subjects`, "POST", { subjectId: s.id }); }, "Subject added.")) setName("");
            }}><input className="input" list="subjects" aria-label="Subject to add" placeholder="Add a subject" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
              <datalist id="subjects">{all.data?.filter((a) => !c.subjects.some((s) => s.name === a.name)).map((a) => <option key={a.id} value={a.name} />)}</datalist>
              <button className="btn" disabled={busy || !name.trim()}>Add</button></form>}
          </div></section>
          {edits && !c.roster.length && <div><button className="btn danger" disabled={busy} onClick={async () => { if (confirm(`Delete ${className(c)}?`) && await run(() => api(`/classes/${id}`, "DELETE"), "Class deleted.")) nav("/app/classes"); }}>Delete this class</button></div>}
        </div>
      </div>
    </>}</Load>
  );
}
