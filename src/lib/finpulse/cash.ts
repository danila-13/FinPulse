import type { SeriesUSD, ExchangeOffer } from "./types";
const official: Record<string, string> = {
  promsvyazbank: "https://www.psbank.ru/personal/rates/usd",
  alfabank: "https://alfabank.ru/currency/",
  kamkombank: "https://www.kamkombank.ru/rus/individuals/curren-operat/",
  kazanbank: "https://www.bankofkazan.ru/",
  vtb: "https://www.vtb.ru/personal/platezhi-i-perevody/obmen-valjuty/",
  bbrbank: "https://bbr.ru/exchange",
  "norvik-bank": "https://norvikbank.ru/retail/currency/",
  expobank: "https://www.expobank.ru/service/exchange/",
  "mts-bank": "https://www.mtsbank.ru/chastnim-licam/pokupka-valyuty/",
};
export const cashUrl = (code: string) =>
  "https://www.banki.ru/products/currency/cash/" + code.toLowerCase() + "/moskva/";
export function cashRows(html: string, code: string, now = Date.now()) {
  const rows = new Map<string, ExchangeOffer>();
  const title = html.match(/<title>([^<]+)/i)?.[1] ?? "";
  if (!title.includes(code) || !title.includes("RUB") || !title.includes("Москв")) return [];
  for (const [, raw] of html.matchAll(/data-module-options="([^"]+)"/g)) {
    if (!raw.includes("banksWithOffices")) continue;
    let data;
    try {
      data = JSON.parse(raw.replaceAll("&quot;", '"').replaceAll("&amp;", "&"));
    } catch {
      continue;
    }
    for (const b of data.banksWithOffices?.list ?? []) {
      if (!b.name || !b.id || b.regionId !== 4) continue;
      for (const o of b.exchangeOffices ?? []) {
        const x = o.exchange;
        if (
          o.bankId !== b.id ||
          !o.id ||
          !x ||
          !o.name ||
          !Number.isFinite(x.buy) ||
          !Number.isFinite(x.sale) ||
          x.buy <= 0 ||
          x.sale < x.buy
        )
          continue;
        if (!Number.isFinite(Date.parse(x.refreshDate)) || Date.parse(x.refreshDate) > now + 60_000)
          continue;
        const note = String(o.commissionComment ?? "").trim();
        const fee = note.match(/^[•\s]*(\d+(?:[.,]\d+)?)\s*₽\s*за\s*1\s*операцию\.?$/i);
        const noFee = o.hasCommission === false && !note;
        const fixed =
          o.hasCommission === true && fee ? Number(fee[1].replace(",", ".")) : undefined;
        const restricted = !!(
          x.hasRateNote ||
          o.hasRateNote ||
          o.rateNoteText ||
          o.isInterestOffer ||
          b.isInterestOffer
        );
        const source = "banki-currency:" + b.id + ":" + o.id;
        rows.set(source, {
          source,
          bank: b.name,
          code,
          buy: x.buy,
          sell: x.sale,
          feePct: noFee || fixed != null ? 0 : null,
          feeFixedRub: fixed,
          region: "Москва",
          branch: true,
          office: o.name,
          mode: "cash",
          address:
            typeof o.contactInformation?.address === "string"
              ? o.contactInformation.address
              : undefined,
          banknoteTerms:
            code === "USD"
              ? {
                  buyNew: x.buyNew,
                  saleNew: x.saleNew,
                  newFee: x.newBanknotesCommissionValue,
                  unit: x.newBanknotesCommissionUnit,
                  feeKind: x.newBanknotesFeeKind,
                  isNew: o.isNewBanknotes,
                }
              : undefined,
          buySeries: "unknown",
          sellSeries: "unknown",
          seriesNote:
            code === "USD" && typeof o.banknotesSeries === "string" ? o.banknotesSeries : undefined,
          restrictions: [note, o.rateNoteText, restricted ? "Нужна проверка условий" : ""]
            .filter(Boolean)
            .join(" · "),
          restricted,
          quotedAt: x.refreshDate,
          receivedAt: new Date(now).toISOString(),
          url: cashUrl(code),
          official:
            b.code === "promsvyazbank"
              ? (
                  {
                    USD: official.promsvyazbank,
                    EUR: "https://www.psbank.ru/personal/rates/eur",
                    CNY: "https://www.psbank.ru/personal/rates/cny",
                  } as Record<string, string>
                )[code]
              : b.name === "Трансстройбанк"
                ? "https://www.transstroybank.ru/"
                : official[b.code],
        });
      }
    }
  }
  return [...rows.values()];
}
export function flip(from: string, to: string, amount: string) {
  return { from: to, to: from, amount };
}
export function variants(o: ExchangeOffer): ExchangeOffer[] {
  if (o.code !== "USD" || o.mode === "cashless" || !o.seriesNote) return [o];
  const terms = o.banknoteTerms;
  const old: ExchangeOffer = { ...o, buySeries: "old", sellSeries: "old" };
  if (o.seriesNote === "old") return [old];
  const b = terms?.buyNew,
    s = terms?.saleNew;
  if (o.seriesNote === "new" || o.seriesNote === "both") {
    const result: ExchangeOffer[] = o.seriesNote === "both" ? [old] : [];
    if (typeof b === "number" && typeof s === "number" && b > 0 && s >= b) {
      if (
        o.seriesNote === "both" &&
        o.buy === b &&
        o.sell === s &&
        !terms?.feeKind &&
        terms?.newFee == null
      )
        return [{ ...o, buySeries: "any", sellSeries: "any" }];
      result.push({
        ...o,
        source: o.source + ":new",
        buy: b,
        sell: s,
        buySeries: "new",
        sellSeries: "new",
        restricted: o.restricted || !!terms?.feeKind || terms?.newFee != null,
      });
    }
    if (result.length) return result;
  }
  return [o];
}
export function compareCash(
  rows: ExchangeOffer[],
  from: string,
  to: string,
  amount: number,
  now = Date.now(),
  options?: { mode: "cash" | "cashless"; bank?: string; series: SeriesUSD; denomination?: string },
) {
  if (!Number.isFinite(amount) || amount <= 0 || from === to || ![from, to].includes("RUB"))
    return { ranked: [], other: [] };
  const purchase = from === "RUB",
    code = purchase ? to : from;
  const all = rows
    .flatMap(variants)
    .filter((o) => o.code === code && o.buy > 0 && o.sell >= o.buy && Number.isFinite(o.sell))
    .map((raw) => {
      // The sell threshold is denominated in RUB for a fixed RUB input.
      const buyTier = raw.buyTiers
        ?.slice()
        .reverse()
        .find((t) => t.from <= amount);
      const sellTier = raw.sellTiers
        ?.slice()
        .reverse()
        .find((t) => t.reverse <= amount);
      const o = {
        ...raw,
        buy: purchase ? raw.buy : (buyTier?.rate ?? raw.buy),
        sell: purchase ? (sellTier?.rate ?? raw.sell) : raw.sell,
      };
      const threshold = purchase ? sellTier?.reverse : buyTier?.from;
      const mode = o.mode ?? (o.branch ? "cash" : o.online ? "cashless" : undefined);
      const series = (purchase ? o.sellSeries : o.buySeries) ?? "unknown";
      const usd = mode === "cash" && code === "USD";
      const stamp = Date.parse(o.quotedAt ?? o.receivedAt);
      const stale = !Number.isFinite(stamp) || now - stamp > 3600000 || stamp > now + 60000;
      const { gross, net, commission, feeCurrency } = proceeds(o, purchase, amount);
      const reference = o.limitCurrency ?? from;
      const base = reference === from ? amount : reference === to ? net : null;
      const excluded =
        base == null || (o.min != null && base < o.min) || (o.max != null && base > o.max);
      const reason =
        usd && series === "unknown"
          ? "Уточните образец банкнот в банке"
          : stale
            ? "Курс устарел"
            : o.restricted
              ? "Особые условия"
              : net == null
                ? "Комиссия не определена"
                : net <= 0 || excluded || !Number.isFinite(net)
                  ? "Вне лимита"
                  : null;
      return {
        ...o,
        threshold,
        mode,
        series,
        stale,
        net,
        gross,
        reason,
        commission,
        feeCurrency,
        spent: amount,
        feeRub:
          commission == null
            ? null
            : commission * (feeCurrency === "RUB" ? 1 : purchase ? o.sell : o.buy),
      };
    })
    .filter(
      (o) =>
        !options ||
        (o.mode === options.mode &&
          (!options.bank || o.bank === options.bank) &&
          (o.mode === "cashless" ||
            ((!options.denomination || o.denomination === options.denomination) &&
              (code !== "USD" ||
                options.series === "any" ||
                o.series === options.series ||
                o.series === "any")))),
    )
    .sort(
      (a, b) =>
        Number(a.stale) - Number(b.stale) ||
        Number(!!a.reason) - Number(!!b.reason) ||
        (b.net ?? -1) - (a.net ?? -1) ||
        Date.parse(b.quotedAt ?? b.receivedAt) - Date.parse(a.quotedAt ?? a.receivedAt),
    );
  const used = new Set<string>();
  const ranked = all
    .filter((o) => !o.reason)
    .sort((a, b) => b.net! - a.net!)
    .filter((o) => {
      if (used.has(o.bank)) return false;
      used.add(o.bank);
      return true;
    });
  const other = all
    .filter((o) => o.reason && !used.has(o.bank))
    .filter((o) => {
      if (used.has(o.bank)) return false;
      used.add(o.bank);
      return true;
    });
  function group(x: (typeof all)[number]) {
    const alternatives = all.filter(
      (y) =>
        x.mode === "cash" &&
        code === "USD" &&
        y.bank === x.bank &&
        y.series !== x.series &&
        y.series !== "unknown" &&
        !y.stale,
    );
    return {
      ...x,
      alternatives: alternatives.filter(
        (v, i) => alternatives.findIndex((a) => a.series === v.series) === i,
      ),
    };
  }
  return { ranked: ranked.map(group), other: other.map(group) };
}

