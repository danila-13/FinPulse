import { AppShell } from "@/components/app-shell";
import { FxPage } from "@/components/pages/list-pages";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/fx")({
  ssr: false,
  component: () => (
    <AppShell title="Курсы валют">
      <FxPage />
    </AppShell>
  ),
});
