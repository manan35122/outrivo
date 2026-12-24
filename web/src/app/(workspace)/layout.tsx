import { Loading, Workspace } from "@/components/workspace";
import { Suspense, type ReactNode } from "react";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<main className="ws-content"><Loading/></main>}><Workspace>{children}</Workspace></Suspense>;
}
