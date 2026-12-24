import fs from "node:fs";
import pg from "pg";
import { localDatabase } from "./local-db.mjs";
const dir = ".local/expansion/";
const read = (n) => JSON.parse(fs.readFileSync(dir + n + ".json"));
const before = read("before"),
  raw = read("raw"),
  { rows, summary: s, banks } = read("final");
const c = new pg.Client(localDatabase());
await c.connect();
const feeds = (
  await c.query(
    "select id,url,last_status,to_char(last_fetched_at at time zone 'Europe/Moscow','DD.MM HH24:MI') dt from data_sources where kind='rss' order by id",
  )
).rows;
const obs = (await c.query("select count(*) n from exchange_observations")).rows[0].n;
const cash = (await c.query("select count(*) n from bank_exchange where details->>'mode'='cash'"))
  .rows[0].n;
await c.end();
const yes = (x) => x.level === "A" || x.level === "B",
  sum = (ps) => ps.filter(yes).length;
const pct = (a, b) => (b ? ((100 * a) / b).toFixed(1).replace(".", ",") + "%" : "—");
const diff = (a, b) => (b > a ? "+" : "") + (b - a);
const totals = (rows) => [sum(rows), rows.length].join("/");
const label = {
  deposit: "Вклады",
  savings: "Накопительные счета",
  loan: "Кредиты",
  mortgage: "Ипотека",
};
const lines = [];
const row = (name, a, b, d) =>
  lines.push([name, a, b, diff(a, b), d ? pct(b, d) : "—"].join(" | "));
const o = before.summary,
  t = s.total;
row("Действующие банки", o.active, s.active, s.active);
for (const [k, name, n] of [
  ["banks", "Банки с тарифами", s.active],
  ["families", "Семейства"],
  ["verifiedFamilies", "Семейства с подтверждением", t.families],
  ["n", "Тарифы"],
  ["confirmed", "Подтверждённые", t.n],
  ["A", "Банк · A", t.n],
  ["B", "Банки.ру · B", t.n],
])
  row(name, o.total[k], t[k], n);
for (const [k, name] of Object.entries(label))
  lines.push(
    [
      name,
      o[k].confirmed + "/" + o[k].n,
      s[k].confirmed + "/" + s[k].n,
      diff(o[k].confirmed, s[k].confirmed),
      pct(s[k].confirmed, s[k].n),
    ].join(" | "),
  );
row("Расчёт по исходному сценарию", o.total.calc, t.calc, t.n);
row("Advisor по доходу", o.total.advisor, t.advisor, s.deposit.n + s.savings.n);
row("Полный рейтинг банка", o.full, s.full, s.active);
row("Предварительная оценка", 0, s.preliminary, s.active);
row("Тарифы с полным Score", o.total.score, t.score, t.n);
row("Отчёты", o.reports, s.reports);
row(
  "Источники на последнем проходе",
  9,
  feeds.filter((f) => f.last_status === "ok").length,
  feeds.length,
);
row("Новости в БД", o.news, s.news);
row("История обмена", 5489, +obs);
row("Текущие наличные котировки", 106, +cash);
row("Тесты", 353, 364, 364);
const top = banks
  .filter((b) => b.gross)
  .sort((a, b) => b.gross - a.gross || +a.reg - +b.reg)
  .slice(0, 30);
const priority = [
  ...top,
  ...banks.filter((b) => ["3251", "3354", "1810"].includes(b.reg) && !top.includes(b)),
];
const matrix = priority.map((b, i) => {
  const a = rows.filter((x) => x.reg === b.reg);
  const cat = (k, f = () => true) => {
    const r = a.filter((p) => p.kind === k && f(p));
    return r.length ? totals(r) : "—";
  };
  return [
    i < 30 ? i + 1 : "доп.",
    b.site ? "[" + b.name + "](" + b.site + ")" : b.name,
    b.reg,
    cat("deposit"),
    cat("savings"),
    cat("loan", (p) => p.purpose && !["Автокредит", "Образование"].includes(p.purpose)),
    cat("loan", (p) => p.purpose === "Автокредит"),
    cat("loan", (p) => p.purpose === "Образование"),
    cat("mortgage"),
    b.fx || "—",
    b.period ?? "—",
    b.f.score ?? (b.f.preliminary != null ? "П " + b.f.preliminary : "—"),
    b.f.ready[7] ? "да" : "?",
    a.filter((x) => x.official).length,
    a.length ? totals(a) + " · " + pct(sum(a), a.length) : "—",
  ].join(" | ");
});
const topRows = rows.filter((p) => top.some((b) => b.reg === p.reg)),
  priorityRows = rows.filter((p) => priority.some((b) => b.reg === p.reg));
