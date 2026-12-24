import { Choice } from "@/components/ui/choice";
import { CompareButton } from "./compare";
import {
  tags,
  inBand,
  methods,
  programs,
  properties,
  purposes,
  lengths,
  creditLengths,
} from "@/lib/finpulse/filters";
import { annuityPayment, eligible as mayCalculate } from "@/lib/finpulse/calculations";
import { snapshot, monitor } from "@/lib/finpulse/monitor";
import { advise, evaluate, modes, type Request11 } from "@/lib/finpulse/advisor";
import { BankPicker } from "./bank-picker";
import {
  evidence,
  descriptions,
  eligible,
  forecastParts,
  termBands,
} from "@/lib/finpulse/evidence";
import { BankRating } from "./bank-rating";
import { useState, useEffect } from "react";
import { Heart } from "lucide-react";
import { useDashboard } from "@/hooks/use-dashboard";
import type { Dashboard, BankProduct as P } from "@/lib/finpulse/types";
import {
  groups,
  family,
  span,
  termOptions,
  label,
  fixed,
  matches,
  income,
  recommend,
  type Saved,
} from "@/lib/finpulse/matching";
import { verifiedLink } from "@/lib/finpulse/products";
import { categories } from "@/lib/finpulse/insights";
import { Score, scores, Category, Series } from "./insights";

const box =
  "min-w-0 space-y-3 rounded-2xl bg-surface p-4 text-sm shadow-[var(--shadow-border)] [overflow-wrap:anywhere]";
const grid = "fp-products grid gap-4 items-start md:grid-cols-2 xl:grid-cols-3";
const field = "w-full h-11 rounded-xl bg-elevated px-3 min-w-0 text-base text-fg";
const muted = "text-xs leading-relaxed text-muted";
const money = (v: number | null) =>
  v == null ? "—" : v.toLocaleString("ru-RU", { maximumFractionDigits: 2 });
