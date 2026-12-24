import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { randomUUID, createHash } from "node:crypto";
import net from "node:net";
const demo = process.argv[2] === "demo",
  mode = demo ? "demo" : "main",
  port = demo ? 8082 : 8081;
const url = "http://127.0.0.1:" + port + "/";
const dir = ".local/",
  state = dir + mode + ".run",
  lock = dir + "startup.lock";
fs.mkdirSync(dir, { recursive: true });
const run = (cmd, ...args) => {
  const r = spawnSync(cmd, args, { stdio: "inherit", windowsHide: true });
  if (r.status !== 0) throw Error("Failed: " + cmd + " " + args[0]);
};
const dockerReady = () =>
  spawnSync("docker", ["info"], { stdio: "ignore", windowsHide: true }).status === 0;
const occupied = () =>
  new Promise((resolve) => {
    const server = net.createServer();
    server
      .once("error", () => resolve(true))
      .listen(port, "127.0.0.1", () => server.close(() => resolve(false)));
  });
function launch(name, cmd, args, env) {
  const log = fs.openSync(dir + name + ".log", "a");
  const child = spawn(cmd, args, {
    stdio: ["ignore", log, log],
    env,
    detached: true,
    windowsHide: true,
  });
  child.unref();
  fs.closeSync(log);
}
async function main() {
  if (process.argv.includes("stop")) {
    if (!fs.existsSync(state)) return;
    fs.unlinkSync(state);
    for (let i = 0; i < 60 && (await occupied()); i++) await sleep(250);
    if (await occupied()) throw Error("Could not stop owned process");
    console.log("FinPulse stopped", mode);
    return;
  }
  if (!dockerReady()) {
    run("docker", "desktop", "start", "--detach");
    for (let i = 0; i < 80 && !dockerReady(); i++) await sleep(2000);
    if (!dockerReady()) throw Error("Docker engine unavailable");
  }
  const npm = (...a) => run(process.env.ComSpec, "/d", "/c", "npm.cmd", ...a);
  if (
    Object.keys(JSON.parse(fs.readFileSync("package.json", "utf8")).dependencies)
      .concat(["vite", "tsx"])
      .some((dep) => !fs.existsSync(path.join("node_modules", dep, "package.json")))
  )
    npm("ci", "--ignore-scripts");
  run(process.execPath, "scripts/local-db.mjs", "--init");
  run("docker", "compose", "up", "-d", "--wait", "postgres");
  run(process.execPath, "scripts/migrate.mjs");
  const { localDatabase } = await import("./local-db.mjs");
  const pg = (await import("pg")).default;
  const c = new pg.Client(localDatabase(mode));
  await c.connect();
  try {
    const {
      rows: [r],
    } = await c.query(
      "select count(*)::int n,has_table_privilege(current_user,'public.user','select') auth,has_table_privilege(current_user,'bank_products','insert') write from bank_products",
    );
    if (!r.n || r.auth === demo || r.write === demo)
      throw Error("Empty database or permission error");
    console.log(r.n, "tariffs verified");
  } finally {
    await c.end();
  }
  const busy = await occupied();
  if (
    busy &&
    (!fs.existsSync(state) ||
      !fs.existsSync(state + ".ready") ||
      fs.readFileSync(state, "utf8") !== fs.readFileSync(state + ".ready", "utf8"))
  )
    throw Error("Port already in use: " + port);
  const key = busy ? fs.readFileSync(state, "utf8") : randomUUID();
  const env = { ...process.env, FP_RUN_ID: key, FP_STATE: path.resolve(state) };
  let demoEntry;
  if (!busy) {
    if (demo) {
      Object.assign(env, {
        VITE_FINPULSE_READONLY: "true",
        VITE_AUTH_ENABLED: "false",
        FINPULSE_DEMO_READONLY: "1",
        FINPULSE_TELEGRAM_DEMO: "1",
        NITRO_HOST: "127.0.0.1",
        NITRO_PORT: "8082",
      });
      const hash = createHash("sha256");
      for (const file of [
        "src",
        "server",
        "public",
        "package-lock.json",
        "vite.config.ts",
        "scripts/with-app-env.mjs",
        "app-env.json",
      ]) {
        const paths = fs.statSync(file).isDirectory()
          ? fs
              .readdirSync(file, { recursive: true })
              .sort()
              .map((q) => path.join(file, q))
          : [file];
        for (const p of paths)
          if (fs.statSync(p).isFile()) hash.update(p).update(fs.readFileSync(p));
      }
      const buildDir = dir + "demo-" + hash.digest("hex").slice(0, 16);
      demoEntry = buildDir + "/server/index.mjs";
      if (!fs.existsSync(buildDir + "/.ready") || !fs.existsSync(demoEntry)) {
        const result = spawnSync(process.env.ComSpec, ["/d", "/c", "npm.cmd", "run", "build"], {
          stdio: "inherit",
          env,
          windowsHide: true,
        });
        if (result.status !== 0) throw Error("Demo build failed");
        fs.cpSync(".output", buildDir, { recursive: true });
        fs.writeFileSync(buildDir + "/.ready", "ok");
      }
      env.DATABASE_URL = localDatabase("demo");
    }
    fs.writeFileSync(state, key);
    if (demo)
      launch(mode, process.execPath, ["--import", "./scripts/lifecycle.mjs", demoEntry], env);
    else launch(mode, process.env.ComSpec, ["/d", "/c", "npm.cmd", "run", "dev"], env);
  }
  if (!demo && !process.env.FP_QA_ONLY) {
    const heartbeat = state + ".worker";
    if (!busy || !fs.existsSync(heartbeat) || Date.now() - fs.statSync(heartbeat).mtimeMs > 30000)
      launch(
        "worker",
        process.execPath,
        ["--import", "./scripts/lifecycle.mjs", "--import", "tsx", "scripts/worker.mjs"],
        env,
      );
  }
  for (let i = 0; i < 90; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (r.ok && (await r.text()).includes("FinPulse")) {
        console.log("FinPulse", url);
        if (!process.argv.includes("-NoBrowser"))
          spawn("explorer.exe", [url], {
            windowsHide: true,
            detached: true,
            stdio: "ignore",
          }).unref();
        return;
      }
    } catch {}
    await sleep(1000);
  }
  throw Error("Server unavailable. Check .local/" + mode + ".log");
}
let held = false;
try {
  if (fs.existsSync(lock)) {
    const id = Number(fs.readFileSync(lock, "utf8"));
    try {
      process.kill(id, 0);
      throw Error("Another FinPulse launcher is running");
    } catch (e) {
      if (e.code !== "ESRCH") throw e;
    }
    fs.unlinkSync(lock);
  }
  fs.writeFileSync(lock, String(process.pid), { flag: "wx" });
  held = true;
  await main();
} catch (e) {
  console.error(e.code ? [e.code, e.syscall, e.path].filter(Boolean).join(" ") : e.message);
  process.exitCode = 1;
} finally {
  if (held) fs.unlinkSync(lock);
}
