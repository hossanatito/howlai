import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { formatTime } from "./format";
import { useStudio } from "./studio-context";

/** Appears when a retake was cut off, so that the user decides what is thrown away. */
export function ChooseTakeDialog() {
  const recoveredTake = useStudio((state) => state.recoveredTake);
  const vocal = useStudio((state) => state.project.vocal);
  const chooseTake = useStudio((state) => state.chooseTake);

  return (
    <AlertDialog open={recoveredTake !== null}>
      <AlertDialogContent>
        <div>
          <AlertDialogTitle>Which take do you want to keep?</AlertDialogTitle>
          <AlertDialogDescription>
            Your last recording was cut off, and we saved everything up to that point. The take you
            don&apos;t keep is deleted.
          </AlertDialogDescription>
        </div>
        <AlertDialogFooter>
          <AlertDialogAction variant="outline" onClick={() => void chooseTake("old")}>
            Keep the old take ({formatTime(vocal?.frames ?? 0)})
          </AlertDialogAction>
          <AlertDialogAction onClick={() => void chooseTake("new")}>
            Keep the new take ({formatTime(recoveredTake?.asset.frames ?? 0)})
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
