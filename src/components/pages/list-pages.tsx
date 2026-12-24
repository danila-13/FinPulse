import { Login } from "./customer-panel";
import { authClient, signOut } from "@/lib/auth/client";
function Account() {
  const { data, isPending } = authClient.useSession();
  if (isPending) return null;
  return (
    <details className="rounded-2xl bg-surface p-4 text-sm">
      <summary className="cursor-pointer py-2 text-accent">Личный кабинет</summary>
      {data?.user ? (
        <button className="p-3" onClick={() => signOut("/more")}>
          Выйти
        </button>
      ) : (
        <Login />
      )}
    </details>
  );
}
import { Choice } from "@/components/ui/choice";
import { Catalogue, useSaved } from "./catalogue";
import { Category, Exchange, Score, Series } from "./insights";
import { variableRate } from "@/lib/finpulse/calculations";
import { termLabel } from "./calculator-page";
import { MoreLinks } from "@/components/app-shell";
import { NewsCard } from "@/components/news-card";
import { PriceChart } from "@/components/price-chart";
import { QuoteRow } from "@/components/quote-row";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useDashboard } from "@/hooks/use-dashboard";
import { loadAlerts, loadWatch, saveAlerts, toggleWatch } from "@/lib/finpulse/alerts";
import { changeSince } from "@/lib/finpulse/analytics";
import { formatPct, formatPrice, formatWhen, sourceLabel } from "@/lib/finpulse/format";
import type { BankProduct, Quote, UserAlert } from "@/lib/finpulse/types";
import { cn } from "@/lib/utils";

import { useMemo, useState } from "react";
import { toast } from "sonner";

function Loading() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-16 rounded-2xl" />
      <Skeleton className="h-16 rounded-2xl" />
      <Skeleton className="h-16 rounded-2xl" />
    </div>
  );
}

export function FxPage() {
  const { data, isLoading } = useDashboard();
  const [symbol, setSymbol] = useState("USD");
  const [watch, setWatch] = useState(() => loadWatch());
  if (isLoading || !data) return <Loading />;
  const selected = data.fx.find((q) => q.symbol === symbol) ?? data.fx[0];
  const history = selected ? data.history[selected.symbol] : undefined;
  return (
    <div className="space-y-4">
      <Exchange data={data} />
      {selected && (
        <label className="flex items-center justify-between text-sm">
          История курса ЦБ
          <Choice
            value={selected.symbol}
            onChange={(e) => setSymbol(e.target.value)}
            className="rounded-xl bg-surface px-3 py-2"
          >
            {data.fx.map((q) => (
              <option key={q.symbol} value={q.symbol}>
                {q.symbol} / RUB
              </option>
            ))}
          </Choice>
        </label>
      )}
      {selected && <Series data={data} quote={selected} />}
      {selected ? <DynamicsStrip quote={selected} history={history} /> : null}
      {([["Биржа · MOEX", data.exchangeFx]] as const).map(([title, items]) => (
        <section key={title} className="rounded-2xl bg-surface p-4 text-sm">
          <h2>{title}</h2>
          {data.sources.some((s) => s.id === "moex-fx" && s.lastStatus === "fail") && (
            <p className="text-xs text-muted">Обновление MOEX недоступно</p>
          )}
          {items.length === 0 && <p className="text-muted">Нет подтверждённых котировок</p>}
          {items.map((q) => (
            <p key={q.symbol}>
              {q.pair} · {q.name} · {q.price} · {q.sourceId} ·{" "}
              {new Date(q.receivedAt!).toLocaleString("ru-RU")}
            </p>
          ))}
        </section>
      ))}
      <h2>Официальные курсы ЦБ РФ</h2>
      <div className="rounded-2xl bg-surface py-1 shadow-[var(--shadow-border)]">
        {data.fx.map((q) => (
          <QuoteRow
            key={q.symbol}
            quote={q}
            history={data.history[q.symbol]}
            active={q.symbol === selected?.symbol}
            onClick={() => setSymbol(q.symbol)}
            watched={watch.includes(q.symbol)}
            onToggleWatch={(s) => setWatch(toggleWatch(s))}
          />
        ))}
      </div>
    </div>
  );
}

