import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { loadDashboard } from "./dashboard.server";
export const getDashboard = createServerFn({ method: "GET" }).handler(async () => {
  return loadDashboard();
});

export const refreshDashboard = createServerFn({ method: "POST" })
  .inputValidator((category: string) => {
    if (
      ![
        "deposit",
        "savings",
        "loan",
        "mortgage",
        "cash",
        "news",
        "fx",
        "market",
        "rate",
        "reports",
        "directory",
      ].includes(category)
    )
      throw Error("Неизвестная категория");
    return category;
  })
  .handler(async ({ data }) => {
    if (process.env.FINPULSE_DEMO_READONLY === "1") throw Error("Только чтение");
    const sql = await getSql();
    await sql`update fp_jobs set requested_at=now() where category=${data}`;
    return loadDashboard();
  });
