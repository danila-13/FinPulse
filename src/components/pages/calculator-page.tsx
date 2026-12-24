import { Choice } from "@/components/ui/choice";
import { tags, purposes } from "@/lib/finpulse/filters";
import { Catalogue } from "./catalogue";
import { schedule, eligible, annuityPayment, mortgagePrincipal } from "@/lib/finpulse/calculations";
import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { useDashboard } from "@/hooks/use-dashboard";
import type { BankProduct } from "@/lib/finpulse/types";

type ProductKind = BankProduct["kind"];

const money = (n: number) =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 0,
  }).format(Number.isFinite(n) ? n : 0);

const numberValue = (value: string) => {
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
};

export const termLabel = (product: BankProduct) => {
  if (product.termMonths !== null) {
    if (product.termMonthsMax !== null && product.termMonthsMax !== product.termMonths) {
      return `${product.termMonths}–${product.termMonthsMax} мес.`;
    }

    return product.termMonthsMax === null
      ? `от ${product.termMonths} мес.`
      : `${product.termMonths} мес.`;
  }

  if (product.termDays !== null && product.termDaysMax !== null) {
    return product.termDays === product.termDaysMax
      ? `${product.termDays} дн.`
      : `${product.termDays}–${product.termDaysMax} дн.`;
  }

  if (product.termDays !== null) return `от ${product.termDays} дн.`;
  if (product.termDaysMax !== null) return `до ${product.termDaysMax} дн.`;

  return "Не указан";
};