export function MarketPage() {
  const { data, isLoading } = useDashboard();
  const [tab, setTab] = useState<"eq" | "cr">("eq");
  const [symbol, setSymbol] = useState<string | null>(null);
  const [watch, setWatch] = useState(() => loadWatch());
  if (isLoading || !data) return <Loading />;
  const list = tab === "eq" ? data.market : data.crypto;
  const selected = list.find((q) => q.symbol === symbol) ?? list[0];
  const history = selected ? data.history[selected.symbol] : undefined;
  return (
    <div className="space-y-4">
      {tab === "eq" &&
        (!list.length ||
          data.sources.some(
            (s) => ["moex-index", "moex-shares"].includes(s.id) && s.lastStatus === "fail",
          )) && (
          <p role="status" className="text-sm text-muted">
            Данные MOEX недоступны полностью или частично. Сохранённые значения могут устареть.
          </p>
        )}
      <div className="grid grid-cols-2 rounded-full bg-surface p-1 shadow-[var(--shadow-border)]">
        {(["eq", "cr"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              setTab(t);
              setSymbol(null);
            }}
            className={cn(
              "h-10 rounded-full text-sm",
              tab === t ? "bg-elevated text-fg" : "text-muted",
            )}
          >
            {t === "eq" ? "Мосбиржа" : "Крипто"}
          </button>
        ))}
      </div>
      {data.events.length > 0 && tab === "eq" ? (
        <div className="space-y-2">
          {data.events
            .filter((e) => e.kind !== "spread")
            .slice(0, 2)
            .map((e) => (
              <p
                key={e.id}
                className="rounded-2xl bg-surface px-4 py-3 text-sm shadow-[var(--shadow-border)]"
              >
                {e.title}
              </p>
            ))}
        </div>
      ) : null}
      {selected && history && history.length > 2 ? (
        <PriceChart quote={selected} history={history} />
      ) : null}
      {selected ? <DynamicsStrip quote={selected} history={history} /> : null}
      <div className="rounded-2xl bg-surface py-1 shadow-[var(--shadow-border)]">
        {list.map((q) => (
          <QuoteRow
            key={q.symbol}
            quote={q}
            history={data.history[q.symbol]}
            active={q.symbol === selected?.symbol}
            onClick={() => setSymbol(q.symbol)}
            watched={watch.includes(q.symbol)}
            onToggleWatch={(s) => setWatch(toggleWatch(s))}
          />
        ))}
      </div>
    </div>
  );
}

const NEWS_CATEGORY_OPTIONS = [
  { id: "all", title: "Все темы" },
  { id: "banks", title: "Банки" },
  { id: "central-bank", title: "ЦБ и ставка" },
  { id: "markets", title: "Рынки" },
  { id: "macroeconomics", title: "Экономика" },
  { id: "credit", title: "Кредиты и ипотека" },
  { id: "savings", title: "Вклады и сбережения" },
  { id: "investments", title: "Инвестиции" },
  { id: "fintech", title: "Финтех" },
  { id: "international-finance", title: "Международные финансы" },
  { id: "uncategorized", title: "Без категории" },
] as const;

