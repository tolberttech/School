import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { className, COUNTIES, STUDENT_STATUSES, type StudentStatus } from "@shared/domain";
import { api } from "../api";
import { ErrorNote, Field, Head, Load, onSubmit, phoneText, Segmented, toast, today, useAction, useGet } from "../ui/kit";

const BLANK = {
  firstName: "", middleName: "", lastName: "", sex: "" as "" | "F" | "M", birthDate: "", address: "", county: "",
  guardianName: "", guardianPhone: "", guardianRelation: "", classId: "", status: "active" as StudentStatus,
};
export default function StudentForm() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const classes = useGet<{ id: string; level: number; section: string }[]>("/classes");
  const old = useGet(id ? `/students/${id}` : null);
  const [f, setF] = useState({ ...BLANK, classId: params.get("class") ?? "" });
  const [ready, setReady] = useState(!id);
  const { busy, error, setError, run } = useAction();
  useEffect(() => {
    if (!old.data || ready) return;
    const s = old.data.student;
    setF({ ...Object.fromEntries(Object.keys(BLANK).map((k) => [k, s[k] ?? ""])), guardianPhone: phoneText(s.guardianPhone),
      classId: old.data.history.find((h: any) => h.isCurrent)?.classId ?? "" } as typeof BLANK);
    setReady(true);
  }, [old.data, ready]);
  const on = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });

  async function save(another = false) {
    if (!f.sex) return setError("Choose girl or boy.");
    const { classId, status, ...rest } = f;
    const body = { ...rest, birthDate: f.birthDate || null, ...(classId && { classId }), ...(id && { status }) };
    let made = id;
    const ok = await run(async () => { made = (await api(id ? `/students/${id}` : "/students", id ? "PATCH" : "POST", body)).id ?? id; });
    if (!ok) return;
    toast(id ? "Changes saved." : `${f.firstName} ${f.lastName} was added.`);
    if (another) { setF({ ...BLANK, classId }); window.scrollTo(0, 0); document.querySelector<HTMLInputElement>("form input")?.focus(); }
    else nav(`/app/students/${made}`, { replace: true });
  }
  return (
    <>
      <Head title={id ? "Edit student" : "Add student"} back={id ? [`/app/students/${id}`, "Student"] : ["/app/students", "Students"]} />
      <Load q={id ? old : classes}>{ready && <form className="stack-l" style={{ maxWidth: 760 }} onSubmit={onSubmit(() => save())}>
        <section className="panel"><header><h2>Student</h2></header><div className="body stack">
          <div className="grid-2"><Field label="First name"><input required maxLength={60} {...on("firstName")} /></Field><Field label="Middle name"><input maxLength={60} {...on("middleName")} /></Field><Field label="Last name"><input required maxLength={60} {...on("lastName")} /></Field></div>
          <div className="grid-2"><Segmented label="Sex" value={f.sex} options={[["F", "Girl"], ["M", "Boy"]]} onChange={(sex) => setF({ ...f, sex })} />
            <Field label="Date of birth"><input type="date" max={today()} {...on("birthDate")} /></Field>
            <Field label="Class"><select required={!id} {...on("classId")}><option value="" disabled>Choose a class</option>{classes.data?.map((c) => <option key={c.id} value={c.id}>{className(c)}</option>)}</select></Field></div>
          <div className="grid-2"><Field label="Home community"><input maxLength={160} {...on("address")} /></Field>
            <Field label="Home county"><select {...on("county")}><option value="">Not given</option>{COUNTIES.map((c) => <option key={c}>{c}</option>)}</select></Field></div>
          {id && <Field label="Status" hint="Withdrawn students leave the rolls, but their records stay."><select {...on("status")}>{STUDENT_STATUSES.map((s) => <option key={s} value={s}>{s[0]!.toUpperCase() + s.slice(1)}</option>)}</select></Field>}
        </div></section>
        <section className="panel"><header><h2>Guardian</h2></header><div className="body grid-2">
          <Field label="Name"><input maxLength={100} {...on("guardianName")} /></Field><Field label="Phone"><input type="tel" placeholder="0770 123 456" {...on("guardianPhone")} /></Field>
          <Field label="Relationship"><input maxLength={40} placeholder="Mother, uncle, sponsor" {...on("guardianRelation")} /></Field></div></section>
        <ErrorNote>{error}</ErrorNote>
        <div className="actions"><button className="btn primary" disabled={busy}>{id ? "Save changes" : "Add student"}</button>
          {!id && <button type="button" className="btn" disabled={busy} onClick={(e) => { if (e.currentTarget.form!.reportValidity()) void save(true); }}>Add and enter another</button>}
          <Link className="btn clear" to={id ? `/app/students/${id}` : "/app/students"}>Cancel</Link></div>
      </form>}</Load>
    </>
  );
}
