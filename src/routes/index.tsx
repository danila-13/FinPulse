import { AppShell } from "@/components/app-shell";
import { PulsePage } from "@/components/pages/pulse-page";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  ssr: false,
  component: Home,
});

function Home() {
  return (
    <AppShell title="Пульс рынка">
      <PulsePage />
    </AppShell>
  );
}
