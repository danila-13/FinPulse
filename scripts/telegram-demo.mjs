import { spawn, spawnSync } from "node:child_process";
import { copyFile, cp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { closeSync, existsSync, openSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const stateDir = join(root, ".local", "telegram-demo");
const dbDir = join(root, ".local", "telegram-demo-pg");
const pidFile = join(stateDir, "processes.json");
const port = 8082;
const env = {
  ...process.env,
  FINPULSE_TELEGRAM_DEMO: "1",
  FINPULSE_DEMO_READONLY: "1",

  VITE_AUTH_ENABLED: "false",
  VITE_FINPULSE_READONLY: "true",
  NITRO_HOST: "127.0.0.1",
  NITRO_PORT: String(port),
};

function run(command, args, options = {}) {
  return new Promise((ok, fail) => {
    const child = spawn(command, args, { cwd: root, env, stdio: "inherit", ...options });
    child.once("error", fail);
    child.once("exit", (code) => (code === 0 ? ok() : fail(new Error(`${command} exited ${code}`))));
  });
}

function spawned(child) {
  return new Promise((ok,fail)=>{child.once("error",fail);child.once("spawn",ok);});
}
function spawnLogged(command, args, logPath) {
  const fd = openSync(logPath, "a");
  try {
    return spawn(command, args, { cwd: root, env, detached: true, windowsHide: true, stdio: ["ignore", fd, fd] });
  } finally {
    closeSync(fd);
  }
}

async function healthy() {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1800) });
    return response.ok;
  } catch {
    return false;
  }
}

async function copyDatabase() {
  env.DATABASE_URL=(await import("./local-db.mjs")).localDatabase("demo")
}
async function build() {
  console.log("Создаю production-сборку для локального Node.js и режима чтения…");
  await run(process.execPath, [join(root, "scripts", "with-app-env.mjs"), "vite", "build"]);
}

