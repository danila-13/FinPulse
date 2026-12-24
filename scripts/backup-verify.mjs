import fs from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import pg from "pg";
import { localDatabase } from "./local-db.mjs";
const docker = (...a) =>
  execFileSync("docker", ["exec", "-i", "finpulse-updated-postgres", ...a], { maxBuffer: 512e6 });
const hash = (s) => createHash("sha256").update(s).digest("hex");
const save = (file, x) => fs.writeFileSync(dir + file, JSON.stringify(x, null, 2));
async function client(db) {
  const c = new pg.Client(localDatabase("admin", db));
  await c.connect();
  return c;
}
import path from "node:path";
import os from "node:os";
const base = path.join(os.homedir(), "FinPulse-backups");
const db = "finpulse_live",
  action = process.argv[2] || "backup";
const now = new Date(Date.now() + 10800000)
  .toISOString()
  .slice(0, 19)
  .replaceAll(":", "")
  .replace("T", "_");
let root, dir;
const qi = (s) => '"' + s.replaceAll('"', '""') + '"';
async function scan(c) {
  const q = async (t) => (await c.query(t)).rows;
  await c.query("set timezone='UTC'");
  const migrations = (await q("select name from _migrations order by name")).map((r) => r.name);
  const tables = {},
    sequences = {};
  const names = (
    await q(
      "select tablename from pg_tables where schemaname='public' order by tablename collate \"C\"",
    )
  ).map((r) => r.tablename);
  const fks = await q(
    "select conrelid::regclass::text as t,confrelid::regclass::text as p,conname,convalidated from pg_constraint where contype='f' and connamespace='public'::regnamespace order by conname collate \"C\"",
  );
  assert(fks.every((x) => x.convalidated));
  while (names.length) {
    const n = names.shift(),
      t = qi(n);
    const rows = (
      await q(
        "select to_jsonb(r)::text as j from " +
          t +
          ' r order by 1 collate "C"'.replace("1 ", "to_jsonb(r)::text "),
      )
    ).map((r) => r.j);
    tables[n] = { count: rows.length, sha256: hash(rows.join("\n")) };
  }
  for (const { sequencename: s } of await q(
    "select sequencename from pg_sequences where schemaname='public'",
  )) {
    const [v] = await q("select last_value::text,is_called from " + qi(s));
    sequences[s] = v;
  }
  const indexes = (
    await q(
      "select indexname from pg_indexes where schemaname='public' order by indexname collate \"C\"",
    )
  ).map((r) => r.indexname);
  return { tables, sequences, fks, migrations, indexes };
}
async function dump(db) {
  const c = await client(db);
  try {
    // nextval is not versioned by pg_export_snapshot. Keep writers off the
    // owning tables until both dumps and the sequence read have finished.
    const owners = (
      await c.query(
        "select distinct table_name from information_schema.columns where table_schema='public' and (column_default like 'nextval%' or is_identity='YES') order by table_name",
      )
    ).rows;
    await c.query("begin isolation level repeatable read");
    await c.query("set local lock_timeout='8s'");
    if (owners.length)
      await c.query(
        "lock table " +
          owners.map((r) => "public." + qi(r.table_name)).join(",") +
          " in share mode",
      );
    const snap = (await c.query("select pg_export_snapshot() s")).rows[0].s;
    for (const [suffix, args] of [
      ["sql", []],
      ["dump", ["-Fc"]],
      ["schema", ["-s"]],
    ]) {
      const data = docker(
        "pg_dump",
        "-U",
        "finpulse_app",
        "--snapshot=" + snap,
        "--no-owner",
        "--no-acl",
        ...args,
        db,
      );
      assert(data.length > 0);
      fs.writeFileSync(dir + db + "." + suffix, data);
    }
    const data = await scan(c);
    save(db + ".json", data);
    await c.query("commit");
    return data;
  } finally {
    await c.end();
  }
}
async function restore(db, name, custom) {
  const a = await client("postgres");
  try {
    await a.query("create database " + name + " template template0");
  } finally {
    await a.end();
  }
  const c = await client(name);
  try {
    if (custom)
      execFileSync(
        "docker",
        [
          "exec",
          "-i",
          "finpulse-updated-postgres",
          "pg_restore",
          "-U",
          "finpulse_app",
          "--exit-on-error",
          "--no-owner",
          "--no-acl",
          "-d",
          name,
        ],
        { input: fs.readFileSync(dir + db + ".dump") },
      );
    else throw Error("Expected custom dump");
    const actual = await scan(c);
    const expected = JSON.parse(fs.readFileSync(dir + db + ".json"));
    assert.deepEqual(actual, expected);
    for (const { t, k, s } of (
      await c.query(
        "select table_name t,column_name k,pg_get_serial_sequence(quote_ident(table_name),column_name) s from information_schema.columns where table_schema='public' and (column_default like 'nextval%' or is_identity='YES')",
      )
    ).rows) {
      const r = (await c.query("select max(" + qi(k) + ")::text v from " + qi(t))).rows[0];
      const seq = actual.sequences[s.split(".").pop()];
      assert(seq && (!r.v || BigInt(seq.last_value) + (seq.is_called ? 1n : 0n) > BigInt(r.v)), t);
    }
    console.log(name, "verified", Object.keys(actual.tables).length);
  } finally {
    await c.end();
  }
}

