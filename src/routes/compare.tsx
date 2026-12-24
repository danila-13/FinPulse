import { AppShell } from "@/components/app-shell"
import { Comparison } from "@/components/pages/compare"
import { createFileRoute } from "@tanstack/react-router"
export const Route = createFileRoute("/compare")({ssr:false,component:()=> <AppShell title="Сравнение"><Comparison/></AppShell>})