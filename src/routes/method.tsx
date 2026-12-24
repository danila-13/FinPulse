import { AppShell } from "@/components/app-shell";
import { MethodPage } from "@/components/pages/list-pages";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/method")({
  ssr: false,
  component: () => (
    <AppShell title="Как это устроено">
      <MethodPage />
    </AppShell>
  ),
});