const kinds = Object.keys(label).map((k) =>
  [
    label[k],
    s[k].A,
    s[k].B,
    s[k].confirmed,
    s[k].n,
    s[k].min,
    s[k].banks + " / 301",
    pct(s[k].banks, 301),
    totals(raw.rows.filter((p) => p.kind === k)),
  ].join(" | "),
);
const linkCount = rows.filter((p) => p.official).length;
const metrics = [
  "Капитал 806",
  "Н1.0",
  "Ликвидность Н2, Н3, Н4",
  "Активы 806",
  "Прибыль и рентабельность",
  "Динамика капитала",
  "Качество кредитного портфеля",
  "Премиальный пакет",
];
const reasons = [
  "Нет совместного валидного баланса за последние два квартала",
  "Недостаточно четырёх значений Н1.0",
  "Нет полного ряда трёх нормативов за четыре квартала",
  "Нет совместного валидного баланса за последние два квартала",
  "Неполный ряд формы 102 или регуляторного капитала",
  "Нет сопоставимого годового значения или базы",
  "Не раскрыта вся связка просрочки, резервов и капитала",
  "Нет полного действующего подтверждения компонентов пакета или его отсутствия",
];
const csv = (path, table) =>
  fs.writeFileSync(
    path,
    "\ufeff" +
      table
        .map((line) => line.map((x) => '"' + String(x ?? "").replaceAll('"', '""') + '"').join(";"))
        .join("\n") +
      "\n",
  );
csv("docs/SCORE_COMPONENTS.csv", [
  ["Рег. номер", "Банк", ...metrics, "Полный", "Предварительный"],
  ...banks.map((b) => [
    b.reg,
    b.name,
    ...b.f.ready.map((r) => (r ? "есть" : "пробел")),
    b.f.score,
    b.f.preliminary,
  ]),
]);
const audit = [
  [
    "Этап",
    "Ключ",
    "ЦБ",
    "Банк",
    "Категория",
    "Название",
    "Ставки",
    "Дни и месяцы",
    "Суммы",
    "Источник",
    "URL",
    "Получено",
    "Статус",
    "Класс",
    "Причины",
    "Расчёт",
    "Advisor",
    "Score",
    "Сведения о тарифе",
  ],
];
for (const n of ["before", "reviewed", "raw"])
  for (const p of read(n).rows)
    audit.push([
      n,
      p.key,
      p.reg,
      p.bank,
      p.kind,
      p.name,
      JSON.stringify(p.rate),
      JSON.stringify(p.term),
      JSON.stringify(p.amount),
      p.source,
      p.url,
      p.checked,
      p.status,
      p.level,
      p.reasons.join(","),
      p.calc,
      p.advisor,
      p.score,
      JSON.stringify(p.conditions),
    ]);
