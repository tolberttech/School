import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { className, STUDENT_STATUSES } from "@shared/domain";
import { useMe } from "../session";
import { Empty, Head, Load, phoneText, useGet } from "../ui/kit";

export type StudentRow = {
  id: string; studentNo: string; firstName: string; middleName: string; lastName: string; sex: "F" | "M";
  guardianName: string; guardianPhone: string; enrollmentId: string | null; classId: string | null; level: number | null; section: string | null;
};
const STATUS = { active: "Active", withdrawn: "Withdrawn", graduated: "Graduated" };

export default function Students() {
  const { user } = useMe();
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const [text, setText] = useState(params.get("q") ?? "");
  const [q, classId, status, page] = [params.get("q") ?? "", params.get("class") ?? "", params.get("status") ?? "active", Number(params.get("page") ?? 1)];
  const set = (p: Record<string, string>) => setParams((old) => {
    const n = new URLSearchParams(old);
    if (!("page" in p)) n.delete("page");
    for (const [k, v] of Object.entries(p)) if (v) n.set(k, v); else n.delete(k);
    return n;
  }, { replace: true });
  useEffect(() => { const t = setTimeout(() => { if (text !== q) set({ q: text }); }, 300); return () => clearTimeout(t); }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  const classes = useGet<{ id: string; level: number; section: string }[]>("/classes");
  const list = useGet<{ rows: StudentRow[]; total: number; pageSize: number }>(
    `/students?${new URLSearchParams({ q, status, page: String(page), ...(classId && { classId }) })}`);
  const d = list.data;
  const edits = user.role === "admin" || user.role === "registrar";
  const filtered = q || classId || status !== "active";
  return (
    <>
      <Head title="Students" sub={d && `${d.total.toLocaleString("en-US")} ${d.total === 1 ? "student" : "students"}`}>
        {edits && <><Link className="btn" to="/app/students/import">Import a list</Link><Link className="btn primary" to="/app/students/new">Add student</Link></>}
      </Head>
      <div className="row finders" style={{ marginBottom: 16 }}>
        <div className="grow" style={{ position: "relative", minWidth: 220 }}><Search size={18} aria-hidden style={{ position: "absolute", left: 12, top: 13, color: "var(--ink-2)" }} />
          <input className="input" type="search" aria-label="Search students" placeholder="Name, number or guardian's phone" style={{ paddingLeft: 38 }} value={text} onChange={(e) => setText(e.target.value)} /></div>
        <select className="input" style={{ width: "auto", flex: "0 1 190px" }} aria-label="Class" value={classId} onChange={(e) => set({ class: e.target.value })}><option value="">All classes</option>{classes.data?.map((c) => <option key={c.id} value={c.id}>{className(c)}</option>)}</select>
        <select className="input" style={{ width: "auto", flex: "0 1 150px" }} aria-label="Status" value={status} onChange={(e) => set({ status: e.target.value })}>{STUDENT_STATUSES.map((s) => <option key={s} value={s}>{STATUS[s]}</option>)}</select>
      </div>
      <Load q={list}>{d && <div className="panel">
        {!d.rows.length ? (filtered ? <Empty title="No students match">Try a shorter name or a different class.</Empty>
          : <Empty title="No students yet" action={edits && <Link className="btn primary" to="/app/students/import">Import a list</Link>}>{edits ? "Paste a class list from a spreadsheet, or add students one at a time." : "Students in your classes will appear here."}</Empty>) : (
          <div className="table-wrap"><table>
            <thead><tr><th>Name</th><th className="hide-s">Number</th><th>Class</th><th className="hide-s">Sex</th><th className="hide-s">Guardian</th></tr></thead>
            <tbody>{d.rows.map((s) => (
              <tr key={s.id} className="link" onClick={(e) => { if (!(e.target as HTMLElement).closest("a")) nav(`/app/students/${s.id}`); }}>
                <td><Link className="main" to={`/app/students/${s.id}`}>{s.lastName}, {s.firstName} {s.middleName}</Link></td>
                <td className="hide-s num">{s.studentNo}</td>
                <td className="nowrap">{s.level ? className({ level: s.level, section: s.section! }) : <span className="tag warn">Not placed</span>}</td>
                <td className="hide-s">{s.sex === "F" ? "Girl" : "Boy"}</td>
                <td className="hide-s">{s.guardianName}{s.guardianPhone && <span className="sub num">{phoneText(s.guardianPhone)}</span>}</td></tr>
            ))}</tbody></table></div>
        )}
        {d.total > d.pageSize && <div className="savebar"><span className="muted num">{(page - 1) * d.pageSize + 1} to {Math.min(page * d.pageSize, d.total)} of {d.total}</span>
          <div className="row"><button className="btn" disabled={page <= 1} onClick={() => set({ page: String(page - 1) })}>Previous</button><button className="btn" disabled={page * d.pageSize >= d.total} onClick={() => set({ page: String(page + 1) })}>Next</button></div></div>}
      </div>}</Load>
    </>
  );
}
