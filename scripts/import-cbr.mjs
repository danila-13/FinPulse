import { runImport } from "./report-store.mjs";
import { readDbf } from "./cbr-dbf.mjs";
import { readFileSync, statSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { strict as assert } from "node:assert";
const dir = ".local/cbr/",
  root = "https://www.cbr.ru/";
import { readdirSync } from "node:fs";
const { banks: directory } = JSON.parse(readFileSync("scripts/bank-registry.json"));
const ids = directory.map((x) => x.reg);
const registry = new Map(directory.map((x) => [x.reg, x.ogrn]));
const reports = [],
  files = {};
const pins = JSON.parse(readFileSync("scripts/cbr-archive-hashes.json"));
const dates = readdirSync(dir)
  .flatMap((f) => f.match(/^123-(20\d{2}(?:01|04|07|10)01)\.rar$/)?.slice(1) ?? [])
  .filter((d) => ["101", "102", "135"].every((f) => existsSync(dir + f + "-" + d + ".rar")))
  .sort()
  .reverse();
assert(dates.length > 0);

function evidence(file, url) {
  const raw = readFileSync(dir + file);
  const sha256 = createHash("sha256").update(raw).digest("hex");
  const expected =
    pins[file] ??
    (existsSync(dir + file + ".sha256")
      ? readFileSync(dir + file + ".sha256", "utf8").trim()
      : null);
  if (expected) assert.equal(sha256, expected, "Checksum mismatch " + file);
  else throw Error("Missing checksum " + file);
  files[file] = sha256;
  return {
    url,
    received: statSync(dir + file).mtime.toISOString(),
    published: null,
    sha256,
  };
}
function table(form, dt) {
  const file = form + "-" + dt + ".rar";
  const meta = evidence(file, root + "vfs/credit/forms/" + file);
  const names = execFileSync("tar", ["-tf", dir + file], { encoding: "utf8" })
    .trim()
    .split(/\s+/);
  function load(re) {
    const found = names.filter((n) => re.test(n));
    assert.equal(found.length, 1, file);
    assert.match(found[0], /^[a-zA-Z0-9_]+\.dbf$/i);
    const index = new Map();
    for (const r of readDbf(file, found[0])) {
      if (!ids.includes(r.REGN)) continue;
      if (!index.has(r.REGN)) index.set(r.REGN, []);
      index.get(r.REGN).push(r);
    }
    return (id) => index.get(id) ?? [];
  }
  return { meta, load };
}
function single(rows) {
  return rows.length === 1 ? rows[0] : undefined;
}
function number(v) {
  return typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : null;
}
function balance(id, dt) {
  const ym = dt.slice(0, 6),
    file = "806-" + ym + "-" + id + ".html";
  if (!existsSync(dir + file)) return null;
  const html = readFileSync(dir + file, "utf8");
  const date = "1." + ym.slice(4) + "." + ym.slice(0, 4);
  if (
    !html.includes("публикуемая форма) на " + date) ||
    !html.includes("Данные за отчетный период, тыс. руб") ||
    html.match(
      /Регистрационный номер \(порядковый номер\)<\/div>\s*<div[^>]*>(\d+)<\/div>/,
    )?.[1] !== id
  )
    return null;
  const cells = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) =>
    [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((v) =>
      v[1].replace(/<[^>]*>/g, "").trim(),
    ),
  );
  function field(title) {
    const row = single(cells.filter((a) => a[1] === title));
    return [3, 4].map((i) => number(row?.[i]?.replace(/\s/g, "")));
  }
  const [assets, openingAssets] = field("Всего активов"),
    [equity, openingEquity] = field("Всего источников собственных средств"),
    [liabilities, openingLiabilities] = field("Всего обязательств");
  if (!(
    assets > 0 &&
    equity != null &&
    liabilities != null &&
    Math.abs(assets - equity - liabilities) <= 1
  ))
    return null;
  return {
    assets,
    equity,
    liabilities,
    openingAssets,
    openingEquity,
    openingLiabilities,
    meta: evidence(
      file,
      root + "banking_sector/credit/coinfo/f806/1904/?dt=" + ym + "&regnum=" + id,
    ),
  };
}
function collect() {
  for (const dt of dates) {
    const capital = table("123", dt),
      norms = table("135", dt),
      earnings = table("102", dt),
      ledger = table("101", dt);
    const identity = capital.load(/_123B\.dbf/i),
      amounts = capital.load(/_123D\.dbf/i);
    const banks = norms.load(/_135B\.dbf/i),
      ratios = norms.load(/_135_3\.dbf/i),
      results = earnings.load(/_P1\.dbf/i),
      accounts = ledger.load(/B1\.dbf/i);
    for (const id of ids) {
      const org = single(identity(id));
      if (!org || org.DT !== dt || !/^\d{13}$/.test(org.OGRN)) continue;
      if (org.OGRN !== registry.get(id)) continue;
      const period = new Date(Date.UTC(+dt.slice(0, 4), +dt.slice(4, 6) - 1, 0))
        .toISOString()
        .slice(0, 10);
      const metrics = {},
        proof = {};
      function put(k, value, form, unit, field) {
        if (!Number.isFinite(value)) return;
        metrics[k] = value;
        proof[k] = { ...form.meta, unit, field, period };
      }
      const rub = "тыс. ₽";
      put(
        "regCapital",
        number(single(amounts(id).filter((x) => x.C1 === "000"))?.C3),
        capital,
        rub,
        "123 · 000",
      );
      const check = single(banks(id));
      if (check?.DT === dt && check.OGRN === org.OGRN)
        for (const [code, k] of Object.entries({
          "Н1.0": "capitalRatio",
          "Н1.1": "coreRatio",
          "Н1.2": "tierOne",
          Н2: "instant",
          Н3: "current",
          Н4: "longTerm",
        }))
          put(
            k,
            number(single(ratios(id).filter((x) => x.C1_3 === code))?.C2_3),
            norms,
            "%",
            "135 · " + code,
          );
      const net = (code) =>
        number(single(results(id).filter((x) => x.DT === dt && x.CODE === code))?.SIM_ITOGO);
      const positive = net("61101"),
        loss = net("61102");
      if (positive > 0 && (loss == null || loss === 0))
        put("profit", positive, earnings, rub, "102 · 61101, прибыль с начала года");
      else if (loss > 0 && (positive == null || positive === 0))
        put("profit", -loss, earnings, rub, "102 · 61102, убыток с начала года");
      else if (positive === 0 && loss === 0)
        put("profit", 0, earnings, rub, "102 · 61101 и 61102 нулевые");
      for (const [flag, key] of [
        ["1", "overdue"],
        ["2", "reserves"],
      ]) {
        const r = single(
          accounts(id).filter(
            (x) => x.DT === dt && x.PLAN === "А" && x.NUM_SC === "458" && x.A_P === flag,
          ),
        );
        put(key, number(r?.IITG), ledger, rub, "101 · 458, " + (flag === "1" ? "актив" : "пассив"));
      }
      const b = balance(id, dt);
      if (b) {
        if (
          dt === "20250101" &&
          b.openingAssets > 0 &&
          b.openingEquity != null &&
          b.openingLiabilities != null &&
          Math.abs(b.openingAssets - b.openingEquity - b.openingLiabilities) <= 1 &&
          !dates.includes("20240101")
        ) {
          const previous = {
            assets: b.openingAssets,
            equity: b.openingEquity,
            liabilities: b.openingLiabilities,
          };
          const day = "2023-12-31";
          reports.push({
            id,
            period: day,
            metrics: previous,
            proof: Object.fromEntries(
              Object.keys(previous).map((k) => [
                k,
                {
                  ...b.meta,
                  unit: rub,
                  period: day,
                  field: "806 · сравнительная колонка за предыдущий отчётный год",
                },
              ]),
            ),
          });
        }
        for (const k of ["assets", "equity", "liabilities", "openingAssets", "openingEquity"])
          put(
            k,
            b[k],
            b,
            rub,
            "806 · " + (k.startsWith("opening") ? "начало года" : "отчётная дата"),
          );
        for (const [k, v, opening] of [
          ["roa", b.assets, b.openingAssets],
          ["roe", b.equity, b.openingEquity],
        ]) {
          if (metrics.profit != null && opening > 0 && v > 0) {
            put(
              k,
              (200 * metrics.profit) / (opening + v),
              b,
              "%",
              "Расчёт по 102 и 806 за период, без годового пересчёта",
            );
            proof[k].profitSource = earnings.meta.url;
          }
        }
      }
      if (Object.keys(metrics).length) reports.push({ id, period, metrics, proof });
    }
  }

  const text = readFileSync("scripts/bank-disclosures.json", "utf8").replaceAll("\r\n", "\n");
  const sha256 = createHash("sha256").update(text).digest("hex");
  assert.equal(sha256, "19c4f27dc0552346f6023f67152ef217dbe68902bed162515cfea734669192c8");
  files["bank-disclosures.json"] = sha256;
  const { received, rows } = JSON.parse(text);
  for (const r of rows) {
    assert.equal(registry.get(r.id), r.ogrn);
    const { assets, equity, liabilities } = r.metrics;
    if (equity != null) assert.equal(assets, equity + liabilities);
    const proof = Object.fromEntries(
      Object.keys(r.metrics).map((key) => [
        key,
        {
          received,
          published: null,
          sha256,
          unit: r.unit,
          url: r.url,
          period: r.period,
          field:
            key === "profit"
              ? "Финансовые результаты · строка 26"
              : (r.label ?? "Баланс · " + r.period),
        },
      ]),
    );
    reports.push({ ...r, proof });
  }
  assert.equal(registry.size, ids.length);
  console.log("banks", registry.size, "reports", reports.length);
  for (const date of new Set(reports.map((x) => x.period))) {
    const a = reports.filter((x) => x.period === date);
    console.log(
      date,
      ...["regCapital", "capitalRatio", "current", "profit", "overdue", "assets", "roe"].map(
        (k) => k + "=" + a.filter((x) => x.metrics[k] != null).length,
      ),
    );
  }
}
await runImport(
  collect,
  registry,
  reports,
  files,
  process.argv.includes("--apply"),
  process.argv.includes("--accept-revisions"),
);
