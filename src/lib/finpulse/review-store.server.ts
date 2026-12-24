import type { Sql } from "@/lib/db";
import type { Review } from "./reviews.server";
import { pilotN, distribution, type Command, type Vote } from "./customer.ts";
export const columns =
  "r.id::text,r.revision,r.bank_key bank,r.stars,r.body,r.status,r.published::text,coalesce(b.brand,b.name) name";
export const list = " from fp_reviews r join fp_banks b using(bank_key)";
export async function dashboard(sql: Sql) {
  const pending = await sql<{
    email: string;
    id: string;
  }>`select email,id from "user" u where not exists(select 1 from fp_members m where m.user_id=u.id) order by "createdAt" limit 100`;
  const reviews = await sql.query<Review>(
    "select " +
      columns +
      list +
      " where r.status!='removed' order by (r.status='pending') desc,r.updated desc",
  );
  const flags = await sql<{
    id: string;
    reason: string;
    revision: number;
  }>`select review_id::text id,revision,reason from fp_flags where closed is null`;
  const sources = await sql<{
    id: string;
    name: string;
    paused: boolean;
  }>`select s.id,s.name,coalesce(c.paused,false) paused from data_sources s left join fp_source_control c on c.source_id=s.id where s.id like 'rss-%' order by s.name`;
  const log = await sql<{
    actor: string;
    action: string;
    target: string;
    created: string;
  }>`select actor,action,target,created::text from fp_actions order by id desc limit 50`;
  const votes =
    await sql<Vote>`select user_id as "user",bank_key bank,stars,published::text from fp_reviews where status='approved' and published>=now()-interval '365 days'`;
  const stats = [...new Set(votes.map((r) => r.bank))].map((key) => ({
    name: reviews.find((r) => r.bank === key)?.name,
    pilot: pilotN(votes, key, Date.now()),
    ...distribution(votes.filter((r) => r.bank === key).map((r) => r.stars)),
  }));
  return { pending, reviews, flags, sources, log, stats };
}
export async function executeReview(sql: Sql, user: string, c: Command) {
  return sql.transaction(async (tx) => {
    const [member] = await tx<{
      is_admin: boolean;
    }>`select is_admin from fp_members where user_id=${user} for update`;
    if (c.action === "mine") {
      const [review] = await tx.query<Review>(
        "select " + columns + list + " where r.bank_key=$1 and r.user_id=$2",
        [c.bank, user],
      );
      return {
        kind: "mine" as const,
        confirmed: !!member,
        admin: !!member?.is_admin,
        review: review ?? null,
      };
    }
    if (!member) throw Error("Подтвердите аккаунт");
    if (c.action === "admin") {
      if (!member.is_admin) throw Error("Нет доступа");
      return { kind: "admin" as const, data: await dashboard(tx) };
    }
    let target = "";
    if (c.action === "submit" || c.action === "flag") {
      const [limit] = await tx<{
        n: number;
      }>`select count(*)::int n from fp_actions where actor=${user} and action=${c.action} and created>now()-interval '24 hours'`;
      if (limit.n >= 5) throw Error("Дневной лимит");
      if (c.action === "submit") {
        const [bank] =
          await tx`select bank_key from fp_banks where bank_key=${c.bank} and license_status='Действующая'`;
        if (!bank) throw Error("Нет банка");
        const [current] = await tx<{
          revision: number;
        }>`select revision from fp_reviews where user_id=${user} and bank_key=${c.bank}`;
        if ((current?.revision ?? 0) !== c.revision) throw Error("Обновите отзыв");
        const [row] = await tx<{
          id: string;
        }>`insert into fp_reviews(user_id,bank_key,stars,body) values(${user},${c.bank},${c.stars},${c.body})
 on conflict(bank_key,user_id) do update set stars=excluded.stars,body=excluded.body,revision=fp_reviews.revision+1,status='pending',published=null,updated=now() returning id::text`;
        target = row.id;
        await tx`update fp_flags set closed=now() where review_id=${target} and closed is null`;
      } else {
        const [row] =
          await tx`select id from fp_reviews where id=${c.id} and revision=${c.revision} and status='approved' and user_id<>${user} for update`;
        if (!row) throw Error("Нет публикации");
        await tx`insert into fp_flags(review_id,revision,user_id,reason) values(${c.id},${c.revision},${user},${c.reason})`;
        target = c.id;
      }
    } else {
      if (!member.is_admin) throw Error("Нет доступа");
      target = c.id;
      if (c.action === "confirm") {
        await tx`insert into fp_members(user_id) values(${target})`;
      } else if (c.action === "source") {
        if (!target.startsWith("rss-")) throw Error("Источник");
        await tx`insert into fp_source_control values(${target},${c.paused}) on conflict(source_id) do update set paused=excluded.paused`;
        target += c.paused ? " off" : " on";
      } else {
        const [review] = await tx<{
          status: string;
        }>`select status from fp_reviews where id=${target} and revision=${c.revision} and user_id<>${user} for update`;
        if (
          !review ||
          review.status === "removed" ||
          (c.action === "approve" && review.status !== "pending")
        )
          throw Error("Проверьте версию");
        if (c.action === "approve")
          await tx`update fp_reviews set status='approved',published=now() where id=${target}`;
        if (c.action === "remove")
          await tx`update fp_reviews set status='removed',body='' where id=${target}`;
        await tx`update fp_flags set closed=now() where review_id=${target} and revision=${c.revision} and closed is null`;
        target += "/" + c.revision;
      }
    }
    await tx`insert into fp_actions(actor,action,target) values(${user},${c.action},${target})`;
    return { kind: "saved" as const };
  });
}