const yes = (x?: boolean) => (x == null ? "—" : x ? "да" : "нет");
const storage = "finpulse.favorites.v1";
export function useSaved() {
  const [saved, set] = useState<Saved[]>([]);
  useEffect(() => {
    function read() {
      try {
        const rows = JSON.parse(localStorage.getItem(storage) ?? "[]");
        if (Array.isArray(rows))
          set(
            rows.filter(
              (s) =>
                s &&
                typeof s.key === "string" &&
                typeof s.title === "string" &&
                typeof s.tariff === "string",
            ),
          );
      } catch {
        set([]);
      }
    }
    read();
    window.addEventListener("favorites-changed", read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener("favorites-changed", read);
      window.removeEventListener("storage", read);
    };
  }, []);
  function toggle(s: Saved) {
    const next = saved.some(
      (a) => a.key === s.key && a.tariff === s.tariff && (a.watch || !s.watch),
    )
      ? saved.filter((a) => a.key !== s.key)
      : [...saved.filter((a) => a.key !== s.key), s];
    try {
      localStorage.setItem(storage, JSON.stringify(next));
      set(next);
      window.dispatchEvent(new Event("favorites-changed"));
    } catch {
      alert("Браузер запретил сохранение избранного");
    }
  }
  return { saved, toggle };
}
type Context = {
  data: Dashboard;
  allowed?: Map<string, { sum: number; t: string; promo: boolean }>;
} & ReturnType<typeof useSaved>;
const save = snapshot;
function SavingsForecast({
  p,
  choose,
}: {
  p: P;
  choose: (amount: number, t: string, promo: boolean) => void;
}) {
  const [amount, enter] = useState(""),
    [months, period] = useState(6),
    [promo, activate] = useState(false);
  const today = new Date();
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1));
  const result = forecastParts(p, Number(amount.replace(",", ".")), months, start, promo);
  return (
    <details>
      <summary className="cursor-pointer text-accent py-3">Прогноз дохода</summary>
      <label>
        Постоянный остаток, ₽
        <input
          className={field}
          inputMode="decimal"
          value={amount}
          onChange={(e) => {
            enter(e.target.value);
            choose(Number(e.target.value.replace(",", ".")), "m" + months, promo);
          }}
        />
      </label>
      <label>
        Полных месяцев
        <Choice
          className={field}
          value={months}
          onChange={(e) => {
            period(+e.target.value);
            choose(Number(amount.replace(",", ".")), "m" + e.target.value, promo);
          }}
        >
          {Array.from({ length: 24 }, (_, i) => (
            <option key={i}>{i + 1}</option>
          ))}
        </Choice>
      </label>
      {p.conditions?.welcome != null && (
        <label className="block py-2">
          <input
            type="checkbox"
            checked={promo}
            onChange={(e) => {
              activate(e.target.checked);
              choose(Number(amount.replace(",", ".")), "m" + months, e.target.checked);
            }}
          />{" "}
          Подхожу под условия приветственной ставки с начала периода
        </label>
      )}
      {result != null ? (
        <div>
          По повышенной ставке {money(result.welcome)} ₽ · По базовой {money(result.base)} ₽
          <p className="font-medium text-accent">
            Доход ≈ {money(result.total)} ₽ · Итого {money(result.final)} ₽
          </p>
        </div>
      ) : (
        <p>Укажите допустимую сумму</p>
      )}
      <p className={muted}>
        С {start.toLocaleDateString("ru-RU", { timeZone: "UTC" })} при сохранении опубликованных
        ставок. Без налога и дополнительных надбавок. Проценты снимаются ежемесячно. После промо
        действует база. Банк может изменить ставки.
      </p>
    </details>
  );
}
function Card({
  ctx,
  p: initial,
  variants = [initial],
  amount = 0,
  t = "",
  promo = false,
  compact = false,
}: {
  ctx: Context;
  p: P;
  variants?: P[];
  amount?: number;
  t?: string;
  promo?: boolean;
  compact?: boolean;
}) {
  const { saved, toggle, data } = ctx;
  const [show, set] = useState(false);
  const [selected, choose] = useState("");
  const p = variants.find((v) => v.productKey === selected) ?? initial;
  const [custom, configure] = useState<[number, string, boolean] | null>(null);
  const chosen = custom ?? ([amount, t, promo] as const);
  const c = p.conditions,
    l = p.links,
    app = verifiedLink(l?.application, l?.official),
    page = verifiedLink(l?.official, l?.official);
  const active = saved.find(
    (s) =>
      s.key === family(p) ||
      data.banks.some((v) => family(v) === family(p) && v.productKey === s.tariff),
  );
  const same = active?.tariff === p.productKey;
  const site = data.directory.find((x) => x.id === p.bankKey)?.site;
  const fallback = site && /^https:\/\/[^@\s]+$/i.test(site) ? site : null;
  const gain = t && amount > 0 ? evaluate(p, amount, t, promo).gain : null,
    deposit = p.kind === "deposit";
  return (
    <article className={box}>
      <div className="flex justify-between gap-2">
        <div>
          <a className="text-accent" href={"/rating?bank=" + p.bankKey}>
            {p.bankName}
          </a>
          <h3 className="text-lg font-medium">
            {p.productName} · {p.currency}
          </h3>
        </div>
        {
          <button
            className="grid size-11 shrink-0 place-items-center rounded-full bg-elevated text-accent"
            aria-pressed={same}
            aria-label={
              same ? "Удалить из избранного" : active ? "Заменить сохранённый тариф" : "В избранное"
            }
            onClick={() =>
              toggle(same && active ? active : save(p, chosen[0], chosen[1], chosen[2]))
            }
          >
            <Heart size={19} fill={same ? "currentColor" : "none"} />
          </button>
        }
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <b className="text-2xl">
          {p.kind === "savings"
            ? c?.base == null
              ? "Базовая ставка не подтверждена"
              : "База " + c?.base + "%"
            : c?.aprOnly
              ? "Ставка не уточнена"
              : p.rateMin == null
                ? "Ставка не указана"
                : p.rateMin +
                  (p.rateMax != null && p.rateMax !== p.rateMin ? "–" + p.rateMax : "") +
                  "%"}
        </b>
        {p.kind !== "savings" && (
          <span>
            {span(p)}
            {t && c?.continuous ? " · выбрано " + label(t) : ""}
          </span>
        )}
      </div>
      <p>
        {p.minAmount == null ? "Минимум не указан" : "От " + money(p.minAmount) + " " + p.currency}
        {p.maxAmount != null ? " до " + money(p.maxAmount) + " " + p.currency : ""}
      </p>
      <p className={eligible(p) ? "text-xs text-accent" : muted}>
        {descriptions[evidence(p)]} · {p.sourceUrl?.split("/")[2] ?? "Источник не указан"} ·{" "}
        {c?.sourceDate ?? new Date(p.updated).toLocaleDateString("ru-RU")}
      </p>
      {c?.review && <p className="text-amber-500">Требует проверки · {c.review}</p>}
      {deposit && variants.length > 1 && (
        <p className={muted}>Ставка выбранного варианта. Остальные тарифы — в условиях.</p>
      )}
      {deposit && fixed(p) == null && (
        <p className={muted}>Ставка зависит от условий. Точный расчёт недоступен.</p>
      )}
      {c?.disclosedSteps && <p className={muted}>{c.disclosedSteps} · с учётом условий банка</p>}
      {c?.welcome != null && (
        <p>
          Приветственная · {c.welcome}% на {c.promoMonths} мес.
        </p>
      )}
      <p>
        {deposit &&
          ((p.termDaysMax ?? 0) > (p.termDays ?? 0) ||
            (p.termMonthsMax ?? 0) > (p.termMonths ?? 0)) &&
          !c?.continuous && (
            <span className="block text-amber-500">
              Границы срока известны. Доступность конкретного срока требует проверки.
            </span>
          )}
        {p.kind === "savings" && (
          <span className="block text-sm text-muted">
            Метод · {tags(p).method.join(" / ") || "не указан"}.{" "}
            {c?.forecast
              ? "Расчёт при постоянном остатке."
              : "Для точного расчёта недостаточно условий."}
            Ставка может измениться.{" "}
            {p.rateMax != null && p.rateMax !== (c?.welcome ?? c?.base)
              ? "До " + p.rateMax + "% с надбавками. "
              : ""}
            {c?.payment && "Выплата · " + c.payment}
          </span>
        )}
        {c?.newClient && "Для новых клиентов. "}
        {c?.newMoney && "Только новые деньги. "}
        {c?.basis}
      </p>
      {(c?.promoRule || c?.fees) && (
        <details>
          <summary className="cursor-pointer py-2 text-accent">
            Условия ставки и ограничения
          </summary>
          {c.promoRule} {c.fees}
        </details>
      )}
      {p.kind === "savings" && eligible(p) && c?.forecast && !t && (
        <SavingsForecast p={p} choose={(...args) => configure(args)} />
      )}
      {(deposit || p.kind === "savings") && (
        <p className={muted}>
          Пополнение · {yes(c?.topUp)} / Снятие · {yes(c?.withdraw)}
          {deposit && (
            <>
              <br />
              Капитализация · {c?.capitalization ?? "—"} / Выплата · {c?.payment ?? "—"}
              <br />
              Досрочно · {c?.early ?? "—"}
            </>
          )}
        </p>
      )}
      {!deposit && p.kind !== "savings" && (
        <p className={muted}>
          {c?.apr != null && "ПСК " + (c.aprMin != null ? c.aprMin + "–" : "до ") + c.apr + "% · "}
          {c?.downPct != null &&
            tags(p).purpose !== "Автокредит" &&
            "Взнос от " + c.downPct + "% · "}
          {p.kind === "mortgage" && (
            <>
              {[...tags(p).program, ...tags(p).property].join(" · ")} · Условия льготы проверяет
              банк.{" "}
            </>
          )}
          {p.kind === "loan" && (
            <>
              {tags(p).purpose || "Назначение не указано"}.{" "}
              {tags(p).purpose === "Автокредит" && (
                <>
                  Автомобиль · {c?.carState ?? "—"} · Взнос{" "}
                  {c?.downPct == null ? "—" : c.downPct + "%"} · КАСКО {c?.insurance ?? "—"} · Залог{" "}
                  {yes(c?.pledge)}
                </>
              )}
              {tags(p).purpose === "Образование" && (
                <>
                  Господдержка · {yes(c?.support)} · Льгота {c?.grace ?? "—"} · Отсрочка долга{" "}
                  {yes(c?.deferPrincipal)} · Обучение {c?.studyMonths ?? "—"} мес. Для расчёта нужен
                  график выдачи и отсрочки.{" "}
                </>
              )}
            </>
          )}
          {!c?.aprOnly && p.features?.split("Источник:")[0]}
          {amount > 0 &&
            p.rateMin != null &&
            p.termMonths &&
            mayCalculate(p, amount, p.termMonths, false) && (
              <span className="block">
                Платёж при {p.termMonths} мес. и минимальной ставке ≈{" "}
                {money(annuityPayment(amount, p.rateMin, p.termMonths))} ₽ без доплат
              </span>
            )}
        </p>
      )}
      {gain != null && (
        <div className="rounded-xl bg-accent/10 p-3">
          Доход ≈ {money(gain)} {p.currency}
          <br />
          {money(amount)} → {money(amount + gain)} {p.currency} · {label(t)}
        </div>
      )}
      <CompareButton p={p} t={chosen[1]} />
      <Score p={p} data={data} promo={chosen[2]} sum={chosen[0] || undefined} t={chosen[1]} />
      {deposit && variants.length > 1 && (
        <details>
          <summary className="cursor-pointer py-2">
            Все условия · ставки по срокам · {variants.length}
          </summary>
          {[...variants]
            .sort(
              (a, b) =>
                (a.termDays ?? a.termMonths ?? 0) - (b.termDays ?? b.termMonths ?? 0) ||
                (a.minAmount ?? 0) - (b.minAmount ?? 0),
            )
            .map((v) => (
              <div className="border-t border-muted/20 py-2" key={v.productKey}>
                <button
                  type="button"
                  aria-pressed={p.productKey === v.productKey}
                  className="block py-3 text-left text-accent"
                  onClick={() => choose(v.productKey)}
                >
                  {p.productKey === v.productKey ? "✓ Выбран" : "Выбрать тариф"}
                </button>
                <b>{span(v)}</b> ·{" "}
                {v.rateMin == null || v.conditions?.aprOnly
                  ? "Ставка не уточнена"
                  : v.rateMin +
                    (v.rateMax != null && v.rateMax !== v.rateMin ? "–" + v.rateMax : "") +
                    "%"}
                <p className={muted}>
                  {v.minAmount == null ? "Минимум не указан" : "От " + money(v.minAmount)}
                  {v.maxAmount != null ? " до " + money(v.maxAmount) : ""} {v.currency} ·{" "}
                  {v.conditions?.payment ?? "Выплата не уточнена"}
                </p>
                <p className={muted}>
                  {descriptions[evidence(v)]} ·{" "}
                  {v.conditions?.sourceDate ?? new Date(v.updated).toLocaleDateString("ru-RU")}
                </p>
                {v.conditions?.review && <p className="text-amber-500">{v.conditions.review}</p>}
                {v.conditions?.promoRule && <p>{v.conditions.promoRule}</p>}
                {v.sourceUrl?.startsWith("https://") && (
                  <a
                    className="text-xs text-accent"
                    href={v.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Условия · {new Date(v.updated).toLocaleDateString("ru-RU")} ↗
                  </a>
                )}
              </div>
            ))}
        </details>
      )}
      <details>
        <summary className="cursor-pointer py-2 text-muted">
          История и источники · {new Date(p.updated).toLocaleDateString("ru-RU")}
        </summary>
        {p.observations?.length > 1
          ? p.observations.map((o) => (
              <p key={o.day}>
                {o.day} · {o.rate}%
              </p>
            ))
          : "Наблюдения начали накапливаться"}
        {data.scoreHistory
          .filter((x) => x.product === p.productKey)
          .map((x) => (
            <p key={x.day}>
              {x.day} · P {x.benefit ?? "—"} · FPS {x.fps ?? "—"}
            </p>
          ))}
        {p.sourceUrl?.startsWith("https://") && (
          <a className="block text-accent" href={p.sourceUrl} target="_blank" rel="noreferrer">
            Источник условий ↗
          </a>
        )}
        {l?.terms && l.terms !== page && verifiedLink(l.terms, page) && (
          <a className="block text-accent" href={l.terms} target="_blank" rel="noreferrer">
            Тариф банка ↗
          </a>
        )}
        {l && <p>Ссылка проверена {l.checked.slice(0, 10)}</p>}
      </details>
      {l?.branch_only && <p>Только в отделении</p>}
      {app || page || fallback ? (
        <a
          className="block rounded-xl bg-accent py-3 text-center text-accent-fg"
          href={(app || page || fallback)!}
          target="_blank"
          rel="noreferrer"
        >
          Перейти на сайт банка ↗
          <span className="block text-xs">
            {app && !l?.branch_only
              ? "Оформить в банке"
              : !page
                ? "Главная страница банка"
                : c?.tariffPage
                  ? "Тарифы банка"
                  : "Страница продукта"}
          </span>
        </a>
      ) : (
        <p className={muted}>Официальная ссылка пока не подтверждена</p>
      )}
      {(deposit || p.kind === "savings") && !compact && (
        <>
          <button className="py-2 text-accent" onClick={() => set(!show)}>
            Похожие предложения {show ? "−" : "+"}
          </button>
          {show && <Suggestions ctx={ctx} seed={p} />}
        </>
      )}
    </article>
  );
}
function Suggestions({ ctx, seed }: { ctx: Context; seed?: P }) {
  const accounts = (seed ? [save(seed)] : ctx.saved).flatMap((s) => {
    const source = ctx.data.banks.find((p) => p.productKey === s.tariff);
    if (source?.kind !== "savings") return [];
    return ctx.data.banks.filter(
      (p) =>
        (!ctx.allowed || ctx.allowed.has(p.productKey)) &&
        p.kind === "savings" &&
        p.currency === source.currency &&
        eligible(p) &&
        p.conditions?.forecast &&
        family(p) !== s.key &&
        !ctx.saved.some((v) => v.key === family(p)) &&
        (!s.watch?.sum || matches(p, "", s.watch.sum)) &&
        p.conditions?.withdraw === source.conditions?.withdraw &&
        p.conditions?.topUp === source.conditions?.topUp,
    );
  });
  const list = recommend(ctx.data.banks, seed ? [save(seed)] : ctx.saved, ctx.data.profiles).filter(
    (x) =>
      (!ctx.allowed || ctx.allowed.has(x.p.productKey)) &&
      !ctx.saved.some((s) => s.key === family(x.p)),
  );
  if (!seed && !ctx.saved.length) return null;
  function params(p: P) {
    const v = ctx.allowed?.get(p.productKey);
    return v ? { amount: v.sum, t: v.t, promo: v.promo } : {};
  }
  return (
    <section className="space-y-3">
      {!seed && (
        <h2 className="text-lg font-medium">
          {ctx.allowed ? "Персональные альтернативы из подходящих тарифов" : "Похожие предложения"}
        </h2>
      )}
      {!accounts.length && !list.length && (
        <p className={muted}>Недостаточно свежих сопоставимых тарифов</p>
      )}
      <div className={seed ? "space-y-2" : grid}>
        {[...new Set(accounts)].slice(0, 3).map((p) => (
          <div className="space-y-2" key={p.productKey}>
            <p className={muted}>
              Та же валюта, условия пополнения и снятия. Сравните базовую ставку и порядок
              начисления.
            </p>
            <Card p={p} ctx={ctx} {...params(p)} compact />
          </div>
        ))}
        {list.map((x) => (
          <div key={family(x.p)} className="min-w-0 space-y-2">
            <p className="text-sm text-accent">
              Сходство {x.similarity}% · покрытие {x.coverage}%
            </p>
            <p className={muted}>
              {x.seed.productName} · {x.reasons.join(" · ")}
            </p>
            <Card p={x.p} ctx={ctx} {...params(x.p)} compact />
          </div>
        ))}
      </div>
    </section>
  );
}
function Advisor({ ctx }: { ctx: Context }) {
  const { data } = ctx;
  const [q, set] = useState<Request11>({
    kind: "deposit",
    sum: 100000,
    t: "",
    goal: "income",
    currency: "RUB",
    minF: 0,
    banks: [],
    payment: "",
    cap: false,
    withdraw: false,
    topUp: false,
    simple: false,
    promo: false,
    mode: 1,
  });
  const [input, enter] = useState("100000");
  function update(patch: Partial<Request11>) {
    set({ ...q, ...patch });
  }
  const items = data.banks.filter((p) => p.kind === q.kind);
  const names = new Map(items.map((p) => [p.bankKey, p.bankName]));
  const bands = termBands(
    q.kind === "savings"
      ? Array.from({ length: 24 }, (_, i) => "m" + (i + 1))
      : items.filter((p) => p.currency === q.currency && eligible(p)).flatMap(termOptions),
  );
  const { result, exclusions, leaders, horizon } = advise(data, q);
  const scoped = {
    ...ctx,
    allowed: new Map(
      result.map((r) => [
        r.p.productKey,
        { sum: q.sum, t: r.duration, promo: q.promo && r.p.conditions?.welcome != null },
      ]),
    ),
  };
  return (
    <div className="space-y-5">
      <div className={box}>
        <p className="uppercase text-xs tracking-widest text-accent">FinPulse Advisor</p>
        <h2 className="text-xl font-semibold">Подобрать предложение</h2>
        <label className="block">
          Ваша цель
          <Choice
            className={field}
            value={q.goal}
            onChange={(e) =>
              update({ goal: e.target.value, mode: e.target.value === "safe" ? 2 : 1 })
            }
          >
            <option value="income">Максимальный доход</option>
            <option value="safe">Сохранить средства с приоритетом рейтинга банка</option>
            <option value="regular">Регулярный доход</option>
            <option value="access">Свободный доступ</option>
            <option value="target">Накопить сумму</option>
          </Choice>
        </label>
        {q.goal === "target" && (
          <label>
            Целевая сумма · укажите срок ниже или подберём самый короткий подходящий
            <input
              className={field}
              type="number"
              min={0}
              value={q.target ?? ""}
              onChange={(e) => update({ target: +e.target.value })}
            />
          </label>
        )}
        {q.kind === "deposit" && (
          <label className="block">
            Диапазон
            <Choice
              className={field}
              value={q.range ?? ""}
              onChange={(e) => update({ range: e.target.value, t: "" })}
            >
              <option value="">Любой срок</option>
              {lengths.map((l, i) => (
                <option key={l} value={i}>
                  {l}
                </option>
              ))}
            </Choice>
          </label>
        )}
        <p className={muted}>
          Сначала проверяем ограничения, затем сравниваем подходящие тарифы. Доход до налогов при
          неизменной сумме. Для счетов считаем полные месяцы со следующего месяца с выводом
          процентов. Капитализация — требование к доступности услуги.
        </p>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label>
            Продукт
            <Choice
              className={field}
              value={q.kind}
              onChange={(e) =>
                update({
                  kind: e.target.value as Request11["kind"],
                  t: "",
                  range: "",
                  banks: [],
                  payment: "",
                  currency: "RUB",
                  promo: false,
                })
              }
            >
              <option value="deposit">Вклад</option>
              <option value="savings">Накопительный счёт</option>
            </Choice>
          </label>
          <label>
            Сумма
            <input
              className={field}
              inputMode="decimal"
              value={input}
              onChange={(e) => {
                enter(e.target.value);
                update({ sum: Number(e.target.value.replace(",", ".")) });
              }}
            />
          </label>
          <label>
            Валюта
            <Choice
              className={field}
              value={q.currency}
              onChange={(e) => update({ currency: e.target.value, t: "" })}
            >
              {[...new Set(items.map((p) => p.currency))].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Choice>
          </label>
          <label>
            Срок
            <Choice className={field} value={q.t} onChange={(e) => update({ t: e.target.value })}>
              <option value="">Любой срок</option>
              {bands.map((b) => (
                <optgroup label={b.name} key={b.name}>
                  {b.terms.map((t) => (
                    <option value={t} key={t}>
                      {label(t)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Choice>
          </label>
          <BankPicker
            options={[...names]}
            data={data}
            value={q.banks.at(-1) ?? ""}
            onChange={(b) => update({ banks: b ? [...new Set([...q.banks, b])] : [] })}
          />
          <label>
            Выплата
            <Choice
              className={field}
              value={q.payment}
              onChange={(e) => update({ payment: e.target.value })}
            >
              <option value="">Любая</option>
              {[...new Set(items.map((p) => p.conditions?.payment))].map(
                (x) => x && <option key={x}>{x}</option>,
              )}
            </Choice>
          </label>
          <label>
            Устойчивость от
            <Choice
              className={field}
              value={q.minF}
              onChange={(e) => update({ minF: +e.target.value })}
            >
              {Array.from({ length: 101 }, (_, i) => (
                <option key={i}>{i}</option>
              ))}
            </Choice>
          </label>
          <label>
            Приоритет
            <Choice
              className={field}
              value={q.mode}
              onChange={(e) => update({ mode: +e.target.value })}
            >
              {modes.map((x, i) => (
                <option key={x} value={i}>
                  {x}
                </option>
              ))}
            </Choice>
          </label>
        </div>
        {q.banks.map((b) => (
          <button
            className="p-3 text-accent"
            key={b}
            onClick={() => update({ banks: q.banks.filter((k) => k !== b) })}
          >
            {names.get(b)} ×
          </button>
        ))}
        <div className="flex flex-wrap gap-3">
          {Object.entries({
            topUp: "Пополнение",
            withdraw: "Частичное снятие",
            cap: "Капитализация",
            simple: "Без специальных требований",
            ...(q.kind === "savings"
              ? { promo: "Подхожу под условия приветственного периода" }
              : {}),
          }).map(([k, v]) => (
            <label key={k} className="py-3">
              <input
                type="checkbox"
                checked={Boolean(q[k as keyof Request11])}
                onChange={(e) => update({ [k]: e.target.checked })}
              />{" "}
              {v}
            </label>
          ))}
        </div>
        {result.length > 0 && (
          <a
            href="#results"
            className="inline-block rounded-xl bg-accent py-3 px-5 font-medium text-accent-fg"
          >
            Показать предложения · {result.length} ↓
          </a>
        )}
        {!result.length && (
          <p>
            {q.goal === "target" && q.target && q.sum >= q.target
              ? "Цель уже достигнута. Задайте сумму больше начального взноса."
              : "Нет подходящих предложений. Проверьте сумму и срок."}{" "}
            {Object.entries(exclusions)
              .map(([k, v]) => k + " — " + v)
              .join(" · ")}
          </p>
        )}
      </div>
      {result.length > 0 && (
        <div id="results" className="scroll-mt-24 flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Подходит предложений · {result.length}</h2>
          <a className="text-sm text-accent" href="/favorites">
            Избранное ({ctx.saved.length}) →
          </a>
        </div>
      )}
      {result.length > 0 && <Suggestions ctx={scoped} />}
      {leaders.length > 0 && (
        <section className={box}>
          <h3 className="font-medium">Сравнение за {label(horizon)}</h3>
          {!q.t && (
            <p className={muted}>
              Для сравнения выбран срок первого подходящего тарифа. На других сроках порядок
              доходности определяется по годовому эквиваленту.
            </p>
          )}
          {leaders.map(({ row, labels }) => (
            <div className="rounded-xl bg-elevated p-3" key={row.p.productKey}>
              <p className="text-accent">{labels.join(" · ")}</p>
              <p>
                {row.p.bankName} · {row.p.productName} · +{money(row.gain)} {q.currency}
              </p>
              <p className={muted}>
                Разница с максимальным доходом ·{" "}
                {money(Math.max(...leaders.map((l) => l.row.gain)) - row.gain)} {q.currency}. Оценка
                банка комплексная и не гарантирует сохранность.
              </p>
              <CompareButton p={row.p} t={row.duration} />
            </div>
          ))}
        </section>
      )}
      <div className={grid}>
        {result.map(({ p, gain, f, score, duration }, i) => (
          <div className="min-w-0 space-y-2" key={p.productKey}>
            <div className="rounded-xl bg-accent/10 p-3">
              <p className="text-xs text-accent">
                № {i + 1} · {q.mode === 1 ? "Доход" : q.mode === 2 ? "Устойчивость" : "Баланс"}
              </p>
              <b className="text-xl">
                +{money(gain)} {q.currency} · {label(duration)}
              </b>
              <p className="text-sm">
                Итого {money(gain + q.sum)} {q.currency}
              </p>
            </div>
            <details className={box}>
              <summary className="cursor-pointer">Почему мы рекомендуем этот продукт</summary>
              <p>
                {
                  [
                    "Сравниваем по FinPulse Score",
                    q.t
                      ? "Сравниваем по доходу за выбранный срок"
                      : "Сравниваем годовой эквивалент дохода",
                    "Сравниваем по финансовой устойчивости",
                  ][q.mode]
                }
                . FinPulse Score · продукт {score ?? "—"}. {q.topUp && "Можно пополнять. "}
                {q.withdraw && "Доступно частичное снятие. "}
                {q.cap && "Есть капитализация. "}
                {i === 0 &&
                  q.mode === 0 &&
                  "Наибольшая сумма взвешенных баллов среди подходящих тарифов."}
              </p>
              <p>
                {money(q.sum)} {q.currency} на {label(duration)} · доход ≈ {money(gain)} · итого{" "}
                {money(gain + q.sum)} {q.currency}
              </p>
            </details>
            <Card
              p={p}
              ctx={scoped}
              amount={q.sum}
              t={duration}
              promo={q.promo && p.conditions?.welcome != null}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
export function Catalogue({ data, calculator = false }: { data: Dashboard; calculator?: boolean }) {
  const ctx = { data, ...useSaved() };
  const [threshold, setThreshold] = useState<Record<string, string>>({});
  const [kind, setKind] = useState<P["kind"]>(() => {
    const k = new URLSearchParams(location.search).get("kind");
    return !calculator && k && Object.hasOwn(categories, k) ? (k as P["kind"]) : "deposit";
  });
  const [t, setT] = useState(calculator ? "d91" : ""),
    [amount, setAmount] = useState(calculator ? "100000" : ""),
    [bank, setBank] = useState(() => new URLSearchParams(location.search).get("bank") ?? ""),
    [sort, setSort] = useState(calculator ? "Доход" : "Ставка"),
    [flags, setFlags] = useState<string[]>([]),
    [range, rangeSet] = useState(""),
    [program, setProgram] = useState(""),
    [property, setProperty] = useState(""),
    [purpose, setPurpose] = useState(""),
    [method, setMethod] = useState(""),
    [down, setDown] = useState(""),
    [currency, setCurrency] = useState("RUB"),
    [payment, setPayment] = useState(""),
    [min, setMin] = useState("");
  if (!calculator && new URLSearchParams(location.search).get("advisor") === "1")
    return <Advisor ctx={ctx} />;
  const deposit = kind === "deposit",
    items = data.banks.filter((p) => p.kind === kind),
    sum =
      Number(amount.replace(",", ".")) - (kind === "mortgage" ? Number(down.replace(",", ".")) : 0);
  const terms = termBands(
    items
      .filter(
        (p) =>
          (!calculator || (fixed(p) != null && p.maxAmount != null)) &&
          p.currency === currency &&
          (!bank || bank === p.bankKey) &&
          (!payment || payment === p.conditions?.payment),
      )
      .flatMap(termOptions),
  );
  const rows = items.filter(
    (p) =>
      Object.entries(threshold).every(([k, v]) => {
        if (!v) return true;
        const s = scores(p, data, sum || undefined, t);
        return ((k === "Устойчивость" ? s.f : s.fps) ?? -1) >= Number(v);
      }) &&
      (!bank || bank === p.bankKey) &&
      inBand(p, range) &&
      (!program || tags(p).program.includes(program)) &&
      (!property || tags(p).property.includes(property)) &&
      (!purpose || tags(p).purpose === purpose) &&
      (!method || tags(p).method.includes(method)) &&
      (!amount ||
        deposit ||
        (sum > 0 &&
          matches(p, "", sum) &&
          (!down ||
            (+down >= 0 &&
              (p.conditions?.downPct == null ||
                +down * 100 >= +amount * p.conditions.downPct))))) &&
      (!deposit ||
        (p.currency === currency &&
          (!payment || payment === p.conditions?.payment) &&
          matches(p, t, sum))) &&
      (!calculator || income(p, t, sum) != null) &&
      (!min || (p.rateMin ?? -1) >= +min) &&
      flags.every((f) =>
        f === "Пополнение"
          ? p.conditions?.topUp
          : f === "Снятие"
            ? p.conditions?.withdraw
            : p.conditions?.capitalization && p.conditions.capitalization !== "нет",
      ),
  );
  function value(p: P) {
    if (sort === "Доход") return income(p, t, sum) ?? -Infinity;
    if (sort === "Мин. сумма") return -(p.minAmount ?? Infinity);
    if (sort === "Ставка")
      return deposit
        ? (fixed(p) ?? -Infinity)
        : kind === "savings"
          ? !eligible(p)
            ? -Infinity
            : (p.conditions?.base ?? -Infinity)
          : -(p.rateMin ?? Infinity);
    const s = scores(p, data, sum || undefined, t);
    return (sort === "Устойчивость" ? s.f : s.fps) ?? -Infinity;
  }
  const mapped = new Map(rows.map((p) => [p, value(p)]));
  const list = groups(rows.sort((a, b) => mapped.get(b)! - mapped.get(a)!));
  return (
    <div className="space-y-4">
      {!calculator && (
        <nav className="flex flex-wrap gap-2">
          <a className="p-3 text-accent" href="/banks?advisor=1">
            Подобрать предложение
          </a>
          {Object.entries(categories).map(([k, v]) => (
            <button
              key={k}
              className={
                "rounded-xl px-4 py-3 text-sm " +
                (kind === k ? "bg-accent text-accent-fg" : "bg-surface")
              }
              onClick={() => {
                setKind(k as P["kind"]);
                setT("");
                setBank("");
                setCurrency("RUB");
                setProgram("");
                setProperty("");
                setPurpose("");
                rangeSet("");
                setMethod("");
                setDown("");
                setPayment("");
                setFlags([]);
                setThreshold({});
                setMin("");
                setSort("Ставка");
                setAmount("");
              }}
            >
              {v}
            </button>
          ))}
          <a href="/rating" className="p-3 text-accent">
            Рейтинг банков →
          </a>
        </nav>
      )}
      <div className={box}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {kind !== "savings" && !calculator && (
            <label>
              Срок
              <Choice
                className={field}
                value={range}
                onChange={(e) => {
                  rangeSet(e.target.value);
                  setT("");
                }}
              >
                <option value="">Любой срок</option>
                {(deposit ? lengths : creditLengths).map((v, i) => (
                  <option key={v} value={i}>
                    {v}
                  </option>
                ))}
              </Choice>
            </label>
          )}
          {kind === "mortgage" && (
            <>
              <label>
                Программа
                <Choice
                  className={field}
                  value={program}
                  onChange={(e) => setProgram(e.target.value)}
                >
                  <option value="">Все программы</option>
                  {programs.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </Choice>
              </label>
              <label>
                Объект
                <Choice
                  className={field}
                  value={property}
                  onChange={(e) => setProperty(e.target.value)}
                >
                  <option value="">Все объекты</option>
                  {properties.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </Choice>
              </label>
              <label>
                Взнос, ₽
                <input
                  value={down}
                  className={field}
                  inputMode="decimal"
                  onChange={(e) => setDown(e.target.value)}
                />
              </label>
            </>
          )}
          {kind === "loan" && (
            <label>
              Цель кредита
              <Choice
                className={field}
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
              >
                <option value="">Все кредиты</option>
                {purposes.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </Choice>
            </label>
          )}
          {!deposit && (
            <label>
              {kind === "mortgage" ? "Стоимость жилья" : "Сумма"}, ₽
              <input
                value={amount}
                className={field}
                inputMode="decimal"
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
          )}
          {deposit && (
            <>
              <label>
                Сумма · {currency}
                <input
                  className={field}
                  inputMode="decimal"
                  placeholder="Любая"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
              <label>
                Валюта
                <Choice
                  className={field}
                  value={currency}
                  onChange={(e) => {
                    setCurrency(e.target.value);
                    setT("");
                  }}
                >
                  {[...new Set(items.map((p) => p.currency))].sort().map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </Choice>
              </label>
              <label>
                Точный срок для расчёта
                <Choice className={field} value={t} onChange={(e) => setT(e.target.value)}>
                  <option value="">{calculator ? "Выберите срок" : "Все сроки"}</option>
                  {terms.map((g) => (
                    <optgroup key={g.name} label={g.name}>
                      {g.terms.map((v) => (
                        <option key={v} value={v}>
                          {label(v)}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </Choice>
              </label>
            </>
          )}
          <BankPicker
            data={data}
            options={[
              ...new Map<string, string>([
                ...data.directory
                  .filter((b) => b.status === "Действующая")
                  .map((b) => [b.id, b.name] as const),
                ...items.map((p) => [p.bankKey, p.bankName] as const),
              ]),
            ]}
            value={bank}
            onChange={(k) => {
              setBank(k);
              setT("");
            }}
          />
          <label>
            Сортировка
            <Choice className={field} value={sort} onChange={(e) => setSort(e.target.value)}>
              {[
                "Ставка",
                "Мин. сумма",
                "Устойчивость",
                "FinPulse Score",
                ...(deposit ? ["Доход"] : []),
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </Choice>
          </label>
        </div>
        <button
          className="text-accent py-2"
          onClick={() => {
            setProgram("");
            setProperty("");
            setPurpose("");
            rangeSet("");
            setMethod("");
            setDown("");
            setT("");
            setBank("");
            setAmount("");
            setCurrency("RUB");
            setPayment("");
            setMin("");
            setSort("Ставка");
            setFlags([]);
            setThreshold({});
          }}
        >
          Сбросить фильтры
        </button>
        <details>
          <summary className="cursor-pointer py-2 text-accent">Дополнительные условия</summary>
          {kind === "savings" ? (
            <label>
              Способ расчёта процентов
              <Choice className={field} value={method} onChange={(e) => setMethod(e.target.value)}>
                <option value="">Любой</option>
                {methods.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </Choice>
            </label>
          ) : (
            <>
              {deposit && (
                <label>
                  Выплата процентов
                  <Choice
                    className={field}
                    value={payment}
                    onChange={(e) => {
                      setPayment(e.target.value);
                      setT("");
                    }}
                  >
                    <option value="">Любая периодичность</option>
                    {[...new Set(items.map((p) => p.conditions?.payment).filter(Boolean))].map(
                      (v) => (
                        <option key={v}>{v}</option>
                      ),
                    )}
                  </Choice>
                </label>
              )}
              <label>
                Ставка от, %
                <input className={field} value={min} onChange={(e) => setMin(e.target.value)} />
              </label>
              <div className="grid gap-2 sm:grid-cols-3">
                {["Устойчивость", "FinPulse Score"].map((k) => (
                  <label key={k}>
                    {k} от
                    <input
                      className={field}
                      inputMode="numeric"
                      placeholder="Любая оценка"
                      value={threshold[k] ?? ""}
                      onChange={(e) => setThreshold({ ...threshold, [k]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
              {deposit &&
                ["Пополнение", "Снятие", "Капитализация"].map((x) => (
                  <label key={x} className="mr-4 inline-flex items-center gap-2 py-3">
                    <input
                      type="checkbox"
                      checked={flags.includes(x)}
                      onChange={(e) =>
                        setFlags(e.target.checked ? [...flags, x] : flags.filter((v) => v !== x))
                      }
                    />
                    {x}
                  </label>
                ))}
            </>
          )}
        </details>
        {deposit && (
          <p className={muted}>
            Для оценки дохода укажите срок и сумму. База 365 дней или 12 месяцев, до налога.
            Учитываем подтверждённую периодичность капитализации. Для расчёта нужны обе границы
            суммы. Дополнительные требования банка уточняйте до оформления.
          </p>
        )}
        <p>
          {list.length} продуктов · {rows.length} вариантов ·{" "}
          <a href="/favorites" className="text-accent">
            Избранное ({ctx.saved.length})
          </a>
        </p>
      </div>
      {!list.length && (
        <p>
          {calculator && !t ? "Выберите срок для расчёта" : "Нет предложений по выбранным условиям"}
        </p>
      )}
      <div className={grid}>
        {list.map((a) => (
          <Card
            key={JSON.stringify([family(a[0]), t, sum, sort, payment])}
            ctx={ctx}
            p={a[0]}
            variants={a}
            amount={sum}
            t={t}
          />
        ))}
      </div>
      {!calculator && <Category data={data} items={rows} kind={kind} />}
    </div>
  );
}

export function Highlights({ data }: { data: Dashboard }) {
  const ctx = { data, ...useSaved() };
  const deposits = data.banks
    .filter((p) => p.kind === "deposit" && p.currency === "RUB" && fixed(p) != null)
    .sort((a, b) => fixed(b)! - fixed(a)!);
  const top = [
    deposits.find((p) => p.termDays && p.termDays <= 90),
    deposits.find((p) => p.termDays && p.termDays > 365),
    data.banks.find((p) => p.kind === "savings" && eligible(p) && p.conditions?.forecast),
  ];
  return (
    <div className="space-y-4">
      {ctx.saved.some((s) => {
        const p = data.banks.find((x) => x.productKey === s.tariff);
        return !p || monitor(s, p)?.changed;
      }) && (
        <a
          role="status"
          href="/favorites"
          className="block p-3 rounded-xl bg-amber-500/10 text-amber-400"
        >
          Изменились условия избранного. Посмотреть изменения →
        </a>
      )}
      <div className="flex flex-wrap gap-4 text-sm text-accent">
        {Object.entries(categories).map(([k, v]) => (
          <a key={k} href={"/banks?kind=" + k}>
            {v}
          </a>
        ))}
        <a href="/rating">Банки</a>
        <a href="/analytics">Аналитика</a>
        <a href="/favorites">Избранное ({ctx.saved.length})</a>
      </div>
      <div className={grid}>
        {top.map(
          (p, i) =>
            p && (
              <div key={i}>
                <h2 className="mb-2 font-medium">
                  {["До 90 дней", "Свыше года", "Накопительный счёт"][i]}
                </h2>
                <Card ctx={ctx} p={p} />
              </div>
            ),
        )}
      </div>
      <Suggestions ctx={ctx} />
    </div>
  );
}
function Monitoring({ entries, ctx }: { entries: { s: Saved; p?: P }[]; ctx: Context }) {
  const rows = entries.map((x) => ({ ...x, info: monitor(x.s, x.p) }));
  const changes = rows.filter((x) => !x.p || x.info?.changed);
  const rate = (x: number | null) => (x == null ? "—" : money(x) + "%");
  const signed = (x: number | null) => (x == null ? "—" : (x > 0 ? "+" : "") + money(x));
  return (
    <section id="monitoring" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold text-lg">FinPulse Monitoring</h2>
        <span className={muted}>С момента добавления</span>
      </div>
      {changes.length > 0 && (
        <div role="status" className="rounded-xl bg-amber-500/10 text-amber-400 p-3 text-sm">
          Изменились условия или доступность · {changes.map((x) => x.s.title).join(", ")}. Проверьте
          тариф перед открытием.
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        {rows.map(({ p, s, info }) => {
          const w = s.watch;
          if (!p) return null;
          if (!info || !w)
            return (
              <div className={box} key={s.key}>
                {s.title} · Условия при добавлении не записаны.{" "}
                <button className="text-accent" onClick={() => ctx.toggle(snapshot(p))}>
                  Начать наблюдение
                </button>
              </div>
            );
          const history = p.observations ?? [];
          return (
            <article key={s.key} className={box}>
              <a href={"/rating?bank=" + p.bankKey} className="text-accent font-medium">
                {s.title}
              </a>
              <p className={muted}>
                Добавлено {new Date(w.added).toLocaleDateString("ru-RU")} · {money(w.sum)}{" "}
                {w.currency} · {label(w.t)} {w.promo ? "· с промо" : ""}
              </p>
              <div className="grid grid-cols-3 gap-2 rounded-xl bg-elevated p-3">
                {[
                  ["При добавлении", rate(w.rate)],
                  ["В каталоге", rate(info.current)],
                  ["Разница", signed(info.delta) + " п.п."],
                ].map(([k, v]) => (
                  <div key={k}>
                    <p className={muted}>{k}</p>
                    <b className="text-lg tabular-nums">{v}</b>
                  </div>
                ))}
              </div>
              <p>
                Доход · {money(w.gain)} → {money(info.gain)} {w.currency}{" "}
                {info.difference != null && (
                  <span className="text-accent">
                    ({signed(info.difference)} {w.currency})
                  </span>
                )}
              </p>
              <p className={muted}>
                {descriptions[info.status]} · обновление{" "}
                {new Date(p.updated).toLocaleDateString("ru-RU")}.{" "}
                {info.gain == null ? "Недостаточно условий для прогноза." : ""}
              </p>
              {history.length < 2 ? (
                <p className={muted}>Наблюдения начали накапливаться.</p>
              ) : (
                <details>
                  <summary className="cursor-pointer text-accent">
                    История опубликованной ставки · {history.length} дн.
                  </summary>
                  {history
                    .slice()
                    .reverse()
                    .map((x) => (
                      <p className={muted} key={x.day}>
                        {x.day} · {rate(x.rate)}
                      </p>
                    ))}
                </details>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
export function Explore({ view }: { view: string }) {
  const { data, isError } = useDashboard(),
    state = useSaved();
  if (!data) return <p>{isError ? "Данные недоступны" : "Загрузка…"}</p>;
  const ctx = { data, ...state };
  if (view === "favorites") {
    const entries = state.saved.map((s) => ({
      s,
      p: data.banks.find((p) => p.productKey === s.tariff),
    }));
    const live = entries.flatMap((x) => (x.p ? [x.p] : []));
    return (
      <div className="space-y-4">
        <h2>Сохранено в этом браузере · {entries.length}</h2>
        <a href="/banks" className="block text-accent">
          К каталогу предложений →
        </a>
        {entries.length > 0 && <Monitoring entries={entries} ctx={ctx} />}
        <a className="text-accent" href="/compare">
          Сравнить предложения →
        </a>
        <div className={grid}>
          {entries.map(({ p, s }) =>
            p ? (
              <Card
                key={s.key}
                p={p}
                ctx={ctx}
                amount={s.watch?.sum ?? 0}
                t={s.watch?.t}
                promo={s.watch?.promo}
              />
            ) : (
              <div className={box} key={s.key}>
                {s.title} · Архив или временно недоступен{" "}
                <button className="p-3 text-accent" onClick={() => state.toggle(s)}>
                  Удалить
                </button>
              </div>
            ),
          )}
        </div>
        <Suggestions ctx={ctx} />
      </div>
    );
  }
  if (view === "analytics")
    return (
      <div className="space-y-4">
        <a href="/rating" className="text-accent">
          Показатели банков →
        </a>
        <div className={grid}>
          {[
            ...data.fx,
            ...(data.keyRate ? [data.keyRate] : []),
            ...data.market,
            ...data.crypto,
          ].map((q) => (
            <details key={q.symbol} className={box}>
              <summary className="cursor-pointer">
                {q.symbol === "KEYRATE" ? "Ключевая ставка ЦБ" : q.symbol} ·{" "}
                {q.price.toLocaleString("ru-RU", { maximumFractionDigits: 8 })} ·{" "}
                {data.history[q.symbol]?.length ?? 0} наблюдений
              </summary>
              <Series quote={q} data={data} />
            </details>
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {(Object.keys(categories) as P["kind"][]).map((k) => (
            <Category key={k} kind={k} data={data} items={data.banks.filter((p) => p.kind === k)} />
          ))}
        </div>
      </div>
    );
  return <BankRating data={data} />;
}
