import { getSql } from "@/lib/db";
import { distribution, type Command } from "./customer";
export type Review = {
  id: string;
  revision: number;
  bank: string;
  stars: number[];
  body: string;
  status: string;
  published: string | null;
  name: string;
};
import { columns, list, executeReview } from "./review-store.server";
export async function published(bank: string) {
  const sql = await getSql();
  const items = await sql.query<Review>(
    "select " +
      columns +
      list +
      " where r.bank_key=$1 and r.status='approved' order by r.published desc",
    [bank],
  );
  return { ...distribution(items.map((v) => v.stars)), latest: items.slice(0, 5) };
}
export async function perform(user: string, c: Command) {
  return executeReview(await getSql(), user, c);
}
