"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cleanSteps, DEMO_CREDIT, loadDemoIndex, nextFrame, plainMuscles, swipeFrame, type Demo } from "@/lib/demos";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { FormVideos, loadFormVideos, Thumb, VideoViewer } from "@/components/form-videos";
import type { FormVideo } from "@/lib/data/exercise-videos";

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Start/end drawing. Auto-flips (crossfade) until the user touches it; then it's manual:
 * tap flips start <-> end, a horizontal swipe flips too, the dots jump to a frame. With reduced motion it never
 * auto-flips but tap/swipe still work. `touch-action: pan-y` keeps vertical scrolling of the app scroller native
 * while horizontal swipes reach us (iOS Safari would otherwise cancel the pointer stream).
 */
export function DemoFrames({ demo, name, caption = true }: { demo: Demo; name: string; caption?: boolean }) {
  const n = demo.frames.length;
  const [i, setI] = useState(0);
  const [auto, setAuto] = useState(true);
  const [broken, setBroken] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  useEffect(() => {
    if (!auto || n < 2 || reducedMotion()) return;
    const t = setInterval(() => setI((x) => nextFrame(x, n)), 1600);
    return () => clearInterval(t);
  }, [auto, n]);
  if (n === 0) return null;
  const go = (k: number) => { setAuto(false); setI(k); };
  const label = i === 0 ? "Start" : "End";
  return (
    <figure className="m-0">
      <div className="relative">
        <button type="button" data-testid="demo-frames" data-frame={i}
          aria-label={`${name}: ${label.toLowerCase()} position. Tap to show the ${i === 0 ? "end" : "start"} position`}
          onClick={() => { if (swiped.current) { swiped.current = false; return; } if (n > 1) go(nextFrame(i, n)); }}
          onPointerDown={(e) => { start.current = { x: e.clientX, y: e.clientY }; swiped.current = false; }}
          onPointerUp={(e) => {
            const s = start.current; start.current = null; if (!s) return;
            const k = swipeFrame(i, n, e.clientX - s.x, e.clientY - s.y);
            if (k !== null) { swiped.current = true; go(k); }
          }}
          onPointerCancel={() => { start.current = null; }}
          className="relative block aspect-square w-full touch-pan-y select-none overflow-hidden rounded-xl border bg-white shadow-[0_1px_3px_#0000001a] [-webkit-tap-highlight-color:transparent] [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:bg-black">
          {broken ? (
            <span className="absolute inset-0 grid place-items-center p-3 text-center font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Drawing unavailable offline</span>
          ) : demo.frames.map((f, k) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={f} src={f} alt="" aria-hidden width={480} height={480} decoding="async" draggable={false} onError={() => setBroken(true)}
              data-demo-frame={k}
              className="pointer-events-none absolute inset-0 size-full object-contain p-3 transition-opacity duration-500 ease-in-out select-none dark:invert motion-reduce:transition-none"
              style={{ opacity: k === i ? 1 : 0 }} />
          ))}
          <span className="pointer-events-none absolute left-2 top-2 rounded-full border bg-background/80 px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground backdrop-blur" data-testid="demo-frame-label" aria-live="polite">
            {label}
          </span>
        </button>
        {n > 1 && (
          <span className="absolute bottom-0.5 right-0.5 flex">
            {demo.frames.map((f, k) => (
              <button key={f} type="button" onClick={() => go(k)} aria-label={`Show ${k === 0 ? "start" : "end"} position`} aria-pressed={k === i}
                className="grid size-6 place-items-center [-webkit-tap-highlight-color:transparent]">
                <span className={`size-1.5 rounded-full transition-colors ${k === i ? "bg-foreground" : "bg-foreground/25"}`} />
              </button>
            ))}
          </span>
        )}
      </div>
      {caption && <Credit />}
    </figure>
  );
}

function Credit({ className = "text-right" }: { className?: string }) {
  return (
      <p className={`mt-1.5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground ${className}`} data-testid="demo-credit">
        Drawing: <a href={DEMO_CREDIT.url} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">{DEMO_CREDIT.name}</a> · <a href={DEMO_CREDIT.licenseUrl} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">{DEMO_CREDIT.license}</a>
      </p>
  );
}

