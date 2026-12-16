"use client";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { sb } from "./supabaseClient";

// Sends anyone whose Keen access has ended to /ended. The database already hides
// their data once the end date passes; this only gives them a clear screen.
export default function AccessGate() {
  const path = usePathname();
  const router = useRouter();
  useEffect(() => {
    if (!path || path.startsWith("/ended") || path.startsWith("/login") || path.startsWith("/signup") || path.startsWith("/demo")) return;
    let cancelled = false;
    (async () => {
      const { data: { session } } = await sb().auth.getSession();
      if (!session || cancelled) return;
      const { data: p } = await sb().from("profiles").select("role, access_ends_at").eq("id", session.user.id).maybeSingle();
      if (cancelled || !p || p.role === "admin" || !p.access_ends_at) return;
      if (new Date(p.access_ends_at).getTime() <= Date.now()) router.replace("/ended");
    })();
    return () => { cancelled = true; };
  }, [path, router]);
  return null;
}
