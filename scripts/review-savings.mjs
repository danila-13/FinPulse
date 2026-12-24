// Reconcile historical savings records only for individually identified pairs.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {createHash}from 'node:crypto'
import {localDatabase} from './local-db.mjs'
import {extractStructuredProducts} from '../src/lib/finpulse/ingest.server.ts'
import {level} from '../src/lib/finpulse/evidence.ts'
import pg from 'pg'
const hash=s=>createHash('sha256').update(s).digest('hex')
const root='.local/expansion/'
const data=JSON.parse(fs.readFileSync(root+'savings-batch.json'))
const c=new pg.Client(localDatabase())
const normalize=s=>s.toLowerCase().replaceAll('ё','е').trim()
await c.connect()
try{
 await c.query('begin')
 await c.query("select pg_advisory_xact_lock(8181,hashtext('savings'))")
 await c.query("select id from data_sources where id='banki-products' for update")
 await c.query("select fp_snapshot('savings')")
 let count=0
 for(const [reg,id] of [['2673',22988],['3354',22969],['3354',24310],['3349',20301],['1067',26373],['1581',25543],['3001',26375],['2306',24565]]){
  const url='https://www.banki.ru/products/deposits/deposit/'+id+'/'
  const list=data.products.find(p=>p.sourceUrl===url).conditions.sourceList
  const file=root+hash(list)+'.html',html=fs.readFileSync(file,'utf8'),proof=data.proof[list]
  assert.equal(hash(html),proof.sha256)
  assert.equal(proof.date,fs.statSync(file).mtime.toISOString())
  const p=extractStructuredProducts(html,'deposit',list).find(p=>p.sourceUrl===url)
  assert.equal(p.kind,'savings')
  assert.equal(level({...p,activeBank:true,currency:'RUB',updated:proof.date,sourceId:'banki-products'}),'B')
  const candidates=(await c.query(`select p.id,p.product_name,p.conditions from bank_products p join fp_banks b using(bank_key)
   where reg_number=$1 and license_status='Действующая' and p.kind='savings' and p.currency='RUB' and p.source_id<>'banki-products'
   and (p.fetched_at<now()-interval '7 days' or p.conditions?'review') and not exists(select 1 from bank_products x where x.source_url=$2) for update of p`,[reg,url])).rows.filter(x=>normalize(x.product_name)===normalize(p.productName))
  if(!candidates.length)continue
  assert.equal(candidates.length,1)
  const old=candidates[0]
  assert(['ежедневн','минимальн'].some(k=>old.conditions.basis.toLowerCase().includes(k)&&p.conditions.basis.includes(k)))
  await c.query(`update bank_products set source_id='banki-products',source_url=$2,fetched_at=$3,bank_name=$4,product_name=$5,rate=$6,rate_min=$7,rate_max=$8,min_amount=$9,max_amount=$10,features=$11,conditions=$12,key_rate=null,spread=null,published_at=null where id=$1`,[old.id,url,proof.date,p.bankName,p.productName,p.rate,p.rateMin,p.rateMax,p.minAmount,p.maxAmount,p.features,p.conditions])
  count++
 }
 await c.query("select fp_snapshot('savings')")
 await c.query(process.argv.includes('--apply')?'commit':'rollback')
 console.log({count})
}finally{await c.end()}