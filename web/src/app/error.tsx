"use client";
import {useEffect} from "react";
import Link from "next/link";
export default function ErrorPage({reset}:{error:Error&{digest?:string};reset:()=>void}){
 useEffect(()=>{
  const allowed=["dashboard","today","assistant","leads","campaigns","outreach","history","admin","settings","teams","support","owner","login","signup","onboarding"];
  const segment=location.pathname.split("/")[1];
  // No error message, stack, complete URL or user information is sent.
  fetch("/api/agent/telemetry",{method:"POST",headers:{"Content-Type":"application/json","X-Outrivo-Request":"1"},body:JSON.stringify({source:"browser",route:allowed.includes(segment)?segment:"other",code:"render_error"})}).catch(()=>{});
 },[]);
 return <main className="workspace-loading"><h1>Something went wrong</h1><p>Try again or return to your dashboard. You can also contact support if the problem keeps happening.</p><button className="ws-button ws-primary" onClick={reset}>Try again</button><Link href="/dashboard" className="ws-button">Dashboard</Link><a href="mailto:mananarshad351@gmail.com">Contact support</a></main>;
}
