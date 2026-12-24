import { AppShell } from "@/components/app-shell";
import { Explore } from "@/components/pages/catalogue";
import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/rating")({
  ssr: false,
  component: () => (
    <AppShell title="Рейтинг банков">
      <Explore view="rating" />
    </AppShell>
  ),
});
