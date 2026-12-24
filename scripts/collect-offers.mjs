import fs from "node:fs";
import { createHash } from "node:crypto";
import { listings } from "../src/lib/finpulse/listings.ts";
import { fetchText, extractStructuredProducts } from "../src/lib/finpulse/ingest.server.ts";
import pg from "pg";
import { localDatabase } from "./local-db.mjs";
const c = new pg.Client(localDatabase());
await c.connect();
const dir = ".local/expansion/";
fs.mkdirSync(dir, { recursive: true });
try {
  for (const k of ["deposit", "savings", "loan", "mortgage"]) {
    if (process.argv[2] && process.argv[2] !== k) continue;
    if (!(await c.query("select pg_try_advisory_lock(8181,hashtext($1)) ok", [k])).rows[0].ok)
      throw Error("busy " + k);
    const proof = {};
    const result = await listings(
      k,
      async (url) => {
        const path = dir + createHash("sha256").update(url).digest("hex") + ".html";
        if (!fs.existsSync(path) || Date.now() - fs.statSync(path).mtimeMs > 3600000) {
          await new Promise((r) => setTimeout(r, 950));
          const text = await fetchText(url, 14000);
          if (!text.includes("application/ld+json"))
            throw Error(/captcha/i.test(text) ? "captcha" : "no JSON-LD");
          fs.writeFileSync(path, text);
        }
        const text = fs.readFileSync(path, "utf8");
        proof[url] = {
          date: fs.statSync(path).mtime.toISOString(),
          sha256: createHash("sha256").update(text).digest("hex"),
        };
        return text;
      },
      extractStructuredProducts,
    );
    fs.writeFileSync(dir + k + "-batch.json", JSON.stringify({ ...result, proof }));
    console.log(
      k,
      result.products.length,
      result.visited.length,
      result.failures.length,
      result.failures.slice(0, 2),
    );
    if (result.failures.some((e) => /HTTP (403|429)|captcha/i.test(e))) break;
  }
} finally {
  await c.end();
}