/** Exercises without a drawing: the first form video stands in for it (opens the same full-screen muted player). */
function VideoTile({ exerciseId, name }: { exerciseId: string; name: string }) {
  const [v, setV] = useState<FormVideo | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [online, setOnline] = useState(true);
  useEffect(() => {
    let live = true;
    setOnline(navigator.onLine);
    loadFormVideos().then((ix) => { if (live) setV(ix[exerciseId]?.[0] ?? null); }).catch(() => { if (live) setV(null); });
    return () => { live = false; };
  }, [exerciseId]);
  if (v === undefined) return <Skeleton className="aspect-square w-full rounded-xl" />;
  if (v === null || !online) {
    return (
      <div className="grid aspect-square w-full place-items-center rounded-xl border border-dashed p-3 text-center font-mono text-[10px] uppercase tracking-widest text-muted-foreground" data-testid="demo-video-tile">
        {online ? "Follow the steps" : "Video when online"}
      </div>
    );
  }
  return (
    <>
      {open && <VideoViewer v={v} onClose={() => setOpen(false)} />}
      <button type="button" onClick={() => setOpen(true)} aria-label={`Play form video for ${name} (muted)`} data-testid="demo-video-tile"
        className="relative block aspect-square w-full overflow-hidden rounded-xl border bg-muted [-webkit-tap-highlight-color:transparent]">
        <Thumb v={v} online />
        <span className="absolute inset-0 grid place-items-center" aria-hidden>
          <span className="grid size-10 place-items-center rounded-full bg-black/60 text-white backdrop-blur"><svg viewBox="0 0 24 24" className="ml-0.5 size-4 fill-current"><path d="M8 5v14l11-7z" /></svg></span>
        </span>
        <span className="absolute left-2 top-2 rounded-full border bg-background/80 px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground backdrop-blur">Video</span>
      </button>
    </>
  );
}

/** Muscles + numbered steps, receipt style. */
function Muscles({ demo }: { demo: Demo }) {
  const pri = plainMuscles(demo.primary);
  const sec = plainMuscles(demo.secondary).filter((m) => !pri.includes(m));
  return (pri.length > 0 || sec.length > 0) ? (
        <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm" data-testid="demo-muscles">
          {pri.length > 0 && <><span className="mono-label pt-0.5 text-[10px]">Primary</span><span>{pri.join(", ")}</span></>}
          {sec.length > 0 && <><span className="mono-label pt-0.5 text-[10px]">Secondary</span><span className="text-muted-foreground">{sec.join(", ")}</span></>}
        </div>
  ) : null;
}

function Steps({ steps }: { steps: string[] }) {
  return (
        <ol className="space-y-2.5 text-sm" data-testid="demo-steps">
          {steps.map((s, k) => (
            <li key={k} className="grid grid-cols-[1.75rem_1fr] gap-1">
              <span className="font-mono text-xs leading-5 text-muted-foreground tabular-nums">{String(k + 1).padStart(2, "0")}</span><span className="leading-5">{s}</span>
            </li>
          ))}
        </ol>
  );
}

export function DemoDetails({ demo }: { demo: Demo }) {
  const steps = cleanSteps(demo.steps);
  return (
    <div className="space-y-4">
      <Muscles demo={demo} />
      {steps.length > 0 && (<>
        <div className="tear" />
        <Steps steps={steps} />
      </>)}
    </div>
  );
}

/** Steps behind a disclosure. A plain button + state (not <details>), so the toggle is identical on every browser. */
function StepsDisclosure({ steps }: { steps: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-3 rounded-xl border">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="howto-steps" data-testid="howto-steps-toggle"
        className="flex h-11 w-full items-center justify-between rounded-xl px-3 text-left text-sm [-webkit-tap-highlight-color:transparent] hover:bg-muted/40">
        <span>{steps.length} step{steps.length === 1 ? "" : "s"}</span>
        <ChevronRight aria-hidden className={`size-4 text-muted-foreground transition-transform duration-200 ${open ? "rotate-90" : ""}`} />
      </button>
      {open && <div id="howto-steps" className="border-t border-dashed px-3 py-3"><Steps steps={steps} /></div>}
    </div>
  );
}

