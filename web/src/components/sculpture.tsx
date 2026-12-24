"use client";
import { useEffect, useRef } from "react";

// Perspective projection of a twisting stack of elliptical glass fins.
export default function Sculpture({step, paused}:{step:number;paused:boolean}) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const target=useRef(0);
  const freeze=useRef(false);
  useEffect(()=>{target.current=step;freeze.current=paused;},[step,paused]);
  useEffect(()=>{
    const el=canvas.current;
    const ctx=el?.getContext("2d");
    const panel=el?.closest("section");
    if(!el||!ctx||!panel)return;
    const motion=matchMedia("(prefers-reduced-motion: reduce)");
    const tau=2*Math.PI;
    let frame=0,last=0,phase=0,angle=0,mx=0,my=0,dx=0,dy=0,visible=false;
    const unit=Array.from({length:49},(_,i)=>[Math.cos(tau*i/48),Math.sin(tau*i/48)]);
    function paint(){
      if(!ctx||!el)return;
      const w=el.width,h=el.height;
      ctx.clearRect(0,0,w,h);
      const scale=Math.min(w,h)*.39;
      const pitch=.68+.14*Math.sin(phase)+my*.32;
      const cp=Math.cos(pitch),sp=Math.sin(pitch);
      const roll=-.68+mx*.27+.13*Math.sin(phase*.75)+angle*.38;
      const cr=Math.cos(roll),sr=Math.sin(roll);
      const fins=Array.from({length:136},(_,i)=>{
        const u=tau*i/136,cu=Math.cos(u),su=Math.sin(u);
        const twist=u*1.5+phase+angle*1.05;
        const ct=Math.cos(twist),st=Math.sin(twist);
        const wave=.14*Math.sin(3*u+phase*1.2);
        const depth=su*sp+wave*cp;
        const path=new Path2D();
        for(const [a,b] of unit){
          const radius=.88+.42*a*ct-.17*b*st;
          const z=wave+.42*a*st+.17*b*ct;
          const x=radius*cu,y=radius*su*cp-z*sp;
          const k=scale/(1-(radius*su*sp+z*cp)*.14);
          path.lineTo(w*.5+(x*cr-y*sr)*k,h*.5+(x*sr+y*cr)*k);
        }
        path.closePath();
        return {path,depth,light:(1+Math.cos(u*2+phase-.5))/2};
      }).sort((a,b)=>a.depth-b.depth);
      const glass=ctx.createLinearGradient(w*.15,h*.15,w*.82,h*.84);
      glass.addColorStop(0,"#859bc9");glass.addColorStop(.29,"#283e69");
      glass.addColorStop(.52,"#132240");glass.addColorStop(.75,"#833f52");glass.addColorStop(1,"#ff7963");
      ctx.lineWidth=Math.max(1,w/530);
      for(const {path,depth,light} of fins){
        ctx.globalAlpha=.81;ctx.fillStyle=glass;ctx.fill(path);
        ctx.globalAlpha=.5+.46*light;
        ctx.strokeStyle=depth>.14?"#ffab91":"#adc4eb";
        ctx.stroke(path);
      }
      ctx.globalAlpha=1;
    }
    function tick(now:number){
      frame=0;
      if(!visible||document.hidden)return;
      if(now-last<32){frame=requestAnimationFrame(tick);return;}
      const dt=Math.min(60,now-last);last=now;
      const still=motion.matches||freeze.current;
      if(!still)phase+=dt*.00038;
      const ease=still?1:1-Math.exp(-dt/180);
      mx+=((still?0:dx)-mx)*ease;my+=((still?0:dy)-my)*ease;
      angle+=(target.current-angle)*ease;
      paint();
      if(!still)frame=requestAnimationFrame(tick);
    }
    function wake(){if(!frame&&visible&&!document.hidden)frame=requestAnimationFrame(tick);}
    function resize(){
      if(!el)return;
      const ratio=Math.min(devicePixelRatio,1.65);
      el.width=Math.round(el.clientWidth*ratio);el.height=Math.round(el.clientHeight*ratio);
      wake();
    }
    function follow(e:PointerEvent){
      if(!panel||e.pointerType==="touch")return;
      const b=panel.getBoundingClientRect();
      dx=2*(e.clientX-b.left)/b.width-1;dy=2*(e.clientY-b.top)/b.height-1;
    }
    function reset(){dx=dy=0;}
    const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;wake();});
    const sizes=new ResizeObserver(resize);
    sizes.observe(el);observer.observe(el);
    panel.addEventListener("pointermove",follow);panel.addEventListener("pointerleave",reset);
    motion.addEventListener("change",wake);document.addEventListener("visibilitychange",wake);
    el.addEventListener("redraw",wake);
    return ()=>{
      observer.disconnect();sizes.disconnect();cancelAnimationFrame(frame);
      panel.removeEventListener("pointermove",follow);panel.removeEventListener("pointerleave",reset);
      motion.removeEventListener("change",wake);document.removeEventListener("visibilitychange",wake);
      el.removeEventListener("redraw",wake);
    };
  },[]);
  useEffect(()=>{canvas.current?.dispatchEvent(new Event("redraw"));},[step,paused]);
  return <canvas ref={canvas} className="orbit-art" aria-hidden="true"/>;
}
