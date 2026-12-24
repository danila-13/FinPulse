import { chromium } from "playwright";

const executablePath = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const browser = await chromium.launch({ executablePath, headless: true, args: ["--no-sandbox"] });
const failures = [];
for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  const page = await browser.newPage({ viewport });
  const externalFailures = [];
  page.on("pageerror", (error) => failures.push(`pageerror ${viewport.width}: ${error.message}`));
  page.on("requestfailed", (request) => {
    const url = request.url();
    if (!url.startsWith("http://127.0.0.1:8082")) externalFailures.push(`${url} (${request.failure()?.errorText})`);
    else failures.push(`request failed @${viewport.width}: ${url}`);
  });
  await page.addInitScript(() => {
    const calls = [];
    window.__tgCalls = calls;
    window.Telegram = { WebApp: {
      ready: () => calls.push("ready"), expand: () => calls.push("expand"),
      setHeaderColor: () => calls.push("header"), setBackgroundColor: () => calls.push("background"),
    } };
  });
  await page.goto("http://127.0.0.1:8082/#tgWebAppVersion=8.0&tgWebAppPlatform=ios", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1800);
  const title = await page.title();
  const body = await page.locator("body").innerText().catch(() => "");
  console.log(JSON.stringify({ viewport, title, textLength: body.length, bodyStart: body.slice(0, 180) }));
  if (body.length < 120) failures.push(`No visible content at ${viewport.width}`);
  if (await page.getByRole("button", { name: "Обновить данные" }).count()) failures.push(`Write refresh button visible in read-only demo @ ${viewport.width}`);
  if (viewport.width === 390) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    if (overflow) failures.push("Mobile horizontal overflow");
  }
  for (const path of ["/banks", "/calculator", "/rating", "/analytics", "/fx", "/favorites"]) {
    await page.goto(`http://127.0.0.1:8082${path}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(250);
    const text = await page.locator("body").innerText().catch(() => "");
    if (text.length < 60) failures.push(`Empty route ${path} @ ${viewport.width}`);
  }
  await page.goto("http://127.0.0.1:8082/");
  await page.getByText("Подобрать предложение", { exact: false }).first().click();
  await page.getByRole("button", { name: "В избранное" }).first().click();
  const savedState = await page.evaluate(() => Object.keys(localStorage).filter((key) => /favorite/i.test(key)));
  if (savedState.length === 0) failures.push(`Favorite did not persist to localStorage @ ${viewport.width}`);
  await page.goto("http://127.0.0.1:8082/favorites");
  await page.waitForTimeout(250);
  const favoritesText = await page.locator("body").innerText();
  if (favoritesText.includes("Пока ничего не сохранено")) failures.push(`Favorite missing after navigation @ ${viewport.width}`);
  await page.reload();
  await page.waitForTimeout(250);
  if ((await page.locator("body").innerText()).includes("Пока ничего не сохранено")) failures.push(`Favorite missing after reload @ ${viewport.width}`);
  const tgCalls = await page.evaluate(() => window.__tgCalls);
  if (!tgCalls.includes("ready") || !tgCalls.includes("expand")) failures.push(`Telegram WebApp ready/expand missing @ ${viewport.width}: ${tgCalls}`);
  console.log(JSON.stringify({ externalRequestFailures: [...new Set(externalFailures)] }));
  await page.close();
}
const writeBlocked = await fetch("http://127.0.0.1:8082/", { method: "POST" });
if (writeBlocked.status !== 405) failures.push(`POST was not blocked: ${writeBlocked.status}`);
const authBlocked = await fetch("http://127.0.0.1:8082/api/auth/get-session");
if (authBlocked.status !== 404) failures.push(`Auth endpoint was not blocked: ${authBlocked.status}`);
await browser.close();
console.log(JSON.stringify({ failures, writeStatus: writeBlocked.status, authStatus: authBlocked.status }));
if (failures.length) process.exitCode = 1;
