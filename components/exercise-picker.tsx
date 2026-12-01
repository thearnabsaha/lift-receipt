"use client";
import { useMemo, useRef, useState } from "react";
import { Check, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { normalizeExerciseInput, EX_NAME_MAX, EX_NOTES_MAX } from "@/lib/exercise-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MUSCLES, EQUIPMENT } from "@/lib/data/exercises";
import { createExerciseAction, updateExerciseAction } from "@/app/actions";
import { cn } from "@/lib/utils";
import { FavoriteStar, useFavoriteSet } from "@/components/favorite-star";

export type ExerciseLite = { id: string; name: string; muscle: string; equipment: string; userId?: string | null; fav?: boolean };

export function ExerciseFilters({ q, setQ, muscle, setMuscle, equipment, setEquipment }: {
  q: string; setQ: (s: string) => void; muscle: string; setMuscle: (s: string) => void; equipment: string; setEquipment: (s: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <div className="relative flex-1">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search exercises" className="h-10 pl-9" />
      </div>
      <div className="flex gap-2">
        <Select value={muscle} onValueChange={setMuscle}>
          <SelectTrigger className="h-10 w-full sm:w-36"><SelectValue placeholder="Muscle" /></SelectTrigger>
          <SelectContent><SelectItem value="all">Any muscle</SelectItem>{MUSCLES.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={equipment} onValueChange={setEquipment}>
          <SelectTrigger className="h-10 w-full sm:w-36"><SelectValue placeholder="Equipment" /></SelectTrigger>
          <SelectContent><SelectItem value="all">Any equipment</SelectItem>{EQUIPMENT.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
        </Select>
      </div>
    </div>
  );
}

export function useExerciseFilter(list: ExerciseLite[], isFav?: (id: string) => boolean, favOnly = false) {
  const [q, setQ] = useState(""); const [muscle, setMuscle] = useState("all"); const [equipment, setEquipment] = useState("all");
  const filtered = useMemo(() => {
    const ql = q.toLowerCase().trim();
    const r = list.filter((e) => (!ql || e.name.toLowerCase().includes(ql)) && (muscle === "all" || e.muscle === muscle) && (equipment === "all" || e.equipment === equipment) && (!favOnly || isFav?.(e.id)));
    return isFav ? [...r.filter((e) => isFav(e.id)), ...r.filter((e) => !isFav(e.id))] : r;
  }, [list, q, muscle, equipment, isFav, favOnly]);
  return { filtered, props: { q, setQ, muscle, setMuscle, equipment, setEquipment } };
}

export function CreateExerciseDialog({ trigger, onCreated, defaultName = "", edit }: {
  trigger: React.ReactNode; onCreated?: (e: ExerciseLite) => void; defaultName?: string;
  /** edit an existing custom exercise instead of creating one */ edit?: { id: string; name: string; muscle: string; equipment: string; instructions: string | null };
}) {
  const [open, setOpen] = useState(false);
  const init = () => ({ name: edit?.name ?? defaultName, muscle: edit?.muscle ?? "Other", equipment: edit?.equipment ?? "Other", instructions: edit?.instructions ?? "" });
  const [f, setF] = useState(init);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const busyRef = useRef(false);
  return (
    <Dialog open={open} onOpenChange={(o) => { if (busy) return; setOpen(o); if (o) { setF(init()); setErr(null); } }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="top-[calc(env(safe-area-inset-top)+0.75rem)] max-h-[calc(100dvh-env(safe-area-inset-top)-1.5rem)] translate-y-0 overflow-y-auto sm:top-1/2 sm:-translate-y-1/2" data-testid="exercise-form">
        <DialogHeader><DialogTitle>{edit ? "Edit exercise" : "New exercise"}</DialogTitle><DialogDescription className="sr-only">Name, main muscle, equipment and optional notes.</DialogDescription></DialogHeader>
        <form className="space-y-3" noValidate onSubmit={async (e) => {
          e.preventDefault(); if (busyRef.current) return;
          const n = normalizeExerciseInput(f); if (!n.ok) { setErr(n.error); return; }
          busyRef.current = true; setBusy(true); setErr(null);
          try {
            const r = edit ? await updateExerciseAction(edit.id, n.data) : await createExerciseAction(n.data);
            if (!r.ok) { setErr(r.error); return; }
            toast.success(edit ? "Exercise saved" : "Exercise created"); onCreated?.(r.exercise); setOpen(false);
          } catch { setErr(navigator.onLine ? "Could not save. Try again." : "You're offline. Connect to save the exercise."); }
          finally { busyRef.current = false; setBusy(false); }
        }}>
          <label className="grid gap-1"><span className="mono-label">Name</span>
            <Input autoFocus aria-label="Exercise name" value={f.name} maxLength={EX_NAME_MAX} onChange={(e) => { setErr(null); setF({ ...f, name: e.target.value }); }} placeholder="e.g. Landmine Press" className="h-11 text-base" /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1"><span className="mono-label">Muscle</span>
              <select aria-label="Muscle" value={f.muscle} onChange={(e) => setF({ ...f, muscle: e.target.value })} className="h-11 rounded-md border bg-background px-2 text-base">{MUSCLES.map((m) => <option key={m} value={m}>{m}</option>)}</select></label>
            <label className="grid gap-1"><span className="mono-label">Equipment</span>
              <select aria-label="Equipment" value={f.equipment} onChange={(e) => setF({ ...f, equipment: e.target.value })} className="h-11 rounded-md border bg-background px-2 text-base">{EQUIPMENT.map((m) => <option key={m} value={m}>{m}</option>)}</select></label>
          </div>
          <label className="grid gap-1"><span className="mono-label">Notes / how to (optional)</span>
            <Textarea aria-label="Notes" rows={3} maxLength={EX_NOTES_MAX} value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} placeholder="Cues, seat height, grip…" className="text-base" /></label>
          {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
          <Button type="submit" className="h-11 w-full" disabled={busy}>{busy ? "Saving…" : edit ? "Save changes" : "Save exercise"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ExercisePicker({ exercises, onPick, trigger, open: openP, onOpenChange, replace }: {
  exercises: ExerciseLite[]; onPick: (list: ExerciseLite[], superset: boolean, keepValues: boolean) => void; trigger?: React.ReactNode;
  open?: boolean; onOpenChange?: (o: boolean) => void; /** single-select "Replace exercise" mode */ replace?: string;
}) {
  const [openS, setOpenS] = useState(false);
  const open = openP ?? openS; const setOpen = (o: boolean) => { setOpenS(o); onOpenChange?.(o); };
  const [keep, setKeep] = useState(true);
  const [extra, setExtra] = useState<ExerciseLite[]>([]);
  const all = useMemo(() => [...extra, ...exercises], [extra, exercises]);
  const favs = useFavoriteSet(useMemo(() => exercises.filter((e) => e.fav).map((e) => e.id), [exercises]));
  const [favOnly, setFavOnly] = useState(false);
  const { filtered, props } = useExerciseFilter(all, favs.has, favOnly);
  const [sel, setSel] = useState<string[]>([]);
  const pick = (superset: boolean) => { onPick(sel.map((id) => all.find((e) => e.id === id)!), superset, keep); setSel([]); setOpen(false); };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent className="flex max-h-[90dvh] flex-col gap-3 sm:max-w-lg">
        <DialogHeader><DialogTitle>{replace ? "Replace exercise" : "Add exercises"}</DialogTitle>{replace && <p className="mono-label text-[10px]">Replacing · {replace}</p>}</DialogHeader>
        <ExerciseFilters {...props} />
        <div className="-mt-1 flex gap-2" role="group" aria-label="Filter">
          {([["All", false], ["Favourites", true]] as const).map(([l, v]) => (
            <button key={l} type="button" onClick={() => setFavOnly(v)} aria-pressed={favOnly === v}
              className={cn("h-8 rounded-full border px-3 font-mono text-[11px] uppercase tracking-wider", favOnly === v ? "border-foreground bg-foreground text-background" : "text-muted-foreground")}>
              {v && "★ "}{l}
            </button>
          ))}
        </div>
        <div className="-mx-2 min-h-0 flex-1 overflow-y-auto">
          {filtered.slice(0, 300).map((e) => {
            const on = sel.includes(e.id);
            return (
              <div key={e.id} className={cn("flex items-center rounded-lg hover:bg-muted/60", on && "bg-muted")}>
                <button type="button" onClick={() => setSel((s) => on ? s.filter((x) => x !== e.id) : replace ? [e.id] : [...s, e.id])}
                  className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2.5 text-left">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border bg-card font-mono text-xs">{e.name[0]}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{e.name}</span><span className="mono-label text-[10px]">{e.muscle} · {e.equipment}</span></span>
                  {on && <Check className="size-4" />}
                </button>
                <FavoriteStar id={e.id} fav={favs.has(e.id)} onToggle={() => favs.toggle(e.id)} className="mr-1" />
              </div>
            );
          })}
          {!filtered.length && <p className="py-6 text-center text-sm text-muted-foreground">{favOnly ? "No favourites yet. Tap ★ on an exercise." : "No match."}</p>}
        </div>
        <div className="flex flex-wrap gap-2 border-t pt-3">
          <CreateExerciseDialog defaultName={props.q} onCreated={(e) => { setExtra((x) => [e, ...x]); setSel((s) => replace ? [e.id] : [...s, e.id]); }}
            trigger={<Button variant="outline" size="sm"><Plus className="size-4" />New</Button>} />
          {replace && <label className="flex h-9 items-center gap-2 text-xs"><input type="checkbox" className="size-4 accent-foreground" checked={keep} onChange={(e) => setKeep(e.target.checked)} />Keep weights &amp; reps</label>}
          <div className="ml-auto flex gap-2">
            {!replace && sel.length > 1 && <Button variant="outline" size="sm" onClick={() => pick(true)}>Superset ({sel.length})</Button>}
            <Button size="sm" disabled={!sel.length} onClick={() => pick(false)}>{replace ? "Replace" : "Add"}{replace ? "" : sel.length ? ` (${sel.length})` : ""}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
