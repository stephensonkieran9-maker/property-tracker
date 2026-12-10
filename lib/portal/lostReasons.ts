import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";

type Db = ReturnType<typeof createAdminClient>;

// The lost_reason column comes from supabase/offers_lost_reason.sql. Until that's run, offers
// load and save exactly as before; only the reason is missing.

export const LOST_REASON_SQL = "supabase/offers_lost_reason.sql";

export const isMissingColumn = (e: { code?: string; message?: string } | null | undefined) =>
  !!e && (e.code === "42703" || e.code === "PGRST204" || /lost_reason/i.test(e.message ?? ""));

/** Adds lost_reason to lost offers. Leaves it null if the column isn't there yet. */
export async function withLostReasons<T extends { id: string; outcome: string }>(db: Db, rows: T[]): Promise<Array<T & { lost_reason: string | null }>> {
  const ids = rows.filter((r) => r.outcome === "lost").map((r) => r.id);
  const map = new Map<string, string | null>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await db.from("offers").select("id, lost_reason").in("id", ids.slice(i, i + 200));
    if (error) break;
    for (const r of (data ?? []) as Array<{ id: string; lost_reason: string | null }>) map.set(r.id, r.lost_reason);
  }
  return rows.map((r) => ({ ...r, lost_reason: map.get(r.id) ?? null }));
}
