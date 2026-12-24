import { useState } from "react";
import { money, type Currency } from "@shared/domain";
import { fmtDate } from "./kit";

const compact = (cents: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(cents / 100);

export function MonthBars({ data, currency }: { data: { month: string; total: number }[]; currency: Currency }) {
  const max = Math.max(...data.map((d) => d.total), 1);
  return (
    <div className="bars" role="list" aria-label="Fees collected each month">
      {data.map((d) => {
        const m = fmtDate(`${d.month}-01`, { month: "short" });
        return (
          <div key={d.month} role="listitem" title={`${m}: ${money(d.total, currency)}`} aria-label={`${m}: ${money(d.total, currency)}`}>
            <div className="col"><span className="num">{compact(d.total)}</span><i style={{ height: `${(d.total / max) * 82}%` }} /></div>
            <span className="muted">{m}</span>
          </div>
        );
      })}
    </div>
  );
}

export function AttendanceTrend({ data }: { data: { date: string; rate: number }[] }) {
  const [at, setAt] = useState<number | null>(null);
  const low = Math.min(...data.map((d) => d.rate));
  const floor = Math.max(0, Math.floor((low - 3) / 10) * 10);
  const x = (i: number) => (data.length === 1 ? 50 : (i / (data.length - 1)) * 100);
  const y = (r: number) => 100 - ((r - floor) / (100 - floor)) * 100;
  const i = at ?? data.length - 1;
  const d = data[i]!;
  const pick = (e: React.PointerEvent) => {
    const b = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(data.length - 1, Math.round(((e.clientX - b.left) / b.width) * (data.length - 1)))));
  };
  return (
    <figure>
      <div className="trend" style={{ margin: "36px 44px 0 0" }}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setAt(null)}
          role="img" aria-label={`Attendance from ${fmtDate(data[0]!.date)} to ${fmtDate(data.at(-1)!.date)}. Latest ${data.at(-1)!.rate}%.`}>
          {[floor, (floor + 100) / 2, 100].map((g) => <line key={g} x1="0" x2="100" y1={y(g)} y2={y(g)} stroke="var(--line)" vectorEffect="non-scaling-stroke" />)}
          {at != null && <line x1={x(i)} x2={x(i)} y1="0" y2="100" stroke="var(--line-strong)" vectorEffect="non-scaling-stroke" />}
          <polyline points={data.map((p, k) => `${x(k)},${y(p.rate)}`).join(" ")} fill="none" stroke="var(--blue)" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <i aria-hidden style={{ position: "absolute", left: `${x(i)}%`, top: `${y(d.rate)}%`, width: 10, height: 10, translate: "-50% -50%", borderRadius: 5, background: "var(--blue)", boxShadow: "0 0 0 2px var(--paper)", pointerEvents: "none" }} />
        <span className="tip" style={{ left: `clamp(44px, ${x(i)}%, calc(100% - 20px))`, top: -38 }}>{fmtDate(d.date, { day: "numeric", month: "short" })}: {d.rate}%</span>
        {[floor, 100].map((g) => <span key={g} className="small muted num" style={{ position: "absolute", left: "calc(100% + 8px)", top: `${y(g)}%`, translate: "0 -50%" }}>{g}%</span>)}
      </div>
      <figcaption className="row between small muted" style={{ marginTop: 8, marginRight: 44 }}>
        <span>{fmtDate(data[0]!.date, { day: "numeric", month: "short" })}</span>
        <span>{fmtDate(data.at(-1)!.date, { day: "numeric", month: "short" })}</span>
      </figcaption>
      <table className="sr"><tbody>{data.map((p) => <tr key={p.date}><th>{p.date}</th><td>{p.rate}%</td></tr>)}</tbody></table>
    </figure>
  );
}
