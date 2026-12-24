import { CompareBar, CompareCount } from "./pages/compare";
import { Scale, Calculator, ChartNoAxesCombined, Star, Menu } from "lucide-react";
import { PulseMark } from "@/components/brand/pulse-mark";
import { Button } from "@/components/ui/button";
import { useDashboard } from "@/hooks/use-dashboard";
import { formatWhen } from "@/lib/finpulse/format";
import { cn } from "@/lib/utils";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  Activity,
  Bell,
  Landmark,
  MoreHorizontal,
  Newspaper,
  RefreshCw,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

const TABS = [
  { to: "/", label: "Пульс", icon: Activity, match: (p: string) => p === "/" },
  { to: "/fx", label: "Курсы", icon: Wallet, match: (p: string) => p.startsWith("/fx") },
  { to: "/banks", label: "Банки", icon: Landmark, match: (p: string) => p === "/banks" },
  { to: "/compare", label: "Сравнить", icon: Scale, match: (p: string) => p === "/compare" },
  { to: "/news", label: "Лента", icon: Newspaper, match: (p: string) => p.startsWith("/news") },
  {
    to: "/calculator",
    label: "Расчёт",
    icon: Wallet,
    match: (p: string) => p.startsWith("/calculator"),
  },
  {
    to: "/more",
    label: "Ещё",
    icon: MoreHorizontal,
    match: (p: string) =>
      ["/more", "/favorites", "/rating", "/analytics", "/alerts", "/method"].includes(p),
  },
] as const;

