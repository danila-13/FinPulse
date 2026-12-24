import { createHash } from "node:crypto";
import fs from "node:fs";
import pg from "pg";
import { localDatabase } from "./local-db.mjs";
import { fetchText, extractStructuredProducts } from "../src/lib/finpulse/ingest.server.ts";
const dir = ".local/expansion/",
  hash = (x) => createHash("sha256").update(x).digest("hex");
const c = new pg.Client(localDatabase());
await c.connect();
try {
  for (const cat of ["deposit", "savings"])
    if (!(await c.query("select pg_try_advisory_lock(8181,hashtext($1)) ok", [cat])).rows[0].ok)
      throw Error("busy");
  const pages = new Set();
  for (const f of fs
    .readdirSync(dir)
    .filter((x) => x.endsWith(".html") && !x.startsWith("review"))) {
    for (const [, slug] of fs
      .readFileSync(dir + f, "utf8")
      .matchAll(/href="\/products\/deposits\/([a-z0-9_-]+)\/"/g))
      if (!["catalogue", "search", "calculator", "deposit", "currency", "rating"].includes(slug))
        pages.add("https://www.banki.ru/products/deposits/" + slug + "/");
  }
  const result = { proof: {}, failures: [], products: [] };
  for (const url of pages) {
    const path = dir + hash(url) + ".html";
    try {
      if (!fs.existsSync(path) || Date.now() - fs.statSync(path).mtimeMs > 18 * 3600000) {
        await new Promise((r) => setTimeout(r, 1050));
        const html = await fetchText(url, 9000);
        if (!html.includes("application/ld+json"))
          throw Error(/captcha/i.test(html) ? "captcha" : "no JSON-LD");
        fs.writeFileSync(path, html);
      }
      const s = fs.readFileSync(path, "utf8");
      result.proof[url] = { date: fs.statSync(path).mtime.toISOString(), sha256: hash(s) };
      const rows = extractStructuredProducts(s, "deposit", url);
      for (const p of rows)
        if (
          /^https:\/\/www\.banki\.ru\/products\/deposits\/deposit\/\d+\/$/.test(p.sourceUrl) &&
          !result.products.some((x) => x.sourceUrl === p.sourceUrl)
        )
          result.products.push(p);
    } catch (e) {
      result.failures.push([url, e.message]);
      if (/HTTP (403|429)|captcha/i.test(e.message)) break;
    }
  }
  fs.writeFileSync(dir + "supplement.json", JSON.stringify(result));
  console.log(Object.keys(result.proof).length, result.failures.length, result.products.length);
} finally {
  await c.end();
}
