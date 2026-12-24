import { AppShell } from "@/components/app-shell";
import { BanksPage } from "@/components/pages/list-pages";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/banks")({
  ssr: false,
  component: () => (
    <AppShell title="Банки">
      <BanksPage />
    </AppShell>
  ),
});