function privateDir(d) {
  fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  if (process.platform === "win32") {
    const user = execFileSync("whoami", [], { encoding: "utf8" }).trim();
    execFileSync("icacls", [d, "/inheritance:r", "/grant:r", user + ":(OI)(CI)F"]);
  }
}
function fingerprints() {
  return Object.fromEntries(
    ["sql", "dump", "schema", "json"].map((ext) => {
      const f = db + "." + ext,
        data = fs.readFileSync(dir + f);
      assert(data.length > 0);
      return [f, { size: data.length, sha256: hash(data) }];
    }),
  );
}
async function main() {
  const lock = await client("postgres");
  try {
    if (!(await lock.query("select pg_try_advisory_lock(8181002) ok")).rows[0].ok)
      throw Error("Backup in progress");
    privateDir(base);
    const list = fs
      .readdirSync(base)
      .filter((x) => x.endsWith("_postgres") && fs.existsSync(path.join(base, x, "manifest.json")))
      .sort();
    if (action === "daily" && list.at(-1)?.startsWith(now.slice(0, 10))) return;
    const create = ["backup", "daily"].includes(action);
    root = create
      ? path.join(base, now + "_" + process.pid + "_postgres")
      : path.resolve(process.argv[3] || path.join(base, list.at(-1) || ""));
    dir = root + "/database/";
    if (create) {
      privateDir(root);
      fs.mkdirSync(dir);
      await dump(db);
    }
    const files = fingerprints();
    if (!create)
      assert.deepEqual(files, JSON.parse(fs.readFileSync(root + "/manifest.json")).files);
    const test = "fp_recovery_" + Date.now();
    await restore(db, test, true);
    if (action !== "restore") await lock.query("drop database " + test);
    if (create) {
      const snapshot = JSON.parse(fs.readFileSync(dir + db + ".json"));
      fs.writeFileSync(
        root + "/verification.txt",
        "PostgreSQL restore OK. SHA-256, validated FKs, sequences, indexes and migration ledger match.\n" +
          Object.entries(snapshot.tables)
            .map(([n, v]) => n + " " + v.count + " " + v.sha256)
            .join("\n"),
      );
      fs.writeFileSync(
        root + "/manifest.json",
        JSON.stringify({ files, test, verified: true, snapshot }, null, 2),
      );
    }
    console.log(root);
  } finally {
    await lock.end();
  }
}
main().catch((e) => {
  console.error("Backup failed", e.code || e.message.slice(0, 160));
  process.exitCode = 1;
});
