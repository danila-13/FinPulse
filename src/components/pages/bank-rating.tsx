import { Choice } from "@/components/ui/choice";
import { NewsCard } from "@/components/news-card";
function BankFeed({ data, id }: { data: Dashboard; id: string }) {
  const [expanded, set] = useState(false),
    a = data.news.filter((n) => n.bankIds.includes(id));
  return (
    <section className="space-y-2">
      <h3 className="font-medium">Новости банка за 30 дней · {a.length}</h3>
      {!!a.length && (
        <p className={hint}>
          Уникальные публикации · {a.length}. Показываем последние{" "}
          {Math.min(a.length, expanded ? 15 : 5)}.
        </p>
      )}
      {!a.length && <p className={hint}>Пока нет связанных публикаций</p>}
      {a.slice(0, expanded ? 15 : 5).map((n) => (
        <NewsCard key={n.id} item={{ ...n, sentiment: n.bankTone?.[id] ?? n.sentiment }} />
      ))}
      {a.length > 5 && (
        <button className="text-accent" onClick={() => set(!expanded)}>
          {expanded ? "Свернуть" : "Показать ещё"}
        </button>
      )}
    </section>
  );
}
import { CompareBanks } from "./compare-banks";
import { groups, span } from "@/lib/finpulse/matching";
import { categories } from "@/lib/finpulse/insights";
import { verifiedLink } from "@/lib/finpulse/products";
import { descriptions, evidence } from "@/lib/finpulse/evidence";
import { history, coverage, requiredMetrics } from "@/lib/finpulse/report-history";
import { BankSearch } from "./bank-search";
import { findBanks, topAssets } from "@/lib/finpulse/bank-search";
import { scores } from "./insights";
import { useState } from "react";
import { cbrScope, componentNames, type Report, type Profile } from "@/lib/finpulse/score";
import type { Dashboard } from "@/lib/finpulse/types";
import { fields, sorts, ranking } from "@/lib/finpulse/ranking";
const box = "min-w-0 space-y-3 rounded-2xl bg-surface p-4 text-sm shadow-[var(--shadow-border)]";
const hint = "text-xs text-muted leading-relaxed";
const input = "block mt-1 w-full h-11 min-w-0 rounded-xl bg-elevated px-3 text-fg text-sm";
const value = (x: number | null | undefined) =>
  x == null ? "—" : x.toLocaleString("ru-RU", { maximumFractionDigits: 3 });