export function NewsPage() {
  const { data, isLoading } = useDashboard();
  const [filter, setFilter] = useState("all"),
    [limit, more] = useState(20),
    [personal, personalize] = useState(false);
  const { saved } = useSaved();
  const [topics, setTopics] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("fp.topics") || "[]");
    } catch {
      return [];
    }
  });
  const [selectedCategory, setSelectedCategory] = useState<string>("all");

  if (isLoading || !data) return <Loading />;

  const items = data.news.filter((n) => {
    if (
      personal &&
      !topics.some((t) => n.categories.some((c) => c.id === t)) &&
      !n.bankIds.some((id) =>
        data.banks.some((p) => p.bankKey === id && saved.some((x) => x.tariff === p.productKey)),
      ) &&
      !loadWatch().some((code) => {
        const word = (
          { USD: "доллар", EUR: "евро", CNY: "юан", IMOEX: "мосбирж" } as Record<string, string>
        )[code];
        return word && (n.title + " " + n.summary).toLowerCase().includes(word);
      })
    )
      return false;
    const matchesSentiment = filter === "all" || n.sentiment === filter;

    const matchesCategory =
      selectedCategory === "all"
        ? true
        : selectedCategory === "uncategorized"
          ? n.categories.length === 0
          : n.categories.some((category) => category.id === selectedCategory);

    return matchesSentiment && matchesCategory;
  });
  return (
    <div className="space-y-4">
      <div className="flex gap-4 font-semibold">
        {["Все новости", "Для вас"].map((v, i) => (
          <button
            key={v}
            className={personal === !!i ? "text-accent" : "text-muted"}
            onClick={() => {
              personalize(!!i);
              more(20);
            }}
          >
            {v}
          </button>
        ))}
      </div>
      {personal && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted">Темы, избранные банки и валюты</summary>
          <div className="flex flex-wrap gap-3 py-3">
            {NEWS_CATEGORY_OPTIONS.slice(1)
              .filter((c) => c.id !== "uncategorized")
              .map((c) => (
                <label key={c.id}>
                  <input
                    type="checkbox"
                    checked={topics.includes(c.id)}
                    onChange={() => {
                      const next = topics.includes(c.id)
                        ? topics.filter((t) => t !== c.id)
                        : [...topics, c.id];
                      setTopics(next);
                      localStorage.setItem("fp.topics", JSON.stringify(next));
                    }}
                  />{" "}
                  {c.title}
                </label>
              ))}
          </div>
        </details>
      )}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["all", "все"],
            ["pos", "позитив"],
            ["neg", "негатив"],
            ["neu", "нейтральные"],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              setFilter(k);
              more(20);
            }}
            className={cn(
              "h-9 rounded-full px-3 text-xs",
              filter === k ? "bg-accent text-accent-fg" : "bg-surface text-muted",
            )}
          >
            {l}
          </button>
        ))}
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {NEWS_CATEGORY_OPTIONS.map((category) => (
          <button
            key={category.id}
            type="button"
            onClick={() => {
              setSelectedCategory(category.id);
              more(20);
            }}
            className={cn(
              "shrink-0 rounded-full px-3 py-2 text-xs transition-colors",
              selectedCategory === category.id
                ? "bg-accent text-accent-fg"
                : "bg-surface text-muted",
            )}
          >
            {category.title}
          </button>
        ))}
      </div>
      <div className="space-y-2">
        {items.length === 0 ? (
          <p className="rounded-2xl bg-surface px-4 py-3 text-sm text-muted shadow-[var(--shadow-border)]">
            За последние 30 дней нет публикаций по этим условиям.
          </p>
        ) : (
          items.slice(0, limit).map((n) => (
            <div key={n.id}>
              <NewsCard item={n} />
              {n.bankIds.map((id) => (
                <a
                  className="inline-block text-xs p-2 text-accent"
                  key={id}
                  href={"/rating?bank=" + id}
                >
                  {data.directory.find((b) => b.id === id)?.name}
                </a>
              ))}
            </div>
          ))
        )}
        {items.length > limit && (
          <button className="text-accent p-3" onClick={() => more(limit + 20)}>
            Ещё 20 публикаций
          </button>
        )}
      </div>
    </div>
  );
}

