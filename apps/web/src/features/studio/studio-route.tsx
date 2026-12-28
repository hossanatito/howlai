"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Studio } from "./studio";

interface Session {
  readonly key: number;
  /** The project to open, or null to start a blank one. */
  readonly projectId: string | null;
  /** The id a blank project got when it was stored. */
  readonly createdId: string | null;
}

/** Opens the project named in the address, and puts a new project's id there once it has one. */
export function StudioRoute() {
  const urlId = useSearchParams().get("project");
  const [session, setSession] = useState<Session>({ key: 0, projectId: urlId, createdId: null });

  if (urlId !== session.projectId && urlId !== session.createdId) {
    setSession({ key: session.key + 1, projectId: urlId, createdId: null });
  }

  return (
    <Studio
      key={session.key}
      projectId={session.projectId}
      onCreated={(createdId) => {
        setSession({ ...session, createdId });
        window.history.replaceState(null, "", `/studio?project=${createdId}`);
      }}
    />
  );
}
