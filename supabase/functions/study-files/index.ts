// study-files: publish, replace and clean up Keen study PDFs.
// Every request needs the x-study-secret header (kept in Supabase Vault as study_publish_secret).
import { createClient } from "npm:@supabase/supabase-js@2";

const KINDS = ["notes", "mock", "answer_key", "worksheet", "other"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The Keen site's publish page (/study/drop) calls this from the browser, so it needs CORS.
// The secret or a short-lived upload token is still required for every request.
const ORIGINS = ["https://keen-by-alacrity.vercel.app"];
let cors: Record<string, string> = {};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") || "";
  cors = ORIGINS.includes(origin)
    ? {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "content-type, x-study-secret",
        "Vary": "Origin",
      }
    : {};
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: ok } = await db.rpc("study_secret_matches", { p: req.headers.get("x-study-secret") || "" });
  if (ok !== true) return json({ error: "forbidden" }, 403);

  const type = req.headers.get("content-type") || "";

  // JSON ops: cleanup removes stored files that no longer have a row.
  let jsonBody: Record<string, unknown> | null = null;
  if (type.includes("application/json")) jsonBody = await req.json().catch(() => ({}));
  if (jsonBody && jsonBody.op !== "upload") {
    if (jsonBody.op !== "cleanup") return json({ error: "unknown op" }, 400);
    const { data: rows } = await db.from("study_files").select("storage_path");
    const keep = new Set((rows || []).map((r: any) => r.storage_path));
    const { data: folders } = await db.storage.from("study").list("", { limit: 1000 });
    const orphans: string[] = [];
    for (const f of folders || []) {
      if (f.id) { if (!keep.has(f.name)) orphans.push(f.name); continue; } // a file at the top level
      const { data: files } = await db.storage.from("study").list(f.name, { limit: 1000 });
      for (const x of files || []) {
        const p = `${f.name}/${x.name}`;
        if (!keep.has(p)) orphans.push(p);
      }
    }
    if (orphans.length) await db.storage.from("study").remove(orphans);
    return json({ removed: orphans });
  }

  let get: (k: string) => string;
  let bytes: Uint8Array;
  let fileName = "";
  if (type.includes("application/json")) {
    // JSON upload: { op: "upload", file_b64, file_name, student, subject, title, kind, test_date, visible, replaces }
    const body = jsonBody!;
    get = (k: string) => String(body[k] ?? "").trim();
    try { bytes = Uint8Array.from(atob(get("file_b64")), (c) => c.charCodeAt(0)); } catch { return json({ error: "file_b64 is not valid base64" }, 400); }
    fileName = get("file_name");
  } else if (type.includes("multipart/form-data")) {
    const form = await req.formData();
    get = (k: string) => String(form.get(k) ?? "").trim();
    const file = form.get("file");
    if (!(file instanceof File)) return json({ error: "file is required" }, 400);
    bytes = new Uint8Array(await file.arrayBuffer());
    fileName = file.name || "";
  } else return json({ error: "send multipart/form-data or JSON" }, 400);
  if (bytes.length < 5 || new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") return json({ error: "file is not a PDF" }, 400);

  // Student by id or by name (case-insensitive, exact).
  const who = get("student");
  if (!who) return json({ error: "student is required" }, 400);
  const q = UUID.test(who)
    ? db.from("students").select("id, name").eq("id", who)
    : db.from("students").select("id, name").ilike("name", who.replace(/[%_]/g, ""));
  const { data: matches } = await q;
  if (!matches || matches.length !== 1) return json({ error: `student "${who}" matched ${matches?.length || 0} students` }, 400);
  const student = matches[0];

  const subject = get("subject");
  const title = get("title");
  const kind = get("kind") || "notes";
  const testDate = get("test_date") || null;
  const visible = get("visible") !== "false";
  const replaces = get("replaces") || null;
  // Answer keys show by themselves 120 minutes after publishing (database trigger).
  // reveal_at overrides that: an ISO time, or "never" to keep the file hidden until shown by hand.
  const revealIn = get("reveal_at");
  const revealAt = revealIn === "never" ? "infinity" : revealIn || null;
  if (revealAt && revealAt !== "infinity" && Number.isNaN(Date.parse(revealAt))) return json({ error: "reveal_at must be a time or never" }, 400);
  if (!subject || !title) return json({ error: "subject and title are required" }, 400);
  if (!KINDS.includes(kind)) return json({ error: `kind must be one of ${KINDS.join(", ")}` }, 400);
  if (testDate && !/^\d{4}-\d{2}-\d{2}$/.test(testDate)) return json({ error: "test_date must be YYYY-MM-DD" }, 400);
  if (replaces && !UUID.test(replaces)) return json({ error: "replaces must be a file id" }, 400);

  let old: any = null;
  if (replaces) {
    const { data } = await db.from("study_files").select("*").eq("id", replaces).maybeSingle();
    if (!data) return json({ error: "the file to replace was not found" }, 400);
    old = data;
  }

  const path = `${student.id}/${crypto.randomUUID()}.pdf`;
  const up = await db.storage.from("study").upload(path, bytes, { contentType: "application/pdf", upsert: false });
  if (up.error) return json({ error: `upload failed: ${up.error.message}` }, 500);

  const { data: row, error } = await db.from("study_files").insert({
    student_id: student.id, subject, title, kind, test_date: testDate, visible, ...(revealAt ? { reveal_at: revealAt } : {}),
    storage_path: path, file_name: fileName, size_bytes: bytes.length, created_by: null,
  }).select().single();
  if (error) { await db.storage.from("study").remove([path]); return json({ error: error.message }, 500); }

  if (old) {
    await db.from("study_files").delete().eq("id", old.id);
    await db.storage.from("study").remove([old.storage_path]);
  }
  return json({ ok: true, student: student.name, file: row, replaced: old ? old.id : null });
});
