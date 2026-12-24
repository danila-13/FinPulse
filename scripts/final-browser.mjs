import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
const port = Number(process.argv[2] || 8081),
  base = "http://127.0.0.1:" + port,
  dir = "screenshots/";
fs.mkdirSync(dir, { recursive: true });
const b = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge" });
const p = await b.newPage({ viewport: { width: 1366, height: 768 } });
p.setDefaultTimeout(12000);
const errors = [],
  external = new Set(),
  passed = [];
p.on("pageerror", (e) => errors.push(e.message.slice(0, 120)));
p.on("requestfailed", (r) => {
  if (!r.url().startsWith(base)) external.add(new URL(r.url()).host + " " + r.failure().errorText);
  else if (!r.failure().errorText.includes("ABORTED")) errors.push(r.failure().errorText);
});
p.on("response", (r) => {
  if (r.status() >= 400 && r.url().startsWith(base))
    errors.push(r.status() + " " + new URL(r.url()).pathname.slice(0, 28));
});
p.on("console", (m) => {
  if (m.type() === "error" && !m.location().url.includes("grok.com"))
    errors.push(m.text().slice(0, 160));
});
const main = p.locator("main"),
  txt = (s) => main.getByText(s, { exact: true }).first(),
  btn = (s) => main.getByRole("button", { name: s, exact: true }).first();
