"use client";
import { useEffect, useState } from "react";
import { sb } from "./supabaseClient";
import { fromIso, iso, DOW, MONTHS } from "./theme";

const MONO = "'Space Mono', monospace";
const DISPLAY = "'Outfit', sans-serif";

export const KINDS = [
  { key: "notes", label: "Notes", order: 0 },
  { key: "worksheet", label: "Worksheet", order: 1 },
  { key: "mock", label: "Mock paper", order: 2 },
  { key: "answer_key", label: "Answer key", order: 3 },
  { key: "other", label: "File", order: 4 },
];
// A file shows to the student when it is set visible, or once its reveal time has passed.
// Answer keys get a reveal time 120 minutes after publishing; "infinity" means kept hidden.
export const isShown = (f) => !!f.visible || (!!f.reveal_at && Date.parse(f.reveal_at) <= Date.now());
export function hiddenLabel(f) {
  const t = f.reveal_at ? Date.parse(f.reveal_at) : NaN;
  if (Number.isNaN(t)) return "Hidden from student";
  const d = new Date(t);
  const sameDay = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return sameDay ? `Shows to student at ${time}` : `Shows to student ${d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}, ${time}`;
}
export const kindLabel = (k) => (KINDS.find((x) => x.key === k) || KINDS[4]).label;
const kindOrder = (k) => (KINDS.find((x) => x.key === k) || KINDS[4]).order;

// Best guess from a file name like "History_Mock_Paper_Answer_Key.pdf".
export function guessKind(name) {
  const n = (name || "").toLowerCase();
  if (/answer|key|solution|mark.?scheme/.test(n)) return "answer_key";
  if (/mock|paper|exam|test/.test(n)) return "mock";
  if (/worksheet|practice|exercise/.test(n)) return "worksheet";
  if (/notes|revision|summary/.test(n)) return "notes";
  return "other";
}
export const titleFromName = (name) =>
  (name || "").replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();

export function sizeLabel(b) {
  if (!b) return "";
  if (b < 1024 * 1024) return `${Math.max(1, Math.round(b / 1024))} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}

// "Test today", "Test tomorrow", "Test Wed 16 Dec", "Test was Mon 14 Dec".
export function testLabel(d) {
  if (!d) return null;
  const days = Math.round((fromIso(d) - fromIso(iso(new Date()))) / 86400000);
  const x = fromIso(d);
  const pretty = `${DOW[x.getDay()]} ${x.getDate()} ${MONTHS[x.getMonth()].slice(0, 3)}`;
  if (days === 0) return { text: "Test today", soon: true };
  if (days === 1) return { text: "Test tomorrow", soon: true };
  if (days < 0) return { text: `Test was ${pretty}`, past: true };
  return { text: `Test ${pretty}`, soon: days <= 7 };
}

// Group files into subjects, nearest upcoming test first, then subjects with no date, then past tests.
export function groupBySubject(files) {
  const today = iso(new Date());
  const map = {};
  files.forEach((f) => { (map[f.subject] = map[f.subject] || []).push(f); });
  const groups = Object.entries(map).map(([subject, list]) => {
    const dates = list.map((f) => f.test_date).filter(Boolean).sort();
    const upcoming = dates.find((d) => d >= today) || null;
    const latest = dates.length ? dates[dates.length - 1] : null;
    list.sort((a, b) => kindOrder(a.kind) - kindOrder(b.kind) || a.title.localeCompare(b.title));
    return { subject, files: list, date: upcoming || latest, rank: upcoming ? 0 : latest ? 2 : 1 };
  });
  groups.sort((a, b) => a.rank - b.rank
    || (a.rank === 0 ? (a.date || "").localeCompare(b.date || "") : a.rank === 2 ? (b.date || "").localeCompare(a.date || "") : 0)
    || a.subject.localeCompare(b.subject));
  return groups;
}

// Opens a private PDF with a short-lived signed link. The tab is opened first so phones don't block it.
export async function openStudyFile(f, { download } = {}) {
  const w = download ? null : window.open("", "_blank");
  const opts = download ? { download: f.file_name || `${titleFromName(f.title)}.pdf` } : undefined;
  const { data, error } = await sb().storage.from("study").createSignedUrl(f.storage_path, 60 * 60, opts);
  if (error || !data?.signedUrl) {
    if (w) w.close();
    return "That file couldn't be opened. Try again in a moment.";
  }
  if (w) w.location.href = data.signedUrl;
  else window.location.href = data.signedUrl;
  return "";
}

export function KindBadge({ C, kind }) {
  const strong = kind === "mock" || kind === "answer_key";
  return (
    <span style={{ fontFamily: MONO, fontSize: 10.5, letterSpacing: ".04em", textTransform: "uppercase", whiteSpace: "nowrap",
      color: strong ? C.deep : C.muted, background: strong ? C.soft : "transparent",
      border: `1px solid ${strong ? C.soft : C.line}`, borderRadius: 999, padding: "2px 8px" }}>
      {kindLabel(kind)}
    </span>
  );
}

export function PdfIcon({ C }) {
  return (
    <svg width="30" height="36" viewBox="0 0 30 36" aria-hidden="true" style={{ flexShrink: 0, display: "block" }}>
      <path d="M3 1h16l8 8v24a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2z" fill={C.soft} stroke={C.line} />
      <path d="M19 1v6a2 2 0 0 0 2 2h6" fill="none" stroke={C.line} />
      <text x="14" y="27" textAnchor="middle" fontFamily={MONO} fontSize="8" fontWeight="700" fill={C.accent}>PDF</text>
    </svg>
  );
}

// Small card on My Keen that leads to the Study tab.
export function StudyCard({ C, studentId, onOpen }) {
  const [count, setCount] = useState(null);
  const [next, setNext] = useState(null);
  useEffect(() => {
    if (!studentId) return;
    (async () => {
      const { data, error } = await sb().from("study_files").select("subject, test_date").eq("student_id", studentId);
      if (error) { setCount(0); return; }
      setCount((data || []).length);
      const today = iso(new Date());
      const up = (data || []).filter((f) => f.test_date && f.test_date >= today).sort((a, b) => a.test_date.localeCompare(b.test_date))[0];
      setNext(up || null);
    })();
  }, [studentId]);
  if (!count) return null;
  const t = next ? testLabel(next.test_date) : null;
  return (
    <button onClick={onOpen}
      style={{ width: "100%", textAlign: "left", display: "flex", alignItems: "center", gap: 14, marginTop: 12,
        background: C.surface, border: `1px solid ${C.line}`, borderRadius: 14, padding: "14px 16px", color: C.ink }}>
      <PdfIcon C={C} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontFamily: DISPLAY, fontSize: 18, fontWeight: 600 }}>Study material</span>
        <span style={{ display: "block", fontSize: 13, color: C.muted, marginTop: 2 }}>
          {count} {count === 1 ? "file" : "files"}{next && t ? ` · ${next.subject}: ${t.text.toLowerCase()}` : ""}
        </span>
      </span>
      <span style={{ color: C.accent, fontSize: 13, fontWeight: 600 }}>Open</span>
    </button>
  );
}
