import { AppShell } from "@/components/app-shell";
import { MorePage } from "@/components/pages/list-pages";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/more")({
  ssr: false,
  component: () => (
    <AppShell title="Ещё">
      <MorePage />
    </AppShell>
  ),
});
