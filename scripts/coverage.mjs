import fs from "node:fs";
import pg from "pg";
import { localDatabase } from "./local-db.mjs";
import { family } from "../src/lib/finpulse/matching.ts";
import { eligible as schedule } from "../src/lib/finpulse/calculations.ts";
import { evaluate, score11 } from "../src/lib/finpulse/advisor.ts";
import { evidence } from "../src/lib/finpulse/evidence.ts";
import { tags } from "../src/lib/finpulse/filters.ts";
const phase = process.argv[2] || "current";
process.env.DATABASE_URL = localDatabase();
const { loadDashboard } = await import("../src/lib/finpulse/dashboard.server.ts");
const d = await loadDashboard(process.argv.includes("--record"), phase === "raw");
const c = new pg.Client(process.env.DATABASE_URL);
await c.connect();
const banks = d.directory.filter((b) => b.status === "Действующая");
const active = new Map(banks.map((b) => [b.id, b]));
const rows = d.banks.map((p) => {
  const status = evidence(p),
    b = active.get(p.bankKey),
    prof = d.profiles[p.bankKey],
    v = evaluate(p);
  const level =
    status === "official" ? "A" : status === "banki" ? "B" : status === "stale" ? "D" : "C";
  const calc = ["loan", "mortgage"].includes(p.kind)
    ? schedule(p, p.minAmount, p.termMonths, false)
    : v.gain != null;
  const reasons = [];
  if (status === "aggregator" && p.sourceId === "banki-products") reasons.push(1);
  if (!p.sourceUrl || !p.sourceUrl.startsWith("https://")) reasons.push(2);
  if (p.rateMin == null || p.conditions?.aprOnly) reasons.push(3);
  if (p.kind !== "savings" && !p.termDays && !p.termMonths) reasons.push(4);
  if (p.minAmount == null) reasons.push(5);
  if (
    p.conditions?.review ||
    (!calc && p.kind === "deposit" && !p.conditions?.capitalization) ||
    (p.kind === "savings" && !p.conditions?.basis)
  )
    reasons.push(6);
  if (status === "conflict") reasons.push(7);
  if (status === "stale") reasons.push(8);
  if (p.conditions?.aprOnly) reasons.push(9);
  if (!b) reasons.push(10);
  if (!reasons.length && level === "C") reasons.push(11);
  return {
    key: p.productKey,
    purpose: tags(p).purpose,
    official: p.links?.official,
    bank: p.bankName,
    reg: b?.reg ?? null,
    kind: p.kind,
    name: p.productName,
    family: family(p),
    rate: [p.rateMin, p.rateMax],
    term: [p.termDays, p.termDaysMax, p.termMonths, p.termMonthsMax],
    amount: [p.minAmount, p.maxAmount],
    source: p.sourceId,
    url: p.sourceUrl,
    checked: p.updated,
    level,
    status,
    reasons,
    calc,
    advisor: v.gain != null && ["deposit", "savings"].includes(p.kind),
    score: score11(prof?.f.score ?? null, v.total),
    conditions: p.conditions,
  };
});
const count = (ps, f) => ps.filter(f).length,
  unique = (ps, f) => new Set(ps.map(f)).size;
function stats(ps) {
  const yes = ps.filter((x) => "AB".includes(x.level));
  return {
    n: ps.length,
    min: Math.ceil(ps.length * 0.7),
    confirmed: yes.length,
    A: count(ps, (x) => x.level === "A"),
    B: count(ps, (x) => x.level === "B"),
    families: unique(ps, (x) => x.family),
    verifiedFamilies: unique(yes, (x) => x.family),
    banks: unique(
      ps.filter((p) => p.reg),
      (p) => p.reg,
    ),
    calc: count(ps, (p) => p.calc),
    advisor: count(ps, (p) => p.advisor),
    score: count(ps, (p) => p.score != null),
  };
}
const summary = {
  total: stats(rows),
  ...Object.fromEntries(
    Object.entries(Object.groupBy(rows, (x) => x.kind)).map(([k, v]) => [k, stats(v)]),
  ),
  active: banks.length,
  preliminary: count(banks, (b) => d.profiles[b.id]?.f.preliminary != null),
  full: count(banks, (b) => d.profiles[b.id]?.bank != null),
  news: (await c.query("select count(*)::int n from news_items")).rows[0].n,
  reports: (await c.query("select count(*)::int n from bank_reports")).rows[0].n,
};
console.log(JSON.stringify(summary));
fs.mkdirSync(".local/expansion", { recursive: true });
fs.writeFileSync(
  ".local/expansion/" + phase + ".json",
  JSON.stringify({
    summary,
    rows,
    banks: banks.map((b) => ({
      name: b.name,
      reg: b.reg,
      site: b.site,
      gross: b.gross,
      fx: b.fxCount,
      period: d.profiles[b.id]?.reports.filter((r) => r.scope === "РСБУ · банк · ЦБ РФ").at(-1)
        ?.period,
      f: d.profiles[b.id]?.f,
    })),
  }),
  phase === "before" ? { flag: "wx" } : {},
);
await c.end();
