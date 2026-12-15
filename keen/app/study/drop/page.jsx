"use client";
// Publish page for Claude Duet: takes a .keenpack bundle (several PDFs plus who each one is for)
// and sends each PDF to the study-files function. Needs a short-lived upload code, so it does
// nothing for anyone else.
import { useState } from "react";
import { useTheme, Fonts, Lockup, ThemeToggle, Card, Input, Footer } from "../../../lib/ui";
import { MONO } from "../../../lib/theme";

const FN = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/study-files`;
const MAGIC = "KEENPACK";

function readPack(buf) {
  const head = new TextDecoder().decode(new Uint8Array(buf, 0, 8));
  if (head !== MAGIC) throw new Error("This is not a Keen pack file.");
  const len = new DataView(buf).getUint32(8);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 12, len)));
  const start = 12 + len;
  return (meta.files || []).map((f) => ({ ...f, blob: new Blob([new Uint8Array(buf, start + f.offset, f.length)], { type: "application/pdf" }) }));
}

export default function Drop() {
  const { C, dark, setDark } = useTheme();
  const [code, setCode] = useState("");
  const [log, setLog] = useState([]);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState("");

  async function onFile(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setLog([]); setSummary("");
    if (!code.trim()) { setSummary("Enter the upload code first."); return; }
    let items;
    try { items = readPack(await file.arrayBuffer()); } catch (err) { setSummary(err.message); return; }
    setBusy(true);
    let ok = 0, bad = 0;
    for (const it of items) {
      const fd = new FormData();
      for (const k of ["student", "subject", "title", "kind", "test_date", "visible", "replaces", "reveal_at"]) {
        if (it[k] !== undefined && it[k] !== null && it[k] !== "") fd.append(k, String(it[k]));
      }
      fd.append("file", it.blob, it.file_name || "file.pdf");
      let line;
      try {
        const r = await fetch(FN, { method: "POST", headers: { "x-study-secret": code.trim() }, body: fd });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) { ok++; line = `OK  ${j.student} | ${it.subject} | ${it.title}`; }
        else { bad++; line = `FAILED  ${it.file_name}: ${j.error || r.status}`; }
      } catch (err) { bad++; line = `FAILED  ${it.file_name}: ${err.message}`; }
      setLog((l) => [...l, line]);
    }
    setBusy(false);
    setSummary(`Finished: ${ok} uploaded, ${bad} failed.`);
  }

  return (
    <div style={{ minHeight: "100vh", background: C.bg, color: C.ink, fontFamily: "'Inter', sans-serif" }}>
      <Fonts C={C} />
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "22px 16px 48px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
          <Lockup C={C} sub="Study" />
          <ThemeToggle C={C} dark={dark} setDark={setDark} />
        </div>
        <Card C={C} style={{ marginTop: 18 }}>
          <div style={{ fontWeight: 600, fontSize: 16, marginBottom: 6 }}>Publish study files</div>
          <div style={{ color: C.muted, fontSize: 13.5, marginBottom: 14 }}>For Claude Duet. Enter the upload code, then choose a Keen pack file.</div>
          <label style={{ fontSize: 13, color: C.muted }}>Upload code</label>
          <Input C={C} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" spellCheck={false} aria-label="Upload code" />
          <div style={{ marginTop: 14 }}>
            <label style={{ fontSize: 13, color: C.muted, display: "block", marginBottom: 6 }}>Keen pack file</label>
            <input type="file" aria-label="Keen pack file" onChange={onFile} disabled={busy} />
          </div>
          {busy && <div style={{ marginTop: 12, color: C.muted }}>Uploading…</div>}
          {summary && <div role="status" style={{ marginTop: 12, fontWeight: 600 }}>{summary}</div>}
          {log.length > 0 && (
            <div style={{ marginTop: 12, fontFamily: MONO, fontSize: 12, whiteSpace: "pre-wrap", lineHeight: 1.6 }}>
              {log.map((l, i) => <div key={i}>{l}</div>)}
            </div>
          )}
        </Card>
        <Footer C={C} />
      </div>
    </div>
  );
}