export function AppShell({ title, children }: { title: string; children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { data, isFetching, refresh } = useDashboard();
  const [expanded, expand] = useState(false);
  const [jobs, showJobs] = useState(false);
  const readOnlyDemo = import.meta.env.VITE_FINPULSE_READONLY === "true";

  useEffect(() => {
    const w = window as Window & {
      Telegram?: {
        WebApp?: {
          ready: () => void;
          expand: () => void;
          setHeaderColor?: (c: string) => void;
          setBackgroundColor?: (c: string) => void;
        };
      };
    };
    const boot = () => {
      const tg = w.Telegram?.WebApp;
      if (!tg) return;
      tg.ready();
      tg.expand();
      tg.setHeaderColor?.("#08090c");
      tg.setBackgroundColor?.("#08090c");
    };
    if (w.Telegram?.WebApp) {
      boot();
      return;
    }
    if (
      !/tgWebApp(?:Data|Version|Platform)=/.test(location.hash + location.search) ||
      document.getElementById("tg-webapp")
    )
      return;
    const s = document.createElement("script");
    s.id = "tg-webapp";
    s.src = "https://telegram.org/js/telegram-web-app.js";
    s.async = true;
    s.onload = boot;
    document.head.appendChild(s);
  }, []);

  return (
    <div className="min-h-dvh bg-bg-deep text-fg">
      <aside className={"fp-side " + (expanded ? "expanded" : "")}>
        <div className="flex items-center gap-3 px-3 py-4 text-xl font-semibold">
          <PulseMark className="size-7 shrink-0" />
          <span>FinPulse</span>
        </div>
        <button
          aria-label="Меню"
          aria-expanded={expanded}
          className="lg:hidden px-3 py-3"
          onClick={() => expand(!expanded)}
        >
          <Menu size={20} />
        </button>
        {[
          ...TABS.slice(0, 1),
          { to: "/rating", label: "Рейтинг", icon: ChartNoAxesCombined },
          TABS[2],
          { to: "/banks?advisor=1", label: "Advisor", icon: Star },
          TABS[3],
          { to: "/calculator", label: "Калькулятор", icon: Calculator },
          TABS[1],
          { to: "/analytics", label: "Аналитика", icon: TrendingUp },
          TABS[4],
          TABS[6],
        ].map((tab) => (
          <a
            key={tab.to}
            title={tab.label}
            aria-current={
              (pathname === "/banks" &&
              typeof window !== "undefined" &&
              location.search.includes("advisor=1")
                ? "/banks?advisor=1"
                : pathname) === tab.to
                ? "page"
                : undefined
            }
            href={tab.to}
          >
            <tab.icon size={19} />
            <span>
              {tab.label}
              {tab.to === "/compare" && <CompareCount />}
            </span>
          </a>
        ))}
      </aside>
      <div className="fp-layout">
        <div className="fp-content relative flex min-h-dvh w-full min-w-0 flex-col bg-bg shadow-[var(--shadow-device)] md:my-4 md:min-h-[calc(100dvh-3rem)] md:rounded-[2rem] md:border md:border-border">
          <header
            style={{
              paddingTop:
                "max(0.75rem, env(safe-area-inset-top), var(--tg-content-safe-area-inset-top, 0px))",
            }}
            className="sticky top-0 z-20 flex items-center gap-3 border-b border-border bg-bg/90 px-4 py-3 backdrop-blur-md md:rounded-t-[2rem]"
          >
            <PulseMark className="size-8 shrink-0 md:hidden" />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] uppercase tracking-[0.18em] text-faint">FinPulse</p>
              <h1 className="truncate text-base font-medium tracking-tight text-fg">{title}</h1>
            </div>
            <Link to="/favorites" className="text-accent text-sm px-2 py-3">
              Избранное
            </Link>
            {!readOnlyDemo && (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Обновить данные"
                onClick={() => showJobs(!jobs)}
                disabled={refresh.isPending}
              >
                <RefreshCw
                  className={cn(
                    "size-4 text-muted",
                    (isFetching || refresh.isPending) && "animate-spin text-accent",
                  )}
                />
              </Button>
            )}
          </header>
          {jobs && !readOnlyDemo && (
            <div className="p-4 flex flex-wrap gap-2 text-sm">
              {Object.entries({
                deposit: "Вклады",
                savings: "Счета",
                loan: "Кредиты",
                mortgage: "Ипотека",
                cash: "Наличная валюта",
                news: "Новости",
                fx: "Курсы ЦБ",
                market: "Рынки",
                rate: "Ставка ЦБ",
                reports: "Отчётность",
                directory: "Банки",
              }).map(([k, v]) => (
                <button
                  className="rounded-xl bg-white/5 p-2 hover:text-accent"
                  key={k}
                  onClick={() => refresh.mutate(k)}
                >
                  {v}
                </button>
              ))}
              {refresh.isSuccess && (
                <span role="status" className="p-2 text-accent">
                  Проверка запланирована
                </span>
              )}
            </div>
          )}

          <main className="flex-1 min-w-0 px-4 pb-16 pt-4">
            {!readOnlyDemo && refresh.isError && (
              <p role="alert" className="p-3 text-sm text-amber-500">
                Обновление недоступно. Сверьте дату данных.
              </p>
            )}
            {children}
          </main>

          <CompareBar />
          <nav className="fp-bottom fixed inset-x-0 bottom-0 md:hidden z-20 mt-auto border-t border-border bg-bg/95 px-2 pt-1 backdrop-blur-md md:rounded-b-[2rem]">
            <ul className="grid grid-cols-6 pb-[max(0.4rem,env(safe-area-inset-bottom))]">
              {TABS.filter((tab) => tab.to !== "/calculator").map((tab) => {
                const active = tab.match(pathname);
                const Icon = tab.icon;
                return (
                  <li key={tab.to}>
                    <Link
                      to={tab.to}
                      className={cn(
                        "flex flex-col items-center gap-0.5 py-2 text-[10px] tracking-wide",
                        active ? "text-accent" : "text-faint hover:text-muted",
                      )}
                    >
                      <Icon className="size-5" strokeWidth={active ? 2.2 : 1.7} />
                      {tab.to === "/compare" ? (
                        <>
                          Сравн.
                          <CompareCount />
                        </>
                      ) : (
                        tab.label
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
      </div>
      <p className="sr-only">Обновлено {formatWhen(data?.ingest.lastAt ?? data?.generatedAt)}</p>
    </div>
  );
}

export function MoreLinks() {
  const items = [
    {
      to: "/calculator" as const,
      label: "Калькулятор",
      desc: "Расчёт вклада, кредита и ипотеки",
      icon: Calculator,
    },
    { to: "/compare" as const, label: "Сравнение", desc: "Условия тарифов и оценка", icon: Scale },
    {
      to: "/favorites" as const,
      label: "Избранное",
      desc: "Вклады и рекомендации",
      icon: Landmark,
    },
    {
      to: "/analytics" as const,
      label: "Аналитика",
      desc: "История и сравнение",
      icon: TrendingUp,
    },
    {
      to: "/rating" as const,
      label: "Рейтинг",
      desc: "Финансовые показатели банков",
      icon: Activity,
    },
    {
      to: "/banks" as const,
      label: "Банки",
      desc: "Вклады, кредиты и спред к ставке ЦБ",
      icon: Landmark,
    },
    {
      to: "/alerts" as const,
      label: "События",
      desc: "Уведомления, когда курс пересекает порог",
      icon: Bell,
    },
    {
      to: "/method" as const,
      label: "Как это устроено",
      desc: "Методика оценок и доступность источников",
      icon: Activity,
    },
  ];
  return (
    <div className="space-y-2">
      {items.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          className="flex items-center gap-3 rounded-2xl bg-surface p-4 shadow-[var(--shadow-border)]"
        >
          <item.icon className="size-5 text-accent" />
          <div>
            <p className="text-sm font-medium">{item.label}</p>
            <p className="text-xs text-muted">{item.desc}</p>
          </div>
        </Link>
      ))}
    </div>
  );
}
