import type { Conditions } from "./types";

type Tariff = {
  bank: string;
  name: string;
  conditions: Conditions;
  months?: [number, number];
  min?: number;
  max?: number;
};
function months(raw: unknown) {
  const match = typeof raw === "string" && raw.match(/^([1-9]\d*)(m|y)$/);
  return match ? Number(match[1]) * (match[2] === "y" ? 12 : 1) : null;
}
export function tariffs(html: string) {
  const result = new Map<string, Tariff | null>();
  function put(url: string, t: Tariff) {
    result.set(url, result.has(url) ? null : t);
  }
  for (const [, raw] of html.matchAll(/data-module-options="([^"]+)"/g)) {
    if (!raw.includes("tariffsMap") && !raw.includes("productTypes")) continue;
    try {
      const obj = JSON.parse(raw.replaceAll("&quot;", '"').replaceAll("&amp;", "&"));
      for (const group of obj.offers?.items ?? []) {
        for (const x of group.items ?? []) {
          const meta = x.productInfo?.meta;
          if (x.productType !== "credit" || meta?.currency !== "RUB" || !meta.detailLink) continue;
          const label = x.data?.features?.find((f: { label: string }) => f.label === "ПСК")?.value;
          const apr =
            typeof label === "string" &&
            label.trim().match(/^(?:\d+(?:[.,]\d+)?\s*[-–—]\s*)?(\d+(?:[.,]\d+)?)\s*%$/);
          const start = months(meta.periodFromNotation),
            end = months(meta.periodToNotation);
          const restricted =
            meta.borrowerAgeMin > 0 ||
            meta.collaterals?.length > 0 ||
            /под залог/i.test(x.productName);
          put(meta.detailLink, {
            bank: x.partnerData?.name,
            name: x.productName,
            min: meta.rateMin,
            max: meta.rateMax,
            months: start && end && start <= end ? [start, end] : undefined,
            conditions: {
              apr: apr ? Number(apr[1].replace(",", ".")) : undefined,
              unrestricted: restricted ? false : undefined,
            },
          });
        }
      }
      for (const t of Object.values<any>(obj.initialResponse?.data?.tariffsMap ?? {})) {
        if (t.isGhostOffer || !t.cardDetailUrl) continue;
        const down = t.tariffTotalMinInitialFee;
        const programs = t.tariffSpecialPrograms;
        const valid =
          Array.isArray(programs) &&
          programs.length > 0 &&
          programs.every((v) => typeof v === "string" && v.trim() && v !== "не указано");
        put("https://www.banki.ru" + t.cardDetailUrl, {
          bank: t.bankName,
          name: t.tariffProductName,
          conditions: {
            downPct: typeof down === "number" && down >= 0 && down <= 100 ? down : undefined,
            openProgram: valid ? programs.every((v: string) => v === "без программ") : undefined,
          },
        });
      }
    } catch {
      continue;
    }
  }
  return result;
}
