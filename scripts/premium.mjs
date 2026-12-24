import pg from "pg";
import { localDatabase } from "./local-db.mjs";
const c = new pg.Client(localDatabase());
await c.connect();
try {
  for (const [reg, source, balance, fee, benefits] of [
    [
      "3292",
      "https://www.raiffeisen.ru/premium/",
      1500000,
      2500,
      ["бизнес-залы", "страхование", "медицинское сопровождение"],
    ],
    ["2766", "https://www.otpbank.ru/premium/", 2000000, 2800, ["Mir Pass", "выделенные зоны"]],
    ["354", "https://www.gazprombank.ru/premium/", 2500000, 2990, ["трансфер", "страхование"]],
    ["1810", "https://www.atb.su/status/", 4000000, 4350, ["Mir Pass", "страхование"]],
  ])
    await c.query(
      "insert into fp_premium values($1,'2026-12-23',$2,$3) on conflict(reg_number) do update set checked_on=excluded.checked_on,source=excluded.source,evidence=excluded.evidence where fp_premium.checked_on<=excluded.checked_on",
      [reg, source, { balance, fee, manager: true, benefits }],
    );
} finally {
  await c.end();
}
