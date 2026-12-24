import { AppShell } from "@/components/app-shell";
import { CalculatorPage } from "@/components/pages/calculator-page";
import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/calculator")({ ssr: false, component: () => <AppShell title="Финансовый калькулятор"><CalculatorPage /></AppShell> });
