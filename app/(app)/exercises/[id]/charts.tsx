"use client";
import { useState } from "react";
import { SimpleLineChart } from "@/components/line-chart-lazy";

const METRICS = { e1rm: "Best e1RM", max: "Max weight", volume: "Volume", maxReps: "Best set reps", reps: "Total reps" } as const;
type M = keyof typeof METRICS;
const WEIGHTED: M[] = ["e1rm", "max", "volume"], BODYWEIGHT: M[] = ["maxReps", "reps"];

export function ExerciseCharts({ data, unit, bodyweight = false }: { data: { date: string; e1rm: number; max: number; volume: number; reps: number; maxReps: number }[]; unit: string; bodyweight?: boolean }) {
  const shown = bodyweight ? BODYWEIGHT : WEIGHTED;
  const [m, setM] = useState<M>(shown[0]);
  return (
    <section className="mt-8 rounded-xl border bg-card p-4">
      <div className="mb-3 flex gap-1 rounded-full border p-0.5 text-sm w-fit">
        {shown.map((k) => <button key={k} onClick={() => setM(k)} className={`rounded-full px-3 py-1 ${m === k ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>{METRICS[k]}</button>)}
      </div>
      {data.length < 2 ? <p className="py-12 text-center text-sm text-muted-foreground">Log this exercise twice to see a trend.</p> : (
        <SimpleLineChart data={data} dataKey={m} label={bodyweight ? METRICS[m] : `${METRICS[m]} (${unit})`} className="h-56 w-full" />
      )}
    </section>
  );
}
