import { readFile, mkdir, writeFile, stat, link, unlink } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
export const reportIndex = "https://www.cbr.ru/banking_sector/otchetnost-kreditnykh-organizaciy/";
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
export function available(index) {
  const entries = [
    ...index.matchAll(
      /href=["']\/vfs\/credit\/forms\/((101|102|123|135)-(20\d{2}(?:01|04|07|10)01)\.rar)["']/g,
    ),
  ];
  const names = new Set(entries.map((x) => x[1]));
  return [...new Set(entries.map((x) => x[3]))]
    .filter(
      (dt) =>
        dt >= "20240101" &&
        ["101", "102", "123", "135"].every((f) => names.has(f + "-" + dt + ".rar")),
    )
    .sort()
    .reverse();
}
export async function cacheReports(request = fetch) {
  const dir = ".local/cbr/";
  await mkdir(dir, { recursive: true });
  const pins = JSON.parse(await readFile("scripts/cbr-archive-hashes.json", "utf8"));
  const get = (url, headers = {}) =>
    request(url, { signal: AbortSignal.timeout(30000), redirect: "error", headers });
  const index = await get(reportIndex);
  assert(index.ok, "CBR index " + index.status);
  const dates = available(await index.text());
  assert(dates.length, "No complete quarters");
  console.log("Available quarters", dates);
  const check = process.argv.includes("--check");
  let errors = 0;
  async function save(file, url) {
    const path = dir + file;
    const previous = await stat(path).catch((e) => {
      if (e.code !== "ENOENT") throw e;
    });
    if (previous && !check) return;
    const headers = previous ? { "If-Modified-Since": previous.mtime.toUTCString() } : {};
    await new Promise((r) => setTimeout(r, 650));
    const res = await get(url, headers);
    if (res.status === 304 && previous) return;
    assert(res.ok, "HTTP " + res.status);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (file.endsWith(".rar")) assert(bytes.subarray(0, 4).toString() === "Rar!", "RAR expected");
    else assert(bytes.toString("utf8").includes("публикуемая форма) на "), "No public balance");
    const hash = digest(bytes);
    if (previous && digest(await readFile(path)) === hash) return;
    const changed = previous || (pins[file] && hash !== pins[file]);
    const target = changed ? path + "." + hash + ".candidate" : path;
    if (await stat(target).catch(() => null)) return;
    const tmp = target + "." + randomUUID() + ".part";
    await writeFile(tmp, bytes, { flag: "wx" });
    assert.equal(digest(await readFile(tmp)), hash);
    await writeFile(target + ".sha256", hash);
    await link(tmp, target);
    await unlink(tmp);
    console.log(changed ? "Review candidate" : "Saved", file, hash);
  }
  async function attempt(file, url) {
    try {
      await save(file, url);
    } catch (e) {
      console.error(file, e.cause?.code ?? e.message);
      errors++;
    }
  }
  for (const dt of dates)
    for (const f of ["123", "135", "102", "101"]) {
      const file = f + "-" + dt + ".rar";
      await attempt(file, new URL("/vfs/credit/forms/" + file, reportIndex));
    }
  const arg = process.argv.find((s) => s.startsWith("--balances="));
  if (arg) {
    const { banks } = JSON.parse(await readFile("scripts/bank-registry.json", "utf8"));
    const ids = arg.slice(11).split(",");
    assert(ids.every((id) => banks.some((b) => b.reg === id)));
    for (const dt of dates)
      for (const id of new Set(ids)) {
        const ym = dt.slice(0, 6);
        await attempt(
          "806-" + ym + "-" + id + ".html",
          "https://www.cbr.ru/banking_sector/credit/coinfo/f806/1904/?dt=" + ym + "&regnum=" + id,
        );
      }
  }
  if (errors) throw Error("Unavailable files: " + errors);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await cacheReports();
