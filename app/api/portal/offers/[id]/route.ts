import { NextResponse } from "next/server";
import { requireMember } from "@/lib/portal/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { OFFER_COLUMNS, parseOffer } from "@/lib/portal/offers";
import { isLostReason } from "@/lib/portal/lost";
import { LOST_REASON_SQL, isMissingColumn } from "@/lib/portal/lostReasons";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f-]{36}$/i;

// People can change their own offers; admins can change anyone's.
async function load(id: string) {
  const auth = await requireMember();
  if ("res" in auth) return auth;
  if (!UUID.test(id)) return { res: NextResponse.json({ error: "Offer not found." }, { status: 404 }) };
  const db = createAdminClient();
  const { data } = await db.from("offers").select("id, user_id").eq("id", id).maybeSingle();
  if (!data || (data.user_id !== auth.me.id && auth.me.role !== "admin")) {
    return { res: NextResponse.json({ error: "Offer not found." }, { status: 404 }) };
  }
  return { db };
}

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const r = await load(params.id);
  if ("res" in r) return r.res;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const parsed = parseOffer(body, true);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const hasReason = "lost_reason" in body;
  const reason: string | null = typeof body.lost_reason === "string" && body.lost_reason ? body.lost_reason : null;
  if (hasReason && ((body.lost_reason !== null && body.lost_reason !== "" && typeof body.lost_reason !== "string") || (reason !== null && !isLostReason(reason)))) return NextResponse.json({ error: "Choose a reason from the list." }, { status: 400 });
  const { data, error } = await r.db
    .from("offers")
    .update({ ...parsed.row, updated_at: new Date().toISOString() })
    .eq("id", params.id)
    .select(OFFER_COLUMNS)
    .single();
  if (error) {
    console.error("[offers] update", error);
    return NextResponse.json({ error: "Couldn't save the change." }, { status: 500 });
  }

  // Why it was lost: saved on its own so offers keep working before offers_lost_reason.sql is run.
  // Moving an offer off Lost clears the reason.
  const outcome = (parsed.row.outcome as string | undefined) ?? data.outcome;
  const nextReason = outcome !== "lost" ? null : hasReason ? reason : undefined;
  let lost_reason: string | null = null;
  if (nextReason !== undefined) {
    const r2 = await r.db.from("offers").update({ lost_reason: nextReason }).eq("id", params.id);
    if (r2.error && hasReason) {
      console.error("[offers] lost reason", r2.error);
      return NextResponse.json(
        { error: isMissingColumn(r2.error) ? `Lost reasons need a database update first: run ${LOST_REASON_SQL} in Supabase.` : "Couldn't save the reason." },
        { status: isMissingColumn(r2.error) ? 400 : 500 },
      );
    }
    lost_reason = nextReason;
  } else {
    const cur = await r.db.from("offers").select("lost_reason").eq("id", params.id).maybeSingle();
    lost_reason = (cur.data as { lost_reason?: string | null } | null)?.lost_reason ?? null;
  }
  return NextResponse.json({ offer: { ...data, lost_reason } });
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const r = await load(params.id);
  if ("res" in r) return r.res;
  const { error } = await r.db.from("offers").delete().eq("id", params.id);
  if (error) return NextResponse.json({ error: "Couldn't delete the offer." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
