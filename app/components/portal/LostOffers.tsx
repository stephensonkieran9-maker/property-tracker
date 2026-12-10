"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, gbp, monthName, pct, shiftMonth, short } from "@/lib/portal/format";
import { LOST_REASONS, isCatchAll, reasonLabel, type LostArea, type LostData } from "@/lib/portal/lost";

type Mode = "month" | "ytd";
type View = "table" | "chart" | "reasons" | "months";
type SortKey = "area" | "lost" | "won" | "winRate" | "lostValue" | "lostWorth";

const TOP = 15;
const ukNow = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" }).slice(0, 7);
const shortMonth = (m: string) => new Date(m + "-01T12:00:00Z").toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
/** Red shading for "more lost" (one hue, light → strong). */
const heat = (v: number, max: number) => (v <= 0 || max <= 0 ? undefined : { background: `rgba(239, 91, 91, ${(0.12 + 0.68 * (v / max)).toFixed(2)})` });
const topReason = (a: LostArea) => {
  const e = Object.entries(a.reasons).filter(([k]) => k !== "none").sort((x, y) => y[1] - x[1])[0];
  return e ? `${reasonLabel(e[0])} (${e[1]})` : "—";
};

export default function LostOffers() {
  const now = ukNow();
  const [f, setF] = useState({ mode: "month" as Mode, month: now, year: Number(now.slice(0, 4)), user: "", model: "" });
  const [view, setView] = useState<View>("table");
  const [data, setData] = useState<LostData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const q = new URLSearchParams({ mode: f.mode, month: f.month, year: String(f.year) });
    if (f.user) q.set("user", f.user);
    if (f.model) q.set("model", f.model);
    try {
      setData(await api<LostData>(`/api/portal/admin/lost?${q}`));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load.");
    } finally {
      setLoading(false);
    }
  }, [f]);
  useEffect(() => {
    load();
  }, [load]);

  // Offers with no usable location sit apart: they don't count in any figure, chart or table above.
  const decided = useMemo(() => (data?.areas ?? []).filter((a) => a.lost + a.won > 0), [data]);
  const areas = useMemo(() => decided.filter((a) => !isCatchAll(a.area)), [decided]);
  const unplaced = useMemo(() => decided.filter((a) => isCatchAll(a.area)), [decided]);
  const placedData = useMemo(() => (data ? { ...data, areas: data.areas.filter((a) => !isCatchAll(a.area)) } : null), [data]);
  const [showUnplaced, setShowUnplaced] = useState(false);
  const unplacedLost = unplaced.reduce((s, a) => s + a.lost, 0);
  const unplacedWon = unplaced.reduce((s, a) => s + a.won, 0);
  const t = useMemo(() => {
    const s = { lost: 0, won: 0, lostValue: 0, lostWorth: 0, worthMissing: 0, reasons: {} as Record<string, number> };
    for (const a of areas) {
      s.lost += a.lost;
      s.won += a.won;
      s.lostValue += a.lostValue;
      s.lostWorth += a.lostWorth;
      s.worthMissing += a.lostWorthMissing;
      for (const [k, v] of Object.entries(a.reasons)) s.reasons[k] = (s.reasons[k] ?? 0) + v;
    }
    return s;
  }, [areas]);
  const worst = areas.find((a) => a.lost > 0);
  const label = f.mode === "month" ? monthName(f.month) : `${f.year} to date`;
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });

  return (
    <main className="kb-main pt-admin lo">
      <div className="kb-head">
        <div>
          <div className="kb-date">Bookings team · Offers</div>
          <h1 className="kb-hello">Lost by <em>location</em></h1>
        </div>
        <div className="kb-headr">
          <a className="pt-link" href="/admin">Offers admin</a>
        </div>
      </div>

      <div className="pt-filters">
        <div className="kb-pills" role="radiogroup" aria-label="Period">
          {([["month", "Month"], ["ytd", "Year to date"]] as const).map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={f.mode === k} className={`kb-pill${f.mode === k ? " on" : ""}`} onClick={() => set({ mode: k })}>{l}</button>
          ))}
        </div>
        {f.mode === "month" ? (
          <div className="pt-month">
            <button onClick={() => set({ month: shiftMonth(f.month, -1) })} aria-label="Previous month">‹</button>
            <b>{monthName(f.month)}</b>
            <button onClick={() => set({ month: shiftMonth(f.month, 1) })} disabled={f.month >= now} aria-label="Next month">›</button>
          </div>
        ) : (
          <div className="pt-month">
            <button onClick={() => set({ year: f.year - 1 })} disabled={f.year <= 2020} aria-label="Previous year">‹</button>
            <b>{f.year === Number(now.slice(0, 4)) ? `${f.year} so far` : f.year}</b>
            <button onClick={() => set({ year: f.year + 1 })} disabled={f.year >= Number(now.slice(0, 4))} aria-label="Next year">›</button>
          </div>
        )}
        <select value={f.user} onChange={(e) => set({ user: e.target.value })} aria-label="Person">
          <option value="">Everyone</option>
          {data?.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select value={f.model} onChange={(e) => set({ model: e.target.value })} aria-label="Model">
          <option value="">Managed + arbitraged</option>
          <option value="managed">Managed</option>
          <option value="arbitraged">Arbitraged</option>
        </select>
        <button className="pt-btn ghost" disabled={!areas.length} onClick={() => downloadCsv([...areas, ...unplaced], label)}>Download CSV</button>
      </div>

      {error && <div className="pt-error">{error}</div>}
      {data && !data.reasonsReady && (
        <div className="pt-warn">Lost reasons aren&apos;t switched on yet. Run <b>supabase/offers_lost_reason.sql</b> in the Supabase SQL Editor, then staff can pick a reason when they mark an offer Lost.</div>
      )}

      <div className="kb-kpis pt-kpis">
        <div className="kb-kpi"><span className="kb-kpi-l">Offers lost</span><span className="kb-kpi-v">{t.lost}</span><span className="kb-kpi-s">of {t.lost + t.won} decided · {label}{unplacedLost + unplacedWon ? ` · ${unplacedLost + unplacedWon} with no location left out` : ""}</span></div>
        <div className="kb-kpi"><span className="kb-kpi-l">Win rate</span><span className="kb-kpi-v">{pct(t.lost + t.won ? t.won / (t.lost + t.won) : null)}</span><span className="kb-kpi-s">{t.won} won</span></div>
        <div className="kb-kpi"><span className="kb-kpi-l">Booking value lost</span><span className="kb-kpi-v">{short(t.lostValue)}</span><span className="kb-kpi-s">{gbp(t.lostWorth)} worth to Keapr{t.worthMissing ? ` (${t.worthMissing} without a figure)` : ""}</span></div>
        <div className="kb-kpi"><span className="kb-kpi-l">Most offers lost</span><span className="kb-kpi-v lo-kpi-area">{worst ? worst.area : "—"}</span><span className="kb-kpi-s">{worst ? `${worst.lost} lost · ${pct(worst.winRate)} win rate` : "nothing lost"}</span></div>
        <div className="kb-kpi"><span className="kb-kpi-l">Reasons given</span><span className="kb-kpi-v">{data?.reasonsReady ? `${t.lost - (t.reasons.none ?? 0)}` : "—"}</span><span className="kb-kpi-s">{data?.reasonsReady ? `of ${t.lost} lost offers` : "database update needed"}</span></div>
      </div>

      <section className="kb-card">
        <div className="kb-cardhead">
          <div>
            <h3>{view === "table" ? "Every area" : view === "chart" ? "Areas losing the most" : view === "reasons" ? "Why offers are lost" : "Offers lost month by month"}</h3>
            <p className="kb-sub">
              {view === "months"
                ? `Last 12 months to ${monthName(data?.months[11] ?? now)} · top ${TOP} areas by offers lost`
                : `${label} · by requested location · dated when the offer was marked won or lost`}
            </p>
          </div>
          <div className="kb-pills" role="tablist" aria-label="View">
            {([["table", "Table"], ["chart", "Chart"], ["reasons", "Reasons"], ["months", "Months"]] as const).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={view === k} className={`kb-pill${view === k ? " on" : ""}`} onClick={() => setView(k)}>{l}</button>
            ))}
          </div>
        </div>

        {loading && !data ? <div className="kb-empty">Loading…</div> : null}
        {data && (
          <div className={loading ? "lo-busy" : undefined}>
            {view === "table" && <AreaTable areas={areas} months={data.months} reasonsReady={data.reasonsReady} />}
            {view === "chart" && <AreaChart areas={areas} />}
            {view === "reasons" && <Reasons areas={areas} total={t.reasons} lost={t.lost} ready={data.reasonsReady} />}
            {view === "months" && placedData && <Months data={placedData} />}
          </div>
        )}
      </section>
      {data && (unplacedLost + unplacedWon > 0 || showUnplaced) && (
        <section className="lo-unplaced">
          <button type="button" className="pt-btn ghost" onClick={() => setShowUnplaced(!showUnplaced)} aria-expanded={showUnplaced}>
            {showUnplaced ? "Hide" : "Show"} offers with no location ({unplacedLost} lost · {unplacedWon} won)
          </button>
          {showUnplaced && (
            <div className="kb-card">
              <h3>No location</h3>
              <p className="kb-sub">{label} · not counted anywhere above. Tap a row to see what was typed, then fix the offer&apos;s requested location in Offers admin.</p>
              <AreaTable areas={unplaced} months={data.months} reasonsReady={data.reasonsReady} />
            </div>
          )}
        </section>
      )}
      <p className="kp-note">
        Each offer is put in a town or city from its requested location: the postcode if there is one, otherwise the town named, otherwise the property&apos;s address, otherwise the county. Every London district counts as London. Tap an area in the table to see what was typed. Pending offers aren&apos;t counted. Place data: Contains OS data &copy; Crown copyright and database right 2026; Royal Mail data &copy; Royal Mail copyright and database right 2026; ONS, Open Government Licence v3.0.
      </p>
    </main>
  );
}

