import Link from "next/link";
import { Wordmark } from "@/components/wordmark";
import { useStudio } from "./studio-context";

const MAX_NAME_LENGTH = 80;

export function StudioHeader() {
  const { id, name } = useStudio((state) => state.project);
  const rename = useStudio((state) => state.rename);
  const saveState = useStudio(({ isStored, isSaved }) =>
    isStored ? (isSaved ? "Saved" : "Saving…") : null,
  );

  return (
    <header className="grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-1 px-5 py-4 sm:grid-cols-[auto_1fr_auto_auto] sm:px-10">
      <Link href="/" aria-label="HowlsAI home">
        <Wordmark className="text-xl" />
      </Link>
      <input
        // A new key makes the field start over when the name changes elsewhere.
        key={`${id} ${name}`}
        aria-label="Project name"
        defaultValue={name}
        maxLength={MAX_NAME_LENGTH}
        className="order-last col-span-2 min-w-0 truncate rounded-sm border-b border-transparent bg-transparent py-1 text-lg font-medium hover:border-border sm:order-none sm:col-span-1 sm:ml-6"
        onBlur={({ target }) => {
          if (target.value.trim() === "") target.value = name;
          else if (target.value !== name) rename(target.value);
        }}
        onKeyDown={({ key, currentTarget }) => {
          if (key === "Escape") currentTarget.value = name;
          if (key === "Enter" || key === "Escape") currentTarget.blur();
        }}
      />
      <span role="status" className="hidden text-muted-foreground sm:block">
        {saveState}
      </span>
      <Link href="/projects" className="py-2 underline-offset-4 hover:underline">
        Projects
      </Link>
    </header>
  );
}