async function waitForApp() {
  for (let i = 0; i < 50; i++) {
    if (await healthy()) return;
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Production-сервер не ответил на 127.0.0.1:${port}. Смотрите .local/telegram-demo/server.log`);
}

function verifyCloudflare(file, invoke = spawnSync) {
  const shell = join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const cmd = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
try {
  $f = $env:FINPULSE_VERIFY_EXE
  $sig = Get-AuthenticodeSignature -LiteralPath $f
  $hash = (Get-FileHash -LiteralPath $f -Algorithm SHA256).Hash
  if ($sig.Status -ne 'Valid') { throw ('Authenticode: ' + $sig.Status + ' ' + $sig.StatusMessage) }
  if ($sig.SignerCertificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName,$false) -ne 'Cloudflare, Inc.') { throw 'Unexpected publisher' }
  if ($hash -ne '6957105ACAF646BD45A85F651057BDE93738A7124DC41D6324F8ABFE530A7264') { throw ('Unexpected SHA256 for cloudflared 2026.12.2 x64: ' + $hash) }
  Write-Output 'FP_VERIFIED_2026122'
  exit 0
} catch { [Console]::Error.WriteLine($_.Exception.Message); exit 3 }
`;
  const result = invoke(shell, ["-NoLogo","-NoProfile","-NonInteractive","-Command",cmd], {
    cwd:root, env:{...process.env, FINPULSE_VERIFY_EXE:file}, encoding:"utf8", windowsHide:true, timeout:60000
  });
  if (result.error || result.status !== 0 || !result.stdout?.trim().split(/\\r?\\n/).includes("FP_VERIFIED_2026122")) {
    throw new Error("Проверка cloudflared не пройдена. PowerShell: " + (result.error?.message || result.stderr?.trim() || result.stdout?.trim() || result.signal || "нет ответа") + " (exit " + result.status + ")");
  }
  console.log("cloudflared 2026.12.2 x64: подпись Cloudflare и SHA-256 подтверждены.");
}

async function start() {
  await mkdir(stateDir, { recursive: true });
  if (await healthy()) {
    throw new Error(`Локальный demo уже работает на 127.0.0.1:${port}. Для повторного запуска сначала используйте STOP_TELEGRAM.bat.`);
  }
  if (existsSync(pidFile)) {
    try {
      const old = JSON.parse(await readFile(pidFile, "utf8"));
      for (const item of old.processes ?? []) {
        try { process.kill(item.pid, 0); throw new Error(`Предыдущий demo-процесс ${item.pid} ещё существует; сначала запустите STOP_TELEGRAM.bat.`); } catch (error) { if (error.message?.startsWith("Предыдущий")) throw error; }
      }
    } catch (error) {
      if (error.message?.startsWith("Предыдущий")) throw error;
    }
    await import("node:fs/promises").then(({ unlink }) => unlink(pidFile).catch(() => {}));
  }
  const cloudflared = join(root, ".local", "bin", "cloudflared.exe");
  if (process.env.DATABASE_URL) throw new Error("Обнаружен DATABASE_URL. Остановлено до подключения к базе.");
  verifyCloudflare(cloudflared);
  await build();
  await copyDatabase();
  await rm(join(stateDir, "url.txt"), {force:true});
  await writeFile(join(stateDir, "cloudflared.log"), "");
  const server = spawnLogged(process.execPath, [join(root, ".output", "server", "index.mjs")], join(stateDir, "server.log"));
  await spawned(server);
  server.unref();
  try { await waitForApp(); } catch (error) { try { process.kill(server.pid, "SIGTERM"); } catch {} throw error; }

  let tunnel;
  try {
  const tunnelLogPath = join(stateDir, "cloudflared.log");
  verifyCloudflare(cloudflared);
  tunnel = spawnLogged(cloudflared, ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${port}`], tunnelLogPath);
  await spawned(tunnel);
  tunnel.unref();
  await writeFile(pidFile, JSON.stringify({ createdAt: new Date().toISOString(), processes: [{ pid: server.pid, role: "server" }, { pid: tunnel.pid, role: "cloudflared" }] }, null, 2));

  let url = "";
  for (let i = 0; i < 90; i++) {
    const content = await readFile(tunnelLogPath, "utf8").catch(() => "");
    url = content.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i)?.[0] ?? "";
    if (url) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (!url) throw new Error("cloudflared не выдал HTTPS-ссылку за 90 секунд. Проверьте доступность Cloudflare Tunnel и .local/telegram-demo/cloudflared.log.");
  let response, reason = "";
  for (let trial = 0; trial < 12; trial++) {
    try {
      response = await fetch(url, {redirect:"error",signal: AbortSignal.timeout(5000)});
      if (response.ok && /finpulse/i.test(await response.text())) {reason = ""; break;}
      reason = "HTTP "+response.status+" или нет страницы FinPulse";
    } catch(e) {reason=e.cause?.message || e.message;}
    await new Promise(r=>setTimeout(r,2000));
  }
  if (reason) throw new Error("Проверка HTTPS не прошла: "+reason);
  if (!response.ok) throw new Error(`Публичная HTTPS-проверка вернула HTTP ${response.status}.`);
  await writeFile(join(stateDir, "url.txt"), `${url}\n`);
  console.log(`FinPulse готов: ${url}`);
  } catch(e) {
    for (const child of [tunnel,server]) { try {child?.kill();} catch {} }
    await rm(pidFile,{force:true}).catch(()=>{});
    throw e;
  }
}

async function localStart() {
  await mkdir(stateDir, { recursive: true });
  if (await healthy()) throw new Error(`Порт ${port} уже занят; демонстрационный процесс не создавался.`);
  if (process.env.DATABASE_URL) throw new Error("Обнаружен DATABASE_URL; демонстрация остановлена, чтобы не подключить внешнюю или рабочую базу.");
  await build();
  await copyDatabase();
  const server = spawnLogged(process.execPath, [join(root, ".output", "server", "index.mjs")], join(stateDir, "server.log"));
  await spawned(server);
  server.unref();
  try { await waitForApp(); } catch (error) { try { process.kill(server.pid, "SIGTERM"); } catch {} throw error; }
  await writeFile(pidFile, JSON.stringify({ createdAt: new Date().toISOString(), processes: [{ pid: server.pid, role: "server" }] }, null, 2));
  console.log(`Production demo работает только локально: http://127.0.0.1:${port}`);
}

async function stop() {
  let state;
  try { state = JSON.parse(await readFile(pidFile, "utf8")); } catch { console.log("Созданные процессы демонстрации не найдены."); return; }
  for (const item of [...(state.processes ?? [])].reverse()) {
    try { process.kill(item.pid, "SIGTERM"); console.log(`Остановлен ${item.role} (PID ${item.pid}).`); }
    catch { console.log(`${item.role} уже остановлен.`); }
  }
  const { unlink } = await import("node:fs/promises");
  await unlink(pidFile).catch(() => {});
  console.log("Копия базы сохранена для следующего запуска.");
}

const action = process.argv[2];
if (action === "verify") verifyCloudflare(join(root, ".local","bin","cloudflared.exe"));
else if (action === "start") await start();
else if (action === "stop") await stop();
else if (action === "snapshot") await copyDatabase();
else if (action === "local-start") await localStart();
else throw new Error("usage: node scripts/telegram-demo.mjs start|stop");
