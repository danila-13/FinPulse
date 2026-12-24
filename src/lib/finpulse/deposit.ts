export function bounds(unit: string, from: unknown, to: unknown = from) {
  const a = Number(from),
    b = Number(to);
  if (![a, b].every((n) => Number.isSafeInteger(n) && n > 0 && n <= 2147483647) || a > b)
    return null;
  if (/^(DAY|DAYS|D)$/i.test(unit))
    return { termDays: a, termDaysMax: b, termMonths: null, termMonthsMax: null };
  if (/^(MON|MONTHS?|M)$/i.test(unit))
    return { termMonths: a, termMonthsMax: b, termDays: null, termDaysMax: null };
  return null;
}

export function titleTerm(title: string) {
  const m = title.match(
    /(?:^|\s)на\s+(?:срок\s+)?(\d+)(?:\s*[-–—]\s*(\d+))?\s*(день|дня|дней|дн\.|месяц(?:а|ев)?|мес\.)(?=\s|$|[,.)])/i,
  );
  return m ? bounds(/^д/i.test(m[3]) ? "DAY" : "MON", m[1], m[2]) : null;
}

// Rate steps on savings accounts are not deposit maturities. Only accept
// a single open-ended base tier or an unbroken promo/base pair for display.
export function accountSteps(r: any): import("./types").Conditions {
  const table = r?.rates_extremum?.rates_table;
  if (
    !r?.is_saving_account ||
    !Array.isArray(table) ||
    !table.length ||
    table.length > 2 ||
    table.some((x) => !Number.isFinite(x?.rate) || x.rate <= 0 || x.rate > 100) ||
    table[0].rate !== r.rate_min ||
    r.rate_min !== r.rate_max ||
    !["1d", "1m"].includes(table[0].from_notation) ||
    table.at(-1).to_notation !== ""
  )
    return {};
  const info = r.rates_extremum;
  if (table.length === 1) {
    if (
      info.min_rate !== info.max_rate ||
      info.min_rate !== r.rate_min ||
      r.is_rate_increase_possible !== false ||
      r.is_key_rate_linked !== false
    )
      return {};
    const forecast =
      r.amount_to > 0 &&
      r.amount_from >= 0 &&
      r.amount_from != null &&
      r.amount_from === info.min_amount &&
      r.amount_to === info.max_amount &&
      r.is_new_money === false &&
      r.is_new_client === false &&
      r.capitalization?.name === "по выбору клиента" &&
      Object.values(r.payment_period_list ?? {}).join() === "ежемесячно" &&
      !r.special_conditions &&
      !r.special_restrictions &&
      !r.rate_comment_html &&
      !r.new_client_comment &&
      !r.rate_increase_comment_html;
    return { base: table[0].rate, forecast: !!forecast };
  }
  const m = /^([1-9]\d*)([md])$/.exec(table[0].to_notation);
  if (!m || table[1].from_notation !== String(+m[1] + 1) + m[2] || table[1].rate >= table[0].rate)
    return {};
  return {
    disclosedSteps:
      table[0].rate +
      "% · первые " +
      m[1] +
      (m[2] === "m" ? " мес." : " дн.") +
      ", далее " +
      table[1].rate +
      "%",
  };
}

// Preserve contractual calendar units, never infer them from day counts.
export function calendarTiers(r: any): { months: number; rate: number }[] {
  const m = r?.rates_extremum,
    rows = m?.rates_table;
  if (
    r?.is_saving_account !== false ||
    r.currency_code !== "RUB" ||
    !Array.isArray(rows) ||
    !rows.length ||
    r.amount_from !== m.min_amount ||
    (r.amount_to ?? null) !== (m.max_amount ?? null) ||
    m.additional_rate != null ||
    r.rate_min !== r.rate_max ||
    r.rate_max !== m.max_rate ||
    r.is_key_rate_linked !== false
  )
    return [];
  const result = new Map<number, number>();
  for (const entry of rows) {
    const v = /^(?:(\d+)y)?(?:(\d+)m)?$/.exec(entry?.from_notation);
    if (
      !v ||
      entry.from_notation !== entry.to_notation ||
      !Number.isFinite(entry.rate) ||
      entry.rate <= 0 ||
      entry.rate < m.min_rate ||
      entry.rate > m.max_rate
    )
      return [];
    const months = Number(v[1] ?? 0) * 12 + Number(v[2] ?? 0);
    if (!months || months > 120 || result.has(months)) return [];
    result.set(months, entry.rate);
  }
  if (Math.max(...result.values()) !== m.max_rate || Math.min(...result.values()) !== m.min_rate)
    return [];
  return [...result].map(([months, rate]) => ({ months, rate }));
}