function AreaTable({ areas, months, reasonsReady }: { areas: LostArea[]; months: string[]; reasonsReady: boolean }) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "lost", desc: true });
  const [open, setOpen] = useState<string | null>(null);
  const rows = useMemo(() => {
    const v = (a: LostArea) => (sort.key === "area" ? a.area : sort.key === "winRate" ? a.winRate ?? -1 : a[sort.key]);
    return [...areas].sort((a, b) => {
      const x = v(a), y = v(b);
      const c = typeof x === "string" ? x.localeCompare(String(y)) : (x as number) - (y as number);
      return (sort.desc ? -c : c) || b.lost - a.lost || a.area.localeCompare(b.area);
    });
  }, [areas, sort]);
  if (!areas.length) return <div className="kb-empty">No offers marked won or lost in this period.</div>;

  const head = (key: SortKey, text: string, right = true) => (
    <th className={right ? "r" : undefined} aria-sort={sort.key === key ? (sort.desc ? "descending" : "ascending") : undefined}>
      <button onClick={() => setSort({ key, desc: sort.key === key ? !sort.desc : key !== "area" })}>
        {text}{sort.key === key ? (sort.desc ? " ↓" : " ↑") : ""}
      </button>
    </th>
  );
  const maxLost = Math.max(1, ...areas.map((a) => a.lost));

  return (
    <>
    <div className="lo-sort-m">
      <label>
        Sort by
        <select value={`${sort.key}:${sort.desc ? "d" : "a"}`} onChange={(e) => { const [key, d] = e.target.value.split(":"); setSort({ key: key as SortKey, desc: d === "d" }); }}>
          <option value="lost:d">Most lost</option>
          <option value="lostValue:d">Most value lost</option>
          <option value="winRate:a">Lowest win rate</option>
          <option value="won:d">Most won</option>
          <option value="area:a">Area A–Z</option>
        </select>
      </label>
    </div>
    <ul className="lo-cards">
      {rows.map((a) => (
        <li key={a.area} className={`${open === a.area ? "open" : ""}${isCatchAll(a.area) ? " muted" : ""}`}>
          <button type="button" className="lo-card-top" onClick={() => setOpen(open === a.area ? null : a.area)} aria-expanded={open === a.area}>
            <span className="lo-card-name"><span className="lo-chev">{open === a.area ? "▾" : "▸"}</span>{a.area}</span>
            <span className="lo-cell" style={heat(a.lost, maxLost)}>{a.lost} lost</span>
          </button>
          <div className="lo-card-sub">
            {a.won} won · <span className={a.winRate !== null && a.winRate < 0.25 && a.lost >= 3 ? "lo-bad" : undefined}>{pct(a.winRate)} win rate</span> · {gbp(a.lostValue)} lost
            {reasonsReady && a.lost > 0 ? <> · {topReason(a)}</> : null}
          </div>
          {open === a.area && (
            <div className="lo-card-detail">
              <div className="lo-card-facts">
                <span>Worth to Keapr lost <b>{gbp(a.lostWorth)}</b>{a.lostWorthMissing ? ` (${a.lostWorthMissing} blank)` : ""}</span>
                <span>Managed <b>{a.managedLost}</b> · Arbitraged <b>{a.arbitragedLost}</b></span>
              </div>
              <AreaDetail a={a} months={months} reasonsReady={reasonsReady} />
            </div>
          )}
        </li>
      ))}
    </ul>
    <div className="kf-table-wrap lo-table-wrap">
      <table className="kf-table lo-table">
        <thead>
          <tr>
            {head("area", "Area", false)}
            {head("lost", "Lost")}
            {head("won", "Won")}
            {head("winRate", "Win rate")}
            {head("lostValue", "Value lost")}
            {head("lostWorth", "Worth to Keapr lost")}
            <th className="r">Managed · Arb.</th>
            {reasonsReady && <th>Main reason</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => (
            <Fragment key={a.area}>
              <tr className={`lo-row${open === a.area ? " open" : ""}${isCatchAll(a.area) ? " muted" : ""}`} onClick={() => setOpen(open === a.area ? null : a.area)} aria-expanded={open === a.area}>
                <td className="name"><span className="lo-chev">{open === a.area ? "▾" : "▸"}</span>{a.area}</td>
                <td className="r"><span className="lo-cell" style={heat(a.lost, maxLost)}>{a.lost}</span></td>
                <td className="r">{a.won}</td>
                <td className={`r${a.winRate !== null && a.winRate < 0.25 && a.lost >= 3 ? " lo-bad" : ""}`}>{pct(a.winRate)}</td>
                <td className="r">{gbp(a.lostValue)}</td>
                <td className="r">{gbp(a.lostWorth)}{a.lostWorthMissing ? <small className="lo-miss" title={`${a.lostWorthMissing} lost offer(s) have no worth to Keapr typed in`}> ({a.lostWorthMissing} blank)</small> : null}</td>
                <td className="r muted">{a.managedLost} · {a.arbitragedLost}</td>
                {reasonsReady && <td className="muted">{topReason(a)}</td>}
              </tr>
              {open === a.area && (
                <tr className="lo-detail">
                  <td colSpan={reasonsReady ? 8 : 7}>
                    <AreaDetail a={a} months={months} reasonsReady={reasonsReady} />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

function AreaDetail({ a, months, reasonsReady }: { a: LostArea; months: string[]; reasonsReady: boolean }) {
  const max = Math.max(1, ...a.trend);
  const reasons = Object.entries(a.reasons).sort((x, y) => y[1] - x[1]);
  return (
    <div className="lo-detail-in">
      <div>
        <h4>Lost per month</h4>
        <div className="lo-spark" role="img" aria-label={`Offers lost in ${a.area} per month: ${months.map((m, i) => `${shortMonth(m)} ${a.trend[i]}`).join(", ")}`}>
          {months.map((m, i) => (
            <div key={m} className="lo-spark-col" title={`${monthName(m)}: ${a.trend[i]} lost, ${a.trendWon[i]} won`}>
              <span className="lo-spark-n">{a.trend[i] || ""}</span>
              <i style={{ height: `${(a.trend[i] / max) * 100}%` }} />
              <span className="lo-spark-m">{shortMonth(m).slice(0, 1)}</span>
            </div>
          ))}
        </div>
      </div>
      {reasonsReady && (
        <div>
          <h4>Why</h4>
          {a.lost === 0 ? <p className="kb-sub">Nothing lost.</p> : (
            <ul className="lo-list">
              {reasons.map(([k, n]) => <li key={k}><span>{k === "none" ? "No reason given" : reasonLabel(k)}</span><b>{n}</b></li>)}
            </ul>
          )}
        </div>
      )}
      <div>
        <h4>Typed as</h4>
        {a.variants.length === 0 ? <p className="kb-sub">No location typed.</p> : (
          <ul className="lo-list">
            {a.variants.map((v) => <li key={v.text}><span>{v.text}</span><b>{v.count}</b></li>)}
          </ul>
        )}
      </div>
    </div>
  );
}

function AreaChart({ areas }: { areas: LostArea[] }) {
  const [by, setBy] = useState<"count" | "value">("count");
  const val = (a: LostArea) => (by === "count" ? a.lost : a.lostValue);
  const rows = [...areas].filter((a) => a.lost > 0).sort((a, b) => val(b) - val(a) || b.lost - a.lost).slice(0, TOP);
  const max = Math.max(1, ...rows.map(val));
  return (
    <>
      <div className="pt-metric" role="radiogroup" aria-label="Measure">
        {([["count", "Offers lost"], ["value", "Booking value lost"]] as const).map(([k, l]) => (
          <button key={k} type="button" role="radio" aria-checked={by === k} className={by === k ? "on" : ""} onClick={() => setBy(k)}>{l}</button>
        ))}
      </div>
      {rows.length === 0 ? <div className="kb-empty">Nothing lost in this period.</div> : (
        <ol className="lo-bars">
          {rows.map((a) => (
            <li key={a.area} title={`${a.area}: ${a.lost} lost, ${a.won} won, ${gbp(a.lostValue)} booking value lost`}>
              <div className="lo-bars-top">
                <b>{a.area}</b>
                <span>{by === "count" ? `${a.lost} lost` : gbp(a.lostValue)}</span>
              </div>
              <div className="kb-bar lo-bar"><i className="behind" style={{ width: `${(val(a) / max) * 100}%` }} /></div>
              <div className="lo-bars-sub">
                {a.won} won · win rate {pct(a.winRate)} · {by === "count" ? `${gbp(a.lostValue)} lost` : `${a.lost} offers`}
              </div>
            </li>
          ))}
        </ol>
      )}
      {areas.filter((a) => a.lost > 0).length > TOP && <p className="kp-note">Top {TOP} shown. The table has every area.</p>}
    </>
  );
}

function Reasons({ areas, total, lost, ready }: { areas: LostArea[]; total: Record<string, number>; lost: number; ready: boolean }) {
  if (!ready) return <div className="kb-empty">Reasons appear here once the database update is run and staff start picking them.</div>;
  if (!lost) return <div className="kb-empty">Nothing lost in this period.</div>;
  const keys = [...LOST_REASONS.map(([k]) => k as string), "none"];
  const max = Math.max(1, ...keys.map((k) => total[k] ?? 0));
  const top = [...areas].filter((a) => a.lost > 0).sort((a, b) => b.lost - a.lost).slice(0, TOP);
  const cellMax = Math.max(1, ...top.flatMap((a) => keys.filter((k) => k !== "none").map((k) => a.reasons[k] ?? 0)));
  const used = keys.filter((k) => (total[k] ?? 0) > 0);
  return (
    <>
      <ol className="lo-bars">
        {keys.filter((k) => total[k]).sort((a, b) => (total[b] ?? 0) - (total[a] ?? 0)).map((k) => (
          <li key={k}>
            <div className="lo-bars-top">
              <b className={k === "none" ? "muted" : undefined}>{k === "none" ? "No reason given" : reasonLabel(k)}</b>
              <span>{total[k]} · {pct(total[k] / lost)}</span>
            </div>
            <div className="kb-bar lo-bar"><i className={k === "none" ? "lo-none" : "behind"} style={{ width: `${(total[k] / max) * 100}%` }} /></div>
          </li>
        ))}
      </ol>
      <h4 className="lo-h4">By area</h4>
      <div className="kf-table-wrap">
        <table className="kf-table lo-table lo-matrix">
          <thead>
            <tr>
              <th>Area</th>
              {used.map((k) => <th key={k} className="r">{k === "none" ? "None given" : reasonLabel(k)}</th>)}
            </tr>
          </thead>
          <tbody>
            {top.map((a) => (
              <tr key={a.area}>
                <td className="name">{a.area}</td>
                {used.map((k) => (
                  <td key={k} className="r">
                    <span className={`lo-cell${k === "none" ? " none" : ""}`} style={k === "none" ? undefined : heat(a.reasons[k] ?? 0, cellMax)}>{a.reasons[k] || ""}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Months({ data }: { data: LostData }) {
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (wrap.current) wrap.current.scrollLeft = wrap.current.scrollWidth; // newest months first on phones
  }, [data]);
  const rows = [...data.areas].map((a) => ({ a, sum: a.trend.reduce((s, n) => s + n, 0) })).filter((r) => r.sum > 0).sort((x, y) => y.sum - x.sum).slice(0, TOP);
  const max = Math.max(1, ...rows.flatMap((r) => r.a.trend));
  const totals = data.months.map((_, i) => data.areas.reduce((s, a) => s + a.trend[i], 0));
  const totalsWon = data.months.map((_, i) => data.areas.reduce((s, a) => s + a.trendWon[i], 0));
  if (!rows.length) return <div className="kb-empty">Nothing lost in the last 12 months.</div>;
  return (
    <div className="kf-table-wrap" ref={wrap}>
      <table className="kf-table lo-table lo-matrix">
        <thead>
          <tr>
            <th>Area</th>
            {data.months.map((m) => <th key={m} className="r">{shortMonth(m)}{m.endsWith("-01") || m === data.months[0] ? <small> {m.slice(2, 4)}</small> : null}</th>)}
            <th className="r">Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ a, sum }) => (
            <tr key={a.area}>
              <td className="name">{a.area}</td>
              {a.trend.map((n, i) => (
                <td key={i} className="r"><span className="lo-cell" style={heat(n, max)} title={`${a.area} · ${monthName(data.months[i])}: ${n} lost, ${a.trendWon[i]} won`}>{n || ""}</span></td>
              ))}
              <td className="r"><b>{sum}</b></td>
            </tr>
          ))}
          <tr className="lo-total">
            <td className="name">All areas</td>
            {totals.map((n, i) => <td key={i} className="r" title={`${monthName(data.months[i])}: ${n} lost, ${totalsWon[i]} won`}>{n}</td>)}
            <td className="r">{totals.reduce((s, n) => s + n, 0)}</td>
          </tr>
          <tr className="lo-total sub">
            <td className="name">Win rate</td>
            {totals.map((n, i) => <td key={i} className="r">{pct(n + totalsWon[i] ? totalsWon[i] / (n + totalsWon[i]) : null)}</td>)}
            <td />
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function downloadCsv(areas: LostArea[], label: string) {
  const esc = (v: unknown) => {
    const s = String(v ?? "");
    const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const head = ["Area", "Lost", "Won", "Win rate %", "Booking value lost (£)", "Worth to Keapr lost (£)", "Lost without worth figure", "Managed lost", "Arbitraged lost", ...LOST_REASONS.map(([, l]) => l), "No reason given", "Typed as"];
  const lines = [...areas].sort((a, b) => b.lost - a.lost).map((a) => [
    a.area, a.lost, a.won, a.winRate === null ? "" : Math.round(a.winRate * 100), a.lostValue, a.lostWorth, a.lostWorthMissing, a.managedLost, a.arbitragedLost,
    ...LOST_REASONS.map(([k]) => a.reasons[k] ?? 0), a.reasons.none ?? 0, a.variants.map((v) => v.text).join(" | "),
  ]);
  const csv = [head, ...lines].map((r) => r.map(esc).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `keapr-offers-lost-by-location-${label.replace(/\s+/g, "-").toLowerCase()}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
