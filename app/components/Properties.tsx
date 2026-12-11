"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

interface Prop {
  id: number;
  name: string;
  city: string;
  onboardedAt: string;
  onHold: boolean;
  since: string | null;
  by: string | null;
  note: string | null;
  lastArrival: string | null;
  nextArrival: string | null;
}
interface Data {
  properties: Prop[];
  gone: Array<{ id: number; name: string; since: string }>;
  unmatchedSeed: string[];
}
type Show = "all" | "hold" | "counting";

const pretty = (iso: string | null) =>
  iso ? new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "";

export default function Properties() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<number | null>(null);
  const [show, setShow] = useState<Show>("hold");
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/properties", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setData(json);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load.");
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const send = async (payload: Record<string, unknown>, id: number | null, optimistic?: (d: Data) => Data) => {
    if (!data) return;
    const before = data;
    if (optimistic) setData(optimistic(data));
    setSaving(id);
    try {
      const res = await fetch("/api/properties", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setData(json);
      setError(null);
    } catch (e) {
      setData(before);
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setSaving(null);
    }
  };

  const toggle = (p: Prop) =>
    send({ id: p.id, onHold: !p.onHold }, p.id, (d) => ({
      ...d,
      properties: d.properties.map((x) => (x.id === p.id ? { ...x, onHold: !p.onHold, since: p.onHold ? null : new Date().toISOString().slice(0, 10), note: null, by: null } : x)),
    }));

  const counts = useMemo(() => {
    const ps = data?.properties ?? [];
    const hold = ps.filter((p) => p.onHold).length;
    return { all: ps.length, hold, counting: ps.length - hold };
  }, [data]);

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data?.properties ?? []).filter(
      (p) =>
        (show === "all" || (show === "hold" ? p.onHold : !p.onHold)) &&
        (!t || p.name.toLowerCase().includes(t) || p.city.toLowerCase().includes(t))
    );
  }, [data, show, q]);

  return (
    <main className="kb-main">
      <div className="kb-head">
        <div>
          <div className="kb-date">Portfolio · Reporting</div>
          <h1 className="kb-hello">
            Properties <em>on hold.</em>
          </h1>
        </div>
      </div>

      {!data && !error && <div className="kb-loading">Loading properties…</div>}
      {error && !data && <div className="kb-error" style={{ marginBottom: 14 }}>{error}</div>}
      {error && data && (
        <div className="kp-toast" role="alert" onClick={() => setError(null)}>
          {error}
          <span>Tap to close</span>
        </div>
      )}

      {data && (
        <>
          <div className="kb-kpis" style={{ marginBottom: 14 }}>
            <div className="kb-kpi">
              <span className="kb-kpi-l">Counted in figures</span>
              <span className="kb-kpi-v">{counts.counting}</span>
              <span className="kb-kpi-s">Active properties</span>
            </div>
            <div className="kb-kpi">
              <span className="kb-kpi-l">On hold</span>
              <span className="kb-kpi-v">{counts.hold}</span>
              <span className="kb-kpi-s">Left out of reporting</span>
            </div>
            <div className="kb-kpi">
              <span className="kb-kpi-l">In Hostaway</span>
              <span className="kb-kpi-v">{counts.all}</span>
              <span className="kb-kpi-s">All listings</span>
            </div>
          </div>

          <section className="kb-card" style={{ marginBottom: 14 }}>
            <p className="kb-sub" style={{ margin: 0 }}>
              Properties on hold stay in Hostaway but are left out of occupancy, bookings, revenue, ADR, Keapr Revenue
              Combined, Finance, Hostaway-linked targets and the property count. Guest messages for them still show in the
              inbox. While a property is on hold it&apos;s left out of every period, past months included; switch it back and
              it counts again straight away.
            </p>
          </section>

          {data.unmatchedSeed.length > 0 && (
            <section className="kb-card kp-warn" style={{ marginBottom: 14 }}>
              <div className="kb-cardhead">
                <div>
                  <h3>Not found in Hostaway</h3>
                  <p className="kb-sub">These names from the starting list didn&apos;t match a Hostaway listing, so they weren&apos;t put on hold. Find them below and switch them on.</p>
                </div>
                <button className="kb-more" style={{ marginTop: 0 }} onClick={() => send({ dismissUnmatched: true }, null)}>
                  Dismiss
                </button>
              </div>
              <ul className="kp-missing">
                {data.unmatchedSeed.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </section>
          )}

          <div className="ki-toolbar">
            <div className="ki-kinds">
              {(
                [
                  ["hold", "On hold", counts.hold],
                  ["counting", "Counted", counts.counting],
                  ["all", "All", counts.all],
                ] as Array<[Show, string, number]>
              ).map(([k, label, n]) => (
                <button key={k} className={`ki-chip${show === k ? " on" : ""}`} onClick={() => setShow(k)}>
                  {label}
                  <span>{n}</span>
                </button>
              ))}
            </div>
            <input className="kg-search" placeholder="Search properties or areas…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>

          <section className="kb-card">
            {list.length === 0 ? (
              <div className="kb-empty">{show === "hold" && !q ? "No properties on hold." : "No properties match."}</div>
            ) : (
              <div className="kp-list">
                {list.map((p) => (
                  <Row key={p.id} p={p} busy={saving === p.id} onToggle={() => toggle(p)} onNote={(note) => send({ id: p.id, note }, p.id)} />
                ))}
              </div>
            )}
          </section>

          {data.gone.length > 0 && (
            <section className="kb-card" style={{ marginTop: 14 }}>
              <h3>On hold but no longer in Hostaway</h3>
              <p className="kb-sub">These have left Hostaway, so they show as lost on Growth.</p>
              <div className="kp-list">
                {data.gone.map((g) => (
                  <div className="kp-row" key={g.id}>
                    <div className="kp-main">
                      <div className="kp-name">{g.name}</div>
                      <div className="kp-meta">On hold since {pretty(g.since)}</div>
                    </div>
                    <button className="kb-more" style={{ marginTop: 0 }} onClick={() => send({ id: g.id, onHold: false }, g.id)}>
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </main>
  );
}

function Row({ p, busy, onToggle, onNote }: { p: Prop; busy: boolean; onToggle: () => void; onNote: (note: string) => void }) {
  const [note, setNote] = useState(p.note ?? "");
  useEffect(() => setNote(p.note ?? ""), [p.note]);
  const stays = [p.lastArrival && `Last arrival ${pretty(p.lastArrival)}`, p.nextArrival && `Next ${pretty(p.nextArrival)}`].filter(Boolean).join(" · ");

  return (
    <div className={`kp-row${p.onHold ? " held" : ""}`}>
      <div className="kp-main">
        <div className="kp-name">{p.name}</div>
        <div className="kp-meta">
          {p.city}
          {stays && ` · ${stays}`}
        </div>
        {p.onHold && (
          <>
            <div className="kp-meta kp-since">
              On hold since {pretty(p.since)}
              {p.by && ` · ${p.by}`}
            </div>
            <input
              className="kp-note"
              placeholder="Reason (optional), e.g. owner refurbishing"
              value={note}
              maxLength={200}
              onChange={(e) => setNote(e.target.value)}
              onBlur={() => note !== (p.note ?? "") && onNote(note)}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            />
          </>
        )}
      </div>
      <button
        className={`kp-switch${p.onHold ? " on" : ""}`}
        role="switch"
        aria-checked={p.onHold}
        aria-label={`${p.name}: ${p.onHold ? "on hold" : "counted"}`}
        disabled={busy}
        onClick={onToggle}
      >
        <span className="kp-switch-label">{p.onHold ? "On hold" : "Counted"}</span>
        <span className="kp-knob" />
      </button>
    </div>
  );
}
