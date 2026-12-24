import {useState as useWindowState} from "react"
import {mood} from "@/lib/finpulse/sentiment"
import type {NewsItem} from "@/lib/finpulse/types"
function Mood({items}:{items:NewsItem[]}){
 const [period,set]=useWindowState(7),a=items.filter(n=>Date.parse(n.publishedAt??"")>=Date.now()-period*86400000),m=mood(a)
 return <section className="rounded-2xl bg-surface p-4 space-y-3 text-sm"><div className="flex flex-wrap justify-between gap-3"><h2 className="font-medium">Настроение новостей</h2><div className="flex gap-4">{[1,7,30].map(d=><button key={d} onClick={()=>set(d)} className={period===d?"text-accent":"text-muted"}>{d===1?"24 часа":d+" дней"}</button>)}</div></div>
 {m?<><div className="flex items-center gap-3"><b className="text-2xl tabular-nums">{m.index.toFixed(1)}</b>{m.label} · {a.length} публикаций</div><div className="h-2 overflow-hidden flex rounded-full bg-white/20"><span className="bg-accent" style={{width:100*m.pos/a.length+"%"}}/><span className="ml-auto bg-rose-400" style={{width:100*m.neg/a.length+"%"}}/></div><p className="text-xs text-muted">Позитивных {m.pos} · Нейтральных {m.neu} · Негативных {m.neg}. Разница долей позитивных и негативных новостей. На рейтинг банков не влияет.</p></>:<p>Нет публикаций за период</p>}</section>
}
import { Highlights } from "./catalogue";
import { Series } from "./insights";
import { Sparkline } from "@/components/sparkline";
import { NewsCard } from "@/components/news-card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useDashboard } from "@/hooks/use-dashboard";
import { matchAlerts, loadAlerts } from "@/lib/finpulse/alerts";
import { changeSince } from "@/lib/finpulse/analytics";
import { formatPct, formatPrice } from "@/lib/finpulse/format";
import { isFinancialNews } from "@/lib/finpulse/sentiment";
import type { Quote } from "@/lib/finpulse/types";
import { cn } from "@/lib/utils";
import { Link } from "@tanstack/react-router";
import { useMemo } from "react";

