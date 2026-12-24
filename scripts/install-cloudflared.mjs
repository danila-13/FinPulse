import { createWriteStream } from "node:fs";
import { mkdir, rename, stat } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { get } from "node:https";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const destination = resolve(root, ".local", "bin", "cloudflared.exe");
const temporary = `${destination}.download`;
const releaseUrl = "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe";

await mkdir(dirname(destination), { recursive: true });
await new Promise((resolvePromise, reject) => {
  const download = (url, redirects = 0) => {
    const request = get(url, { timeout: 90_000 }, (response) => {
      if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location) {
        response.resume();
        if (redirects >= 5) return reject(new Error("Слишком много перенаправлений официальной загрузки."));
        const next = new URL(response.headers.location, url);
        const allowed = ["github.com", "githubusercontent.com", "release-assets.githubusercontent.com"];
        if (next.protocol !== "https:" || !allowed.some((host) => next.hostname === host || next.hostname.endsWith(`.${host}`)))
          return reject(new Error("Перенаправление ведёт за пределы HTTPS-доменов GitHub."));
        download(next, redirects + 1);
        return;
      }
      if (response.statusCode !== 200) return reject(new Error(`Официальный GitHub release вернул HTTP ${response.statusCode}`));
      const output = createWriteStream(temporary, { flags: "wx" });
      response.pipe(output);
      output.once("finish", () => output.close(resolvePromise));
      output.once("error", reject);
    });
    request.once("timeout", () => request.destroy(new Error("Тайм-аут загрузки cloudflared")));
    request.once("error", reject);
  };
  download(releaseUrl);
});

const downloaded = await stat(temporary);
if (downloaded.size < 10_000_000) throw new Error("Размер cloudflared.exe меньше ожидаемого; файл не устанавливается.");
const signature = spawnSync("powershell.exe", ["-NoProfile", "-Command", `$s=Get-AuthenticodeSignature -LiteralPath '${temporary}'; if($s.Status -ne 'Valid' -or $s.SignerCertificate.Subject -notmatch 'Cloudflare'){ exit 3 }; $s.SignerCertificate.Subject`], { encoding: "utf8", windowsHide: true });
if (signature.status !== 0) throw new Error("Не подтверждена действительная Authenticode-подпись Cloudflare; файл не устанавливается.");
await rename(temporary, destination);
console.log(`cloudflared установлен; подпись: ${signature.stdout.trim()}`);
const version = spawnSync(destination, ["--version"], { encoding: "utf8", windowsHide: true });
if (version.status !== 0) throw new Error("Загруженный cloudflared не запускается.");
console.log(version.stdout.trim());
