import { AppShell } from "@/components/app-shell";
import { AlertsPage } from "@/components/pages/list-pages";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/alerts")({
  ssr: false,
  component: () => (
    <AppShell title="События">
      <AlertsPage />
    </AppShell>
  ),
});
