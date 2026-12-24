import pg from "pg"
import {localDatabase} from "./local-db.mjs"
import {otp} from "./priority11.mjs"
import assert from "node:assert/strict"
// Manual comparison against official tier tables on 23 Dec. No rolling refresh of this date.
const db=new pg.Client(localDatabase())
await db.connect()
try{
 await db.query("begin")
 let count=0
 for(const p of otp){
 for(const [days,rate,min,max] of p.steps){
 const args=[p.url,days,rate,min,max,p.name]
 const where="source_id='bank-reviewed' and source_url=$1 and term_days=$2 and rate_min=$3 and rate_max=$3 and min_amount=$4 and max_amount=$5 and product_name=$6"
 assert.equal((await db.query("select 1 from bank_products where "+where,args)).rowCount,1)
 count+=(await db.query("update bank_products set fetched_at='2026-12-23 13:46+03',conditions=conditions||jsonb_build_object('sourceDate','2026-12-23') where "+where+" and fetched_at<'2026-12-23 13:46+03'",args)).rowCount
 }
 await db.query("update product_links set checked='2026-12-23 13:46+03' where official=$1 and checked<'2026-12-23 13:46+03'",[p.url])
 }
 await db.query("select fp_snapshot('deposit')")
 await db.query("commit");console.log("OTP verified",count)
}finally{await db.end()}
