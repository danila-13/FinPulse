import { localDatabase } from "./local-db.mjs";
import pg from "pg";
const email = process.argv[2];
if (!email || process.argv[3] !== "--verified")
  throw Error("Specify a registered address after independent verification and --verified");
const db = new pg.Client({ connectionString: localDatabase() });
await db.connect();
try {
  const result = await db.query(
    `with member as (
insert into fp_members(user_id,is_admin) select id,true from "user" where email=lower($1)
on conflict(user_id) do update set is_admin=true returning user_id)
insert into fp_actions(actor,action,target) select user_id,'grant-admin',user_id from member`,
    [email],
  );
  if (result.rowCount !== 1) throw Error("Unknown account");
  console.log("Administrator confirmed");
} finally {
  await db.end();
}
