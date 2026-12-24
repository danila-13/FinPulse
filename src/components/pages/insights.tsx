import { confirmed } from "@/lib/finpulse/evidence";
import { normalizeBank } from "@/lib/finpulse/bank-search";
import { BankPicker } from "./bank-picker";
import { evaluate, score11 } from "@/lib/finpulse/advisor";
import { compareCash, flip } from "@/lib/finpulse/cash";
import { bucket } from "@/lib/finpulse/products";
import { useState, useEffect } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeftRight } from "lucide-react";
import { Sparkline } from "@/components/sparkline";
import { PriceChart } from "@/components/price-chart";
import { categories, officialAmount } from "@/lib/finpulse/insights";
import { variableRate } from "@/lib/finpulse/calculations";
import type { Dashboard, BankProduct, Quote } from "@/lib/finpulse/types";
const box = "space-y-3 rounded-2xl bg-surface p-4 text-sm shadow-[var(--shadow-border)]";
const quiet = "text-xs leading-relaxed text-muted";
const num = (x: number) => x.toLocaleString("ru-RU", { maximumFractionDigits: 2 });
const date = (x: string) =>
  new Date(x).toLocaleString("ru-RU", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
function Status({ data, id }: { data: Dashboard; id: string }) {
  const src = data.sources.find((s) => s.id === id);
  return src && src.lastStatus !== "ok" ? (
    <p className={quiet} role="status">
      {src.name} · обновление недоступно. Сохранённые данные могут устареть.
    </p>
  ) : null;
}
export { Exchange } from "./cash-view";
export function Series({ data, quote }: { data: Dashboard; quote: Quote }) {
  const [days, setDays] = useState(30);
  const all = data.history[quote.symbol] ?? [];
  const end = Date.parse(all.at(-1)?.asOf ?? "");
  const points = all.filter((p) => !days || Date.parse(p.asOf) >= end - days * 86400000);
  const prices = points.map((p) => p.price);
  return (
    <section className="space-y-2">
      <div className="flex gap-2">
        {[7, 30, 90, 0].map((n) => (
          <button
            className={
              "rounded-full px-3 py-2 text-xs " +
              (days === n ? "bg-accent text-accent-fg" : "bg-surface text-muted")
            }
            key={n}
            aria-pressed={days === n}
            onClick={() => setDays(n)}
          >
            {n ? n + " дн." : "Всё"}
          </button>
        ))}
      </div>
      {points.length > 1 ? (
        <>
          <PriceChart quote={quote} history={points} />
          <p className={quiet}>
            {points[0].asOf} — {points.at(-1)?.asOf} · мин. {num(Math.min(...prices))} · макс.{" "}
            {num(Math.max(...prices))}
          </p>
        </>
      ) : (
        <p className={quiet}>Недостаточно наблюдений для графика {quote.symbol}</p>
      )}
      <Status data={data} id={quote.sourceId} />
    </section>
  );
}
export function scores(p: BankProduct, data: Dashboard, sum?: number, t?: string, promo = false) {
  const b = data.profiles[p.bankKey],
    product = evaluate(p, sum, t || undefined, promo),
    f = b?.f.score ?? null;
  return { f, product, fps: score11(f, product.total) };
}
export function Score({
  p,
  data,
  sum,
  t,
  promo,
}: {
  p: BankProduct;
  data: Dashboard;
  sum?: number;
  t?: string;
  promo?: boolean;
}) {
  const { f, product, fps } = scores(p, data, sum, t, promo);
  return (
    <details>
      <summary className="cursor-pointer py-2 text-accent">
        FinPulse Score · продукт · {fps?.toFixed(2) ?? "Недостаточно данных"}
      </summary>
      {fps != null && (
        <p className="font-medium">
          0,70 × {f} + 0,30 × {product.total} = {fps}
        </p>
      )}
      {fps == null && <p>Недостаточно данных для оценки</p>}
      <p>
        Устойчивость {f ?? "—"} · Покрытие продукта {product.coverage}%
      </p>
      {product.rows.map((r) => (
        <p key={r.label} className={quiet}>
          {r.label} · {r.value} · {r.points ?? "—"} / {r.weight}
        </p>
      ))}
      <p className={quiet}>
        70% рейтинг банка + 30% выгода. По умолчанию используем минимум и начальный срок вклада. Для
        рублёвого счёта — 100 000 ₽ в пределах тарифа на 12 месяцев без промо. Доход за год
        нормирован до 20%.
      </p>
      <a className="text-accent" href={"/rating?bank=" + p.bankKey}>
        Данные банка →
      </a>
    </details>
  );
}
export function Category({
  data,
  kind,
  items,
}: {
  data: Dashboard;
  kind: BankProduct["kind"];
  items: BankProduct[];
}) {
  const [ids, setIds] = useState<string[]>([]);
  const rows = data.dailyRates.filter((x) => x.kind === kind),
    last = rows.at(-1);
  const selected = items.filter((p) => ids.includes(p.productKey));
  return (
    <section className={box}>
      <h2>
        {categories[kind]} · {items.length} вариантов · подтверждено{" "}
        {items.filter((p) => confirmed(p)).length}
      </h2>
      <Status data={data} id={`banki-products-${kind}`} />
      {kind === "savings" && <Status data={data} id="official-savings" />}
      {last ? (
        <>
          <p className={quiet}>
            Медиана нижней ставки по подтверждённым тарифам с 23.12.26 · ранние срезы включают
            непроверенные · {last.day} · {last.offers} предл.
          </p>
          <p className="font-mono text-xl">{num(last.median)}%</p>
          {rows.length > 1 ? (
            <>
              <Sparkline data={rows.map((r) => r.median)} className="w-full" />
              <details>
                <summary className="cursor-pointer text-accent">История ставок</summary>
                {rows
                  .slice()
                  .reverse()
                  .map((r) => (
                    <p key={r.day}>
                      {r.day} · {num(r.median)}% · {r.offers} предл.
                    </p>
                  ))}
              </details>
            </>
          ) : (
            <p className={quiet}>Динамика появится после второго дня наблюдений.</p>
          )}
        </>
      ) : (
        <p className={quiet}>Пока нет истории ставок</p>
      )}
      <a href="/compare" className="block text-accent">
        Сравнить предложения →
      </a>
    </section>
  );
}
