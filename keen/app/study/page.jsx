"use client";
import { useEffect, useState, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { sb } from "../../lib/supabaseClient";
import { useTheme, Fonts, Lockup, ThemeToggle, Card, Button, Footer } from "../../lib/ui";
import { DISPLAY, MONO } from "../../lib/theme";
import {
  KINDS, isShown, hiddenLabel, guessKind, titleFromName, sizeLabel, testLabel, groupBySubject, openStudyFile, KindBadge, PdfIcon,
} from "../../lib/study";

const link = (C) => ({ background: "transparent", color: C.accent, fontSize: 13, fontWeight: 600 });
const newPath = (studentId) => `${studentId}/${(crypto.randomUUID && crypto.randomUUID()) || `${Date.now()}-${Math.random().toString(36).slice(2)}`}.pdf`;

export default function Study() {
  const { C, dark, setDark } = useTheme();
  const router = useRouter();
  const [me, setMe] = useState(null);
  const [students, setStudents] = useState([]);
  const [studentId, setStudentId] = useState(null);
  const [files, setFiles] = useState([]);
  const [ready, setReady] = useState(true);
  const [msg, setMsg] = useState("");
  const [urls, setUrls] = useState({});

  const isAdmin = me?.role === "admin";

  const loadFiles = useCallback(async (ids) => {
    const { data, error } = await sb().from("study_files").select("*").in("student_id", ids);
    if (error) { setReady(false); return; }
    setReady(true);
    setFiles(data || []);
  }, []);

  useEffect(() => {
    (async () => {
      const { data: { session } } = await sb().auth.getSession();
      if (!session) return router.replace("/login");
      const { data: profile } = await sb().from("profiles").select("*").eq("id", session.user.id).single();
      if (!profile || profile.role === "pending") return router.replace(profile ? "/pending" : "/login");
      let st = [];
      if (profile.role === "admin") {
        const { data } = await sb().from("students").select("id, name").eq("active", true).order("name");
        st = data || [];
      } else {
        const { data: idRows } = await sb().rpc("my_student_ids");
        const ids = (idRows || []).map((r) => (typeof r === "string" ? r : r.my_student_ids)).filter(Boolean);
        if (!ids.length) return router.replace("/pending");
        const { data } = await sb().from("students").select("id, name").in("id", ids).order("name");
        st = data || [];
      }
      setMe(profile);
      setStudents(st);
      const saved = typeof window !== "undefined" ? window.sessionStorage.getItem("keen-study-student") : null;
      setStudentId((st.find((s) => s.id === saved) || st[0] || {}).id || null);
      await loadFiles(st.map((s) => s.id));
    })();
  }, [router, loadFiles]);

  const pick = (id) => {
    setStudentId(id); setMsg("");
    try { window.sessionStorage.setItem("keen-study-student", id); } catch (e) {}
  };
  const reload = () => loadFiles(students.map((s) => s.id));

  // Signed links are made ahead of time so Open is a plain link (phones open it straight away). Refreshed every 40 minutes.
  useEffect(() => {
    if (!files.length) { setUrls({}); return; }
    let live = true;
    const sign = async () => {
      const paths = files.map((f) => f.storage_path);
      const [{ data: view }, { data: save }] = await Promise.all([
        sb().storage.from("study").createSignedUrls(paths, 60 * 60),
        sb().storage.from("study").createSignedUrls(paths, 60 * 60, { download: true }),
      ]);
      if (!live) return;
      const m = {};
      (view || []).forEach((x) => { if (x.signedUrl) m[x.path] = { ...(m[x.path] || {}), view: x.signedUrl }; });
      (save || []).forEach((x) => { if (x.signedUrl) m[x.path] = { ...(m[x.path] || {}), save: x.signedUrl }; });
      setUrls(m);
    };
    sign();
    const t = setInterval(sign, 40 * 60 * 1000);
    return () => { live = false; clearInterval(t); };
  }, [files]);

  if (!me) {
    return <div style={{ minHeight: "100vh", background: C.bg, color: C.muted, padding: 24, fontFamily: "'Inter', sans-serif" }}><Fonts C={C} />Loading…</div>;
  }

  const mine = files.filter((f) => f.student_id === studentId);
  const groups = groupBySubject(mine);
  const student = students.find((s) => s.id === studentId);

  return (
    <div style={{ minHeight: "100vh", background: C.bg, color: C.ink, fontFamily: "'Inter', sans-serif" }}>
      <Fonts C={C} />
      <div style={{ maxWidth: isAdmin ? 620 : 560, margin: "0 auto", padding: "22px 16px 48px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
          <Lockup C={C} sub="Study" />
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", justifyContent: "flex-end" }}>
            <ThemeToggle C={C} dark={dark} setDark={setDark} />
            <button onClick={() => router.push(isAdmin ? "/teacher" : "/me")} style={link(C)}>{isAdmin ? "Points table" : "My Keen"}</button>
            <button onClick={() => router.push("/feed")} style={link(C)}>Feed</button>
          </div>
        </div>

        <h1 style={{ fontFamily: DISPLAY, fontSize: 34, fontWeight: 600, letterSpacing: "-0.02em", lineHeight: 1.1, margin: "18px 0 4px" }}>
          Study material
        </h1>
        <p style={{ fontSize: 13.5, color: C.muted, margin: 0 }}>
          {isAdmin
            ? "Upload, replace, hide or delete each student's PDFs. Students only ever see their own."
            : students.length > 1
              ? "Notes, mock papers and answer keys from Sir for each of your children."
              : "Your notes, mock papers and answer keys from Sir. Only you can see these."}
        </p>

        {students.length > 1 ? (
          <div style={{ display: "flex", gap: 6, marginTop: 16, flexWrap: "wrap" }}>
            {students.map((s) => {
              const on = s.id === studentId;
              const n = files.filter((f) => f.student_id === s.id).length;
              return (
                <button key={s.id} onClick={() => pick(s.id)}
                  style={{ background: on ? C.accent : "transparent", color: on ? C.onAccent : C.ink,
                    border: `1px solid ${on ? C.accent : C.line}`, borderRadius: 999, padding: "8px 14px", fontSize: 13.5, fontWeight: 500 }}>
                  {s.name}{isAdmin && n ? <span style={{ opacity: 0.7, marginLeft: 6, fontFamily: MONO, fontSize: 11 }}>{n}</span> : null}
                </button>
              );
            })}
          </div>
        ) : null}

        {!ready ? (
          <Card C={C} style={{ marginTop: 16 }}>
            <div style={{ fontSize: 14, color: C.muted }}>Study material is being set up. Check back soon!</div>
          </Card>
        ) : (
          <>
            {isAdmin && student ? <Uploader C={C} student={student} subjects={[...new Set(files.map((f) => f.subject))].sort()} onDone={reload} /> : null}

            {msg ? <div style={{ fontSize: 13, color: C.warn, marginTop: 12 }}>{msg}</div> : null}

            {groups.length === 0 ? (
              <Card C={C} style={{ marginTop: 16, textAlign: "center", padding: "28px 20px" }}>
                <div style={{ display: "flex", justifyContent: "center" }}><PdfIcon C={C} /></div>
                <div style={{ fontFamily: DISPLAY, fontSize: 19, fontWeight: 600, marginTop: 10 }}>Nothing here yet</div>
                <div style={{ fontSize: 13.5, color: C.muted, marginTop: 4 }}>
                  {isAdmin ? `Upload ${student?.name || "a student"}'s first PDF above.` : "When Sir shares notes or a mock paper with you, it will show up here."}
                </div>
              </Card>
            ) : null}

            {groups.map((g) => {
              const t = testLabel(g.date);
              return (
                <div key={g.subject} style={{ marginTop: 20 }}>
                  <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10 }}>
                    <h2 style={{ fontFamily: DISPLAY, fontSize: 22, fontWeight: 600, margin: 0 }}>{g.subject}</h2>
                    {t ? (
                      <span style={{ fontFamily: MONO, fontSize: 11, color: t.past ? C.muted : t.soon ? C.deep : C.muted, whiteSpace: "nowrap" }}>{t.text}</span>
                    ) : null}
                  </div>
                  <Card C={C} style={{ marginTop: 8, padding: "4px 16px" }}>
                    {g.files.map((f, i) => (
                      <FileRow key={f.id} C={C} f={f} url={urls[f.storage_path]} first={i === 0} isAdmin={isAdmin} subjects={[...new Set(files.map((x) => x.subject))].sort()}
                        onError={setMsg} onChanged={reload} />
                    ))}
                  </Card>
                </div>
              );
            })}
          </>
        )}
        <Footer C={C} />
      </div>
    </div>
  );
}

function FileRow({ C, f, url, first, isAdmin, subjects, onError, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null);
  const replaceRef = useRef(null);

  const open = async (download) => {
    onError("");
    const err = await openStudyFile(f, { download });
    if (err) onError(err);
  };

  const toggleVisible = async () => {
    setBusy(true);
    const { error } = await sb().from("study_files").update(isShown(f) ? { visible: false, reveal_at: "infinity" } : { visible: true }).eq("id", f.id);
    setBusy(false);
    if (error) return onError("That didn't save. Try again.");
    onChanged();
  };

  const remove = async () => {
    if (!window.confirm(`Delete "${f.title}"? The student won't see it any more.`)) return;
    setBusy(true);
    const { error } = await sb().from("study_files").delete().eq("id", f.id);
    if (!error) await sb().storage.from("study").remove([f.storage_path]);
    setBusy(false);
    if (error) return onError("That didn't delete. Try again.");
    onChanged();
  };

  const replace = async (file) => {
    if (!file) return;
    if (file.type && file.type !== "application/pdf") return onError("Only PDF files can be uploaded.");
    setBusy(true); onError("");
    const path = newPath(f.student_id);
    const up = await sb().storage.from("study").upload(path, file, { contentType: "application/pdf" });
    if (up.error) { setBusy(false); return onError("The new file didn't upload. Try again."); }
    const { error } = await sb().from("study_files").update({ storage_path: path, file_name: file.name, size_bytes: file.size }).eq("id", f.id);
    if (error) { await sb().storage.from("study").remove([path]); setBusy(false); return onError("That didn't save. Try again."); }
    await sb().storage.from("study").remove([f.storage_path]);
    setBusy(false);
    onChanged();
  };

  const startEdit = () => { setDraft({ title: f.title, subject: f.subject, kind: f.kind, test_date: f.test_date || "" }); setEditing(true); };
  const saveEdit = async () => {
    if (!draft.title.trim() || !draft.subject.trim()) return onError("Give it a title and a subject.");
    setBusy(true);
    const { error } = await sb().from("study_files").update({
      title: draft.title.trim(), subject: draft.subject.trim(), kind: draft.kind, test_date: draft.test_date || null,
    }).eq("id", f.id);
    setBusy(false);
    if (error) return onError("That didn't save. Try again.");
    setEditing(false); onChanged();
  };

  const small = { background: "transparent", fontSize: 12.5, fontWeight: 600, padding: 0 };
  return (
    <div style={{ borderTop: first ? "none" : `1px solid ${C.line}`, padding: "12px 0", opacity: busy ? 0.55 : 1 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <OpenLink href={url?.view} onClick={() => open(false)} label={`Open ${f.title}`} style={{ display: "block" }}>
          <PdfIcon C={C} />
        </OpenLink>
        <OpenLink href={url?.view} onClick={() => open(false)} style={{ flex: 1, minWidth: 0, color: C.ink }}>
          <span style={{ display: "block", fontSize: 14.5, fontWeight: 500, lineHeight: 1.35 }}>{f.title}</span>
          <span style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4, flexWrap: "wrap" }}>
            <KindBadge C={C} kind={f.kind} />
            {f.size_bytes ? <span style={{ fontFamily: MONO, fontSize: 11, color: C.muted }}>{sizeLabel(f.size_bytes)}</span> : null}
            {isAdmin && !isShown(f) ? <span style={{ fontFamily: MONO, fontSize: 11, color: C.warn }}>{hiddenLabel(f)}</span> : null}
          </span>
        </OpenLink>
        <OpenLink href={url?.save} onClick={() => open(true)} label={`Download ${f.title}`} style={{ ...small, color: C.muted }}>Save</OpenLink>
        <OpenLink href={url?.view} onClick={() => open(false)}
          style={{ background: C.accent, color: C.onAccent, borderRadius: 14, padding: "8px 14px", fontSize: 13, fontWeight: 500 }}>Open</OpenLink>
      </div>

      {isAdmin ? (
        <div style={{ display: "flex", gap: 14, marginTop: 10, paddingLeft: 42, flexWrap: "wrap" }}>
          <button onClick={editing ? () => setEditing(false) : startEdit} disabled={busy} style={{ ...small, color: C.accent }}>{editing ? "Cancel" : "Edit"}</button>
          <button onClick={() => replaceRef.current?.click()} disabled={busy} style={{ ...small, color: C.accent }}>Replace PDF</button>
          <button onClick={toggleVisible} disabled={busy} style={{ ...small, color: C.accent }}>{isShown(f) ? "Hide" : "Show now"}</button>
          <button onClick={remove} disabled={busy} style={{ ...small, color: C.warn, marginLeft: "auto" }}>Delete</button>
          <input ref={replaceRef} type="file" accept="application/pdf,.pdf" style={{ display: "none" }}
            onChange={(e) => { replace(e.target.files?.[0]); e.target.value = ""; }} />
        </div>
      ) : null}

      {isAdmin && editing && draft ? (
        <div style={{ marginTop: 10, paddingLeft: 42, display: "grid", gap: 8 }}>
          <Field C={C} label="Title" value={draft.title} onChange={(v) => setDraft({ ...draft, title: v })} />
          <Field C={C} label="Subject" value={draft.subject} onChange={(v) => setDraft({ ...draft, subject: v })} list={`subjects-${f.id}`} options={subjects} />
          <div style={{ display: "flex", gap: 8 }}>
            <KindSelect C={C} value={draft.kind} onChange={(v) => setDraft({ ...draft, kind: v })} />
            <Field C={C} label="Test date" type="date" value={draft.test_date} onChange={(v) => setDraft({ ...draft, test_date: v })} />
          </div>
          <div><Button C={C} onClick={saveEdit} disabled={busy} style={{ padding: "8px 16px", fontSize: 13.5 }}>Save changes</Button></div>
        </div>
      ) : null}
    </div>
  );
}

// A real link when the signed address is ready, otherwise a button that makes one on tap.
function OpenLink({ href, onClick, label, style, children }) {
  const base = { textDecoration: "none", textAlign: "left", background: "transparent", padding: 0, cursor: "pointer", ...style };
  if (href) return <a href={href} target="_blank" rel="noopener noreferrer" aria-label={label} style={base}>{children}</a>;
  return <button onClick={onClick} aria-label={label} style={base}>{children}</button>;
}

function Field({ C, label, value, onChange, type = "text", list, options }) {
  return (
    <label style={{ display: "block", flex: 1, minWidth: 0 }}>
      <span style={{ display: "block", fontFamily: MONO, fontSize: 10.5, letterSpacing: ".06em", textTransform: "uppercase", color: C.muted, marginBottom: 4 }}>{label}</span>
      <input type={type} value={value} onChange={(e) => onChange(e.target.value)} list={list}
        style={{ width: "100%", background: C.surface, border: `1px solid ${C.line}`, borderRadius: 8, color: C.ink, padding: "9px 10px", fontSize: 15, fontFamily: "inherit", colorScheme: "light dark" }} />
      {list && options?.length ? <datalist id={list}>{options.map((o) => <option key={o} value={o} />)}</datalist> : null}
    </label>
  );
}

function KindSelect({ C, value, onChange }) {
  return (
    <label style={{ display: "block", flex: 1, minWidth: 0 }}>
      <span style={{ display: "block", fontFamily: MONO, fontSize: 10.5, letterSpacing: ".06em", textTransform: "uppercase", color: C.muted, marginBottom: 4 }}>Type</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}
        style={{ width: "100%", background: C.surface, border: `1px solid ${C.line}`, borderRadius: 8, color: C.ink, padding: "9px 10px", fontSize: 15, fontFamily: "inherit" }}>
        {KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
      </select>
    </label>
  );
}

// Admin: pick one or more PDFs for the selected student, set subject and test date once, tweak each title and type.
function Uploader({ C, student, subjects, onDone }) {
  const [items, setItems] = useState([]);
  const [subject, setSubject] = useState("");
  const [testDate, setTestDate] = useState("");
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const inputRef = useRef(null);

  useEffect(() => { setItems([]); setNote(""); }, [student.id]);

  const choose = (list) => {
    const pdfs = Array.from(list || []).filter((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name));
    if (!pdfs.length) return setNote("Pick PDF files.");
    setNote("");
    setItems(pdfs.map((file) => ({ file, title: titleFromName(file.name), kind: guessKind(file.name) })));
  };

  const upload = async () => {
    if (!subject.trim()) return setNote("Add a subject first.");
    setBusy(true); setNote("");
    let ok = 0;
    for (const it of items) {
      const path = newPath(student.id);
      const up = await sb().storage.from("study").upload(path, it.file, { contentType: "application/pdf" });
      if (up.error) continue;
      const { error } = await sb().from("study_files").insert({
        student_id: student.id, subject: subject.trim(), title: it.title.trim() || titleFromName(it.file.name),
        kind: it.kind, test_date: testDate || null, storage_path: path, file_name: it.file.name, size_bytes: it.file.size, ...(hidden ? { visible: false, reveal_at: "infinity" } : {}),
      });
      if (error) { await sb().storage.from("study").remove([path]); continue; }
      ok++;
    }
    setBusy(false);
    if (ok < items.length) setNote(`${ok} of ${items.length} uploaded. Try the rest again.`);
    else { setNote(`${ok} ${ok === 1 ? "file" : "files"} added for ${student.name}.`); setItems([]); }
    onDone();
  };

  return (
    <Card C={C} style={{ marginTop: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10 }}>
        <h3 style={{ fontFamily: DISPLAY, fontSize: 20, fontWeight: 600, margin: 0 }}>Add PDFs for {student.name}</h3>
        <button onClick={() => inputRef.current?.click()} style={{ background: "transparent", color: C.accent, fontSize: 13, fontWeight: 600 }}>
          {items.length ? "Pick again" : "Choose files"}
        </button>
      </div>
      <input ref={inputRef} type="file" accept="application/pdf,.pdf" multiple style={{ display: "none" }}
        onChange={(e) => { choose(e.target.files); e.target.value = ""; }} />

      {items.length === 0 ? (
        <button onClick={() => inputRef.current?.click()}
          style={{ width: "100%", marginTop: 12, background: C.surface2, border: `1px dashed ${C.line}`, borderRadius: 12, padding: "18px 12px", color: C.muted, fontSize: 13.5 }}>
          Tap to pick one or more PDFs, like the notes, mock paper and answer key for one test.
        </button>
      ) : (
        <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
          <div style={{ display: "flex", gap: 8 }}>
            <Field C={C} label="Subject" value={subject} onChange={setSubject} list="study-subjects" options={subjects} />
            <Field C={C} label="Test date" type="date" value={testDate} onChange={setTestDate} />
          </div>
          {items.map((it, i) => (
            <div key={i} style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
              <div style={{ flex: 2, minWidth: 0 }}>
                <Field C={C} label={`File ${i + 1} · ${sizeLabel(it.file.size)}`} value={it.title}
                  onChange={(v) => setItems(items.map((x, j) => (j === i ? { ...x, title: v } : x)))} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <KindSelect C={C} value={it.kind} onChange={(v) => setItems(items.map((x, j) => (j === i ? { ...x, kind: v } : x)))} />
              </div>
            </div>
          ))}
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, color: C.muted }}>
            <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
            Keep hidden from {student.name} for now (answer keys show by themselves 2 hours after upload)
          </label>
          <div style={{ display: "flex", gap: 8 }}>
            <Button C={C} onClick={upload} disabled={busy} style={{ padding: "10px 18px", fontSize: 14, opacity: busy ? 0.6 : 1 }}>
              {busy ? "Uploading…" : `Upload ${items.length} ${items.length === 1 ? "file" : "files"}`}
            </Button>
            <Button C={C} variant="ghost" onClick={() => setItems([])} disabled={busy} style={{ padding: "10px 18px", fontSize: 14 }}>Clear</Button>
          </div>
        </div>
      )}
      {note ? <div style={{ fontSize: 13, color: note.includes("added") ? C.deep : C.warn, marginTop: 10 }}>{note}</div> : null}
    </Card>
  );
}
