import { BookOpenCheck, CalendarCheck, CloudOff, LayoutDashboard, LogOut, Menu, PenLine, Printer, Settings, UsersRound, Wallet, Contact, type LucideIcon } from "lucide-react";
import { Suspense, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { ROLE_NAMES, type Role } from "@shared/domain";
import { useQueryClient } from "@tanstack/react-query";
import { discard, flush, usePending } from "../offline";
import { useMe, useSession } from "../session";
import { fmtDate, Modal, toast } from "./kit";

type Item = { to: string; label: string; icon: LucideIcon; roles: Role[] };
const NAV: Item[] = [
  { to: "/app", label: "Today", icon: LayoutDashboard, roles: ["admin", "registrar", "bursar", "teacher"] },
  { to: "/app/attendance", label: "Attendance", icon: CalendarCheck, roles: ["admin", "registrar", "teacher"] },
  { to: "/app/marks", label: "Marks", icon: PenLine, roles: ["admin", "registrar", "teacher"] },
  { to: "/app/fees", label: "Fees", icon: Wallet, roles: ["admin", "bursar"] },
  { to: "/app/students", label: "Students", icon: UsersRound, roles: ["admin", "registrar", "bursar", "teacher"] },
  { to: "/app/classes", label: "Classes", icon: BookOpenCheck, roles: ["admin", "registrar", "teacher"] },
  { to: "/app/reports", label: "Report cards", icon: Printer, roles: ["admin", "registrar", "teacher"] },
  { to: "/app/staff", label: "Staff", icon: Contact, roles: ["admin"] },
  { to: "/app/settings", label: "Settings", icon: Settings, roles: ["admin", "registrar", "bursar", "teacher"] },
];

function SyncNotice() {
  const pending = usePending();
  const qc = useQueryClient();
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const send = async () => {
      setOnline(navigator.onLine);
      const n = await flush();
      if (n) { toast(n === 1 ? "Saved attendance was sent." : `${n} saved rolls were sent.`); void qc.invalidateQueries(); }
    };
    void send();
    const off = () => setOnline(false);
    window.addEventListener("online", send);
    window.addEventListener("offline", off);
    const t = setInterval(send, 30_000);
    return () => { window.removeEventListener("online", send); window.removeEventListener("offline", off); clearInterval(t); };
  }, [qc]);
  const waiting = pending.filter((p) => !p.error);
  return (
    <>
      {(!online || waiting.length > 0) && (
        <p className="note warn sync"><CloudOff size={18} aria-hidden />
          <span className="grow">
            {waiting.length ? `${waiting.length === 1 ? "1 roll is" : `${waiting.length} rolls are`} saved on this device and will send when the network returns.`
              : "You are offline. You can still take attendance."}
          </span>
        </p>
      )}
      {pending.filter((p) => p.error).map((p) => (
        <p key={p.stamp} className="note bad sync"><span className="grow">Attendance for {p.label}, {fmtDate(p.date)}, was not accepted: {p.error}</span>
          <button className="btn danger" onClick={() => discard(p.stamp)}>Discard it</button></p>
      ))}
    </>
  );
}

export default function Shell() {
  const { user, school, year } = useMe();
  const { leave } = useSession();
  const pending = usePending();
  const nav = useNavigate();
  const { pathname } = useLocation();
  const [more, setMore] = useState(false);
  const [asking, setAsking] = useState(false);
  const items = NAV.filter((n) => n.roles.includes(user.role));
  const tabs = items.length <= 5 ? items : items.slice(0, 4);
  const rest = items.slice(tabs.length);
  useEffect(() => { setMore(false); window.scrollTo(0, 0); }, [pathname]);
  // Fetch the attendance screen early, so it opens later without a network.
  useEffect(() => { void import("../pages/Attendance"); }, []);

  async function out() {
    try { await leave(); nav("/login"); } catch (e) { toast((e as Error).message, true); }
  }
  const signOut = () => (pending.length ? setAsking(true) : void out());
  const link = (n: Item) => (
    <NavLink key={n.to} to={n.to} end={n.to === "/app"} className="nav-link"><n.icon size={19} aria-hidden />{n.label}</NavLink>
  );
  return (
    <div className="shell">
      <aside className="side">
        <div className="school"><strong>{school.name}</strong><span className="small muted">{year?.name}</span></div>
        <nav aria-label="Main">{items.map(link)}</nav>
        <div className="me"><div className="grow"><strong>{user.name}</strong><div className="small muted">{ROLE_NAMES[user.role]}</div></div>
          <button className="icon-btn" onClick={signOut} aria-label="Sign out" title="Sign out"><LogOut size={19} /></button></div>
      </aside>
      <div>
        <div className="cloth topcloth" aria-hidden />
        <div className="topbar"><strong>{school.name}</strong>
          <button className="icon-btn" onClick={signOut} aria-label="Sign out"><LogOut size={19} /></button></div>
        <main className="page"><SyncNotice /><Suspense fallback={<p className="loading">Loading…</p>}><Outlet /></Suspense></main>
      </div>
      <nav className="bottom" aria-label="Main">
        {tabs.map((n) => <NavLink key={n.to} to={n.to} end={n.to === "/app"}><n.icon size={21} aria-hidden />{n.label}</NavLink>)}
        {rest.length > 0 && (
          <button onClick={() => setMore(true)} className={rest.some((r) => pathname.startsWith(r.to)) ? "active" : ""}><Menu size={21} aria-hidden />More</button>
        )}
      </nav>
      {more && <Modal title="More" onClose={() => setMore(false)}><nav className="stack" style={{ gap: 2 }}>{rest.map(link)}</nav></Modal>}
      {asking && (
        <Modal title="Attendance is still waiting to send" onClose={() => setAsking(false)}>
          <div className="stack"><p>Signing out erases {pending.length === 1 ? "a roll" : `${pending.length} rolls`} saved on this device. Stay signed in until the network returns to keep {pending.length === 1 ? "it" : "them"}.</p>
            <div className="actions"><button className="btn primary" onClick={() => setAsking(false)}>Stay signed in</button>
              <button className="btn danger" onClick={() => void out()}>Sign out and erase</button></div></div>
        </Modal>
      )}
    </div>
  );
}
