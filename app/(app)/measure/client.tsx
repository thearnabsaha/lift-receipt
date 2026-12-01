"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CloudOff, Pencil, Plus, Ruler, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { SimpleLineChart } from "@/components/line-chart-lazy";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { deleteMeasurementAction, logMeasurementAction, updateMeasurementAction, updateSettingsAction } from "@/app/actions";
import { pendingMeasureOps, queueMeasureOp } from "@/lib/offline";
import {
  applyOps, dateKeyToInstant, fmtShown, isFutureKey, kindLabel, NOTE_MAX, parseDecimal, seriesDelta, seriesFor, toShown, toStored,
  unitLabel, validateStored, type LengthUnit, type MassUnit, type MOp, type MRow,
} from "@/lib/measure";
import { localDateKey } from "@/lib/tz";
import { cn } from "@/lib/utils";

type Props = { rows: MRow[]; kinds: string[]; unit: MassUnit; lengthUnit: LengthUnit; tz: string };
type Form = { id: string | null; kind: string; value: string; date: string; note: string };

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `m-${Date.now()}-${Math.random().toString(36).slice(2)}`);
const fmtDay = (iso: string, tz: string) => new Date(iso).toLocaleDateString(undefined, { timeZone: tz, weekday: "short", day: "numeric", month: "short", year: "numeric" });
/** network failure (offline, flaky gym wifi) vs a real server answer */
const isNetErr = (e: unknown) => !navigator.onLine || (e instanceof TypeError) || /fetch|network|load failed/i.test(String((e as Error)?.message ?? e));

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: T[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-full border p-0.5 text-sm">
      {options.map((o) => <button key={o} type="button" role="radio" aria-checked={value === o} onClick={() => value !== o && onChange(o)}
        className={cn("min-h-9 rounded-full px-3", value === o ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>{o}</button>)}
    </div>
  );
}

export function MeasureClient({ rows: serverRows, kinds, unit: unit0, lengthUnit: len0, tz }: Props) {
  const router = useRouter();
  const [unit, setUnit] = useState(unit0); const [len, setLen] = useState(len0);
  useEffect(() => setUnit(unit0), [unit0]); useEffect(() => setLen(len0), [len0]);
  const [ops, setOps] = useState<MOp[]>([]);
  const loadOps = useCallback(() => { pendingMeasureOps().then(setOps).catch(() => {}); }, []);
  useEffect(() => {
    loadOps();
    const onChange = () => { loadOps(); router.refresh(); };
    const onRejected = (e: Event) => toast.error(`An offline measurement couldn't be saved: ${(e as CustomEvent<string[]>).detail[0]}`);
    window.addEventListener("lr-measure", onChange); window.addEventListener("lr-measure-rejected", onRejected);
    return () => { window.removeEventListener("lr-measure", onChange); window.removeEventListener("lr-measure-rejected", onRejected); };
  }, [loadOps, router]);
  const rows = useMemo(() => applyOps(serverRows, ops), [serverRows, ops]);

  const latest = useMemo(() => { const m = new Map<string, MRow>(); for (const r of rows) if (!m.has(r.kind)) m.set(r.kind, r); return m; }, [rows]);
  const [kind, setKind] = useState(() => serverRows[0]?.kind ?? "bodyweight");
  const series = useMemo(() => seriesFor(rows, kind, tz, unit, len), [rows, kind, tz, unit, len]);
  const delta = seriesDelta(series);
  const log = rows.filter((r) => r.kind === kind);

  // ---------- add / edit form ----------
  const [form, setForm] = useState<Form | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const today = () => localDateKey(new Date(), tz);
  const openAdd = (k = kind) => { setErr(null); setForm({ id: null, kind: k, value: "", date: today(), note: "" }); };
  const openEdit = (r: MRow) => { setErr(null); setForm({ id: r.id, kind: r.kind, value: fmtShown(r.kind, r.value, unit, len).replace(/,/g, ""), date: localDateKey(new Date(r.date), tz), note: r.note ?? "" }); };

  const check = (f: Form): { error: string } | { data: { kind: string; value: number; date: string; note: string | null } } => {
    const shown = parseDecimal(f.value);
    if (shown == null) return { error: f.value.trim() ? "That doesn't look like a number" : "Enter a value" };
    const stored = toStored(f.kind, shown, unit, len);
    const e = validateStored(f.kind, stored, unit, len); if (e) return { error: e };
    if (!f.date) return { error: "Pick a date" };
    if (isFutureKey(f.date, tz)) return { error: "The date can't be in the future" };
    // editing and keeping the same day: keep the original time so the order doesn't jump
    const orig = f.id ? rows.find((r) => r.id === f.id) : null;
    const at = orig && localDateKey(new Date(orig.date), tz) === f.date ? new Date(orig.date) : dateKeyToInstant(f.date, tz);
    if (!at) return { error: "Pick a valid date" };
    const note = f.note.trim(); if (note.length > NOTE_MAX) return { error: `Note is too long (max ${NOTE_MAX})` };
    return { data: { kind: f.kind, value: stored, date: at.toISOString(), note: note || null } };
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form || busy.current) return; // no double submit
    const c = check(form); if ("error" in c) { setErr(c.error); return; }
    busy.current = true; setSaving(true); setErr(null);
    const id = form.id ?? newId(); const editing = !!form.id;
    const wasPending = ops.some((o) => o.id === id && o.op === "create");
    const offlineSave = async () => {
      await queueMeasureOp(editing && !wasPending ? { op: "update", id, data: c.data } : { op: "create", id, data: c.data });
      loadOps(); setForm(null); toast("Saved on this device. It will sync when you're back online.", { icon: <CloudOff className="size-4" /> });
    };
    try {
      if (!navigator.onLine || wasPending) { await offlineSave(); return; }
      const r = editing ? await updateMeasurementAction(id, c.data) : await logMeasurementAction({ id, ...c.data });
      if (!r.ok) { setErr(r.error); return; }
      setKind(c.data.kind); setForm(null);
      toast.success(editing ? "Updated" : `${kindLabel(c.data.kind)} logged`);
      router.refresh();
    } catch (ex) {
      if (isNetErr(ex)) await offlineSave(); else setErr("Couldn't save. Try again.");
    } finally { busy.current = false; setSaving(false); }
  };

  const [confirmDel, setConfirmDel] = useState(false);
  const remove = async (id: string) => {
    if (busy.current) return; busy.current = true; setSaving(true);
    try {
      const pendingCreate = ops.some((o) => o.id === id && o.op === "create");
      if (!navigator.onLine || pendingCreate) await queueMeasureOp({ op: "delete", id });
      else { try { await deleteMeasurementAction(id); } catch (ex) { if (!isNetErr(ex)) throw ex; await queueMeasureOp({ op: "delete", id }); } }
      loadOps(); setForm(null); setConfirmDel(false); toast.success("Deleted"); router.refresh();
    } catch { toast.error("Couldn't delete. Try again."); } finally { busy.current = false; setSaving(false); }
  };

  const changeUnits = async (p: { unit?: MassUnit; lengthUnit?: LengthUnit }) => {
    if (p.unit) setUnit(p.unit); if (p.lengthUnit) setLen(p.lengthUnit);
    try { await updateSettingsAction(p); router.refresh(); } catch { toast.error("Couldn't change units"); setUnit(unit0); setLen(len0); }
  };

  const formUnit = form ? unitLabel(form.kind, unit, len) : "";
  const formShown = form ? parseDecimal(form.value) : null;
  const formHint = form && form.kind === "bodyweight" && formShown != null && formShown > 0 ? `≈ ${Math.round(toShown("bodyweight", toStored("bodyweight", formShown, unit, len), unit === "kg" ? "lb" : "kg", len) * 10) / 10} ${unit === "kg" ? "lb" : "kg"}` : null;

  return (
    <div data-testid="measure">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button className="h-11" onClick={() => openAdd()} data-testid="measure-add-top"><Plus className="size-4" />Add measurement</Button>
        <div className="ml-auto flex items-center gap-2">
          <Seg label="Weight unit" value={unit} options={["kg", "lb"] as MassUnit[]} onChange={(u) => changeUnits({ unit: u })} />
          <Seg label="Length unit" value={len} options={["cm", "in"] as LengthUnit[]} onChange={(l) => changeUnits({ lengthUnit: l })} />
        </div>
      </div>

      {!rows.length ? (
        <section className="rounded-xl border bg-card px-6 py-10 text-center" data-testid="measure-empty">
          <Ruler className="mx-auto size-8 text-muted-foreground" strokeWidth={1.5} />
          <h2 className="mt-3 text-lg font-semibold">No measurements yet</h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">Log your bodyweight, body fat or tape measurements (waist, chest, arms…). Each one gets its own history and trend chart.</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button className="h-11" onClick={() => openAdd("bodyweight")}>Log bodyweight</Button>
            <Button className="h-11" variant="outline" onClick={() => openAdd("waist")}>Log waist</Button>
          </div>
        </section>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-4" role="tablist" aria-label="Measurements">
            {kinds.map((k) => { const r = latest.get(k); return (
              <button key={k} role="tab" aria-selected={k === kind} data-kind={k} onClick={() => setKind(k)} className={cn("min-h-16 bg-card p-3 text-left active:bg-muted/60", k === kind && "ring-2 ring-inset ring-primary")}>
                <p className="mono-label">{kindLabel(k)}</p>
                <p className="font-mono font-semibold tabular-nums">{r ? `${fmtShown(k, r.value, unit, len)} ${unitLabel(k, unit, len)}` : <span className="text-muted-foreground">—</span>}</p>
              </button>); })}
          </div>

          <section className="mt-6 rounded-xl border bg-card p-4" data-testid="measure-chart">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <p className="mono-label">{kindLabel(kind)} trend</p>
              {delta != null && <p className="font-mono text-xs tabular-nums text-muted-foreground">{delta > 0 ? "+" : ""}{delta} {unitLabel(kind, unit, len)} since {series[0].date}</p>}
            </div>
            {series.length < 2 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">
                <p>{series.length ? "Log one more day to see a chart." : `No ${kindLabel(kind).toLowerCase()} entries yet.`}</p>
                <Button variant="outline" className="mt-3 h-10" onClick={() => openAdd(kind)}><Plus className="size-4" />Log {kindLabel(kind).toLowerCase()}</Button>
              </div>
            ) : (
              <SimpleLineChart data={series} dataKey="value" label={`${kindLabel(kind)} (${unitLabel(kind, unit, len)})`} className="h-52 w-full" />
            )}
          </section>

          <section className="mt-6" data-testid="measure-log">
            <p className="mono-label mb-2">History · {kindLabel(kind)} · {log.length}</p>
            {log.length ? (
              <div className="overflow-hidden rounded-xl border bg-card">
                {log.map((r) => (
                  <button key={r.id} type="button" onClick={() => openEdit(r)} data-testid="measure-row" className="flex w-full items-center gap-3 border-b px-4 py-3 text-left last:border-0 active:bg-muted/60">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm">{fmtDay(r.date, tz)}</span>
                      {r.note && <span className="block truncate text-xs text-muted-foreground">{r.note}</span>}
                    </span>
                    {"pending" in r && r.pending && <CloudOff className="size-3.5 text-muted-foreground" aria-label="Not synced yet" />}
                    <span className="font-mono text-sm font-semibold tabular-nums">{fmtShown(r.kind, r.value, unit, len)} {unitLabel(r.kind, unit, len)}</span>
                    <Pencil className="size-3.5 text-muted-foreground" aria-hidden />
                  </button>
                ))}
              </div>
            ) : <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Nothing logged for {kindLabel(kind).toLowerCase()} yet.</p>}
          </section>
        </>
      )}

      {/* always reachable above the tab bar: sticks to the bottom of the app's scroller */}
      <div className="pointer-events-none sticky bottom-3 z-10 mt-6 flex justify-end">
        <Button className="pointer-events-auto h-12 rounded-full px-5 shadow-lg" onClick={() => openAdd()} data-testid="measure-add" aria-label="Add measurement"><Plus className="size-5" />Add</Button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Dates follow your time zone ({tz.replace(/_/g, " ")}). Units also live in <Link href="/settings" className="underline underline-offset-4">Settings</Link>.</p>

      <Dialog open={!!form} onOpenChange={(o) => { if (!o && !saving) { setForm(null); setConfirmDel(false); } }}>
        <DialogContent className="top-[calc(env(safe-area-inset-top)+0.75rem)] max-h-[calc(100dvh-env(safe-area-inset-top)-1.5rem)] translate-y-0 overflow-y-auto sm:top-1/2 sm:-translate-y-1/2" data-testid="measure-form">
          <DialogHeader>
            <DialogTitle>{form?.id ? "Edit measurement" : "Add measurement"}</DialogTitle>
            <DialogDescription className="sr-only">Pick what you measured, the value, the date and an optional note.</DialogDescription>
          </DialogHeader>
          {form && (
            <form onSubmit={submit} noValidate className="grid gap-3">
              <label className="grid gap-1"><span className="mono-label">Measurement</span>
                <select aria-label="Measurement" value={form.kind} onChange={(e) => { setErr(null); setForm({ ...form, kind: e.target.value }); }}
                  className="h-11 rounded-md border bg-background px-3 text-base">
                  {kinds.map((k) => <option key={k} value={k}>{kindLabel(k)} ({unitLabel(k, unit, len)})</option>)}
                </select>
              </label>
              <label className="grid gap-1"><span className="mono-label">Value</span>
                <div className="relative">
                  <Input aria-label="Value" inputMode="decimal" autoComplete="off" enterKeyHint="done" className="h-11 pr-12 text-base tabular-nums" placeholder={latest.get(form.kind) ? fmtShown(form.kind, latest.get(form.kind)!.value, unit, len) : "0.0"}
                    value={form.value} onChange={(e) => { setErr(null); setForm({ ...form, value: e.target.value.replace(/[^\d.,]/g, "").slice(0, 8) }); }} aria-invalid={!!err} />
                  <span className="mono-label pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">{formUnit}</span>
                </div>
                {formHint && <span className="text-xs text-muted-foreground">{formHint}</span>}
              </label>
              <label className="grid gap-1"><span className="mono-label">Date</span>
                <Input aria-label="Date" type="date" className="h-11 text-base" max={today()} min="1950-01-01" value={form.date} onChange={(e) => { setErr(null); setForm({ ...form, date: e.target.value }); }} />
              </label>
              <label className="grid gap-1"><span className="mono-label">Note (optional)</span>
                <Textarea aria-label="Note" rows={2} maxLength={NOTE_MAX} className="text-base" placeholder="e.g. morning, before breakfast" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
              </label>
              {err && <p role="alert" className="text-sm text-destructive" data-testid="measure-error">{err}</p>}
              <div className="flex gap-2 pt-1">
                {form.id && !confirmDel && <Button type="button" variant="outline" className="h-11" disabled={saving} onClick={() => setConfirmDel(true)} aria-label="Delete"><Trash2 className="size-4" /></Button>}
                <Button type="submit" className="h-11 flex-1" disabled={saving}>{saving ? "Saving…" : form.id ? "Save changes" : "Save"}</Button>
              </div>
              {form.id && confirmDel && (
                <div className="flex items-center gap-2 rounded-md border border-destructive/40 p-2 text-sm" data-testid="measure-confirm-delete">
                  <span className="flex-1">Delete this entry?</span>
                  <Button type="button" variant="ghost" className="h-10" onClick={() => setConfirmDel(false)}>Keep</Button>
                  <Button type="button" variant="destructive" className="h-10" disabled={saving} onClick={() => remove(form.id!)}>Delete</Button>
                </div>
              )}
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
