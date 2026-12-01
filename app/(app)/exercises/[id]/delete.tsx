"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { CreateExerciseDialog } from "@/components/exercise-picker";
import { deleteExerciseAction } from "@/app/actions";

export function DeleteExercise({ id, name }: { id: string; name?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild><Button variant="outline" size="icon" className="size-10" aria-label="Delete exercise"><Trash2 className="size-4" /></Button></AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {name ? `“${name}”` : "this exercise"}?</AlertDialogTitle>
          <AlertDialogDescription>It leaves your library. Past workouts keep their sets.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep</AlertDialogCancel>
          <AlertDialogAction disabled={busy} className="bg-destructive text-white hover:bg-destructive/90" onClick={async () => {
            setBusy(true);
            try { await deleteExerciseAction(id); toast.success("Deleted"); router.push("/exercises"); }
            catch { toast.error(navigator.onLine ? "Couldn't delete. Try again." : "You're offline. Connect to delete."); } finally { setBusy(false); }
          }}>Delete</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function EditExercise({ ex }: { ex: { id: string; name: string; muscle: string; equipment: string; instructions: string | null } }) {
  const router = useRouter();
  return <CreateExerciseDialog edit={ex} onCreated={() => router.refresh()} trigger={<Button variant="outline" size="icon" className="size-10" aria-label="Edit exercise"><Pencil className="size-4" /></Button>} />;
}
