import { useMemo, useState } from "react";
import { useParams } from "react-router";
import { className, LAST_LEVEL } from "@shared/domain";
import { api } from "../api";
import { useMe } from "../session";
import { ErrorNote, Head, Load, Mark, useAction, useGet } from "../ui/kit";

type Row = { studentId: string; name: string; studentNo: string; status: string; average: number | null; failed: number; placedIn: string | null };
export default function Promotion() {
  const { id } = useParams();
  const { school, year } = useMe();
  const q = useGet<{ level: number; section: string; rows: Row[] }>(`/promotion/${id}`);
  const classes = useGet<{ id: string; level: number; section: string }[]>("/classes");
  const [picked, setPicked] = useState<Record<string, string>>({});
  const { busy, error, run } = useAction();
  const d = q.data;
  const suggest = useMemo(() => {
    const at = (level: number) => classes.data?.find((c) => c.level === level && c.section === d?.section) ?? classes.data?.find((c) => c.level === level);
    return (r: Row) => r.average == null ? "" : r.average < school.passMark ? at(d!.level)?.id ?? "" : d!.level === LAST_LEVEL ? "graduate" : at(d!.level + 1)?.id ?? "";
  }, [classes.data, d, school.passMark]);
  const open = d?.rows.filter((r) => r.status === "active" && !r.placedIn) ?? [];
  const choice = (r: Row) => picked[r.studentId] ?? suggest(r);
  const ready = open.filter((r) => choice(r));
  const name = (cid: string) => { const c = classes.data?.find((x) => x.id === cid); return c ? className(c) : ""; };
  return (
    <Load q={q}>{d && <>
      <Head title={`Place ${className(d)} in ${year!.name}`} back={[`/app/classes/${id}`, className(d)]} sub={`Suggested from the year average: ${school.passMark} and above moves up. Check each one before saving.`} />
      <section className="panel"><div className="table-wrap"><table>
        <thead><tr><th>Student</th><th className="r">Average</th><th className="r hide-s">Subjects failed</th><th>Goes to</th></tr></thead>
        <tbody>{d.rows.map((r) => (
          <tr key={r.studentId}><td><strong>{r.name}</strong><span className="sub num">{r.studentNo}</span></td><td className="r"><Mark v={r.average} pass={school.passMark} /></td><td className="r hide-s">{r.failed}</td>
            <td>{r.placedIn ? <span className="tag good">{name(r.placedIn)}</span> : r.status !== "active" ? <span className="tag off">{r.status === "graduated" ? "Graduated" : "Withdrawn"}</span> : (
              <select className="input" aria-label={`Where ${r.name} goes`} value={choice(r)} onChange={(e) => setPicked({ ...picked, [r.studentId]: e.target.value })}>
                <option value="">Decide later</option>{classes.data?.map((c) => <option key={c.id} value={c.id}>{className(c)}{c.level === d.level ? " (repeat)" : ""}</option>)}
                <option value="graduate">Graduate</option><option value="withdraw">Withdraw</option></select>)}</td></tr>
        ))}</tbody></table></div>
        <div className="savebar stick"><span className="muted">{open.length ? `${ready.length} of ${open.length} decided` : "Everyone in this class is placed."}</span>
          {open.length > 0 && <button className="btn primary" disabled={!ready.length || busy} onClick={() => void run(() => api(`/promotion/${id}`, "POST", { entries: ready.map((r) => ({ studentId: r.studentId, to: choice(r) })) }), "Students placed.")}>{busy ? "Saving…" : `Save ${ready.length} ${ready.length === 1 ? "decision" : "decisions"}`}</button>}</div></section>
      <ErrorNote>{error}</ErrorNote>
    </>}</Load>
  );
}
