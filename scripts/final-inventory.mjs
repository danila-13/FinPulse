import { localDatabase } from "./local-db.mjs";
import pg from "pg";
import { evidence, confirmed as trusted } from "../src/lib/finpulse/evidence.ts";
import { tags } from "../src/lib/finpulse/filters.ts";
import { family } from "../src/lib/finpulse/matching.ts";
import assert from "node:assert/strict";
process.env.DATABASE_URL = localDatabase("demo");
process.env.FINPULSE_DEMO_READONLY = "1";
const db = new pg.Client(process.env.DATABASE_URL);
await db.connect();
try {
  for (const sql of [
    "select 1 from public.user limit 0",
    "update bank_products set rate=rate where false",
  ]) {
    await assert.rejects(db.query(sql), (e) => ["42501", "25006"].includes(e.code));
  }
  const { loadDashboard } = await import("../src/lib/finpulse/dashboard.server.ts");
  const d = await loadDashboard();
  const confirmed = d.banks.filter((p) => trusted(p));
  const grouped = (ps) => new Set(ps.map(family)).size;
  const group = (ps, key) =>
    Object.fromEntries(
      Object.entries(Object.groupBy(ps, key)).map(([k, v]) => [k, [v.length, grouped(v)]]),
    );
  console.log({
    time: new Date().toISOString(),
    active: d.directory.filter((b) => b.status === "Действующая").length,
    products: d.banks.length,
    families: grouped(d.banks),
    byType: group(d.banks, (p) => p.kind),
    status: group(d.banks, evidenceWrapper),
    loans: group(
      d.banks.filter((p) => p.kind === "loan"),
      (p) => tags(p).purpose || "?",
    ),
    confirmed: group(confirmed, (p) => p.kind),
    verifiedBanks: new Set(confirmed.map((p) => p.bankKey)).size,
    links: d.banks.filter((p) => p.links?.official).length,
    scored: Object.values(d.profiles).filter((p) => p.bank != null).length,
    feed: d.news.length,
    cash: d.exchange.length,
    cashBanks: new Set(d.exchange.map((r) => r.bank)).size,
  });
  function evidenceWrapper(p) {
    return evidence(p);
  }
} finally {
  await db.end();
}