// Fee is charged on the transaction principal, in the documented currency.
function proceeds(o: ExchangeOffer, purchase: boolean, amount: number) {
  const rate = purchase ? o.sell : o.buy,
    gross = purchase ? amount / rate : amount * rate;
  const feeCurrency = o.feeCurrency ?? "RUB",
    fixed = o.feeFixed ?? o.feeFixedRub ?? 0,
    pct = o.feePct;
  const min = o.feeMin ?? 0,
    max = o.feeMax ?? Infinity;
  if (
    pct == null ||
    !Number.isFinite(pct) ||
    pct < 0 ||
    pct >= 100 ||
    !Number.isFinite(fixed) ||
    fixed < 0 ||
    min < 0 ||
    max < min ||
    !["RUB", o.code].includes(feeCurrency)
  )
    return { net: null, gross, commission: null, feeCurrency };
  const charge = (base: number) => {
    const v = Math.min(max, Math.max(min, (base * pct) / 100 + fixed));
    return o.feeRounding === "up"
      ? Math.ceil(v * 100 - 1e-8) / 100
      : o.feeRounding === "down"
        ? Math.floor(v * 100 + 1e-8) / 100
        : Math.round((v + 1e-10) * 100) / 100;
  };
  if (feeCurrency === (purchase ? "RUB" : o.code)) {
    const exact = Math.max(
      amount - max,
      Math.min(amount - min, (amount - fixed) / (1 + pct / 100)),
    );
    if (o.feeRounding == null && min === 0 && max === Infinity)
      return {
        net: purchase ? exact / rate : exact * rate,
        gross,
        commission: amount - exact,
        feeCurrency,
      };
    let a = 0,
      b = Math.floor(amount * 100 + 1e-8);
    while (a < b) {
      const k = Math.ceil((a + b) / 2);
      if (k / 100 + charge(k / 100) <= amount + 1e-8) a = k;
      else b = k - 1;
    }
    return {
      net: purchase ? a / 100 / rate : (a / 100) * rate,
      gross,
      commission: charge(a / 100),
      feeCurrency,
    };
  }
  const commission = charge(gross);
  return { net: gross - commission, gross, commission, feeCurrency };
}
export function reverseCash(
  rows: ExchangeOffer[],
  from: string,
  to: string,
  target: number,
  now: number,
  options: { mode: "cash"; series: SeriesUSD; bank?: string },
) {
  const empty = compareCash([], from, to, 0, now, options);
  if (!Number.isFinite(target) || target <= 0 || target > 1e10) return empty;
  const out: typeof empty.ranked = [];
  const other: typeof empty.other = [];
  for (const offer of rows.filter(
    (o) => o.code === (from === "RUB" ? to : from) && (!options.bank || o.bank === options.bank),
  )) {
    const step = offer.inputStep ?? 0.01;
    if (!Number.isFinite(step) || step < 0.01) continue;
    const thresholds = [
      ...new Set([
        0,
        ...(from === "RUB"
          ? (offer.sellTiers?.map((t) => t.reverse) ?? [])
          : (offer.buyTiers?.map((t) => t.from) ?? [])),
      ]),
    ].sort((a, b) => a - b);
    const preview = compareCash([offer], from, to, target, now, options);
    for (const [i, v] of thresholds.entries()) {
      let lo = Math.max(1, Math.ceil(v / step - 1e-8)),
        hi = Math.min(1e14, Math.ceil((thresholds[i + 1] ?? Infinity) / step - 1e-8) - 1);
      const ref = offer.limitCurrency ?? from;
      if (ref === from) {
        lo = Math.max(lo, Math.ceil((offer.min ?? 0) / step - 1e-8));
        hi = Math.min(hi, Math.floor((offer.max ?? Infinity) / step + 1e-8));
      }
      const needed = ref === to ? Math.max(target, offer.min ?? 0) : target;
      if (lo > hi) continue;
      const check = (units: number, bounds = false) =>
        compareCash(
          [bounds ? offer : { ...offer, min: undefined, max: undefined }],
          from,
          to,
          Math.round(units * step * 100) / 100,
          now,
          options,
        ).ranked[0];
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2),
          result = check(mid);
        if (result && (result.net ?? 0) + 1e-8 >= needed) hi = mid;
        else lo = mid + 1;
      }
      const candidate = check(lo, true);
      if (candidate && candidate.net! + 1e-8 >= target) out.push(candidate);
    }
    other.push(...preview.other);
  }
  const seen = new Set<string>();
  const unique = (o: { bank: string }) => !seen.has(o.bank) && !!seen.add(o.bank);
  return {
    ranked: out.sort((a, b) => a.spent - b.spent).filter(unique),
    other: other.filter(unique),
  };
}
