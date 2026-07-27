import { type ReactNode } from "react";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="app-shell">
      <Topbar />
      <Sidebar />
      <main className="app-main">{children}</main>
    </div>
  );
}
