import { requireUser } from "@/lib/auth";
import { getSettings, listMeasurements, MEASUREMENT_KINDS, userTz } from "@/lib/services";
import { PageHeader } from "@/components/app-shell";
import { MeasureClient } from "./client";

export const metadata = { title: "Measure" };
export default async function MeasurePage() {
  const u = await requireUser();
  const [list, s, tz] = await Promise.all([listMeasurements(u.id), getSettings(u.id), userTz(u.id)]);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader label="Body" title="Measurements" subtitle="Bodyweight, body fat and tape measurements." />
      <MeasureClient unit={s.unit === "lb" ? "lb" : "kg"} lengthUnit={s.lengthUnit === "in" ? "in" : "cm"} tz={tz} kinds={[...MEASUREMENT_KINDS]}
        rows={list.map((m) => ({ id: m.id, kind: m.kind, value: m.value, date: m.date.toISOString(), note: m.note }))} />
    </div>
  );
}
