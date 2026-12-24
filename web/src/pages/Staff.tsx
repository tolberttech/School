import { useState } from "react";
import { ROLE_NAMES, ROLES, type Role } from "@shared/domain";
import { api } from "../api";
import { useMe } from "../session";
import { ErrorNote, Field, Head, Load, Modal, onSubmit, phoneText, useAction, useGet } from "../ui/kit";

type Person = { id: string; name: string; email: string | null; phone: string | null; role: Role; active: boolean };
const DOES: Record<Role, string> = {
  admin: "Sees and changes everything.", registrar: "Adds students, classes and report cards. Does not see fees.",
  bursar: "Handles fees and receipts. Does not see marks.", teacher: "Takes attendance and enters marks for their own classes.",
};
const contact = (p: Person) => (p.phone ? phoneText(p.phone) : p.email!);

export default function Staff() {
  const { user } = useMe();
  const q = useGet<Person[]>("/staff");
  const [adding, setAdding] = useState(false);
  const [edit, setEdit] = useState<Person | null>(null);
  const [temp, setTemp] = useState<null | { person: Person; password: string }>(null);
  const [f, setF] = useState({ name: "", identifier: "", role: "teacher" as Role });
  const { busy, error, setError, run } = useAction();
  return (
    <>
      <Head title="Staff"><button className="btn primary" onClick={() => { setError(""); setAdding(true); }}>Add staff member</button></Head>
      <Load q={q}><div className="panel"><div className="table-wrap"><table><thead><tr><th>Name</th><th className="hide-s">Signs in with</th><th>Role</th><th><span className="sr">Edit</span></th></tr></thead>
        <tbody>{q.data?.map((p) => <tr key={p.id}><td><strong>{p.name}</strong>{p.id === user.id && <span className="muted"> (you)</span>}{!p.active && <> <span className="tag off">No access</span></>}</td><td className="hide-s">{contact(p)}</td><td>{ROLE_NAMES[p.role]}</td>
          <td className="r">{p.id !== user.id && <button className="btn" aria-label={`Edit ${p.name}`} onClick={() => { setError(""); setEdit({ ...p }); }}>Edit</button>}</td></tr>)}</tbody></table></div></div></Load>
      {adding && <Modal title="Add staff member" onClose={() => setAdding(false)}><form className="stack" onSubmit={onSubmit(async () => {
        let r: any;
        if (await run(async () => { r = await api("/staff", "POST", f); })) { setAdding(false); setF({ name: "", identifier: "", role: "teacher" }); setTemp({ person: r.user, password: r.temporaryPassword }); }
      })}>
        <Field label="Name"><input required maxLength={100} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Phone or email" hint="They will sign in with this."><input required placeholder="0770 123 456" value={f.identifier} onChange={(e) => setF({ ...f, identifier: e.target.value })} /></Field>
        <Field label="Role" hint={DOES[f.role]}><select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_NAMES[r]}</option>)}</select></Field>
        <ErrorNote>{error}</ErrorNote><button className="btn primary" disabled={busy}>Add staff member</button></form></Modal>}
      {temp && <Modal title={`Temporary password for ${temp.person.name}`} onClose={() => setTemp(null)}><div className="stack">
        <p>Give this to {temp.person.name}. They sign in with <strong>{contact(temp.person)}</strong> and then choose their own password.</p>
        <p className="note num" style={{ fontSize: "1.375rem", fontWeight: 700, textAlign: "center", userSelect: "all" }}>{temp.password}</p>
        <p className="muted small">It is shown only once.</p><button className="btn primary" onClick={() => setTemp(null)}>I have passed it on</button></div></Modal>}
      {edit && <Modal title={`Edit ${q.data?.find((p) => p.id === edit.id)?.name}`} onClose={() => setEdit(null)}><form className="stack" onSubmit={onSubmit(async () => { if (await run(() => api(`/staff/${edit.id}`, "PATCH", { name: edit.name, role: edit.role, active: edit.active }), "Changes saved.")) setEdit(null); })}>
        <Field label="Name"><input required maxLength={100} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
        <Field label="Role" hint={DOES[edit.role]}><select value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value as Role })}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_NAMES[r]}</option>)}</select></Field>
        <label className="check"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} />Can sign in</label>
        <ErrorNote>{error}</ErrorNote>
        <div className="actions"><button className="btn primary" disabled={busy}>Save changes</button><button type="button" className="btn" disabled={busy} onClick={async () => {
          let r: any; if (await run(async () => { r = await api(`/staff/${edit.id}/reset-password`, "POST", {}); })) { setTemp({ person: edit, password: r.temporaryPassword }); setEdit(null); }
        }}>Give a new password</button></div></form></Modal>}
    </>
  );
}
