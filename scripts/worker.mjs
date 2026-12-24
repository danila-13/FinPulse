import { slot, due } from "./schedule.mjs";
import { localDatabase } from "./local-db.mjs";
import pg from "pg";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
if (process.env.FINPULSE_DEMO_READONLY === "1") throw Error("Read only");
process.env.DATABASE_URL = localDatabase();
const { executeJob, prepareSources } = await import("../src/lib/finpulse/ingest.server.ts");
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 18 });
const run = async (file, ...args) => {
  const env = { ...process.env };
  delete env.DATABASE_URL;
  await promisify(execFile)(process.execPath, ["scripts/" + file + ".mjs", ...args], {
    env,
    windowsHide: true,
    timeout: 480000,
  });
};
async function perform(category, retry) {
  if (category === "backup") await run("backup-verify", "daily");
  else if (category === "directory") await run("sync-directory", "--apply");
  else if (category === "reports") {
    await run("fetch-cbr");
    await run("import-cbr", "--apply");
  } else return executeJob(category, retry);
  return [{ id: category, ok: true }];
}
async function tick(category, manual = false) {
  const c = await pool.connect();
  try {
    if (
      !(await c.query("select pg_try_advisory_lock(8181,hashtext($1)) ok", [category])).rows[0].ok
    )
      return;
    const job = (await c.query("select * from fp_jobs where category=$1", [category])).rows[0];
    const now = Date.now(),
      at = slot(job.cadence, now, process.env.FINPULSE_JOB_TIME);
    if (!manual && !due(job, at, now)) return;
    const attempt =
      manual || job.requested_at || +job.slot !== at ? 1 : Math.min(3, job.attempts + 1);
    await c.query(
      "update fp_jobs set slot=$2,status='running',attempts=$3,requested_at=null,retry_at=null where category=$1",
      [category, new Date(at), attempt],
    );
    await c.query(
      "update fp_job_runs set status='interrupted',finished_at=now() where category=$1 and finished_at is null",
      [category],
    );
    const id = (
      await c.query("insert into fp_job_runs(category,status) values($1,'running') returning id", [
        category,
      ])
    ).rows[0].id;
    let results, retry;
    try {
      retry =
        category === "news" && attempt > 1
          ? (
              await c.query(
                "select results from fp_job_runs where category='news' and status in ('partial','failed') order by id desc limit 1",
              )
            ).rows[0]?.results
              ?.filter((r) => !r.ok && r.id.startsWith("rss-"))
              .map((r) => r.id)
          : undefined;
      results = await perform(category, retry);
      if (
        ["reports", "directory", "deposit", "savings", "loan", "mortgage"].includes(category) &&
        results.some((r) => r.ok)
      ) {
        // Serialize score writes across simultaneous weekly/monthly jobs.
        await c.query("select pg_advisory_lock(8181,hashtext('score'))");
        const { loadDashboard } = await import("../src/lib/finpulse/dashboard.server.ts");
        await loadDashboard(true);
        results.push({ id: "score", ok: true });
      }
    } catch (e) {
      results = [
        { id: category, ok: false, error: e.code || e.message.split("\n")[0].slice(0, 160) },
      ];
    }
    const successes = results.filter((r) => r.ok && !r.error).length;
    const status = !successes
      ? retry?.length && job.status === "partial"
        ? "partial"
        : "failed"
      : successes === results.length
        ? "ok"
        : "partial";
    results = results.map((r) => ({ ...r, errors: Number(!r.ok || !!r.error) }));
    await c.query("update fp_job_runs set finished_at=now(),status=$2,results=$3 where id=$1", [
      id,
      status,
      JSON.stringify(results),
    ]);
    await c.query(
      "update fp_jobs set status=$2,last_success=case when $2='ok' then now() else last_success end,retry_at=case when $2<>'ok' and attempts<3 then now()+interval '1 minute'*attempts*attempts end where category=$1",
      [category, status],
    );
    console.log(category, status);
  } finally {
    await c.query("select pg_advisory_unlock_all()").finally(() => c.release(true));
  }
}
await prepareSources();
const categories = (await pool.query("select category from fp_jobs")).rows.map((r) => r.category);
if (process.argv[2]) {
  if (!categories.includes(process.argv[2])) throw Error("Unknown job");
  await tick(process.argv[2], true);
  await pool.end();
} else {
  const cycle = () => {
    for (const category of categories)
      tick(category).catch((e) => console.error(category, e.code || "job error"));
  };
  cycle();
  setInterval(cycle, 15000);
}
