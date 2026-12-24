import {createFileRoute} from "@tanstack/react-router"
async function handle({request}:{request:Request}){
 const path=new URL(request.url).pathname
 if(!["/api/auth/get-session","/api/auth/sign-in/email","/api/auth/sign-up/email","/api/auth/sign-out"].includes(path))return new Response(null,{status:404})
 const {auth}=await import("@/lib/auth/server")
 return auth.handler(request)
}
export const Route=createFileRoute("/api/auth/$")({server:{handlers:{GET:handle,POST:handle}}})