export function CalculatorPage() {
  const { data, isLoading, isError } = useDashboard();

  const [limit, show] = useState(12);
  const [purpose, choose] = useState(""),
    [extra, spend] = useState("");
  const [kind, setKind] = useState<ProductKind>("deposit");
  const [amount, setAmount] = useState("100000");
  const [term, setTerm] = useState("91");
  const [downPayment, setDownPayment] = useState("2000000");

  const principal = numberValue(amount);
  const months = Number(term);
  const auto = kind === "loan" && purpose === "Автокредит";
  const initialPayment = downPayment.trim() ? Number(downPayment.replace(",", ".")) : NaN;
  const calculationAmount =
    kind === "mortgage" || auto ? mortgagePrincipal(principal, initialPayment) : principal;

  const products = useMemo(() => {
    if (kind === "deposit") return [];
    const source = (data?.banks ?? []).filter((product) => product.kind === kind);

    const calculated = source
      .filter(
        (product) =>
          (kind !== "loan" || !purpose || tags(product).purpose === purpose) &&
          eligible(product, calculationAmount, months, false) &&
          ((kind !== "mortgage" && !auto) ||
            product.conditions?.downPct == null ||
            initialPayment * 100 >= principal * product.conditions.downPct),
      )
      .map((product) => {
        const lowRate = product.rateMin!;
        const highRate = product.rateMax!;

        const lowPayment = annuityPayment(calculationAmount, lowRate, months);
        const highPayment = annuityPayment(calculationAmount, highRate, months);

        return {
          product,
          lowRate,
          highRate,
          lowPayment: Math.min(lowPayment, highPayment),
          highPayment: Math.max(lowPayment, highPayment),
          lowTotal: Math.min(lowPayment, highPayment) * months,
          highTotal: Math.max(lowPayment, highPayment) * months,
          lowOverpayment: Math.min(lowPayment, highPayment) * months - calculationAmount,
          highOverpayment: Math.max(lowPayment, highPayment) * months - calculationAmount,
          sortValue: Math.min(lowPayment, highPayment),
        };
      });

    return calculated.sort((a, b) => a.sortValue - b.sortValue);
  }, [data?.banks, kind, calculationAmount, months, principal, initialPayment, auto, purpose]);

  const tabs: [ProductKind, string][] = [
    ["deposit", "Вклады"],
    ["loan", "Кредиты"],
    ["mortgage", "Ипотека"],
  ];

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Расчёт по банковским продуктам, полученным из источников FinPulse. Отображаются предложения,
        ограничения суммы которых совместимы с указанной суммой.
      </p>

      <div className="grid grid-cols-3 gap-2 rounded-2xl bg-surface p-1">
        {tabs.map(([value, label]) => (
          <button
            key={value}
            onClick={() => {
              setKind(value);
              setTerm("12");
              choose("");
              spend("");
              setDownPayment(value === "mortgage" ? "2000000" : "0");
            }}
            className={`rounded-xl px-2 py-3 text-sm ${
              kind === value ? "bg-accent text-accent-fg" : "text-muted"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {"deposit" === kind ? (
        data ? (
          <Catalogue data={data} calculator />
        ) : (
          <p>Нет данных</p>
        )
      ) : (
        <>
          <section className="space-y-3 rounded-2xl bg-surface p-4">
            <label className="block text-xs text-muted">
              {kind === "mortgage"
                ? "Стоимость недвижимости, ₽"
                : auto
                  ? "Цена автомобиля, ₽"
                  : "Сумма, ₽"}
              <Input
                className="mt-1"
                inputMode="numeric"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
            </label>

            {kind === "loan" && (
              <label className="block text-xs text-muted">
                Цель кредита
                <Choice
                  value={purpose}
                  className="mt-1 w-full bg-elevated p-3 rounded-xl"
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="">Все кредиты</option>
                  {purposes.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </Choice>
              </label>
            )}
            {purpose === "Образование" && (
              <p>
                Для расчёта нужен график траншей и отсрочки.{" "}
                <a className="text-accent" href="/banks?kind=loan">
                  Условия в каталоге →
                </a>
              </p>
            )}
            {(kind === "mortgage" || auto) && (
              <label className="block text-xs text-muted">
                Первоначальный взнос, ₽
                <Input
                  className="mt-1"
                  inputMode="numeric"
                  value={downPayment}
                  onChange={(event) => setDownPayment(event.target.value)}
                />
                <span className="mt-1 block">Сумма кредита: {money(calculationAmount)}</span>
              </label>
            )}

            <label className="block text-xs text-muted">
              Срок в месяцах
              <Input
                type="number"
                min="1"
                step="1"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
            </label>
            <label className="block text-xs text-muted">
              Дополнительные расходы за весь срок, ₽
              <Input
                className="mt-1"
                inputMode="decimal"
                placeholder="Страховки и комиссии, если известны"
                value={extra}
                onChange={(e) => spend(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              {[
                ["12", "1 год"],
                ["60", "5 лет"],
                ["120", "10 лет"],
                ["240", "20 лет"],
              ].map(([value, label]) => (
                <button
                  key={value}
                  onClick={() => setTerm(value)}
                  className={`rounded-full px-3 py-2 text-xs ${
                    months === Number(value) ? "bg-accent text-accent-fg" : "bg-elevated text-muted"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium">
                {kind === "loan" ? "Банковские кредиты" : "Ипотечные программы"}
              </h2>
              {!isLoading && !isError && (
                <span className="text-xs text-muted">Найдено: {products.length}</span>
              )}
            </div>

            {isLoading && (
              <p className="rounded-2xl bg-surface p-4 text-sm text-muted">
                Загружаем банковские продукты
              </p>
            )}

            {isError && (
              <p className="rounded-2xl bg-surface p-4 text-sm text-muted">
                Данные временно недоступны. Повторите обновление позже.
              </p>
            )}

            {!isLoading && !isError && products.length === 0 && (
              <p className="rounded-2xl bg-surface p-4 text-sm text-muted">
                {kind === "loan" &&
                  "Для аннуитета нужен срок в месяцах. Срок в днях не переводится в число платежей. "}
                Нет предложений с подтверждёнными границами суммы, срока и ставки для этих
                параметров.
              </p>
            )}

            {products.slice(0, limit).map((item) => {
              const product = item.product;
              const rateText =
                item.lowRate === item.highRate
                  ? `${item.lowRate.toFixed(2)}%`
                  : `${item.lowRate.toFixed(2)}–${item.highRate.toFixed(2)}%`;

              return (
                <article
                  key={product.id}
                  className="space-y-3 rounded-2xl bg-surface p-4 shadow-[var(--shadow-border)]"
                >
                  <div>
                    <a
                      className="text-base font-semibold text-accent"
                      href={"/rating?bank=" + product.bankKey}
                    >
                      {product.bankName}
                    </a>
                    <p className="text-sm text-muted">{product.productName}</p>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted">Годовая ставка</span>
                    <span className="text-sm font-semibold text-accent">{rateText}</span>
                  </div>

                  <div>
                    <p className="text-xs text-muted">Ежемесячный платёж</p>
                    <p className="text-xl font-semibold">
                      {money(item.lowPayment)}
                      {item.lowPayment !== item.highPayment && `  ${money(item.highPayment)}`}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      Общая сумма выплат: {money(item.lowTotal)}
                      {item.lowTotal !== item.highTotal && `  ${money(item.highTotal)}`}
                    </p>
                  </div>

                  <div className="space-y-1 border-t border-border pt-3 text-xs text-muted">
                    <p>
                      ПСК{" "}
                      {product.conditions?.apr != null
                        ? (product.conditions.aprMin ? product.conditions.aprMin + "–" : "до ") +
                          product.conditions.apr +
                          "%"
                        : "не указана"}
                    </p>
                    {product.conditions?.regional && <p>{product.features}</p>}
                    <p>
                      Переплата{" "}
                      {extra.trim() ? "с указанными расходами" : "без дополнительных расходов"} ·{" "}
                      {money(item.lowOverpayment + numberValue(extra))}
                      {item.highOverpayment !== item.lowOverpayment &&
                        " – " + money(item.highOverpayment + numberValue(extra))}
                    </p>
                    <Payments months={months} calculationAmount={calculationAmount} item={item} />
                    <p>Срок в источнике: {termLabel(product)}</p>
                    <p>
                      Минимальная сумма:{" "}
                      {product.minAmount !== null ? money(product.minAmount) : "не указана"}
                    </p>
                    <p>
                      Максимальная сумма:{" "}
                      {product.maxAmount !== null ? money(product.maxAmount) : "не указана"}
                    </p>
                  </div>
                </article>
              );
            })}
            {products.length > limit && (
              <button
                type="button"
                className="rounded-xl bg-elevated px-4 py-3 text-sm text-accent"
                onClick={() => show((n) => n + 12)}
              >
                Показать ещё {Math.min(12, products.length - limit)} · всего {products.length}
              </button>
            )}
          </div>

          <p className="text-xs leading-relaxed text-muted">
            Расчёт предварительный и не является индивидуальным предложением банка. Для вкладов
            используется простая схема начисления процентов без капитализации, для дней применяется
            база 365. Диапазон показывает сценарии по крайним ставкам. Для кредитов и ипотеки
            используется аннуитетная формула. Фактические условия могут отличаться из-за срока
            договора, страхования, комиссий, требований банка, кредитной истории и дополнительных
            условий. ПСК показана справочно, она может уже включать расходы.
          </p>
        </>
      )}
    </div>
  );
}

function Payments({
  months,
  calculationAmount,
  item,
}: {
  months: number;
  calculationAmount: number;
  item: { lowRate: number; highRate: number };
}) {
  const [expanded, open] = useState(false);
  return (
    <details onToggle={(e) => open(e.currentTarget.open)}>
      <summary className="cursor-pointer py-3 text-accent">
        График погашения · {months} платежей
      </summary>
      {expanded &&
        [...new Set([item.lowRate, item.highRate])].map((rate) => (
          <div key={rate}>
            <b>Сценарий {rate}% годовых без страховок и комиссий</b>
            <div className="max-h-64 overflow-y-auto">
              {schedule(calculationAmount, rate, months).map((x) => (
                <p key={x.month} className="py-2 border-b border-border">
                  {x.month} · {money(x.payment)} · проценты {money(x.interest)} · долг после платежа{" "}
                  {money(x.debt)}
                </p>
              ))}
            </div>
          </div>
        ))}
    </details>
  );
}
