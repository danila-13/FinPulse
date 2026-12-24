import type { ScrapedProduct } from "./bank-batch";
const root = "https://www.banki.ru/products/";
export async function listings(
  category: ScrapedProduct["kind"],
  read: (url: string) => Promise<string>,
  parse: (html: string, kind: ScrapedProduct["kind"], url: string) => ScrapedProduct[],
) {
  const base =
    root +
    {
      savings: "deposits/catalogue/nakopitelnyie_scheta",
      loan: "credits",
      mortgage: "hypothec",
      deposit: "deposits",
    }[category] +
    "/";
  const queue = [base];
  if (category === "loan") queue.push(root + "autocredits/");
  if (category === "deposit")
    for (const slug of [
      "vkladyi_na_god",
      "vkladyi_na_2_goda",
      "vklad_na_5_let",
      "vkladyi_na_mesyats",
      "vkladyi_na_3_mesyatsa",
      "vkladyi_na_6_mesyatsev",
      "vkladyi_pod_vyisokiy_protsent",
      "vkladyi_s_kapitalizatsiey",
      "popolnyaemyie_vkladyi",
      "pensionnyie_vkladyi",
      "vkladyi_v_rublyah",
    ])
      queue.push(base + "catalogue/" + slug + "/");
  const byUrl = new Map<string, ScrapedProduct>(),
    failures: string[] = [],
    visited: string[] = [];
  for (const url of queue) {
    if (visited.length >= 170) {
      failures.push("Лимит страниц");
      break;
    }
    visited.push(url);
    try {
      const html = await read(url);
      const items = parse(html, category === "savings" ? "deposit" : category, url).filter(
        (p) =>
          p.kind === category &&
          p.bankName !== "Банк не определён" &&
          p.sourceUrl.startsWith(root) &&
          /\/\d+\/$/.test(p.sourceUrl),
      );
      if (!items.length) {
        failures.push(url + " нет строк");
        continue;
      }
      for (const p of items) {
        const old = byUrl.get(p.sourceUrl);
        if (!old || (!old.termDays && !old.termMonths && (p.termDays || p.termMonths)))
          byUrl.set(p.sourceUrl, p);
      }
      for (const [, href] of html.matchAll(/href=["']([^"'<> ]{1,220})["']/gi)) {
        if (
          category === "deposit" &&
          /^\/products\/deposits\/[a-z0-9_-]+\/$/.test(href) &&
          !/(search|catalogue|calculator|deposit|rating)\/$/.test(href)
        ) {
          const page = new URL(href, url).href;
          if (!queue.includes(page)) queue.push(page);
        }
        if (
          !href.includes("page=") &&
          !href.includes("/bank/") &&
          !href.includes("refinansirovanie")
        )
          continue;
        const u = new URL(href, url),
          current = new URL(url);
        if (
          u.origin !== current.origin ||
          u.username ||
          u.password ||
          u.hash ||
          queue.includes(u.href)
        )
          continue;
        const next =
          u.pathname === current.pathname &&
          /^\?page=\d+$/.test(u.search) &&
          Number(u.searchParams.get("page")) === Number(current.searchParams.get("page") ?? 1) + 1;
        const savings =
          category === "savings" &&
          u.href.startsWith(base) &&
          /^bank\/[a-z0-9_-]+\/$/.test(u.href.slice(base.length));
        const refinance =
          category === "loan" &&
          url === base &&
          u.href === base + "catalogue/refinansirovanie_kredita/";
        if (next || savings || refinance) queue.push(u.href);
      }
    } catch (err) {
      failures.push(url + " " + String(err).slice(0, 85));
      if (/HTTP (403|429)|captcha/i.test(String(err))) break;
    }
  }
  return { products: [...byUrl.values()], failures, visited };
}
