import { NextResponse } from "next/server";
import { requireMember } from "@/lib/portal/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { currentMonth, isMonth, monthBounds, shiftMonth } from "@/lib/portal/period";
import { peopleNames } from "@/lib/portal/stats";
import type { LostData, LostRow as Row } from "@/lib/portal/lost";
import { aggregateLost } from "@/lib/portal/lostAreas";
import { isMissingColumn } from "@/lib/portal/lostReasons";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f-]{36}$/i;
const BASE = "id, user_id, location, address, outcome, outcome_at, model, booking_value, worth_to_keapr";


// Offers lost by town (from the requested location; see lostAreas.ts), for a month or year to date (UK time), dated by when they were marked won or lost.
export async function GET(req: Request) {
  const auth = await requireMember("admin");
  if ("res" in auth) return auth.res;
  const q = new URL(req.url).searchParams;
  const now = currentMonth();
  const mode = q.get("mode") === "ytd" ? "ytd" : "month";
  const thisYear = Number(now.slice(0, 4));
  const year = Math.min(thisYear, Math.max(2020, Number(q.get("year")) || thisYear));
  const month = isMonth(q.get("month")) && q.get("month")! <= now ? q.get("month")! : now;
  const user = UUID.test(q.get("user") ?? "") ? q.get("user")! : null;
  const model = q.get("model") === "managed" || q.get("model") === "arbitraged" ? q.get("model")! : null;

  // The chosen period, and the 12 months up to its end for the month-by-month view.
  const endMonth = mode === "month" ? month : year === thisYear ? now : `${year}-12`;
  const startMonth = mode === "month" ? month : `${year}-01`;
  const period = { from: monthBounds(startMonth).from, to: monthBounds(endMonth).to };
  const months = Array.from({ length: 12 }, (_, i) => shiftMonth(endMonth, i - 11));
  const fetchFrom = monthBounds(months[0] < startMonth ? months[0] : startMonth).from;

  const db = createAdminClient();
  const load = async (cols: string) => {
    const rows: Row[] = [];
    for (let from = 0; from < 200_000; from += 1000) {
      let s = db.from("offers").select(cols).in("outcome", ["won", "lost"]).gte("outcome_at", fetchFrom).lt("outcome_at", period.to);
      if (user) s = s.eq("user_id", user);
      if (model) s = s.eq("model", model);
      const { data, error } = await s.order("outcome_at", { ascending: true }).range(from, from + 999);
      if (error) return { error };
      rows.push(...((data ?? []) as unknown as Row[]));
      if (!data || data.length < 1000) break;
    }
    return { rows };
  };

  try {
    let reasonsReady = true;
    let res = await load(`${BASE}, lost_reason`);
    if ("error" in res && isMissingColumn(res.error)) {
      reasonsReady = false;
      res = await load(BASE);
    }
    if ("error" in res) throw new Error(res.error?.message);
    const rows = res.rows;

    const areas = aggregateLost(rows, months, period.from);

    const seen = new Set(rows.map((r) => r.user_id));
    if (user) seen.add(user);
    const names = await peopleNames(db, [...seen]);
    const people = [...names.entries()].filter(([id, v]) => v.active || seen.has(id)).map(([id, v]) => ({ id, name: v.name })).sort((a, b) => a.name.localeCompare(b.name));

    const body: LostData = { mode, month, year, months, areas, reasonsReady, people };
    return NextResponse.json(body);
  } catch (e) {
    console.error("[admin/lost]", e);
    return NextResponse.json({ error: "Couldn't load lost offers." }, { status: 500 });
  }
}