/** Compact inline version for the exercise page: drawing (or a form-video tile) beside the muscles, steps behind a disclosure. */
export function DemoBlock({ demo, name, exerciseId }: { demo: Demo; name: string; exerciseId: string }) {
  const steps = cleanSteps(demo.steps);
  const drawn = demo.frames.length > 0;
  return (
    <div>
      <div className="grid grid-cols-[9rem_1fr] items-start gap-4 sm:grid-cols-[13rem_1fr]">
        {drawn ? <DemoFrames demo={demo} name={name} caption={false} /> : <VideoTile exerciseId={exerciseId} name={name} />}
        <div className="space-y-3 pt-1 [&_.grid]:grid-cols-1 [&_.grid]:gap-y-0.5">
          <Muscles demo={demo} />
          {drawn && demo.frames.length > 1 && <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Tap or swipe the drawing</p>}
        </div>
      </div>
      {steps.length > 0 && <StepsDisclosure steps={steps} />}
      {drawn && <Credit className="mt-2 text-left" />}
    </div>
  );
}

/** Bottom sheet for the workout screen: tap an exercise name to see how to do it. Loads the demo index lazily. */
export function ExerciseDemoSheet({ open, onOpenChange, exerciseId, name, instructions }: { open: boolean; onOpenChange: (o: boolean) => void; exerciseId: string; name: string; instructions?: string | null }) {
  const [state, setState] = useState<{ id: string; demo: Demo | null } | "loading" | "error">("loading");
  useEffect(() => {
    if (!open) return;
    let live = true;
    loadDemoIndex().then((ix) => { if (live) setState({ id: exerciseId, demo: ix[exerciseId] ?? null }); }).catch(() => { if (live) setState("error"); });
    return () => { live = false; };
  }, [open, exerciseId]);
  const demo = typeof state === "object" && state.id === exerciseId ? state.demo : undefined;
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto max-h-[88dvh] max-w-xl gap-0 overflow-y-auto overscroll-contain rounded-t-2xl pb-[max(1rem,env(safe-area-inset-bottom))]" data-testid="demo-sheet">
        <SheetHeader className="pr-12">
          <p className="mono-label">How to</p>
          <SheetTitle className="text-xl font-semibold tracking-tight">{name}</SheetTitle>
          <SheetDescription className="sr-only">Exercise demo and instructions</SheetDescription>
        </SheetHeader>
        <div className="space-y-5 px-4">
          {demo === undefined && state !== "error" && <><Skeleton className="aspect-square w-full rounded-xl" /><Skeleton className="h-4 w-2/3" /><Skeleton className="h-4 w-full" /></>}
          {demo && <>{demo.frames.length > 0 && <DemoFrames key={exerciseId} demo={demo} name={name} />}<DemoDetails demo={demo} /></>}
          {(demo === null || state === "error") && (
            <div className="rounded-xl border border-dashed p-5 text-center">
              <p className="font-mono text-[11px] uppercase tracking-widest text-muted-foreground">{state === "error" ? "Steps load when you're online" : "Your exercise"}</p>
              {instructions ? <p className="mt-2 text-left text-sm">{instructions}</p> : <p className="mt-1 text-sm text-muted-foreground">{state === "error" ? "Reconnect to see the steps." : "Add your own notes to this exercise to see them here."}</p>}
            </div>
          )}
          {demo && instructions && <p className="rounded-xl border p-3 text-sm"><span className="mono-label mb-1 block text-[10px]">Your note</span>{instructions}</p>}
          {open && <FormVideos exerciseId={exerciseId} name={name} custom={!exerciseId.startsWith("bi_")} />}
          <Link href={`/exercises/${exerciseId}`} className="flex h-11 items-center justify-center rounded-lg border border-dashed text-sm hover:bg-muted/60">History &amp; charts →</Link>
        </div>
      </SheetContent>
    </Sheet>
  );
}