export function BanksPage() {
  const { data, isError } = useDashboard();
  return data ? <Catalogue data={data} /> : isError ? <p>Каталог недоступен</p> : <Loading />;
}
export function AlertsPage() {
  const { data, isLoading } = useDashboard();
  const [alerts, setAlerts] = useState<UserAlert[]>(() => loadAlerts());
  const [symbol, setSymbol] = useState("USD");
  const [op, setOp] = useState<"gt" | "lt">("gt");
  const [value, setValue] = useState("85");

  const quotes: Quote[] = useMemo(() => {
    if (!data) return [];
    return [...data.fx, ...data.market, ...data.crypto, ...(data.keyRate ? [data.keyRate] : [])];
  }, [data]);

  function persist(next: UserAlert[]) {
    setAlerts(next);
    saveAlerts(next);
  }

  if (isLoading || !data) return <Loading />;

  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed text-muted">
        Событие срабатывает, когда последняя котировка пересекает заданный порог. Хранится на
        устройстве — как в Telegram Mini App.
      </p>
      <form
        className="space-y-3 rounded-2xl bg-surface p-4 shadow-[var(--shadow-border)]"
        onSubmit={(e) => {
          e.preventDefault();
          const v = Number(value.replace(",", "."));
          if (!Number.isFinite(v)) return;
          const next: UserAlert = {
            id: crypto.randomUUID(),
            symbol,
            op,
            value: v,
            enabled: true,
            createdAt: new Date().toISOString(),
          };
          persist([next, ...alerts]);
          toast("Событие добавлено");
        }}
      >
        <label className="block text-xs text-muted">
          Инструмент
          <Choice
            value={symbol}
            onChange={(e) => setSymbol(e.target.value)}
            className="mt-1 h-11 w-full rounded-md bg-elevated px-3 text-sm text-fg shadow-[var(--shadow-border)]"
          >
            {quotes.map((q) => (
              <option key={q.symbol} value={q.symbol}>
                {q.symbol} — {q.name}
              </option>
            ))}
          </Choice>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs text-muted">
            Условие
            <Choice
              value={op}
              onChange={(e) => setOp(e.target.value as "gt" | "lt")}
              className="mt-1 h-11 w-full rounded-md bg-elevated px-3 text-sm text-fg shadow-[var(--shadow-border)]"
            >
              <option value="gt">выше</option>
              <option value="lt">ниже</option>
            </Choice>
          </label>
          <label className="block text-xs text-muted">
            Значение
            <Input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" />
          </label>
        </div>
        <Button type="submit" className="w-full">
          Следить за событием
        </Button>
      </form>
      <div className="space-y-2">
        {alerts.length === 0 ? (
          <p className="text-sm text-muted">Пока нет событий. Например: USD выше 85.</p>
        ) : (
          alerts.map((a) => {
            const q = quotes.find((x) => x.symbol === a.symbol);
            const fired = q ? (a.op === "gt" ? q.price > a.value : q.price < a.value) : false;
            return (
              <article
                key={a.id}
                className="flex items-center gap-3 rounded-2xl bg-surface p-4 shadow-[var(--shadow-border)]"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {a.symbol} {a.op === "gt" ? ">" : "<"} {a.value}
                  </p>
                  <p className="text-xs text-muted">
                    сейчас {q ? formatPrice(q.price, q.currency) : "нет котировки"}
                    {fired ? " · сработало" : ""}
                  </p>
                </div>
                {fired ? <Badge tone="accent">да</Badge> : <Badge>ждём</Badge>}
                <button
                  type="button"
                  className="text-xs text-faint"
                  onClick={() => persist(alerts.filter((x) => x.id !== a.id))}
                >
                  удалить
                </button>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}

export function MorePage() {
  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed text-muted">
        Избранное, уведомления и инструменты для сравнения.
      </p>
      {import.meta.env.VITE_FINPULSE_READONLY !== "true" && <Account />}
      <MoreLinks />
    </div>
  );
}

export function MethodPage() {
  const { data, isLoading } = useDashboard();
  if (isLoading || !data) return <Loading />;
  return (
    <div className="space-y-5">
      <section className="max-w-3xl space-y-3 rounded-2xl bg-surface p-4 text-sm leading-relaxed">
        <h2 className="text-lg font-medium">Как читать оценки и курсы</h2>
        <p>
          FinPulse Score учитывает комплексную оценку банка (70%) и выгоду тарифа (30%). Прочерк
          означает, что данных для расчёта недостаточно. Это авторская оценка сервиса.
        </p>
        <p>
          Сходство показывает, насколько вклад похож на сохранённые вами варианты. Покрытие
          показывает, какую долю характеристик удалось сравнить.
        </p>
        <p>
          В обмене банк покупает валюту, которую вы отдаёте, и продаёт валюту, которую вы получаете.
          Курс ЦБ приведён для справки. Перед поездкой уточните в кассе наличие нужных купюр и
          комиссию.
        </p>
      </section>

      <section>
        <h3 className="font-medium mb-2">Актуальность данных</h3>
        <p className="text-sm text-muted">
          Условия могут меняться. Проверяйте дату на карточке и сверяйте ставку с официальным
          тарифом. Данные агрегаторов и сведения старше семи дней не участвуют в подборе. Для
          сравнения обмена используются котировки не старше часа с известными комиссиями.
        </p>
      </section>
    </div>
  );
}

function DynamicsStrip({
  quote,
  history,
}: {
  quote: Quote;
  history?: { asOf: string; price: number }[];
}) {
  const items = [
    { k: "день", v: quote.changePct },
    { k: "7 дней", v: changeSince(history, 7) },
    { k: "30 дней", v: changeSince(history, 30) },
  ];
  return (
    <div className="grid grid-cols-3 gap-2">
      {items.map((item) => {
        const up = (item.v ?? 0) >= 0;
        return (
          <div
            key={item.k}
            className="rounded-2xl bg-surface px-3 py-3 shadow-[var(--shadow-border)]"
          >
            <p className="text-[11px] uppercase tracking-wider text-faint">{item.k}</p>
            <p
              className={cn(
                "mt-1 font-mono text-sm tabular-nums",
                item.v === null ? "text-muted" : up ? "text-accent" : "text-down",
              )}
            >
              {formatPct(item.v)}
            </p>
          </div>
        );
      })}
    </div>
  );
}