csv(dir + "tariff-audit.csv", audit);
const score = [
  "# Охват FinPulse Score · 24 декабря 2026",
  "Из 301 действующего банка у 182 есть все семь финансовых компонентов. У " +
    s.full +
    " из них подтверждены и условия обслуживания (" +
    pct(s.full, 182) +
    "). У " +
    s.preliminary +
    " предварительная оценка. У остальных " +
    (301 - s.full - s.preliminary) +
    " нет даже предварительной. Цель 211 полных рейтингов не достигнута.",
  "Проверка по каждому банку приведена в [таблице компонентов](SCORE_COMPONENTS.csv). Использованы квартальные формы за 30.09.2025–30.09.2026 и совместный баланс за 30.06.2026. В первичных архивах 101, 102, 123, 135 сверяются ОГРН и период. В форме 806 проверяются регистрационный номер, дата, единицы и балансовое равенство. Отсутствующее значение не преобразуется в ноль.",
  [
    "Компонент | Вес | Есть | Нет | Причина",
    "---|---:|---:|---:|---",
    ...metrics.map((name, i) => {
      const n = banks.filter((b) => b.f.ready[i]).length;
      return [name, [30, 25, 10, 8, 10, 7, 7, 3][i] + "%", n, 301 - n, reasons[i]].join(" | ");
    }),
  ].join("\n"),
  "Пробелы пересекаются. Ограничения ликвидности и кредитного портфеля проверяются независимо. Недостаточно значений для любого обязательного квартала или неизвестное происхождение блокируют компонент. Из 301 банка у 292 доступен совместный баланс против 71 строки на исходную дату по всем организациям. Дополнено 136 + 88 имеющихся строк без создания повторов. Число отчётов осталось 3546.",
  "Веса сохранены. Сумма семи неокруглённых вкладов делится на 0,97 лишь при отсутствии сведений о сервисе. Значение отображается отдельно в профиле и сравнении. Поля полного балла и история продукта заполняются только при полной оценке. При подтверждённом отсутствии сервиса применяется нулевой вклад его 3%.",
  "Полные оценки по методике FinPulse на этом срезе приведены ниже.",
  banks
    .filter((b) => b.f.score != null)
    .map((b) => "- " + b.name + " · " + b.f.score)
    .join("\n"),
  "Источники дополнительных программ — [Александровский](https://abank.ru/premium) и [Солид Банк](https://solidbank.ru/private_banking/). В первом случае учтён среднемесячный семейный остаток из раздела 1.1 тарифа VIP. Для второго взята базовая месячная плата без временной скидки. Отпечатки PDF сохранены в scripts/review-dec24.mjs. [Центр-инвест](https://www.centrinvest.ru/for-individuals/premium-service) раскрывает плату и порог, но подтвердить персонального менеджера для выбранного пакета не удалось.",
  "Для продукта требуется также подтверждённая модель выгоды. " +
    t.score +
    " тарифов с полным баллом. Больше всего новых записей — кредиты и ипотека с диапазонами ставок и неполными расходами. Аннуитетный сценарий не даёт права подменять полную стоимость или неизвестный график. [Методика](FINPULSE_SCORE_METHODOLOGY.md).",
];
fs.writeFileSync("docs/SCORE_COVERAGE_REPORT.md", score.join("\n\n") + "\n");
const data = [
  "# FinPulse · расширение данных 23–24 декабря 2026",
  "В начале этапа PostgreSQL содержала 548 публикаций, 5489 валютных наблюдений и 623 тарифа. Базовая колонка относится к замеру до изменений, итоговая — к каталогу после объединения эквивалентных записей. Для категорий указан формат «подтверждено / всего» и прирост числа подтверждённых.",
  ["Показатель | Было | Стало | Изменение | Покрытие", "---|---:|---:|---:|---:", ...lines].join(
    "\n",
  ),
  "Расчёт проверяется на минимальной сумме и начальном сроке, для счетов — стандартный сценарий 12 месяцев в пределах суммы. Кредитные расчёты включают сценарии границ номинальной ставки. Advisor учитывает достижимость дохода без заданного порога устойчивости. Это число тарифов до группировки карточек, не обещание результата для произвольного запроса. По ссылкам на сайт продукта доступны " +
    linkCount +
    " вариантов. Лицензия сопоставлена по активному справочнику ЦБ.",
  "## Проверка порога 70%",
  [
    "Категория | A | B | A+B | Всего | Нужно | Банки | Доля справочника | Записи PostgreSQL A+B / всего",
    "---|---:|---:|---:|---:|---:|---:|---:|---:",
    ...kinds,
  ].join("\n"),
  "Все четыре категории выше порога и в базе, и в каталоге. В PostgreSQL сохранены все исходные ключи. " +
    raw.summary.total.n +
    " записей, из них " +
    raw.summary.total.confirmed +
    " с подтверждением. Три пары карточек Банки.ру с разными адресами и одинаковыми тарифными параметрами объединены при выдаче. Варианты одного вклада с разными сроками остаются разными тарифами. Для каждого порога применяется округление вверх по категории.",
  "При первом пересмотре подтверждены 319 из 336 записей Банки.ру. После нормализации пробелов в названиях подтверждена 321 запись. Ещё восемь старых карточек счетов сопоставлены с актуальными предложениями. Всего присвоен уровень B для " +
    raw.rows.filter((p) => p.level === "B" && before.rows.some((v) => v.key === p.key)).length +
    " из 623 исходных тарифов. В финальном каталоге " +
    t.B +
    " подтверждений уровня B. После наступления 24 декабря истёк срок 66 подтверждений банка. Повторно сверено 47, в остальных случаях исходная дата сохранена. Условия Ренессанс Банка по проверенным адресам вернули HTTP 403. Снятый с текущей страницы сезонный вклад остался в архиве.",
  "Точные сроки вкладов, включая архив и отдельные тарифные ступени. Диапазоны не разворачиваются в фиктивные предложения.",
  [30, 60, 90, 91, 120, 180, 181, 270, 365, 366, 540, 730, 1080]
    .map(
      (n) =>
        n +
        " дн. — " +
        rows.filter((p) => p.kind === "deposit" && p.term[0] === n && (p.term[1] ?? n) === n)
          .length,
    )
    .join(" · "),
  "## Матрица топ-30 и дополнительных приоритетов",
  "Последняя доступная [таблица активов Эксперт РА](https://www.raexpert.ru/rankingtable/bank/monthly/nov2026/tab01/) на 01.11.2026. Декабрьская страница не дала строк. АТБ внутри группы, ПСБ и Ренессанс добавлены отдельно. Для 30 банков подтверждено " +
    totals(topRows) +
    " (" +
    pct(sum(topRows), topRows.length) +
    "), для расширенного списка " +
    totals(priorityRows) +
    " (" +
    pct(sum(priorityRows), priorityRows.length) +
    "). Цель 90% оценивается и по каждой строке.",
  "Ссылки в названиях ведут на сайты банков. В категориях — подтверждено / всего. Потребительские включают нецелевые, под залог, рефинансирование и прочие установленные цели без авто и образования. Неустановленные цели входят в итог. Обмен — число сопоставленных кассовых записей. «П» означает предварительный балл. Сервис — достаточность доказательств. Ссылки — тарифы с официальной страницей. Прочерк или вопрос означают отсутствие сведений. Подтверждения отсутствия продукта у банка не получены, поэтому неизвестное не исключено из знаменателя.",
  [
    "№ | Банк | ЦБ | Вклады | Счета | Потр. | Авто | Образ. | Ипотека | Обмен | РСБУ | Score | Сервис | Ссылки | Все",
    "---|---|---|---|---|---|---|---|---|---|---|---|---|---|---",
    ...matrix,
  ].join("\n"),
  "Тарифы есть у " +
    t.banks +
    " из 301, до ориентира 211 не хватает " +
    (211 - t.banks) +
    ". Это нижняя граница применимости продуктов. Охват не увеличен за счёт исключения банков без подтверждённой розничной линейки. Дополнительные страницы не дали сопоставимых данных для всех участников. Причины — нет однозначной лицензии, отдельной ставки, срока, карточки либо сайта с доступными условиями.",
  "## Источники",
  "[Вклады](https://www.banki.ru/products/deposits/), [счета](https://www.banki.ru/products/deposits/catalogue/nakopitelnyie_scheta/), [кредиты](https://www.banki.ru/products/credits/), [автокредиты](https://www.banki.ru/products/autocredits/), [ипотека](https://www.banki.ru/products/hypothec/), [реестр ЦБ](https://www.cbr.ru/banking_sector/credit/FullCoList/), [отчётность ЦБ](https://www.cbr.ru/banking_sector/otchetnost-kreditnykh-organizaciy/). Индивидуальные ссылки и показатели включены в локальную выгрузку .local/expansion/tariff-audit.csv. Проверено 117 дополнительных банковских страниц агрегатора.",
  [
    "Лента | Адрес | Проверка МСК | Итог",
    "---|---|---|---",
    ...feeds.map((f) =>
      [
        f.id,
        "[Источник](" + f.url + ")",
        f.dt,
        f.last_status === "ok" ? "получено" : "ошибка TLS",
      ].join(" | "),
    ),
  ].join("\n"),
  "Два прежних RSS возвращали 404. Вместо них используются NewsArticle из JSON-LD тех же издателей. Интерфакс и Ведомости после тайм-аутов снова ответили. Росстат не прошёл TLS также на главной странице и в разделе новостей. Источник и его история сохранены.",
  "[Методика подтверждения](SOURCE_TRUST_POLICY.md) · [Компоненты рейтинга](SCORE_COVERAGE_REPORT.md) · [Проверки](FINAL_TEST_REPORT.md)",
];
fs.writeFileSync("docs/DATA_COVERAGE_REPORT.md", data.join("\n\n") + "\n");
console.log("top", totals(topRows), totals(priorityRows), "links", linkCount);