export function PulsePage() {
  const { data, isLoading, isError } = useDashboard();
  const fired = useMemo(() => {
    if (!data) return [];
    return matchAlerts(
      loadAlerts(),
      [...data.fx, ...data.market, ...data.crypto, data.keyRate].filter(
        (q): q is Quote => q != null && q.price > 0,
      ),
    ).filter((x) => x.fired);
  }, [data]);

  if (isError && !data)
    return <p role="alert">Данные временно недоступны. Повторите обновление.</p>;
  if (isLoading || !data) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-36 rounded-2xl" />
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-24 rounded-2xl" />
      </div>
    );
  }

  const usd = data.fx.find((q) => q.symbol === "USD");
  const eur = data.fx.find((q) => q.symbol === "EUR");
  const tiles = [usd, eur, data.fx.find((q) => q.symbol === "CNY"), data.keyRate].filter(
    (q): q is Quote => q != null && q.price > 0,
  );
  const news = data.news
    .filter((n) => n.sourceId === "rss-cbr" || isFinancialNews(n.title, n.summary ?? ""))
    .slice(0, 3);

  return (
    <div className="space-y-5">
      <section className="rounded-3xl bg-gradient-to-br from-accent/20 to-surface p-5 flex flex-wrap gap-4 justify-between items-center">
        <div>
          <p className="text-xs font-medium text-accent tracking-widest uppercase">
            FinPulse Advisor
          </p>
          <h2 className="text-2xl font-semibold tracking-tight mt-1">Где разместить деньги?</h2>
          <p className="text-sm text-muted mt-1">
            Сравните доход и устойчивость банков на вашу сумму и срок.
          </p>
        </div>
        <a
          href="/banks?advisor=1"
          className="rounded-xl bg-accent px-5 py-3 text-sm font-semibold text-accent-fg"
        >
          Подобрать предложение →
        </a>
      </section>
      {fired.length > 0 ? (
        <div className="rounded-2xl bg-accent/10 px-4 py-3 text-sm text-accent">
          Сработало событий: {fired.length}.{" "}
          <Link to="/alerts" className="underline underline-offset-2">
            Открыть
          </Link>
        </div>
      ) : null}

      {tiles.length > 0 && (
        <section className="rounded-[1.75rem] bg-surface p-5 shadow-[var(--shadow-border)]">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] uppercase tracking-[0.18em] text-faint">Пульс рынка</p>
            {[...data.fx, ...data.market, ...data.crypto].some((q) => q.changePct !== null) && (
              <PulseRing score={data.pulse.score} />
            )}
          </div>
          <h2 className="mt-3 text-2xl font-medium tracking-tight">{data.pulse.label}</h2>
          <p className="mt-2 text-sm leading-relaxed text-pretty text-muted">{data.pulse.detail}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Badge tone="up">рост {data.pulse.upCount}</Badge>
            <Badge tone="down">снижение {data.pulse.downCount}</Badge>
            <Badge>аномалии {data.pulse.anomalyCount}</Badge>
          </div>
        </section>
      )}

      <section className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {tiles.map((q) => {
          const up = (q.changePct ?? 0) >= 0;
          const week = changeSince(data.history[q.symbol], 7);
          return (
            <div
              key={q.symbol}
              className="rounded-2xl bg-surface p-3.5 shadow-[var(--shadow-border)]"
            >
              <p className="text-[11px] uppercase tracking-wider text-faint">
                {q.symbol === "KEYRATE" ? "Ставка ЦБ" : q.symbol} ·{" "}
                {new Date(q.asOf).toLocaleDateString("ru-RU")}
              </p>
              <p className="mt-1 font-mono text-lg tabular-nums">
                {formatPrice(q.price, q.currency)}
              </p>
              <p className={cn("font-mono text-xs tabular-nums", up ? "text-accent" : "text-down")}>
                {formatPct(q.changePct)}
              </p>
              <Sparkline
                data={(data.history[q.symbol] ?? []).slice(-30).map((p) => p.price)}
                className="mt-2 w-full"
              />
              {week !== null ? (
                <p className="mt-1 font-mono text-[11px] tabular-nums text-faint">
                  7д {formatPct(week)}
                </p>
              ) : null}
            </div>
          );
        })}
      </section>

      <div className="grid grid-cols-2 gap-2 text-center text-sm">
        <Link className="rounded-xl bg-accent py-3 text-accent-fg" to="/fx">
          Обмен валют
        </Link>
        <Link className="rounded-xl bg-surface py-3" to="/banks">
          Сравнить банки
        </Link>
      </div>
      {data.keyRate && (
        <details>
          <summary className="cursor-pointer py-2 text-sm text-accent">
            История ключевой ставки
          </summary>
          <Series data={data} quote={data.keyRate} />
        </details>
      )}
      <Highlights data={data} />
      <section>
        <Mood items={data.news}/><SectionHead title="Лента" to="/news" />
        {news.length === 0 ? (
          <p className="rounded-2xl bg-surface px-4 py-3 text-sm text-muted shadow-[var(--shadow-border)]">
            Нет свежих публикаций.
          </p>
        ) : (
          <div className="space-y-2">
            {news.map((n) => (
              <NewsCard key={n.id} item={n} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function SectionHead({ title, to }: { title: string; to: string }) {
  return (
    <div className="mb-2 flex items-baseline justify-between">
      <h2 className="text-sm font-medium">{title}</h2>
      <Link to={to} className="text-xs text-muted">
        все
      </Link>
    </div>
  );
}

function PulseRing({ score }: { score: number }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const dash = (score / 100) * c;
  return (
    <div className="relative size-14 shrink-0">
      <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="50" cy="50" r={r} className="stroke-border" fill="none" strokeWidth="8" />
        <circle
          cx="50"
          cy="50"
          r={r}
          className="stroke-accent"
          fill="none"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c}`}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center font-mono text-sm tabular-nums text-fg">
        {score}
      </div>
    </div>
  );
}
