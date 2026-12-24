import { AppShell } from "@/components/app-shell";
import { NewsPage } from "@/components/pages/list-pages";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/news")({
  ssr: false,
  component: () => (
    <AppShell title="Лента">
      <NewsPage />
    </AppShell>
  ),
});