async function go(path, what) {
  await p.goto(base + path, { waitUntil: "domcontentloaded" });
  await main.getByText(what).first().waitFor();
  await p.waitForTimeout(150);
}
async function check(name, fn) {
  if (process.argv[3] && !process.argv[3].split(",").includes(name)) return;
  try {
    await fn();
    passed.push(name);
    console.log("PASS", name);
  } catch (e) {
    console.log("FAIL", name, e.message.slice(0, 320));
    errors.push(name);
    await shot("failure-" + name);
  }
}
const shot = (name) => p.screenshot({ path: dir + "qa-" + port + "-" + name + ".png" });
const size = async (name) => {
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (overflow > 1) errors.push("overflow " + name + " " + overflow);
};
async function select(label, option) {
  await main.locator("label").filter({ hasText: label }).locator(".fp-choice").first().click();
  await p.getByRole("option", { name: option, exact: true }).first().click();
}
try {
  await check("catalog", async () => {
    await go("/banks", /Сбросить фильтры/);
    await main.getByRole("combobox").first().fill("сов");
    await p
      .getByRole("option", { name: /Совкомбанк/i })
      .first()
      .click();
    await main.locator("article").first().waitFor();
    assert((await main.locator("article").first().innerText()).includes("Совкомбанк"));
    await btn("Сбросить фильтры").click();
    await main.locator("button.fp-choice").first().click();
    await p.keyboard.press("ArrowDown");
    await p.keyboard.press("Enter");
    await btn("Сбросить фильтры").click();
    const card = main.locator("article").filter({ hasText: "Горизонт" }).first();
    await card.locator("summary").filter({ hasText: "Все условия" }).click();
    await card.getByRole("button", { name: "Выбрать тариф" }).first().click();
    await card.getByRole("button", { name: "В избранное" }).click();
    await card.getByRole("button", { name: "Сравнить", exact: true }).click();
    await go("/favorites", /Сохранено в этом браузере · 1/);
    await shot("favorites");
    await go("/banks?advisor=1", /Сравнение за/);
    await main.locator("input[inputmode=decimal]").first().fill("100000");
    await main
      .getByText(/Максимальный доход/)
      .first()
      .waitFor();
    await shot("advisor");
    await go("/compare", /Добавить предложение/);
    await txt("Добавить предложение").click();
    for (let i = 0; i < 3; i++) await btn("Сравнить").click();
    assert(await btn("Не больше четырёх").isDisabled());
    await p.reload({ waitUntil: "domcontentloaded" });
    await p
      .getByText(/К сравнению · 4/)
      .first()
      .waitFor();
    await main.getByText("Только различия").click();
    await shot("compare");
    await p.getByText("Очистить", { exact: true }).click();
  });
  await check("filters", async () => {
    await go("/banks?kind=mortgage", /Сбросить/);
    await select("Программа", "Семейная");
    assert((await main.locator("article").count()) > 0);
    await select("Объект", "Новостройка");
    await btn("Сбросить фильтры").click();
    await btn("Кредиты").click();
    await select("Цель кредита", "Автокредит");
    assert((await main.locator("article").count()) > 0);
    await select("Цель кредита", "Образование");
    assert((await main.locator("article").count()) > 0);
    await btn("Накопительные счета").click();
    await txt("Дополнительные условия").click();
    await select("Способ расчёта", "Минимальный за месяц");
    assert((await main.locator("article").count()) > 0);
  });
  await check("trust", async () => {
    await go("/banks?kind=savings", /Сбросить фильтры/);
    await main
      .getByText(/Подтверждено Банки.ру/)
      .first()
      .waitFor();
    await go("/rating?bank=1481", /Предварительная оценка/);
    await main
      .getByText(/97% веса/)
      .first()
      .waitFor();
    await shot("preliminary");
  });
  await check("fx", async () => {
    await go("/fx", /Наличный обмен/);
    const give = p.getByLabel("Отдаю", { exact: true }),
      receive = p.getByLabel("Получаю", { exact: true });
    await give.fill("100");
    assert(+(await receive.inputValue()) > 0);
    await receive.fill("8214.03");
    assert(+(await give.inputValue()) > 0);
    await p.getByLabel("Поменять валюты").click();
    assert.equal(await receive.inputValue(), "8214.03");
    await select("Валюта", "EUR");
    await shot("fx");
  });
  await check("analytics", async () => {
    await go("/analytics", /Показатели банков/);
    assert.equal(await main.getByText(/Наличные курсы банков|→ в калькулятор/).count(), 0);
    assert.equal(await main.getByText(/Банки.ру — вклады, кредиты и ипотека · обновление/).count(), 0);
    for (const title of await main.locator("summary").allTextContents())
      assert.doesNotMatch(title, /[.,]\d{9,}/, "Unformatted quote");
    await p.setViewportSize({ width: 1440, height: 900 });
    await shot("analytics1440");
    await p.setViewportSize({ width: 390, height: 844 });
    await shot("analytics390");
    await p.setViewportSize({ width: 1366, height: 768 });
    const usd = main.locator("summary").filter({ hasText: /USD/ }).first();
    await usd.click();
    await main.getByRole("button", { name: "90 дн.", exact: true }).click();
    await main.getByRole("button", { name: "90 дн.", exact: true, pressed: true }).waitFor();
    await main
      .locator("h2")
      .filter({ hasText: /Вклады/ })
      .first()
      .waitFor();
    await main
      .locator("summary")
      .filter({ hasText: /Ключевая ставка ЦБ/ })
      .first()
      .click();
    await main.getByRole("button", { name: "7 дн.", exact: true }).last().click();
    await p.setViewportSize({ width: 390, height: 844 });
    await size("analytics mobile");
    await shot("official390");
    await p.setViewportSize({ width: 1366, height: 768 });
    await shot("chart");
    await main
      .getByText(/Показатели банков/)
      .first()
      .click();
    await p.waitForURL("**/rating");
  });
  await check("credit", async () => {
    await go("/calculator", /Сбросить фильтры/);
    await btn("Кредиты").click();
    await main.locator("input").first().fill("500000");
    await btn("5 лет").click();
    assert((await main.locator("article").count()) > 0);
    await btn("Ипотека").click();
    await main.locator("input").first().fill("7000000");
    await main.locator("input").nth(1).fill("2500000");
    await btn("20 лет").click();
    assert((await main.locator("article").count()) > 0);
    const graph = main.locator("article").first().locator("details");
    assert.equal(await graph.getByText(/долг после платежа/).count(), 0);
    await graph.locator("summary").click();
    await graph.getByText(/240 ·/).last().waitFor();
    assert((await graph.getByText(/долг после платежа/).count()) >= 240);
    await shot("mortgage");
    await graph.locator("summary").click();
    const more = main.getByRole("button", { name: /Показать ещё/ });
    if (await more.count()) {
      const previous = await main.locator("article").count();
      await more.click();
      assert((await main.locator("article").count()) > previous);
    }
  });
  await check("news", async () => {
    await go("/news", /Все новости/);
    await btn("Для вас").click();
    await btn("Все новости").click();
    await btn("Ещё 20 публикаций").click();
    await btn("позитив").click();
    await go("/rating", /Подсказки ищут/);
    await p.getByPlaceholder("Название банка или номер ЦБ").fill("сов");
    await p
      .getByRole("option", { name: /Совкомбанк/ })
      .first()
      .click();
    await main.getByText(/Новости банка за/).waitFor();
    await shot("profile");
  });
  await check("goals", async () => {
    await go("/banks?advisor=1", /Сравнение за/);
    await select("Ваша цель", "Накопить сумму");
    const target = main.locator("label").filter({ hasText: "Целевая сумма" }).locator("input");
    await target.fill("9000000");
    await main
      .getByText(/Цель недостижима/)
      .first()
      .waitFor();
    await target.fill("101000");
    await main
      .getByText(/Сравнение за/)
      .first()
      .waitFor();
    await shot("target");
    await select("Ваша цель", "Сохранить средства с приоритетом рейтинга банка");
    await main
      .getByText(/Приоритет рейтинга банка/)
      .first()
      .waitFor();
  });
  await check("bankCompare", async () => {
    await go("/compare", /Добавить предложение/);
    await btn("Банки").click();
    await main
      .getByText(/Сравнить банки ·/)
      .first()
      .click();
    for (const [i, name] of ["Газпромбанк", "ОТП Банк"].entries()) {
      await main.getByRole("button", { name: "Банк " + (i + 1), exact: true }).click();
      await p.getByLabel("Поиск в списке").fill(name);
      await p.keyboard.press("Enter");
    }
    await main.locator("table").waitFor();
    assert((await main.locator("table").innerText()).includes("FinPulse Score"));
    await p.setViewportSize({ width: 320, height: 568 });
    await size("compareBanks320");
    await shot("bankCompare");
    await p.setViewportSize({ width: 1366, height: 768 });
  });
  await check("keyboard", async () => {
    await p.setViewportSize({ width: 390, height: 844 });
    await go("/banks", /Сбросить фильтры/);
    const input = main.locator(".fp-bank input").first();
    await input.focus();
    const menu = main.locator(".fp-bank-menu").first();
    await menu.waitFor();
    assert.equal(await input.evaluate((e) => getComputedStyle(e).outlineStyle), "none");
    assert.equal(
      await input.evaluate((e) => getComputedStyle(e.parentElement).outlineWidth),
      "2px",
    );
    assert.equal(
      await menu.evaluate((e) => getComputedStyle(e, "::-webkit-scrollbar").width),
      "6px",
    );
    await menu.hover();
    await p.mouse.wheel(0, 300);
    await p.waitForTimeout(350);
    assert(await menu.evaluate((e) => e.scrollTop > 0));
    await p.keyboard.press("Escape");
    await p.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
    const choice = main.locator("button.fp-choice").first();
    await choice.focus();
    await p.keyboard.press("Enter");
    await p.getByLabel("Поиск в списке").waitFor();
    assert(await p.evaluate(() => matchMedia("(forced-colors: active)").matches));
    await p.keyboard.press("Escape");
    assert(await choice.evaluate((e) => e === document.activeElement));
    await p.emulateMedia({ forcedColors: "none", reducedMotion: "no-preference" });
    await btn("Кредиты").click();
    await select("Цель кредита", "Образование");
    const education = main.locator("article").first();
    const caption = await education.innerText();
    assert(
      caption.includes("Отсрочка долга") && caption.includes("ПСК") && !caption.includes("КАСКО"),
    );
    await education.scrollIntoViewIfNeeded();
    await shot("education");
    await select("Цель кредита", "Автокредит");
    const car = await main.locator("article").first().innerText();
    assert(car.includes("КАСКО") && !car.includes("Отсрочка долга"));
    if (port === 8081) {
      await p.getByLabel("Обновить данные").click();
      await p
        .locator(".fp-content > div")
        .getByRole("button", { name: "Банки", exact: true })
        .first()
        .click();
      await p.getByText("Проверка запланирована").waitFor();
    }
    await p.setViewportSize({ width: 1366, height: 768 });
  });
  await check("views", async () => {
    for (const [path, title, name] of [
      ["/", /Где разместить/, "dashboard"],
      ["/banks", /Сбросить фильтры/, "catalog"],
      ["/banks?advisor=1", /Сравнение за/, "advisor"],
      ["/rating", /Подсказки ищут/, "rating"],
      ["/fx", /Наличный обмен/, "exchange"],
      ["/analytics", /Показатели банков/, "analytics"],
      ["/news", /Все новости/, "feed"],
      ["/compare", /Добавить предложение/, "comparison"],
      ["/calculator", /Сбросить фильтры/, "calculator"],
      ["/favorites", /Сохранено в этом/, "saved"],
    ]) {
      await go(path, title);
      for (const [width, height] of [
        [320, 568],
        [390, 844],
        [430, 932],
        [768, 1024],
        [1024, 768],
        [1366, 768],
        [1440, 900],
        [1920, 1080],
        [2560, 1440],
        [844, 390],
      ]) {
        await p.setViewportSize({ width, height });
        await p.waitForTimeout(90);
        await size(name + width);
        if ([390, 1440].includes(width)) await shot(name + width);
      }
    }
  });
  if (port === 8082)
    await check("readonly", async () => {
      assert.equal((await p.request.post(base + "/")).status(), 405);
      assert.equal((await p.request.get(base + "/api/auth/get-session")).status(), 404);
      await go("/more", /Избранное/);
      assert.equal(await p.getByText("Личный кабинет").count(), 0);
      assert.equal(await p.getByLabel("Обновить данные").count(), 0);
    });
} finally {
  await b.close();
  const result = { port, passed, errors: [...new Set(errors)], external: [...external] };
  console.log(JSON.stringify(result).slice(0, 1000));
  fs.writeFileSync(
    dir + "qa-" + port + "-" + (process.argv[3] || "all") + ".json",
    JSON.stringify(result, null, 2),
  );
  if (errors.length) process.exitCode = 1;
}
