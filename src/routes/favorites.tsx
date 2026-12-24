import { AppShell } from "@/components/app-shell";
import { Explore } from "@/components/pages/catalogue";
import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/favorites")({
  ssr: false,
  component: () => (
    <AppShell title="Избранное">
      <Explore view="favorites" />
    </AppShell>
  ),
});
