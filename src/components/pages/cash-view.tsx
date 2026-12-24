import { Choice } from "@/components/ui/choice";
import { useState, useEffect } from "react";
import {
  LineChart,
  Line,
  ResponsiveContainer,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
} from "recharts";
import { BankPicker } from "./bank-picker";
import type { Dashboard, SeriesUSD } from "@/lib/finpulse/types";
import { compareCash, reverseCash } from "@/lib/finpulse/cash";
const box = "rounded-2xl bg-surface p-4 space-y-4 text-sm min-w-0";
const field = "block w-full h-11 rounded-xl px-3 bg-elevated";
const fmt = (n: number) => n.toLocaleString("ru-RU", { maximumFractionDigits: 4 });
const rub = (n: number) =>
  n.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const codes = ["USD", "EUR", "CNY"];
function SeriesChoice({ series, set }: { series: SeriesUSD; set: (v: SeriesUSD) => void }) {
  return (
    <label>
      Образец USD
      <Choice className={field} value={series} onChange={(e) => set(e.target.value as SeriesUSD)}>
        <option value="any">Любой</option>
        <option value="old">Старый</option>
        <option value="new">Новый</option>
      </Choice>
    </label>
  );
}
export function Exchange({ data }: { data: Dashboard }) {
  const params = new URLSearchParams(location.search);
  const [code, choose] = useState(codes.find((x) => x === params.get("code")) ?? "USD"),
    [bank, pick] = useState(params.get("bank") ?? ""),
    [series, set] = useState<SeriesUSD>("any");
  const [reverse, direction] = useState(false),
    [value, edit] = useState("100"),
    [buy, swap] = useState(false),
    [now, tick] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 15000);
    return () => clearInterval(id);
  }, []);
  const amount = Number(value.replace(",", ".")),
    from = buy ? "RUB" : code,
    to = buy ? code : "RUB",
    options = { mode: "cash" as const, bank, series };
  const names = [...new Set(data.exchange.filter((o) => o.code === code).map((o) => o.bank))];
  const { ranked, other } = reverse
    ? reverseCash(data.exchange, from, to, amount, now, options)
    : compareCash(data.exchange, from, to, amount, now, options);
  const best = ranked[0];
  function input(receive: boolean) {
    const title = receive ? "Получаю" : "Отдаю",
      currency = receive ? to : from;
    return (
      <label className="min-w-0 flex-1 text-muted">
        {title} · {currency}
        <input
          className="mt-1 block h-14 w-full rounded-xl bg-elevated px-3 text-xl text-fg tabular-nums"
          inputMode="decimal"
          placeholder="—"
          aria-label={title}
          value={
            receive === reverse ? value : best ? (receive ? best.net! : best.spent).toFixed(2) : ""
          }
          onChange={(e) => {
            direction(receive);
            edit(e.target.value);
          }}
        />
      </label>
    );
  }
  return (
    <section className={box}>
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <h2 className="font-semibold text-lg">Наличный обмен</h2>
        <a className="text-accent" href="/analytics">
          График курсов →
        </a>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label>
          Валюта
          <Choice
            className={field}
            value={code}
            onChange={(e) => {
              choose(e.target.value);
              pick("");
            }}
          >
            {codes.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Choice>
        </label>
        <BankPicker data={data} options={names.map((n) => [n, n])} value={bank} onChange={pick} />
        {code === "USD" && <SeriesChoice series={series} set={set} />}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        {input(false)}
        <button
          aria-label="Поменять валюты"
          className="self-center rounded-full size-11 bg-accent/10 text-2xl text-accent sm:mb-1 sm:self-end"
          onClick={() => swap(!buy)}
        >
          ⇄
        </button>
        {input(true)}
      </div>
      <div aria-live="polite" className="rounded-2xl bg-accent/10 p-4">
        {best ? (
          <>
            <p className="text-muted">
              {best.bank} · {reverse ? "Минимальные затраты" : "Чистая сумма"}
            </p>
            <strong className="text-accent text-3xl">
              {rub(reverse ? best.spent : best.net!)} {reverse ? from : to}
            </strong>
            <p>
              С учётом комиссии · {rub(best.commission!)} {best.feeCurrency}
            </p>
          </>
        ) : !(amount > 0) ? (
          "Введите положительную сумму"
        ) : (
          "Нет подходящего тарифа с известной комиссией за последний час. Проверьте сумму и образец купюр."
        )}
      </div>
      {[...ranked, ...other].map((v) => (
        <details key={v.bank} className="border-t border-border pt-3">
          <summary className="cursor-pointer py-1">
            <span className="font-medium">{v.bank}</span> ·{" "}
            {v.reason ? (
              <span className="text-muted">
                {v.reason} · {fmt(buy ? v.sell : v.buy)} ₽
              </span>
            ) : (
              <span className="text-accent">
                {rub(v.spent)} {from} → {rub(v.net!)} {to}
              </span>
            )}
          </summary>
          <div className="text-muted space-y-1 py-2">
            <p>
              Покупка {fmt(v.buy)} ₽ · Продажа {fmt(v.sell)} ₽
            </p>
            {!v.reason && (
              <p>
                До сбора {rub(v.gross)} {to} · комиссия {rub(v.commission!)} {v.feeCurrency} · итог{" "}
                {rub(v.net!)} {to}
              </p>
            )}
            <p>
              {v.region} · {v.office} {v.address}
            </p>
            <p>{v.restrictions}</p>
            <p>Котировка от {new Date(v.quotedAt ?? v.receivedAt).toLocaleString("ru-RU")}</p>
            {v.url && (
              <a className="text-accent" href={v.url} target="_blank" rel="noreferrer">
                Источник ↗
              </a>
            )}{" "}
            {v.official && (
              <a className="text-accent" href={v.official} target="_blank" rel="noreferrer">
                Сайт банка ↗
              </a>
            )}
          </div>
        </details>
      ))}
      <p className="text-xs text-muted">
        Курсы с неизвестной комиссией и устаревшие наблюдения доступны только для справки. Наличие
        банкнот уточняйте в кассе.
      </p>
    </section>
  );
}
export function CashChart({ data }: { data: Dashboard }) {
  const [code, set] = useState("USD"),
    [days, period] = useState(30),
    [banks, pick] = useState<string[]>([]),
    [series, change] = useState<SeriesUSD>("any"),
    [side, select] = useState("buy");
  const list = data.exchangeHistory
    .filter((r) => r.code === code && Date.parse(r.at) > Date.now() - days * 86400000)
    .flatMap((r) => {
      if (code !== "USD") return [r];
      const newer = r.series === "new" || series === "new";
      if (series === "old" && !(r.series === "old" || r.series === "both")) return [];
      if (newer) {
        if (!["new", "both"].includes(r.series ?? "") || !r.terms?.buyNew || !r.terms.saleNew)
          return [];
        return [{ ...r, buy: r.terms.buyNew, sell: r.terms.saleNew, series: "new" }];
      }
      return [r];
    });
  const names = [...new Set(list.map((r) => r.bank))];
  const chosen = banks.length ? banks : names.slice(0, 1);
  const colors = ["#7ee0c3", "#f8ba7b", "#bb9aff"];
  const points = new Map<number, Record<string, number>>();
  const lines: { key: string; name: string; color: string }[] = [];
  const stats = chosen.map((bank, i) => {
    const all = list.filter((r) => r.bank === bank);
    const last = all.at(-1);
    const office = all.filter((r) => r.source === last?.source);
    let split = office.length - 2;
    while (
      split >= 0 &&
      office[split].series === last?.series &&
      office[split].tariff === last?.tariff
    )
      split--;
    const rows = office.slice(split + 1);
    if (!last || rows.length < 2)
      return <p key={bank}>{bank} · недостаточно сопоставимых наблюдений</p>;
    for (const k of ["buy", "sell"] as const) {
      if (chosen.length > 1 && k !== side) continue;
      const key = k + i;
      lines.push({
        key,
        name: bank + " · " + (k === "buy" ? "покупка" : "продажа"),
        color: colors[chosen.length === 1 ? Number(k === "sell") : i],
      });
      for (const r of rows) {
        const ts = Date.parse(r.at);
        points.set(ts, { ...points.get(ts), ts, [key]: r[k] });
      }
    }

    const v = rows.map((r) => (side === "buy" ? r.buy : r.sell));
    return (
      <div key={bank}>
        <a className="text-accent" href={"/fx?bank=" + encodeURIComponent(bank) + "&code=" + code}>
          {bank} → в калькулятор
        </a>
        <p>
          Мин. {fmt(Math.min(...v))} · макс. {fmt(Math.max(...v))} · изменение{" "}
          {fmt(v.at(-1)! - v[0])} · спред {fmt(last.sell - last.buy)} ₽
        </p>
        <p className="text-xs text-muted">
          {new Date(last.at).toLocaleString("ru-RU")} · {rows.length} наблюдений
        </p>
      </div>
    );
  });
  const history = data.history[code] ?? [];
  const plot = [...points.values()]
    .sort((a, b) => a.ts - b.ts)
    .map((row) => ({
      ...row,
      cbr: history.filter((x) => Date.parse(x.asOf) <= row.ts).at(-1)?.price,
    }));
  return (
    <section className={box}>
      <h2 className="text-lg font-semibold">Наличные курсы банков</h2>
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <label>
          Валюта
          <Choice
            className={field}
            value={code}
            onChange={(e) => {
              set(e.target.value);
              pick([]);
            }}
          >
            {codes.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Choice>
        </label>
        <label>
          Период
          <Choice className={field} value={days} onChange={(e) => period(+e.target.value)}>
            {[7, 30, 90, 365].map((d) => (
              <option key={d} value={d}>
                {d === 365 ? "Год" : d + " дней"}
              </option>
            ))}
          </Choice>
        </label>
        {code === "USD" && <SeriesChoice set={change} series={series} />}
        <label>
          Показатели
          <Choice className={field} value={side} onChange={(e) => select(e.target.value)}>
            <option value="buy">Покупка</option>
            <option value="sell">Продажа</option>
          </Choice>
        </label>
        {banks.length < 3 && (
          <BankPicker
            data={data}
            options={names.filter((n) => !banks.includes(n)).map((n) => [n, n])}
            value=""
            onChange={(v) => pick(v ? [...banks, v] : [])}
          />
        )}
      </div>
      <div className="flex gap-3 flex-wrap">
        {banks.map((n) => (
          <button
            key={n}
            className="text-accent"
            onClick={() => pick(banks.filter((b) => b !== n))}
          >
            {n} ×
          </button>
        ))}
      </div>
      {plot.length >= 2 ? (
        <div className="h-72 min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={plot}>
              <CartesianGrid stroke="#242d37" vertical={false} />
              <XAxis
                type="number"
                dataKey="ts"
                domain={["dataMin", "dataMax"]}
                tickFormatter={(v) =>
                  new Date(v).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })
                }
                minTickGap={42}
              />
              <YAxis width={48} domain={["auto", "auto"]} />
              <Tooltip
                contentStyle={{ background: "#141a22", borderRadius: 14 }}
                labelFormatter={(v) => new Date(+v).toLocaleString("ru-RU")}
              />
              <Legend />
              {lines.map((l) => (
                <Line
                  key={l.key}
                  dataKey={l.key}
                  name={l.name}
                  stroke={l.color}
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
              ))}
              <Line
                dataKey="cbr"
                strokeDasharray="5 5"
                stroke="#a3abb9"
                name="ЦБ"
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p>Недостаточно истории за период</p>
      )}
      <p className="text-xs text-muted">
        Один пункт обмена и один тариф на линию. ЦБ — справочный курс на дату наблюдения. Комиссии
        учитываются в калькуляторе.
      </p>
      {stats}
    </section>
  );
}
