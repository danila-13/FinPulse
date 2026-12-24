import fs from "node:fs"
const state=process.env.FP_STATE,key=process.env.FP_RUN_ID
if(state&&key){
 const worker=process.argv[1].endsWith("worker.mjs")
 const flag=state+(worker?".worker":".ready")
 const check=()=>{
 if(!fs.existsSync(state)||fs.readFileSync(state,"utf8")!==key){
 if(fs.existsSync(flag)&&fs.readFileSync(flag,"utf8")===key)fs.unlinkSync(flag)
 process.exit(0)
 }
 if(!fs.existsSync(flag)||Date.now()-fs.statSync(flag).mtimeMs>5000||fs.readFileSync(flag,"utf8")!==key)fs.writeFileSync(flag,key)
 }
 check();setInterval(check,500).unref()
}