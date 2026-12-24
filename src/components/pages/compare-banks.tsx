import { Choice } from "@/components/ui/choice";
import { useState } from "react";
import { compareBanks, indicators } from "@/lib/finpulse/comparison";
import { fields } from "@/lib/finpulse/ranking";
import type { Dashboard } from "@/lib/finpulse/types";
const names: Record<string, string> = {
  ...fields,
  F: "FinPulse Score · банк",
  preliminary: "Предварительная оценка · 97% веса",
  coverage: "Полнота из 12",
};
const money = ["assets", "profit", "equity", "regCapital"];
function format(k: string, n: number | null | undefined) {
  if (n == null) return "—";
  return (money.includes(k) ? n / 1e6 : n).toLocaleString("ru-RU", { maximumFractionDigits: 3 });
}
export function CompareBanks({ data, periods }: { data: Dashboard; periods: string[] }) {
  const [keys, set] = useState(["", "", ""]),
    [period, update] = useState(data.reportingDate),
    [chart, pick] = useState("regCapital");
  const banks = data.directory
    .filter((x) => x.status === "Действующая")
    .sort((x, y) => x.name.localeCompare(y.name, "ru"));
  const selection = compareBanks(data, keys, period);
  const limit = Math.max(...selection.map((r) => Math.abs(r.values[chart] ?? 0)), 0.0001);
  const style = "block w-full min-w-0 rounded-xl bg-elevated px-2 h-11";
  const unit = (k: string) =>
    money.includes(k) ? " · млрд ₽" : ["F", "preliminary", "coverage"].includes(k) ? "" : " · %";
  return (
    <details className="rounded-xl border border-muted/20 p-3">
      <summary className="cursor-pointer py-2 text-accent">
        Сравнить банки · {selection.length} из 3
      </summary>
      <div className="grid gap-2 md:grid-cols-3">
        {keys.map((key, i) => (
          <Choice
            key={i}
            aria-label={"Банк " + (i + 1)}
            className={style}
            value={key}
            onChange={(e) => set(keys.map((x, j) => (i === j ? e.target.value : x)))}
          >
            <option value="">Выберите банк {i + 1}</option>
            {banks.map((b) => (
              <option key={b.id} value={b.id} disabled={keys.includes(b.id) && key !== b.id}>
                {b.name}
              </option>
            ))}
          </Choice>
        ))}
      </div>
      <label>
        Дата отчётности ЦБ · РСБУ
        <Choice value={period} className={style} onChange={(e) => update(e.target.value)}>
          {periods.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </Choice>
      </label>
      {selection.length >= 2 && (
        <div className="space-y-3 pt-3">
          {selection.some((x) => !x.row) && (
            <p className="text-amber-500">
              Отчётные периоды не совпадают или отсутствуют. Использованы только данные на {period}.
            </p>
          )}
          {selection.some((x) => x.row?.issues?.length) && (
            <p className="text-amber-500">
              Есть данные для проверки. См. источники в профиле банка.
            </p>
          )}
          <p className="text-xs text-muted">
            Оценка на {data.reportingDate}. При выборе прошлой даты оценка остаётся текущей.
          </p>
          <div className="grid gap-2 sm:hidden">
            {indicators.map((k) => (
              <section key={k} className="rounded-xl bg-elevated p-3">
                <h4 className="text-xs text-muted mb-2">
                  {names[k]}
                  {unit(k)}
                </h4>
                {selection.map((r) => (
                  <div key={r.bank.id} className="flex justify-between gap-3 py-1">
                    <a className="text-accent" href={"/rating?bank=" + r.bank.id}>
                      {r.bank.name}
                    </a>
                    <span className="tabular-nums">{format(k, r.values[k])}</span>
                  </div>
                ))}
              </section>
            ))}
          </div>
          <table className="hidden sm:table w-full table-fixed text-xs sm:text-sm">
            <thead>
              <tr>
                <th>Показатель</th>
                {selection.map((r) => (
                  <th className="break-words p-1" key={r.bank.id}>
                    <a className="text-accent" href={"/rating?bank=" + r.bank.id}>
                      {r.bank.name}
                    </a>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {indicators.map((k) => (
                <tr key={k} className="border-t border-muted/20">
                  <th className="break-words py-2 text-left font-normal">
                    {names[k]}
                    {unit(k)}
                  </th>
                  {selection.map((r) => (
                    <td key={r.bank.id} className="break-words text-center tabular-nums">
                      {format(k, r.values[k])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <Choice
            className={style}
            aria-label="Диаграмма"
            value={chart}
            onChange={(e) => pick(e.target.value)}
          >
            {indicators.map((k) => (
              <option key={k} value={k}>
                {names[k]}
                {unit(k)}
              </option>
            ))}
          </Choice>
          {selection.map((r) => {
            const n = r.values[chart];
            return (
              <div key={r.bank.id}>
                {r.bank.name} · {format(chart, n)}
                <div className="relative h-3 rounded-lg bg-elevated">
                  <div className="absolute left-1/2 h-full border-l border-muted" />
                  {n != null && (
                    <div
                      className={
                        "absolute h-full rounded-md " +
                        (n < 0 ? "right-1/2 bg-amber-500" : "left-1/2 bg-accent")
                      }
                      style={{ width: (Math.abs(n) / limit) * 50 + "%" }}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </details>
  );
}
