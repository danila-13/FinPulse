import { AppShell } from "@/components/app-shell";
import { Explore } from "@/components/pages/catalogue";
import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/analytics")({
  ssr: false,
  component: () => (
    <AppShell title="Аналитика">
      <Explore view="analytics" />
    </AppShell>
  ),
});
