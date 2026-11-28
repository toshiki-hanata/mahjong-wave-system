"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
export function MemberCheckoutRefresh({active}:{active:boolean}){
  const router=useRouter();
  useEffect(()=>{if(!active)return;const timer=setInterval(()=>{if(!document.hidden&&navigator.onLine)router.refresh();},30000);return()=>clearInterval(timer);},[active,router]);
  if(!active)return null;
  return <p>退店後のポイントはこの画面へ反映されます。<button className="button button-secondary" type="button" onClick={()=>router.refresh()}>最新の状態を確認</button></p>;
}