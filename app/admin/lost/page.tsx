import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAccess } from "@/lib/portal/auth";
import Gate from "../../components/portal/Gate";
import LostOffers from "../../components/portal/LostOffers";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Keapr · Offers lost by location" };

export default async function LostPage() {
  const access = await getAccess();
  if (access.kind === "signed-out") redirect("/login?next=/admin/lost");
  if (access.kind !== "ok" || access.me.role !== "admin") return <Gate access={access} adminOnly />;
  return <LostOffers />;
}
