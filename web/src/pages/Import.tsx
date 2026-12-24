import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { className, normalizePhone } from "@shared/domain";
import { api } from "../api";
import { Empty, ErrorNote, Field, fmtDate, Head, Load, today, useAction, useGet } from "../ui/kit";

const COLUMNS = ["First name", "Middle name", "Last name", "Sex", "Birth date", "Class", "Guardian", "Guardian phone", "Relationship", "Community"] as const;
type Col = (typeof COLUMNS)[number];
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const ALIAS: Record<string, Col> = {
  ...Object.fromEntries(COLUMNS.map((c) => [squash(c), c])),
  firstname: "First name", surname: "Last name", gender: "Sex", dob: "Birth date", dateofbirth: "Birth date", grade: "Class",
  parent: "Guardian", guardianname: "Guardian", phone: "Guardian phone", contact: "Guardian phone", relation: "Relationship", address: "Community",
};

/** Splits comma- or tab-separated text, honouring quotes. */
export function parseTable(text: string): string[][] {
  const sep = (text.split("\n", 1)[0] ?? "").includes("\t") ? "\t" : ",";
  const rows: string[][] = [[]];
  let cell = "", quoted = false;
  const src = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) { if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"' && cell === "") quoted = true;
    else if (c === sep || c === "\n") { rows.at(-1)!.push(cell.trim()); cell = ""; if (c === "\n") rows.push([]); }
    else cell += c;
  }
  rows.at(-1)!.push(cell.trim());
  return rows.filter((r) => r.some(Boolean));
}
/** Reads 2014-03-12, or 3/12/2014 as month/day/year. */
function readDate(v: string): string | null {
  const us = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(v);
  const iso = us ? `${us[3]}-${us[1]!.padStart(2, "0")}-${us[2]!.padStart(2, "0")}` : v;
  const d = new Date(`${iso}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && !isNaN(+d) && d.toISOString().startsWith(iso) && iso < today() ? iso : null;
}

export default function Import() {
  const classes = useGet<{ id: string; level: number; section: string }[]>("/classes");
  const [text, setText] = useState("");
  const [fallback, setFallback] = useState("");
  const { busy, error, run } = useAction();
  const nav = useNavigate();

  const result = useMemo(() => {
    const [head, ...body] = parseTable(text);
    if (!head || !classes.data) return null;
    const cols = head.map((h) => ALIAS[squash(h)]);
    const missing = (["First name", "Last name", "Sex"] as Col[]).filter((c) => !cols.includes(c));
    if (missing.length) return { missing, rows: [] };
    const byName = new Map(classes.data.flatMap((c) => {
      const n = squash(className(c));
      return [[n, c.id], [n.replace("grade", ""), c.id], [n.replace("kindergarten", "k"), c.id], [n.replace("kindergarten", "kg"), c.id]] as const;
    }));
    const rows = body.map((r, i) => {
      const at = (c: Col) => r[cols.indexOf(c)] ?? "";
      const problems: string[] = [];
      const s = at("Sex").toLowerCase()[0];
      const sex = s === "f" || s === "g" ? "F" : s === "m" || s === "b" ? "M" : null;
      const birthDate = at("Birth date") ? readDate(at("Birth date")) : null;
      const phone = at("Guardian phone") ? normalizePhone(at("Guardian phone")) : "";
      const classId = at("Class") ? byName.get(squash(at("Class"))) : fallback;
      if (!at("First name") || !at("Last name")) problems.push("name is incomplete");
      if (!sex) problems.push("sex must be girl or boy");
      if (at("Birth date") && !birthDate) problems.push(`cannot read the date "${at("Birth date")}"`);
      if (phone === null) problems.push(`cannot read the phone "${at("Guardian phone")}"`);
      if (!classId) problems.push(at("Class") ? `there is no class "${at("Class")}"` : "no class given");
      return { line: i + 2, problems, classText: classes.data!.find((c) => c.id === classId), data: {
        firstName: at("First name"), middleName: at("Middle name"), lastName: at("Last name"), sex, birthDate,
        guardianName: at("Guardian"), guardianPhone: phone ?? "", guardianRelation: at("Relationship"), address: at("Community"), classId,
      } };
    });
    return { missing: [], rows };
  }, [text, classes.data, fallback]);
  const bad = result?.rows.filter((r) => r.problems.length) ?? [];
  const n = result?.rows.length ?? 0;
  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(`${COLUMNS.join(",")}\nMusu,,Kollie,Girl,2014-03-12,${classes.data?.[0] ? className(classes.data[0]) : "Grade 1"},Garmai Kollie,0770 123 456,Mother,Paynesville\n`)}`;

  return (
    <>
      <Head title="Import a list" sub="Copy the rows from Excel or Google Sheets, with their headings, and paste them here." back={["/app/students", "Students"]}>
        <a className="btn" href={template} download="students-template.csv">Download a template</a></Head>
      <Load q={classes}>{!classes.data?.length ? <div className="panel"><Empty title="Add a class first">Students need a class to join.</Empty></div> : <div className="stack">
        <section className="panel"><div className="body stack" style={{ paddingTop: 20 }}>
          <Field label="Your list" hint="Needs First name, Last name and Sex. Birth date, Class, Guardian and Guardian phone are read if present."><textarea rows={7} spellCheck={false} style={{ fontFamily: "ui-monospace, monospace", fontSize: ".875rem" }} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <div className="grid-2">
            <Field label="Or choose a CSV file"><input type="file" accept=".csv,.tsv,.txt,text/csv" onChange={(e) => void e.target.files?.[0]?.text().then(setText)} /></Field>
            <Field label="Class for rows that do not name one"><select value={fallback} onChange={(e) => setFallback(e.target.value)}><option value="">None</option>{classes.data.map((c) => <option key={c.id} value={c.id}>{className(c)}</option>)}</select></Field></div>
        </div></section>
        {result && result.missing.length > 0 && <ErrorNote>The first row needs these headings: {result.missing.join(", ")}.</ErrorNote>}
        {n > 1000 && <ErrorNote>That is {n} rows. Import up to 1,000 at a time.</ErrorNote>}
        {n > 0 && <section className="panel">
          <header><h2>{bad.length ? `${bad.length} of ${n} rows need fixing` : `${n} ${n === 1 ? "student" : "students"} ready to import`}</h2></header>
          <div className="table-wrap"><table><thead><tr><th>Row</th><th>Name</th><th>Class</th><th className="hide-s">Born</th><th className="hide-s">Guardian</th></tr></thead>
            <tbody>{(bad.length ? bad : result!.rows).slice(0, 100).map((r) => (
              <tr key={r.line}><td className="num">{r.line}</td><td>{r.data.firstName} {r.data.middleName} {r.data.lastName}{r.problems.length > 0 && <span className="sub fail">{r.problems.join("; ")}</span>}</td>
                <td>{r.classText ? className(r.classText) : "·"}</td><td className="hide-s">{r.data.birthDate ? fmtDate(r.data.birthDate) : "·"}</td><td className="hide-s">{r.data.guardianName || "·"}</td></tr>
            ))}</tbody></table></div>
          <div className="savebar"><span className="muted">{bad.length ? "Fix these in your sheet and paste again. Nothing has been imported." : n > 100 ? "Showing the first 100." : ""}</span>
            <button className="btn primary" disabled={busy || bad.length > 0 || n > 1000} onClick={async () => {
              if (await run(() => api("/students/import", "POST", { rows: result!.rows.map((r) => r.data) }), `${n} ${n === 1 ? "student was" : "students were"} added.`)) nav("/app/students");
            }}>{busy ? "Importing…" : `Import ${n} ${n === 1 ? "student" : "students"}`}</button></div></section>}
        <ErrorNote>{error}</ErrorNote>
      </div>}</Load>
    </>
  );
}
