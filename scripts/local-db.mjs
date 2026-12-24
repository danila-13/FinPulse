import fs from "node:fs"
import {randomBytes} from "node:crypto"
const files={admin:"postgres",main:"main",demo:"demo"}
const roles={admin:"finpulse_app",main:"finpulse_main",demo:"finpulse_demo"}
export function password(role){
 const file=new URL("../.secrets/"+files[role], import.meta.url)
 const pass=fs.readFileSync(file,"utf8").trim()
 if(!/^[a-f0-9]{64}$/.test(pass))throw Error("Invalid local secret")
 return pass
}
export function localDatabase(role="main",name="finpulse_live"){
 const port=Number(process.env.FINPULSE_DB_PORT||5435)
 if(!Number.isInteger(port)||port<1||port>65535||!/^\w+$/.test(name))throw Error("Invalid configuration")
 const url="postgresql://"+roles[role]+":"+password(role)+"@127.0.0.1:"+port+"/"+name
 if(process.env.DATABASE_URL&&process.env.DATABASE_URL!==url)throw Error("Conflicting DATABASE_URL")
 return url
}
if(process.argv[2]==="--init"){
 fs.mkdirSync(".secrets",{recursive:true,mode:0o700})
 for(const f of Object.values(files))if(!fs.existsSync(".secrets/"+f))fs.writeFileSync(".secrets/"+f,randomBytes(32).toString("hex"),{flag:"wx",mode:0o600})
}
