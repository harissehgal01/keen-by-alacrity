"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { sb } from "../../lib/supabaseClient";
import { useTheme, Fonts, Lockup, ThemeToggle, Card, Button, Footer } from "../../lib/ui";
import { DISPLAY, MONO } from "../../lib/theme";

export default function Ended() {
  const { C, dark, setDark } = useTheme();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [when, setWhen] = useState("");

  useEffect(() => {
    (async () => {
      const { data: { session } } = await sb().auth.getSession();
      if (!session) return;
      setEmail(session.user.email || "");
      const { data: p } = await sb().from("profiles").select("role, access_ends_at").eq("id", session.user.id).maybeSingle();
      if (!p) return;
      if (p.role === "admin" || !p.access_ends_at || new Date(p.access_ends_at).getTime() > Date.now()) return router.replace("/");
      setWhen(new Date(p.access_ends_at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Karachi" }));
    })();
  }, [router]);

  const signOut = async () => { await sb().auth.signOut(); router.replace("/login"); };

  return (
    <div style={{ minHeight: "100vh", background: C.bg, color: C.ink, fontFamily: "'Inter', sans-serif" }}>
      <Fonts C={C} />
      <div style={{ maxWidth: 460, margin: "0 auto", padding: "24px 16px 48px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <Lockup C={C} sub="Keen" />
          <ThemeToggle C={C} dark={dark} setDark={setDark} />
        </div>

        <h1 style={{ fontFamily: DISPLAY, fontSize: 34, fontWeight: 600, letterSpacing: "-0.02em", lineHeight: 1.15, margin: "24px 0 0" }}>
          Your Keen access has ended
        </h1>

        <Card C={C} style={{ marginTop: 18 }}>
          {email && (
            <>
              <div style={{ fontFamily: MONO, fontSize: 12, letterSpacing: ".08em", textTransform: "uppercase", color: C.muted }}>
                Signed in as
              </div>
              <div style={{ fontSize: 16, marginTop: 6 }}>{email}</div>
            </>
          )}
          <p style={{ fontSize: 14.5, color: C.muted, marginTop: 14, lineHeight: 1.6 }}>
            {when ? `Your access ended on ${when}. ` : ""}Thank you for being part of Keen and for all the hard work.
            If you think this is a mistake, please speak to your teacher.
          </p>
          <Button C={C} variant="secondary" onClick={signOut} style={{ marginTop: 6 }}>Sign out</Button>
        </Card>

        <Footer C={C} />
      </div>
    </div>
  );
}
