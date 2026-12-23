"use client";
import Link from "next/link";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, type User } from "@/lib/api";
const Session = createContext(false);
export function LandingSession({ children }: { children: ReactNode }) {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    let active = true;
    api<{ user: User }>("auth/me").then(() => { if (active) setSignedIn(true); }).catch(() => {});
    return () => { active = false; };
  }, []);
  return <Session.Provider value={signedIn}>{children}</Session.Provider>;
}
export function LandingAccountLink({ href, className, children, signedInText = "Open workspace", hideWhenSignedIn = false }: { href: string; className?: string; children: ReactNode; signedInText?: string; hideWhenSignedIn?: boolean }) {
  const signedIn = useContext(Session);
  if (signedIn && hideWhenSignedIn) return null;
  return <Link className={className} href={signedIn ? "/dashboard" : href}>{signedIn ? signedInText : children}</Link>;
}
