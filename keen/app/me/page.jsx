"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { sb } from "../../lib/supabaseClient";
import { useTheme, Fonts, Lockup, ThemeToggle, Card, Stat, Calendar, Button, Footer } from "../../lib/ui";
import { InstallPrompt } from "../../lib/auth";
import { PushToggle } from "../../lib/push";
import { WeeklyStandings } from "../../lib/standings";
import { HwRow, HwSummary } from "../../lib/homework";
import { StoreEditor, RewardThumb, useStoreEditor } from "../../lib/storeEditor";
import { StudyCard } from "../../lib/study";
import {
  DISPLAY, MONO, CATS, MAXDAY, BLANK, points, MONTHS, iso, pretty, mondayOf,
  RUPEES_PER_BUCK, r1,
} from "../../lib/theme";

export default function Me() {
  const { C, dark, setDark } = useTheme();
  const router = useRouter();
  const [students, setStudents] = useState([]);
  const [childId, setChildId] = useState(null);
  const [recordsByStudent, setRecordsByStudent] = useState({});
  const [bucksByStudent, setBucksByStudent] = useState({});
  const [homeworkByStudent, setHomeworkByStudent] = useState({});
  const [showDoneHw, setShowDoneHw] = useState(false);
  const [rewards, setRewards] = useState([]);
  const [redemptionsByStudent, setRedemptionsByStudent] = useState({});
  const [redeeming, setRedeeming] = useState(false);
  const [redeemErr, setRedeemErr] = useState("");
  const [goalByStudent, setGoalByStudent] = useState({});
  const [adjustmentsByStudent, setAdjustmentsByStudent] = useState({});
  const [finalizedWeeks, setFinalizedWeeks] = useState([]);
  const [resultsByStudent, setResultsByStudent] = useState({});
  const [date, setDate] = useState(iso(new Date()));
  const [cursor, setCursor] = useState(() => { const n = new Date(); return { y: n.getFullYear(), m: n.getMonth() }; });
  const [loading, setLoading] = useState(true);
  const [showCal, setShowCal] = useState(false);
  const storeEditor = useStoreEditor();
  const reloadRewards = async () => {
    const { data } = await sb().from("rewards").select("*").eq("active", true).order("price_rupees");
    setRewards(data || []);
  };

  useEffect(() => {
    (async () => {
      const { data: { session } } = await sb().auth.getSession();
      if (!session) return router.replace("/login");
      const { data: profile } = await sb()
        .from("profiles").select("role, student_id").eq("id", session.user.id).single();
      if (profile?.role === "admin") return router.replace("/teacher");
      if (!profile) return router.replace("/pending");

      const { data: idRows } = await sb().rpc("my_student_ids");
      const ids = (idRows || []).map((r) => (typeof r === "string" ? r : r.my_student_ids)).filter(Boolean);
      if (!ids.length) return router.replace("/pending");

      const [{ data: st }, { data: recs }, { data: wb }, { data: hw }, { data: rw }, { data: rd }, { data: sg }, { data: adj }, { data: fw }, { data: wr2 }] = await Promise.all([
        sb().from("students").select("*").in("id", ids),
        sb().from("day_records").select("*").in("student_id", ids),
        sb().from("weekly_bucks").select("*").in("student_id", ids),
        sb().from("homework").select("*").in("student_id", ids).order("due_date", { nullsFirst: false }),
        sb().from("rewards").select("*").eq("active", true).order("price_rupees"),
        sb().from("redemptions").select("*").in("student_id", ids).order("created_at", { ascending: false }),
        sb().from("savings_goals").select("*").in("student_id", ids),
        sb().from("bucks_adjustments").select("*").in("student_id", ids),
        sb().from("week_finalized").select("week_start"),
        sb().from("week_results").select("*").in("student_id", ids),
      ]);
      setRewards(rw || []);
      const redMap = {};
      (rd || []).forEach((r) => { (redMap[r.student_id] = redMap[r.student_id] || []).push(r); });
      setRedemptionsByStudent(redMap);
      const goalMap = {};
      (sg || []).forEach((g) => { goalMap[g.student_id] = g.reward_id; });
      setGoalByStudent(goalMap);

      const adjMap = {};
      (adj || []).forEach((a) => { (adjMap[a.student_id] = adjMap[a.student_id] || []).push(a); });
      setAdjustmentsByStudent(adjMap);
      setFinalizedWeeks((fw || []).map((x) => x.week_start));
      const wrMap = {};
      (wr2 || []).forEach((r) => { (wrMap[r.student_id] = wrMap[r.student_id] || []).push(r); });
      setResultsByStudent(wrMap);

      setStudents(st || []);
      setChildId((st && st[0]) ? st[0].id : ids[0]);

      const recMap = {};
      (recs || []).forEach((r) => {
        recMap[r.student_id] = recMap[r.student_id] || {};
        recMap[r.student_id][r.on_date] = r;
      });
      setRecordsByStudent(recMap);

      const buckMap = {};
      (wb || []).forEach((b) => { (buckMap[b.student_id] = buckMap[b.student_id] || []).push(b); });
      setBucksByStudent(buckMap);

      const hwMap = {};
      (hw || []).forEach((h) => { (hwMap[h.student_id] = hwMap[h.student_id] || []).push(h); });
      setHomeworkByStudent(hwMap);

      setLoading(false);
    })();
  }, [router]);

  const student = students.find((s) => s.id === childId) || null;
  const records = recordsByStudent[childId] || {};
  const bucks = bucksByStudent[childId] || [];
  const homework = homeworkByStudent[childId] || [];
  const myRedemptions = redemptionsByStudent[childId] || [];
  const rupeesSpentOrPending = myRedemptions.filter((r) => r.status !== "cancelled").reduce((a, r) => a + r.price_rupees, 0);

  const signOut = async () => { await sb().auth.signOut(); router.replace("/login"); };

  const setGoal = async (rewardId) => {
    await sb().from("savings_goals").upsert({ student_id: childId, reward_id: rewardId });
    setGoalByStudent((g) => ({ ...g, [childId]: rewardId }));
  };
  const clearGoal = async () => {
    await sb().from("savings_goals").delete().eq("student_id", childId);
    setGoalByStudent((g) => ({ ...g, [childId]: null }));
  };

  // A student can take back an order until the teacher marks it as bought.
  const cancelOrder = async (r) => {
    setRedeemErr("");
    const { data, error } = await sb().from("redemptions").update({ status: "cancelled" }).eq("id", r.id).eq("status", "requested").select();
    if (error || !data || !data.length) {
      setRedeemErr("That order has already been bought, so it can't be removed now.");
    }
    const { data: rd } = await sb().from("redemptions").select("*").eq("student_id", childId).order("created_at", { ascending: false });
    setRedemptionsByStudent((m) => ({ ...m, [childId]: rd || [] }));
  };

  const redeem = async (reward, available) => {
    if (reward.price_rupees > available) return;
    setRedeeming(true); setRedeemErr("");
    const { error } = await sb().from("redemptions").insert({
      student_id: childId, reward_id: reward.id, reward_name: reward.name, price_rupees: reward.price_rupees,
    });
    setRedeeming(false);
    if (error) setRedeemErr("That didn't go through — try again.");
    else {
      const { data: rd } = await sb().from("redemptions").select("*").eq("student_id", childId).order("created_at", { ascending: false });
      setRedemptionsByStudent((m) => ({ ...m, [childId]: rd || [] }));
    }
  };

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", background: C.bg, color: C.muted, fontFamily: "'Inter', sans-serif", padding: 24 }}>
        <Fonts C={C} />Loading your card…
      </div>
    );
  }

  const inMonth = (k) => { const d = new Date(k); return d.getFullYear() === cursor.y && d.getMonth() === cursor.m; };
  const monthKeys = Object.keys(records).filter(inMonth);
  const monthPoints = monthKeys.reduce((a, k) => a + points(records[k]), 0);
  const allPoints = Object.keys(records).reduce((a, k) => a + points(records[k]), 0);
  const held = monthKeys.filter((k) => ["present", "absent"].includes(records[k].attendance)).length;
  const present = monthKeys.filter((k) => records[k].attendance === "present").length;
  const missed = held - present;
  const pct = held ? Math.round((present / held) * 100) : 0;

  const today = records[date] || BLANK;
  const adjustments = adjustmentsByStudent[childId] || [];
  const bankedBucks = resultsByStudent[childId] || [];
  const totalBucks = r1(bankedBucks.reduce((a, b) => a + r1(b.bucks), 0)
    + adjustments.reduce((a, adj) => a + r1(adj.bucks), 0));
  const totalRupees = totalBucks * RUPEES_PER_BUCK;
  const firsts = bankedBucks.filter((b) => b.place === 1).length;
  const seconds = bankedBucks.filter((b) => b.place === 2).length;
  const thirds = bankedBucks.filter((b) => b.place === 3).length;
  const lastDeclaredWeek = finalizedWeeks.length ? [...finalizedWeeks].sort().reverse()[0] : null;
  const lastWeekPlace = lastDeclaredWeek
    ? bankedBucks.find((b) => b.week_start === lastDeclaredWeek)?.place
    : null;

  return (
    <div style={{ minHeight: "100vh", background: C.bg, color: C.ink, fontFamily: "'Inter', sans-serif" }}>
      <Fonts C={C} />
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "22px 16px 48px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <Lockup C={C} sub={`Keen · ${MONTHS[cursor.m]}`} />
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", justifyContent: "flex-end" }}>
            <ThemeToggle C={C} dark={dark} setDark={setDark} />
            <button onClick={() => router.push("/feed")} style={{ background: "transparent", color: C.accent, fontSize: 13, fontWeight: 600 }}>Feed</button>
            <button onClick={() => router.push("/study")} style={{ background: "transparent", color: C.accent, fontSize: 13, fontWeight: 600 }}>Study</button>
            <button onClick={() => router.push("/rules")} style={{ background: "transparent", color: C.accent, fontSize: 13, fontWeight: 600 }}>Rules</button>
            <button onClick={() => router.push("/updates")} style={{ background: "transparent", color: C.accent, fontSize: 13, fontWeight: 600 }}>New</button>
            <button onClick={() => router.push("/ideas")} style={{ background: "transparent", color: C.accent, fontSize: 13, fontWeight: 600 }}>Ideas</button>
            <button onClick={signOut} style={{ background: "transparent", color: C.muted, fontSize: 13, fontWeight: 600 }}>Sign out</button>
          </div>
        </div>

        {students.length > 1 ? (
          <div style={{ display: "flex", gap: 6, marginTop: 18, flexWrap: "wrap" }}>
            {students.map((s) => {
              const on = s.id === childId;
              return (
                <button key={s.id} onClick={() => setChildId(s.id)}
                  style={{ background: on ? C.accent : "transparent", color: on ? C.onAccent : C.ink,
                    border: `1px solid ${on ? C.accent : C.line}`, borderRadius: 999, padding: "8px 16px", fontSize: 13.5, fontWeight: 500 }}>
                  {s.name}
                </button>
              );
            })}
          </div>
        ) : null}

        <h1 style={{ fontFamily: DISPLAY, fontSize: 40, fontWeight: 600, letterSpacing: "-0.02em", lineHeight: 1.1, margin: "18px 0 0" }}>
          {student?.name}
          {lastWeekPlace === 1 ? <span style={{ marginLeft: 10, fontSize: 30 }}>👑</span> : null}
        </h1>
        {student?.schedule ? <div style={{ fontSize: 13.5, color: C.muted, marginTop: 6 }}>{student.schedule}</div> : null}
        <PushToggle C={C} />
        <StudyCard C={C} studentId={childId} onOpen={() => router.push("/study")} />

        <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
          <Stat C={C} label={`Points in ${MONTHS[cursor.m].slice(0, 3)}`} value={monthPoints} big />
          <Stat C={C} label="Classes attended" value={`${present}/${held}`} />
          <Stat C={C} label="Attendance" value={`${pct}%`} />
        </div>

        <Card C={C} style={{ marginTop: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <h3 style={{ fontFamily: DISPLAY, fontSize: 22, fontWeight: 600, margin: 0 }}>Recent activity</h3>
            <button onClick={() => setShowCal(!showCal)} style={{ background: "transparent", color: C.accent, fontSize: 12.5, fontWeight: 600 }}>
              {showCal ? "Hide calendar" : "View calendar"}
            </button>
          </div>
          {Object.keys(records).sort().reverse().slice(0, 8).length === 0 ? (
            <p style={{ fontSize: 13.5, color: C.muted, marginTop: 10 }}>Nothing logged yet — check back after your next class.</p>
          ) : (
            Object.keys(records).sort().reverse().slice(0, 8).map((k) => {
              const r = records[k];
              const pts = points(r);
              const sel = k === date;
              return (
                <button key={k} onClick={() => setDate(k)}
                  style={{ width: "100%", textAlign: "left", display: "flex", alignItems: "center", gap: 10,
                    padding: "10px 0", borderTop: `1px solid ${C.line}`, background: sel ? C.soft : "transparent",
                    borderRadius: sel ? 8 : 0, marginTop: 4 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 999, flexShrink: 0,
                    background: r.attendance === "absent" ? C.warn : r.attendance === "present" || pts ? C.accent : C.dim }} />
                  <span style={{ flex: 1, fontSize: 14 }}>{pretty(k)}</span>
                  <span style={{ fontSize: 12, color: C.muted }}>
                    {r.attendance === "present" ? "Present" : r.attendance === "absent" ? "Absent" : r.attendance === "no_class" ? "No class" : ""}
                  </span>
                  <span style={{ fontFamily: MONO, fontSize: 14, fontWeight: 700, color: C.accent, width: 30, textAlign: "right" }}>{pts}</span>
                </button>
              );
            })
          )}
        </Card>

        {showCal && (
        <div style={{ marginTop: 12 }}>
          <Calendar C={C} cursor={cursor} setCursor={setCursor} date={date} onPick={setDate}
            marks={(k) => {
              const r = records[k];
              if (!r) return null;
              if (r.attendance === "absent") return { bg: C.absentBg, dot: C.warn };
              if (r.attendance === "present" || points(r)) return { bg: C.soft, dot: C.accent };
              return null;
            }} />
          <div style={{ display: "flex", gap: 14, marginTop: 10, fontSize: 12, color: C.muted, flexWrap: "wrap" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              <span style={{ width: 8, height: 8, borderRadius: 999, background: C.accent }} />Attended
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              <span style={{ width: 8, height: 8, borderRadius: 999, background: C.warn }} />Missed
            </span>
            <span>Tap a date to see that day</span>
          </div>
        </div>
        )}

        <Card C={C} style={{ marginTop: 12 }}>
          <h3 style={{ fontFamily: DISPLAY, fontSize: 22, fontWeight: 600, margin: 0 }}>{pretty(date)}</h3>
          <div style={{ fontSize: 13, color: C.muted, marginTop: 2 }}>
            {today.attendance === "present" ? "Present"
              : today.attendance === "absent" ? "Absent"
              : today.attendance === "no_class" ? "No class" : "Not marked"}
          </div>
          {CATS.map((c) => {
            const v = today[c.key] || 0;
            return (
              <div key={c.key} style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 12 }}>
                <div style={{ flex: 1, fontSize: 13.5 }}>{c.label}</div>
                <div style={{ display: "flex", gap: 3 }}>
                  {[0, 1, 2, 3, 4].map((n) => (
                    <span key={n} style={{ width: 9, height: 9, borderRadius: 2, background: n < v ? C.accent : C.line }} />
                  ))}
                </div>
                <div style={{ fontFamily: MONO, fontSize: 12, color: v ? C.accent : C.muted, width: 46, textAlign: "right" }}>
                  {v * c.weight} pts
                </div>
              </div>
            );
          })}
          {today.bonus ? (
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 12, fontSize: 13.5 }}>
              <span>Bonus or penalty</span>
              <span style={{ fontFamily: MONO, color: today.bonus < 0 ? C.warn : C.accent }}>
                {today.bonus > 0 ? `+${today.bonus}` : today.bonus}
              </span>
            </div>
          ) : null}
          {(() => {
            const dayHw = homework.filter((h) => h.set_on === date || h.due_date === date);
            if (!dayHw.length) return null;
            return (
              <div style={{ marginTop: 14, paddingTop: 14, borderTop: `1px solid ${C.line}` }}>
                <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>Homework for this day</div>
                {dayHw.map((h) => <HwRow key={h.id} C={C} h={h} />)}
              </div>
            );
          })()}

          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 14, paddingTop: 12, borderTop: `1px solid ${C.line}` }}>
            <span style={{ fontSize: 13, color: C.muted }}>Day total</span>
            <span style={{ fontFamily: MONO, fontWeight: 700, color: C.accent }}>{points(today)} / {MAXDAY}</span>
          </div>
        </Card>


        {homework.length ? (
          <Card C={C} style={{ marginTop: 12 }}>
            <h3 style={{ fontFamily: DISPLAY, fontSize: 22, fontWeight: 600, margin: 0 }}>Homework</h3>
            <HwSummary C={C} list={homework} />
            {(() => {
              const open = homework.filter((h) => h.status !== "done");
              const done = homework.filter((h) => h.status === "done");
              const shownDone = showDoneHw ? done : done.slice(-2);
              return (
                <div style={{ marginTop: 10 }}>
                  {open.map((h) => <HwRow key={h.id} C={C} h={h} />)}
                  {shownDone.map((h) => <HwRow key={h.id} C={C} h={h} />)}
                  {done.length > 2 ? (
                    <button onClick={() => setShowDoneHw((v) => !v)}
                      style={{ background: "transparent", color: C.accent, fontSize: 12.5, fontWeight: 500, marginTop: 8 }}>
                      {showDoneHw ? "Hide finished" : `Show all finished (${done.length})`}
                    </button>
                  ) : null}
                </div>
              );
            })()}
          </Card>
        ) : null}
        <WeeklyStandings C={C} highlightIds={childId ? [childId] : []} />

        <Card C={C} style={{ marginTop: 12 }}>
          <h3 style={{ fontFamily: DISPLAY, fontSize: 22, fontWeight: 600, margin: 0 }}>Alacrity Bucks</h3>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginTop: 10 }}>
            <span style={{ fontFamily: MONO, fontSize: 34, fontWeight: 700, color: C.accent }}>{totalBucks}</span>
            <span style={{ fontSize: 15, color: C.muted }}>= Rs {totalRupees}</span>
          </div>
          <div style={{ fontSize: 13, color: C.muted, marginTop: 6, lineHeight: 1.5 }}>
            1st place earns 10 bucks, 2nd earns 6, 3rd earns 2 · 1 buck is worth Rs {RUPEES_PER_BUCK}.
            Ties within a place split it evenly.
          </div>
          {lastWeekPlace ? (
            <div style={{ background: C.soft, borderRadius: 10, padding: 12, marginTop: 12, display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: 26, lineHeight: 1 }}>
                {lastWeekPlace === 1 ? "👑" : lastWeekPlace === 2 ? "🥈" : "🥉"}
              </span>
              <span style={{ fontSize: 14, color: C.deep, fontWeight: 600 }}>
                {lastWeekPlace === 1 ? "Winner of last week!" : lastWeekPlace === 2 ? "2nd place last week" : "3rd place last week"}
              </span>
            </div>
          ) : null}

          {(firsts || seconds || thirds) ? (
            <div style={{ display: "flex", gap: 16, marginTop: 12, paddingTop: 12, borderTop: `1px solid ${C.line}`, flexWrap: "wrap" }}>
              {firsts ? (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13.5 }}>
                  <span style={{ fontSize: 18 }}>👑</span>
                  <span style={{ fontFamily: MONO, fontWeight: 700 }}>{firsts}</span>
                  <span style={{ color: C.muted }}>{firsts === 1 ? "win" : "wins"}</span>
                </span>
              ) : null}
              {seconds ? (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13.5 }}>
                  <span style={{ fontSize: 18 }}>🥈</span>
                  <span style={{ fontFamily: MONO, fontWeight: 700 }}>{seconds}</span>
                  <span style={{ color: C.muted }}>2nd</span>
                </span>
              ) : null}
              {thirds ? (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13.5 }}>
                  <span style={{ fontSize: 18 }}>🥉</span>
                  <span style={{ fontFamily: MONO, fontWeight: 700 }}>{thirds}</span>
                  <span style={{ color: C.muted }}>3rd</span>
                </span>
              ) : null}
            </div>
          ) : null}

          <div style={{ fontSize: 12.5, color: C.muted, marginTop: 12, lineHeight: 1.5 }}>
            This week's placing isn't shown until the week is over — check back after it finishes.
          </div>
        </Card>

        {(() => {
          const available = Math.max(0, totalRupees - rupeesSpentOrPending);
          const goalId = goalByStudent[childId];
          const goalReward = goalId ? rewards.find((r) => r.id === goalId) : null;
          return (
            <>
              {goalReward ? (
                <Card C={C} style={{ marginTop: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                    <h3 style={{ fontFamily: DISPLAY, fontSize: 20, fontWeight: 600, margin: 0 }}>Saving for {goalReward.name}</h3>
                    <button onClick={clearGoal} style={{ background: "transparent", color: C.muted, fontSize: 12, fontWeight: 500 }}>Change</button>
                  </div>
                  <div style={{ fontSize: 13, color: C.muted, marginTop: 8 }}>
                    Rs {available} of Rs {goalReward.price_rupees}
                  </div>
                  <div style={{ marginTop: 10, height: 8, borderRadius: 999, background: C.line, overflow: "hidden" }}>
                    <div style={{ width: `${Math.min(100, (available / goalReward.price_rupees) * 100)}%`, height: "100%", background: C.accent }} />
                  </div>
                  {available >= goalReward.price_rupees ? (
                    <div style={{ fontSize: 13, color: C.accent, marginTop: 10, fontWeight: 600 }}>You've got enough — redeem it below!</div>
                  ) : (
                    <div style={{ fontSize: 12.5, color: C.muted, marginTop: 10 }}>Rs {goalReward.price_rupees - available} to go</div>
                  )}
                </Card>
              ) : null}

              {storeEditor.until ? (
                <StoreEditor C={C} userId={storeEditor.userId} until={storeEditor.until} onChanged={reloadRewards} />
              ) : null}

              <Card C={C} style={{ marginTop: 12 }}>
                <h3 style={{ fontFamily: DISPLAY, fontSize: 22, fontWeight: 600, margin: 0 }}>Spend your bucks</h3>
                <div style={{ fontSize: 13, color: C.muted, marginTop: 6 }}>
                  Rs {available} left to spend
                  {rupeesSpentOrPending ? ` · Rs ${rupeesSpentOrPending} spent or on hold` : ""}
                </div>

                {rewards.length === 0 ? (
                  <p style={{ fontSize: 13.5, color: C.muted, marginTop: 12 }}>Nothing in the store yet.</p>
                ) : (
                  <div style={{ marginTop: 12 }}>
                    {rewards.map((r) => {
                      const canAfford = r.price_rupees <= available;
                      const isGoal = r.id === goalId;
                      return (
                        <div key={r.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: `1px solid ${C.line}`, paddingTop: 10, marginTop: 10 }}>
                          {r.image_url ? <div style={{ marginRight: 10 }}><RewardThumb C={C} r={r} size={52} /></div> : null}
                          <div style={{ minWidth: 0, flex: 1, marginRight: 10 }}>
                            <div style={{ fontSize: 14.5 }}>{r.name}</div>
                            {r.description ? (
                              <div style={{ fontSize: 12, color: C.muted, marginTop: 2, lineHeight: 1.4 }}>{r.description}</div>
                            ) : null}
                            <div style={{ fontFamily: MONO, fontSize: 12, color: C.muted, marginTop: 2 }}>
                              Rs {r.price_rupees}{!canAfford ? ` · Rs ${r.price_rupees - available} more needed` : ""}
                            </div>
                          </div>
                          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                            {!isGoal ? (
                              <button onClick={() => setGoal(r.id)}
                                style={{ background: "transparent", color: C.muted, border: `1px solid ${C.line}`, borderRadius: 999, padding: "7px 10px", fontSize: 11.5, fontWeight: 500 }}>
                                Save for this
                              </button>
                            ) : null}
                            <button onClick={() => redeem(r, available)} disabled={!canAfford || redeeming}
                              style={{ background: canAfford ? C.accent : "transparent", color: canAfford ? C.onAccent : C.muted,
                                border: `1px solid ${canAfford ? C.accent : C.line}`, borderRadius: 999, padding: "7px 16px", fontSize: 12.5, fontWeight: 500,
                                opacity: redeeming ? 0.6 : 1 }}>
                              Redeem
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {redeemErr ? <div style={{ color: C.warn, fontSize: 13, marginTop: 10 }}>{redeemErr}</div> : null}

              {myRedemptions.length ? (
                <div style={{ marginTop: 16, paddingTop: 14, borderTop: `1px solid ${C.line}` }}>
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Your requests</div>
                  {myRedemptions.map((r) => (
                    <div key={r.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 13, marginTop: 8, gap: 8 }}>
                      <span style={{ flex: 1, minWidth: 0, textDecoration: r.status === "cancelled" ? "line-through" : "none", color: r.status === "cancelled" ? C.muted : C.ink }}>{r.reward_name}</span>
                      <span style={{ color: r.status === "given" ? C.accent : r.status === "cancelled" ? C.warn : C.muted, fontFamily: MONO, fontSize: 12 }}>
                        {r.status === "given" ? "bought" : r.status === "requested" ? "waiting" : "removed"}
                      </span>
                      {r.status === "requested" ? (
                        <button onClick={() => cancelOrder(r)} aria-label={`Remove my order: ${r.reward_name}`}
                          style={{ background: "transparent", color: C.warn, border: `1px solid ${C.line}`, borderRadius: 999, padding: "5px 12px", fontSize: 12, fontWeight: 500 }}>
                          Remove
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
              </Card>
            </>
          );
        })()}

        <Card C={C} style={{ marginTop: 12 }}>
          <h3 style={{ fontFamily: DISPLAY, fontSize: 22, fontWeight: 600, margin: 0 }}>Points, all time</h3>
          <div style={{ fontFamily: MONO, fontSize: 26, fontWeight: 700, marginTop: 6 }}>{allPoints}</div>
        </Card>

        <p style={{ color: C.muted, fontSize: 12, marginTop: 20, lineHeight: 1.6 }}>
          A perfect day is {MAXDAY} points: each category is scored 0–5, then multiplied by how much it counts.
          You're seeing your own card only.
        </p>
        <InstallPrompt C={C} />
        <Footer C={C} />
      </div>
    </div>
  );
}