function display(r: Report | undefined, k: string, full = false) {
  const n = r?.metrics[k];
  if (n == null) return "—";
  const unit = r?.evidence?.[k]?.unit ?? (k === "profit" ? "млрд ₽" : "%");
  if (!full && unit === "тыс. ₽") return value(n / 1e6) + " млрд ₽";
  return n.toLocaleString("ru-RU", { maximumFractionDigits: full ? 6 : 3 }) + " " + unit;
}
function Parts({ profile: b }: { profile: Profile }) {
  const balance = "balanceDate" in b.f && b.f.balanceDate;
  return (
    <div className="space-y-3">
      {(
        [["Финансовая устойчивость", componentNames, b.f.parts, [30, 25, 10, 8, 10, 7, 7]]] as const
      ).map(([title, labels, points, weights]) => (
        <div key={title}>
          <h3 className="mb-2 font-medium">{title}</h3>
          {points ? (
            labels.map((label, i) => (
              <div className="py-1" key={label}>
                <div className="flex justify-between gap-2">
                  <span>{label}</span>
                  <span>
                    {value(points[i])} / {weights[i]}
                  </span>
                </div>
                <div className="mt-1 h-1 overflow-hidden rounded-full bg-elevated">
                  <div
                    className="h-full rounded-full bg-accent"
                    style={{ width: (100 * points[i]) / weights[i] + "%" }}
                  />
                </div>
              </div>
            ))
          ) : (
            <p className={hint}>Недостаточно данных для оценки</p>
          )}
        </div>
      ))}
      <p className={hint}>
        Комплексная оценка по РСБУ. Сопоставляем отчёты за четыре квартала и годовую динамику.
        Учитываем также условия обслуживания. Рейтинг не гарантирует платёжеспособность банка.
        {balance && " Баланс на " + balance + "."}
      </p>
    </div>
  );
}
function PriorBalance({ b, period }: { b: Profile; period: string }) {
  const balance = b.reports
    .filter((r) => r.scope === cbrScope && r.period < period && r.metrics.assets != null)
    .at(-1);
  if (!balance) return null;
  return (
    <div className="rounded-xl bg-elevated p-3">
      <p className={hint}>Последний доступный баланс · {balance.period}</p>
      {["equity", "assets", "roe", "roa"].map((k) => (
        <div key={k} className="flex flex-wrap justify-between gap-1">
          <span>{fields[k]}</span>
          <span>{display(balance, k)}</span>
        </div>
      ))}
    </div>
  );
}
function Statement({ r }: { r: Report }) {
  return (
    <details className={box}>
      <summary className="cursor-pointer py-2 font-medium">
        {r.period} · {r.scope}
      </summary>
      <p className={hint}>
        Публикация {r.published ?? "не указана"} · получено {r.received.slice(0, 10)}
      </p>
      {r.issues?.length ? (
        <p className="text-amber-500">Требуется проверка · {r.issues.join(", ")}</p>
      ) : null}
      {Object.keys(r.metrics).map((k) => {
        const e = r.evidence?.[k];
        return (
          <div key={k} className="border-t border-faint/20 pt-2">
            <div className="flex flex-wrap justify-between gap-1">
              <span>{fields[k] ?? k}</span>
              <b>{display(r, k, true)}</b>
            </div>
            <a
              className="text-xs text-accent"
              href={e?.url ?? r.source}
              target="_blank"
              rel="noreferrer"
            >
              {e?.field ?? "Источник"} ↗
            </a>
            {e?.profitSource && (
              <a href={e.profitSource} className="ml-2 text-xs text-accent">
                Прибыль ↗
              </a>
            )}
            {e && <p className={hint}>Получено {new Date(e.received).toLocaleString("ru-RU")}</p>}
          </div>
        );
      })}
    </details>
  );
}
function IndicatorHistory({ reports, end }: { reports: Report[]; end: string }) {
  const groups = [...new Set(reports.map((r) => r.scope))];
  const [scope, change] = useState(groups.includes(cbrScope) ? cbrScope : groups[0]);
  const rows = reports.filter((r) => r.scope === scope);
  const available = requiredMetrics.filter((k) => rows.some((r) => r.metrics[k] != null));
  const [selected, pick] = useState("regCapital");
  const key = available.includes(selected) ? selected : available[0];
  if (!key) return null;
  const items = history(rows, key, scope === cbrScope ? end : rows.at(-1)!.period);
  const year = ["profit", "roa", "roe"].includes(key);
  return (
    <section className={box}>
      <h2 className="text-lg">История показателей</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          Отчётность
          <Choice className={input} value={scope} onChange={(e) => change(e.target.value)}>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </Choice>
        </label>
        <label>
          Показатель
          <Choice className={input} value={key} onChange={(e) => pick(e.target.value)}>
            {available.map((k) => (
              <option key={k} value={k}>
                {fields[k]}
              </option>
            ))}
          </Choice>
        </label>
      </div>
      <p className={hint}>
        {year ? "Изменение к тому же периоду годом ранее" : "Изменение к предыдущему кварталу"} ·{" "}
        {items.filter((x) => x.value != null).length} наблюдений. Пропуски не восполняются.
        Источники приведены в раскрываемых отчётах.
      </p>
      {items.map((x) => {
        const unit = x.row?.evidence?.[key]?.unit ?? (key === "profit" ? "млрд ₽" : "%");
        const delta =
          x.delta == null
            ? "—"
            : (x.delta > 0 ? "+" : "") +
              value(unit === "тыс. ₽" ? x.delta / 1e6 : x.delta) +
              " " +
              (unit === "%" ? "п.п." : unit === "тыс. ₽" ? "млрд ₽" : unit);
        return (
          <div
            key={x.day}
            className="grid grid-cols-2 gap-1 border-t border-muted/20 py-2 sm:grid-cols-3"
          >
            <span>{x.day}</span>
            <b className="text-right">{x.value == null ? "Нет данных" : display(x.row, key)}</b>
            {x.value != null && (
              <span
                className="col-span-2 text-right text-xs text-muted sm:col-span-1"
                title={x.previous}
              >
                Δ {delta}
              </span>
            )}
          </div>
        );
      })}
    </section>
  );
}
export function BankRating({ data }: { data: Dashboard }) {
  const id = new URLSearchParams(location.search).get("bank");
  const [tab, setTab] = useState("top"),
    [limit, setLimit] = useState(24);
  const [search, setSearch] = useState(""),
    [period, setPeriod] = useState(data.reportingDate),
    [sort, setSort] = useState("f"),
    [filter, setFilter] = useState("all"),
    [asc, setAsc] = useState(false);
  const all = Object.values(data.profiles)
    .flatMap((b) => b.reports)
    .filter((r) => r.scope === cbrScope);
  const periods = [...new Set(all.map((r) => r.period))].sort().reverse();
  const top = topAssets(data.directory);
  const ranks = new Map(
    data.directory
      .filter(
        (x) => x.status === "Действующая" && x.gross != null && x.assetDate === top[0]?.assetDate,
      )
      .sort((a, b) => b.gross! - a.gross! || Number(a.reg) - Number(b.reg))
      .map((b, i) => [b.id, i + 1]),
  );
  const topTab = tab === "top" && !id && !search.trim();
  const result =
    search.trim() && !id
      ? new Map(findBanks(data.directory, search).map((v, i) => [v.bank.id, i]))
      : null;
  const rows = ranking(data, period, "", sort, asc, id || topTab ? "all" : filter).filter((x) => {
    if (id) return x.id === id || x.reg === id;
    if (x.status !== "Действующая" || (result && !result.has(x.id))) return false;
    return topTab
      ? (ranks.get(x.id) ?? Infinity) <= 50
      : tab === "system"
        ? !!x.systemic
        : tab === "rated"
          ? x.b.f.score != null
          : true;
  });
  if (topTab) rows.sort((a, b) => ranks.get(a.id)! - ranks.get(b.id)!);
  else if (result) rows.sort((a, b) => result.get(a.id)! - result.get(b.id)!);
  const choices = Object.entries(sorts).filter(([k]) => !k.startsWith("opening"));
  return (
    <div className="space-y-4">
      <section className={box}>
        {id ? (
          <a href="/rating" className="text-accent">
            ← Все банки
          </a>
        ) : (
          <h2 className="text-xl font-medium">Рейтинг банков</h2>
        )}
        {id ? (
          <p className={hint}>
            FinPulse · данные Банка России · РСБУ по отдельным банкам. Оценка на{" "}
            {data.reportingDate || "—"}. Оценка FinPulse не является официальным кредитным рейтингом
            или гарантией сохранности средств.
          </p>
        ) : (
          <p className={hint}>
            Оценка на {data.reportingDate} · Комплексная оценка FinPulse. Высокий балл не
            гарантирует платёжеспособность банка.
          </p>
        )}
        {data.reportUpdated && (
          <p className={hint}>
            Последнее обновление отчётности · {new Date(data.reportUpdated).toLocaleString("ru-RU")}
          </p>
        )}
        {!id && (
          <>
            <CompareBanks data={data} periods={periods} />
            <BankSearch data={data} onSearch={setSearch} />
            <nav aria-label="Категории банков" className="flex flex-wrap gap-2">
              {[
                ["all", "Все банки"],
                ["top", "Топ-50 по активам"],
                ["system", "Системно значимые"],
                ["rated", "С оценкой"],
              ].map(([t, label]) => (
                <button
                  key={t}
                  aria-pressed={tab === t}
                  className={
                    "min-h-11 rounded-xl px-3 " +
                    (tab === t ? "bg-accent/15 text-accent" : "bg-elevated")
                  }
                  onClick={() => {
                    setTab(t);
                    setFilter("all");
                    setLimit(24);
                  }}
                >
                  {label}
                </button>
              ))}
            </nav>
            <p className={hint}>
              Реестр ЦБ · {data.directory.find((x) => x.checked)?.checked} · Подсказки ищут по всему
              справочнику.
            </p>
            {tab === "system" && (
              <a
                className="text-accent"
                href="https://cbr.ru/banking_sector/credit/systembanks.html/"
              >
                Перечень Банка России · {rows[0]?.systemic} ↗
              </a>
            )}
            {topTab ? (
              <p className={hint}>
                Активы-брутто · {top[0]?.assetDate} · «Эксперт РА». Охват{" "}
                {data.directory.filter((b) => b.gross != null).length} банков. Место определяется
                только среди опубликованных данных. Размер активов не определяет устойчивость.
              </p>
            ) : (
              <details>
                <summary className="cursor-pointer py-2 text-accent">
                  Период, отбор и сортировка
                </summary>
                <div className="grid gap-3 sm:grid-cols-3">
                  <label>
                    Период для показателей
                    <Choice
                      className={input}
                      value={period}
                      onChange={(e) => setPeriod(e.target.value)}
                    >
                      {periods.map((d) => (
                        <option key={d}>{d}</option>
                      ))}
                    </Choice>
                  </label>
                  <label>
                    Отбор
                    <Choice
                      className={input}
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    >
                      <option value="all">Все банки</option>
                      <option value="reports">Есть отчёт за период</option>
                      <option value="complete">Все 12 показателей за период</option>
                      <option value="partial">Неполный отчёт за период</option>
                      <option value="missing">Нет отчёта за период</option>
                      <option value="ever">Все 12 хотя бы за один период</option>
                      <option value="rated">С оценкой</option>
                      <option value="positive">С прибылью</option>
                      <option value="available">Есть выбранный показатель</option>
                    </Choice>
                  </label>
                  <label>
                    Сортировка
                    <Choice
                      className={input}
                      value={sort}
                      onChange={(e) => setSort(e.target.value)}
                    >
                      {choices.map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </Choice>
                  </label>
                </div>
                <p className={hint}>
                  Балансовые активы и собственный капитал доступны за периоды с формой 806. Прочерк
                  означает отсутствие данных.
                </p>
              </details>
            )}
            <div className="flex items-center justify-between">
              <span>Найдено · {rows.length}</span>
              {!topTab && !result && (
                <button className="py-2 text-accent" onClick={() => setAsc(!asc)}>
                  {asc ? "↑ По возрастанию" : "↓ По убыванию"}
                </button>
              )}
            </div>
          </>
        )}
      </section>
      {!rows.length && (
        <p>
          {result && !result.size
            ? "Банк не найден. Проверьте название или попробуйте другое написание"
            : "Нет подходящих банков"}
        </p>
      )}
      <div className={id ? "space-y-4" : "grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3"}>
        {rows.slice(0, topTab ? 50 : limit).map((entry) => {
          const { id: key, name, reg, legal, b, row } = entry;
          const products = data.banks.filter((p) => p.bankKey === key);
          const complete = products.filter((p) => scores(p, data).fps !== null);
          return (
            <article className={box} key={key}>
              <div className="flex items-start justify-between gap-3">
                <a className="text-lg font-medium text-accent" href={"/rating?bank=" + key}>
                  {(id || topTab) && ranks.has(key) && "#" + ranks.get(key) + " · "}
                  {name} ↗
                </a>
                <span className={hint}>{reg && "№ " + reg}</span>
              </div>
              {entry.status && (
                <p className={hint}>
                  Лицензия действует · {entry.checked}
                  {entry.systemic && " · Системно значимый"}
                </p>
              )}
              {entry.gross != null && (
                <section className="rounded-xl bg-elevated p-3">
                  <p className={hint}>
                    Активы-брутто · {entry.assetDate}{" "}
                    {ranks.has(key) && " · место " + ranks.get(key)}
                  </p>
                  <strong className="text-lg">{value(entry.gross / 1000)} млрд ₽</strong>
                  {entry.previous != null && (
                    <p className={hint}>
                      {entry.gross > entry.previous ? "+" : ""}
                      {value((entry.gross / entry.previous - 1) * 100)}% к {entry.priorDate}
                    </p>
                  )}
                  <a
                    className="text-xs text-accent"
                    href={entry.assetSource!}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Эксперт РА ↗
                  </a>
                </section>
              )}
              {id && (
                <section className="space-y-2 break-words">
                  <p>{legal ?? entry.short ?? name}</p>
                  {legal && entry.short !== legal && <p>{entry.short}</p>}
                  <p>
                    ИНН {entry.inn ?? "—"} · ОГРН {entry.ogrn ?? "—"}
                  </p>
                  {entry.ogrn && (
                    <a
                      className="block text-accent"
                      href={"https://www.cbr.ru/finorg/foinfo/?ogrn=" + entry.ogrn}
                    >
                      Карточка Банка России ↗
                    </a>
                  )}
                  {entry.site && (
                    <a
                      className="block text-accent"
                      href={entry.site}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Сайт банка · {new URL(entry.site).hostname} ↗
                    </a>
                  )}
                  {entry.succession && (
                    <a className="block text-accent" href={entry.succession.url}>
                      {entry.succession.label} ↗
                    </a>
                  )}
                  <p className={hint}>Предложения обмена в базе · {entry.fxCount}</p>
                  {entry.status && b.bank == null && b.f.preliminary == null && (
                    <p>
                      Банк найден в справочнике. Достаточных финансовых данных для полного рейтинга
                      пока нет.
                    </p>
                  )}
                  <p className={hint}>
                    Расчёт ·{" "}
                    {b.f.score == null && b.f.preliminary == null
                      ? "нет расчёта"
                      : new Date(data.generatedAt).toLocaleDateString("ru-RU")}{" "}
                  </p>
                </section>
              )}
              {(id || topTab) && (
                <p className={hint}>Продуктов с полным FinPulse Score · {complete.length}</p>
              )}
              <section className="rounded-xl bg-accent/10 p-3 flex items-center justify-between">
                <div>
                  FinPulse Score · банк
                  {b.f.preliminary != null && (
                    <p className="text-amber-400 text-xs">Предварительная оценка · 97% веса</p>
                  )}
                  <p className={hint}>Полнота базовых данных {b.f.completeness}%</p>
                </div>
                <b className="text-xl text-accent">
                  {b.f.score == null && b.f.preliminary == null
                    ? "Недостаточно данных"
                    : value(b.f.score ?? b.f.preliminary!) + " / 100"}
                </b>
              </section>
              <p className={hint}>
                РСБУ ЦБ · {period} ·{" "}
                {row
                  ? coverage(row) + " из 12 показателей · получено " + row.received.slice(0, 10)
                  : "нет отчёта"}
                {b.reports.length > 0 && (
                  <span className="block">
                    Последняя отчётность · {b.reports.at(-1)?.period} · {b.reports.at(-1)?.scope}
                  </span>
                )}
                {b.reports.length > 0 && b.reports.at(-1)!.period < data.reportingDate && (
                  <span className="block text-accent">
                    Только архивные сведения. Текущее состояние не подтверждено.
                  </span>
                )}
              </p>
              {row &&
                [
                  ...new Set([
                    "regCapital",
                    "capitalRatio",
                    "profit",
                    ...(row?.metrics.assets != null ? ["equity", "assets", "roe", "roa"] : []),
                    ...(fields[sort] ? [sort] : []),
                  ]),
                ].map((k) => (
                  <div key={k} className="flex flex-wrap justify-between gap-1">
                    <span className="text-muted">{fields[k]}</span>
                    <span>{display(row, k)}</span>
                  </div>
                ))}
              {period === data.reportingDate && row && row.metrics.assets == null && (
                <PriorBalance b={b} period={period} />
              )}
              {!id && (
                <a className="block py-2 text-accent" href={"/rating?bank=" + key}>
                  Баллы и история →
                </a>
              )}
              {id ? (
                <>
                  <details className="rounded-xl bg-elevated p-4">
                    <summary className="cursor-pointer text-accent">
                      Как рассчитана оценка банка
                    </summary>
                    <Parts profile={b} />
                  </details>
                  <BankFeed data={data} id={key} key={key} />
                  <section className="space-y-3">
                    <h3 className="text-lg font-medium">Продукты банка</h3>
                    {!products.length && (
                      <p>Пока нет тарифов в каталоге. Уточните условия в банке.</p>
                    )}
                    {Object.entries(categories).map(([kind, title]) => {
                      const families = groups(products.filter((p) => p.kind === kind));
                      if (!families.length) return null;
                      return (
                        <details key={kind} className="rounded-xl border border-border px-3">
                          <summary className="cursor-pointer py-3">
                            {title} · {families.length}
                          </summary>
                          {families.map((group) => {
                            const p = group[0],
                              url =
                                verifiedLink(p.links?.application, p.links?.official) ??
                                verifiedLink(p.links?.official, p.links?.official);
                            return (
                              <div key={p.productKey} className="py-3 border-t border-border">
                                <b>{p.productName}</b> ·{" "}
                                {p.rateMin != null && !p.conditions?.aprOnly
                                  ? p.rateMin + "%"
                                  : "ставка уточняется"}{" "}
                                · {kind === "savings" ? "бессрочно" : span(p)} ·{" "}
                                {descriptions[evidence(p)]}
                                <p className={hint}>Показан один вариант из {group.length}</p>
                                {url ? (
                                  <a
                                    className="text-accent"
                                    href={url}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    Условия и оформление ↗
                                  </a>
                                ) : (
                                  p.sourceUrl?.startsWith("https://") && (
                                    <a
                                      className="text-accent"
                                      href={p.sourceUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                    >
                                      Источник ↗
                                    </a>
                                  )
                                )}
                              </div>
                            );
                          })}
                          <a
                            className="block text-accent py-3"
                            href={"/banks?kind=" + kind + "&bank=" + key}
                          >
                            Все тарифы и расчёт →
                          </a>
                        </details>
                      );
                    })}
                    <a className="block text-accent" href={"/fx?bank=" + encodeURIComponent(name)}>
                      Проверить валютные курсы →
                    </a>
                  </section>
                </>
              ) : (
                <details>
                  <summary className="cursor-pointer py-2">Из чего складывается оценка</summary>
                  <Parts profile={b} />
                </details>
              )}
              {row && !id && <Statement r={row} />}
              {id && b.reports.length > 0 && (
                <>
                  <IndicatorHistory reports={b.reports} end={data.reportingDate} />
                  <h2 className="pt-3 text-lg">Отчёты и источники</h2>
                  {b.reports
                    .slice()
                    .reverse()
                    .map((r) => (
                      <Statement key={r.scope + r.period} r={r} />
                    ))}
                </>
              )}
            </article>
          );
        })}
      </div>
      {!topTab && rows.length > limit && (
        <button
          className="w-full rounded-xl bg-elevated p-4 text-accent"
          onClick={() => setLimit(limit + 24)}
        >
          Показать ещё · осталось {rows.length - limit}
        </button>
      )}
    </div>
  );
}
