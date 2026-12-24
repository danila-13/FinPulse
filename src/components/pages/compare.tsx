import { Choice } from "@/components/ui/choice";
import { useState, useSyncExternalStore } from "react";
import type { Dashboard, BankProduct as P } from "@/lib/finpulse/types";
import { evaluate, score11 } from "@/lib/finpulse/advisor";
import { term, label, span, matches, termOptions } from "@/lib/finpulse/matching";
import { tags } from "@/lib/finpulse/filters";
import { annuityPayment, eligible } from "@/lib/finpulse/calculations";
import { confirmed } from "@/lib/finpulse/evidence";
import { categories } from "@/lib/finpulse/insights";
import { useDashboard } from "@/hooks/use-dashboard";
import { CompareBanks } from "./compare-banks";
type Selection = { id: string; name: string; kind: P["kind"]; currency: string; t: string };
const storage = "finpulse.compare.v1";
const listen = (fn: () => void) => {
  window.addEventListener("storage", fn);
  window.addEventListener("fpcompare", fn);
  return () => {
    window.removeEventListener("storage", fn);
    window.removeEventListener("fpcompare", fn);
  };
};
function useSelection(): Selection[] {
  const raw = useSyncExternalStore(
    listen,
    () => localStorage.getItem(storage),
    () => null,
  );
  try {
    const a = JSON.parse(raw ?? "[]");
    return Array.isArray(a) ? a.slice(0, 4) : [];
  } catch {
    return [];
  }
}
function save(a: Selection[]) {
  localStorage.setItem(storage, JSON.stringify(a));
  window.dispatchEvent(new Event("fpcompare"));
}
export function CompareButton({ p, t }: { p: P; t?: string }) {
  const a = useSelection(),
    on = a.some((x) => x.id === p.productKey),
    why =
      a.length >= 4
        ? "Не больше четырёх"
        : a.length && (a[0].kind !== p.kind || a[0].currency !== p.currency)
          ? "Выберите одну категорию и валюту"
          : "";
  return (
    <button
      className="text-sm text-accent min-h-10 disabled:text-muted"
      disabled={!on && !!why}
      aria-pressed={on}
      onClick={() =>
        save(
          on
            ? a.filter((x) => x.id !== p.productKey)
            : [
                ...a,
                {
                  name: p.bankName + " · " + p.productName,
                  id: p.productKey,
                  kind: p.kind,
                  currency: p.currency,
                  t: t || term(p),
                },
              ],
        )
      }
    >
      {on ? "✓ В сравнении" : why || "Сравнить"}
    </button>
  );
}
export function CompareCount() {
  const n = useSelection().length;
  return n ? " (" + n + ")" : null;
}
export function CompareBar() {
  const a = useSelection();
  if (!a.length) return null;
  return (
    <div className="fp-bar rounded-2xl border border-border bg-elevated px-3 py-2 text-xs shadow-xl">
      <div className="flex gap-2 overflow-x-auto">
        {a.map((x) => (
          <button
            key={x.id}
            title={x.name}
            onClick={() => save(a.filter((y) => y.id !== x.id))}
            className="flex items-center shrink-0 gap-2 py-1"
          >
            <span className="truncate max-w-40">{x.name}</span> ×
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between gap-2">
        <button className="text-muted py-2" onClick={() => save([])}>
          Очистить
        </button>
        <a className="text-accent font-semibold py-2" href="/compare">
          К сравнению · {a.length}/4 →
        </a>
      </div>
    </div>
  );
}
const field = "rounded-xl bg-elevated w-full px-3 h-11";
const fmt = (v: number | null | undefined) =>
  v == null ? "—" : v.toLocaleString("ru-RU", { maximumFractionDigits: 2 });
export function Comparison() {
  const { data } = useDashboard();
  return data ? <Table data={data} /> : <p>Загрузка…</p>;
}
function Table({ data }: { data: Dashboard }) {
  const a = useSelection();
  const [type, setType] = useState<string>(a[0]?.kind ?? "deposit"),
    [search, find] = useState(""),
    [only, setOnly] = useState(false),
    [diff, toggle] = useState(false),
    [sum, amount] = useState("100000"),
    [duration, period] = useState(""),
    [bankMode, banks] = useState(false);
  const kind = a[0]?.kind ?? type,
    credit = kind === "mortgage" || kind === "loan";
  let saved: { tariff: string }[] = [];
  try {
    const items = JSON.parse(localStorage.getItem("finpulse.favorites.v1") || "[]");
    if (Array.isArray(items)) saved = items.filter((x) => typeof x?.tariff === "string");
  } catch {
    /* Older or invalid values do not disable comparison. */
  }
  const products = data.banks.filter(
    (p) =>
      p.kind === kind &&
      (!a.length || a[0].currency === p.currency) &&
      (!only || saved.some((x) => x.tariff === p.productKey)) &&
      (p.bankName + " " + p.productName).toLowerCase().includes(search.toLowerCase()),
  );
  const rows = a.map((x) => data.banks.find((p) => p.productKey === x.id));
  const defaults = [...new Set(a.map((x) => x.t).filter(Boolean))];
  const options = [
    ...new Set([
      ...defaults,
      ...(kind === "deposit" ? rows.flatMap((p) => (p ? termOptions(p) : [])) : []),
    ]),
  ];
  const horizon =
    duration || (kind === "savings" ? "m12" : defaults.length === 1 ? defaults[0] : "");
  const principal = Number(sum.replace(",", "."));
  const values = rows.map((p, i): Record<string, string | number | null> => {
    if (!p) return { Статус: "Тариф больше недоступен" };
    const c = p.conditions,
      t = horizon || a[i].t,
      months = Number(t.slice(1)),
      v = evaluate(p, principal, t);
    const valid =
      principal > 0 &&
      (credit
        ? eligible(p, principal, months, false)
        : matches(p, kind === "deposit" ? t : "", principal));
    const pay =
      credit && horizon && valid && p.rateMin != null
        ? annuityPayment(principal, p.rateMin, months)
        : null;
    const score =
      valid && horizon ? score11(data.profiles[p.bankKey]?.f.score ?? null, v.total) : null;
    const basic = {
      Статус: c?.aprOnly
        ? "Указана только ПСК"
        : c?.purpose === "Образование"
          ? "Нужен график банка"
          : c?.variable
            ? "Ставка зависит от условий"
            : !valid
              ? "Не подходит сумма или срок"
              : !confirmed(p)
                ? "Уточните условия в банке"
                : !horizon
                  ? "Выберите единый срок"
                  : "Подходит",
      "FinPulse Score · продукт": score,
      Источник: p.sourceUrl?.split("/")[2] ?? null,
      Проверка: new Date(p.updated).toLocaleDateString("ru-RU"),
      "Ставка, %":
        c?.aprOnly || p.rateMin == null
          ? null
          : p.rateMax != null && p.rateMax !== p.rateMin
            ? p.rateMin + "–" + p.rateMax
            : p.rateMin,
      Срок: kind === "savings" ? label(t) : span(p),
      Сумма: fmt(p.minAmount) + " — " + fmt(p.maxAmount),
      Выгода: horizon && valid ? v.total : null,
    };
    if (credit)
      return {
        ...basic,
        "ПСК до, %": c?.apr ?? null,
        "Платёж от, ₽ ≈": pay == null ? null : Math.round(pay),
        "Переплата от, ₽ ≈": pay == null ? null : Math.round(pay * months - principal),
        Страхование: c?.insurance ?? null,
        Программа: kind === "mortgage" ? tags(p).program.join(", ") : tags(p).purpose,
        "Взнос от, %": c?.downPct ?? null,
      };
    return {
      ...basic,
      Доход: horizon && valid ? v.gain : null,
      Итог: horizon && valid && v.gain != null ? principal + v.gain : null,
      Капитализация: c?.capitalization ?? null,
      Пополнение: c?.topUp == null ? null : c.topUp ? "Да" : "Нет",
      Снятие: c?.withdraw == null ? null : c.withdraw ? "Да" : "Нет",
      Гибкость:
        !valid || !confirmed(p) || c?.topUp == null || c.withdraw == null
          ? null
          : Number(c.topUp && !c.refillOnly) + Number(c.withdraw),
      ...(kind === "savings"
        ? {
            "После промо, %": c?.base ?? null,
            Метод: c?.basis ?? null,
            Лимит: c?.balanceCap ?? null,
          }
        : {}),
    };
  });
  const keys = [...new Set(values.flatMap((v) => Object.keys(v)))];
  function winners(key: string) {
    if (credit && (!horizon || !values.every((v) => v["Платёж от, ₽ ≈"] != null))) return [];
    const nums = values.map((r) => r[key]).filter((n): n is number => typeof n === "number");
    const lower = key === "Платёж от, ₽ ≈" || key === "Переплата от, ₽ ≈" || key === "ПСК до, %";
    if (
      (!lower &&
        !["Гибкость", "FinPulse Score · продукт", "Выгода", "Доход", "Итог"].includes(key)) ||
      nums.length < 2
    )
      return [];
    return values.flatMap((r, i) =>
      r[key] === (lower ? Math.min(...nums) : Math.max(...nums)) ? [i] : [],
    );
  }
  return (
    <div className="space-y-4 text-sm">
      <div className="flex gap-5">
        {["Предложения", "Банки"].map((v, i) => (
          <button
            key={v}
            className={bankMode === !!i ? "text-accent" : "text-muted"}
            onClick={() => banks(!!i)}
          >
            {v}
          </button>
        ))}
      </div>
      {bankMode ? (
        <CompareBanks
          data={data}
          periods={[
            ...new Set(Object.values(data.profiles).flatMap((x) => x.reports.map((r) => r.period))),
          ]
            .sort()
            .reverse()}
        />
      ) : (
        <>
          <section className="rounded-2xl space-y-3 bg-surface p-4">
            <div className="grid gap-3 md:grid-cols-3">
              <label>
                Категория
                <Choice
                  className={field}
                  disabled={a.length > 0}
                  value={kind}
                  onChange={(e) => {
                    setType(e.target.value);
                    period("");
                  }}
                >
                  {Object.entries(categories).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Choice>
              </label>
              <label>
                {credit ? "Сумма кредита" : "Сумма"}, {a[0]?.currency ?? "₽"}
                <input
                  className={field}
                  inputMode="decimal"
                  value={sum}
                  onChange={(e) => amount(e.target.value)}
                />
              </label>
              {credit ? (
                <label>
                  Срок, месяцев
                  <input
                    className={field}
                    inputMode="numeric"
                    value={horizon.slice(1)}
                    onChange={(e) => period("m" + e.target.value)}
                  />
                </label>
              ) : (
                <label>
                  Общий срок
                  <Choice
                    value={horizon}
                    className={field}
                    onChange={(e) => period(e.target.value)}
                  >
                    <option value="">По тарифам</option>
                    {(kind === "savings" ? ["m1", "m3", "m6", "m12", "m24"] : options).map((t) => (
                      <option key={t} value={t}>
                        {label(t)}
                      </option>
                    ))}
                  </Choice>
                </label>
              )}
            </div>
            <details open={!a.length}>
              <summary className="text-accent cursor-pointer py-1">Добавить предложение</summary>
              <input
                className={field}
                placeholder="Банк или продукт"
                value={search}
                onChange={(e) => find(e.target.value)}
              />
              <label className="block py-3">
                <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />{" "}
                Из избранного
              </label>
              <div className="max-h-64 overflow-auto">
                {products.map((p) => (
                  <div
                    key={p.productKey}
                    className="flex justify-between items-center gap-2 py-2 border-t border-border"
                  >
                    <div>
                      {p.bankName} · {p.productName}
                      <div className="text-muted text-xs">
                        {span(p)} · {fmt(p.rateMin)}% · от {fmt(p.minAmount)}
                      </div>
                    </div>
                    <CompareButton p={p} />
                  </div>
                ))}
                {!products.length && "Нет подходящих предложений"}
              </div>
            </details>
            <label className="block">
              <input type="checkbox" checked={diff} onChange={(e) => toggle(e.target.checked)} />{" "}
              Только различия
            </label>
          </section>
          {a.length > 0 && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {a.map((x, i) => (
                  <article key={x.id} className="rounded-2xl bg-surface space-y-3 p-4">
                    <button
                      className="float-right text-accent"
                      aria-label={"Убрать " + x.name}
                      onClick={() => save(a.filter((y) => y.id !== x.id))}
                    >
                      ×
                    </button>
                    <h3 className="font-medium sm:min-h-16">{x.name}</h3>
                    {keys
                      .filter((k) => !diff || new Set(values.map((v) => v[k])).size > 1)
                      .map((k) => (
                        <div className="border-t border-border pt-2" key={k}>
                          <p className="text-xs text-muted">{k}</p>
                          <p className={winners(k).includes(i) ? "text-accent font-semibold" : ""}>
                            {typeof values[i][k] === "number"
                              ? fmt(values[i][k] as number)
                              : values[i][k] || "Нет данных"}
                          </p>
                        </div>
                      ))}
                  </article>
                ))}
              </div>
              {(credit
                ? ["Платёж от, ₽ ≈", "Переплата от, ₽ ≈", "FinPulse Score · продукт"]
                : ["Выгода", "FinPulse Score · продукт", "Гибкость"]
              ).map((k) => {
                const ids = winners(k);
                return ids.length ? (
                  <p key={k}>
                    {k} · {ids.length > 1 ? "равный результат у " : "лидер — "}
                    {ids.map((i) => a[i].name).join(", ")}
                  </p>
                ) : null;
              })}
              {credit && (
                <p className="text-muted">
                  Аннуитет по нижней границе без дополнительных расходов. Сумма кредита после
                  взноса. Для льготных периодов нужен график банка.
                </p>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