export function depositRows(html: string) {
  const rows = new Map<
    string,
    {
      bank: string;
      name: string;
      term: ReturnType<typeof bounds>;
      savings: boolean;
      topUp?: boolean;
      withdraw?: boolean;
      min: number;
      max: number;
      amount: number;
      ceiling: number | null;
      calendarTiers: ReturnType<typeof calendarTiers>;
      conditions: import("./types").Conditions;
    } | null
  >();
  for (const [, v] of html.matchAll(/data-module-options="([^"]+)"/g)) {
    if (!v.includes("deposit_result_rows")) continue;
    try {
      const options = JSON.parse(v.replaceAll("&quot;", '"').replaceAll("&amp;", "&"));
      for (const group of options.defaultOffersResults.results) {
        for (const r of group.deposit_result_rows ?? []) {
          if (
            r.currency_code !== "RUB" ||
            r.product_url !== "/products/deposits/deposit/" + r.id + "/"
          )
            continue;
          const url = "https://www.banki.ru" + r.product_url;
          const rates = r.rates_extremum;
          const confirmed = rates?.rates_table?.some(
            (x: any) =>
              x.from_notation === r.period_from + "d" &&
              x.to_notation === r.period_to + "d" &&
              x.rate === r.rate_min &&
              x.rate === r.rate_max,
          );
          const term =
            r.is_saving_account === false && confirmed
              ? bounds("DAY", r.period_from, r.period_to)
              : null;
          rows.set(
            url,
            rows.has(url)
              ? null
              : {
                  bank: r.bank_name,
                  name: r.product_name?.trim(),
                  term,
                  savings: r.is_saving_account,
                  topUp:
                    typeof r.is_replenishment_possible === "boolean"
                      ? r.is_replenishment_possible
                      : undefined,
                  withdraw:
                    typeof r.is_partial_withdrawal_possible === "boolean"
                      ? r.is_partial_withdrawal_possible
                      : undefined,
                  min: r.rate_min,
                  max: r.rate_max,
                  amount: r.amount_from,
                  ceiling: r.amount_to,
                  calendarTiers: calendarTiers(r),
                  conditions: {
                    ...accountSteps(r),
                    effective:
                      r.is_efficient_rate_actual === true &&
                      typeof r.efficient_rate === "number" &&
                      r.efficient_rate > 0
                        ? r.efficient_rate
                        : undefined,
                    early: r.early_termination_method?.name,
                    basis:
                      r.is_saving_account && typeof r.percent_calculation === "string"
                        ? r.percent_calculation
                        : undefined,
                    capitalization: r.capitalization?.name,
                    payment: Object.values(r.payment_period_list ?? {}).join(", ") || undefined,
                    variable: r.is_key_rate_linked === true,
                    promoRule:
                      [
                        r.rate_comment_html,
                        r.rate_increase_comment_html,
                        r.key_rate_linked_comment,
                        r.special_restrictions,
                        r.special_conditions,
                        r.new_client_comment,
                        r.new_money_comment,
                      ]
                        .filter((v) => typeof v === "string" && v.trim())
                        .map((v) =>
                          v
                            .replace(/&lt;/g, "<")
                            .replace(/&gt;/g, ">")
                            .replace(/<[^>]+>/g, " ")
                            .replace(/\s+/g, " ")
                            .trim(),
                        )
                        .join(" · ") || undefined,
                    newMoney: typeof r.is_new_money === "boolean" ? r.is_new_money : undefined,
                    newClient: typeof r.is_new_client === "boolean" ? r.is_new_client : undefined,
                  },
                },
          );
        }
      }
    } catch {
      continue;
    }
  }
  return rows;
}

export function detailTerm(html: string, url: string, name: string, rate: number) {
  const canonical = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i)?.[1];
  const title = html.match(/<title>([^<]+)<\/title>/i)?.[1];
  if (canonical !== url || !title?.startsWith(name + " под ")) return null;
  const match = title
    .slice(name.length)
    .match(/^ под (\d+(?:[.,]\d+)?)% (на срок .+?) в российских рублях/i);
  return match && Number(match[1].replace(",", ".")) === rate ? titleTerm(match[2]) : null;
}
