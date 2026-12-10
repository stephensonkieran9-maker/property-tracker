import type { Metadata } from "next";
import Properties from "../components/Properties";

export const metadata: Metadata = { title: "Keapr · Properties on hold" };

export default function PropertiesPage() {
  return <Properties />;
}
