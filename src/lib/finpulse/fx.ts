// Only explicit, single-bank tables with labelled RUB amounts.
export function bankRates(html: string) {
  const result = new Map<string, number>();
  const cells = (row: string) =>
    Array.from(row.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi), (m) =>
      m[1]
        .replace(/<[^>]*>/g, "")
        .replaceAll("&nbsp;", " ")
        .trim(),
    );
  for (const [, table] of html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)) {
    const [head, ...rows] = Array.from(table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi), (m) =>
      cells(m[1]),
    );
    if (!head) continue;
    const currency = head.findIndex((x) => /^Валюта$/i.test(x));
    const buy = head.findIndex((x) => /^Покупка[, ]+\s*(₽|RUB)$/i.test(x));
    const sell = head.findIndex((x) => /^Продажа[, ]+\s*(₽|RUB)$/i.test(x));
    if (Math.min(currency, buy, sell) < 0) continue;
    for (const row of rows) {
      const code = row[currency];
      if (
        !/^(USD|EUR|CNY)$/.test(code) ||
        ![row[buy], row[sell]].every((x) => /^\d+(?:[.,]\d+)?$/.test(x))
      )
        continue;
      const a = Number(row[buy].replace(",", ".")),
        b = Number(row[sell].replace(",", "."));
      if (a <= 0 || b < a) continue;
      if (result.has(code + "_BUY"))
        throw Error("Несколько наборов курсов без идентификатора банка");
      result.set(code + "_BUY", a);
      result.set(code + "_SELL", b);
    }
  }
  return result;
}

export function namedRates(html: string) {
  const found = new Map<
    string,
    { bank: string; code: string; buy: number; sell: number; feePct: number | null }
  >();
  for (const [table] of html.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)) {
    const rows = Array.from(table.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi), (m) => m[0]);
    const cells = (row: string) =>
      Array.from(row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi), (m) =>
        m[1]
          .replace(/<[^>]*>/g, "")
          .replaceAll("&nbsp;", " ")
          .trim(),
      );
    const head = cells(rows.shift() ?? "");
    const bankIndex = head.indexOf("Банк"),
      feeIndex = head.findIndex((x) => /^Комиссия,?\s*%$/i.test(x));
    if (bankIndex < 0) continue;
    for (const row of rows) {
      const values = cells(row),
        bank = values[bankIndex];
      if (!bank || head.length !== values.length) continue;
      const fee = values[feeIndex]?.replace(",", ".");
      const feePct = fee && /^\d+(\.\d+)?%?$/.test(fee) ? Number(fee.replace("%", "")) : null;
      const map = bankRates(
        "<table><tr>" + head.map((x) => "<th>" + x + "</th>").join("") + "</tr>" + row + "</table>",
      );
      for (const [key, buy] of map) {
        if (!key.endsWith("_BUY")) continue;
        const code = key.slice(0, 3),
          sell = map.get(code + "_SELL");
        if (!sell || !Number.isFinite(sell) || (feePct !== null && feePct > 100)) continue;
        if (found.has(bank + ":" + code)) throw Error("Несколько тарифов одного банка");
        found.set(bank + ":" + code, { bank, code, buy, sell, feePct });
      }
    }
  }
  return [...found.values()];
}
