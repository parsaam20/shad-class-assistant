/* دستیار هوشمند مدیریت کلاس شاد — پنل دبیر (میزبان ویندوز). ظاهر مطابق نسخهٔ وب؛ بک‌اند محلی + پل میزبان. */
(() => {
  "use strict";
  const core = window.ClassCore;
  const $ = (sel) => document.querySelector(sel);
  const app = $("#app");
  const dialog = $("#dialog");
  const dialogBody = $("#dialog-body");
  const KEY = "daftar-kelas-host-v1";
  const persianNumber = new Intl.NumberFormat("fa-IR");
  const dateFormat = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium", timeZone: "Asia/Tehran" });
  const timeFormat = new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Tehran" });
  const statusNames = core.STATUSES;
  const statMarks = { present: "✓", late: "◷", absent: "×", excused: "◇", pending: "…", unverified: "؟" };
  const aiNotes = { no_key: "کلید API تنظیم نشده است.", auth: "سرویس کلید API را نپذیرفت.", access: "مجوز استفاده از سرویس یا مدل را در حساب API بررسی کنید.", quota: "اعتبار یا سهمیهٔ حساب API کافی نیست.", model: "مدل برای این حساب در دسترس نبود.", request: "سرویس پارامترهای درخواست را برای این مدل نپذیرفت.", busy: "سرویس شلوغ است یا محدودیت نرخ درخواست دارید.", unavailable: "اتصال به سرویس برقرار نشد.", format: "پاسخ سرویس قابل استفاده نبود." };
  const apiFailureLabels = { auth: "کلید رد شد", access: "مجوز ناکافی", quota: "اعتبار یا سهمیهٔ ناکافی", busy: "محدودیت نرخ درخواست", model: "مدل در دسترس نیست", request: "درخواست رد شد", unavailable: "خطای اتصال", format: "پاسخ نامعتبر", no_key: "کلید تنظیم نشده" };
  const navigation = [
    ["overview", "نمای کلی", "▦"], ["shad", "گروه شاد", "↗"], ["students", "دانش‌آموزان", "♙"],
    ["questions", "پرسش‌های درسی", "◫"], ["history", "گزارش‌ها", "◷"],
  ];

  /* ---------- ذخیره‌ساز ---------- */
  let DB = load();
  function load() {
    try { const d = JSON.parse(localStorage.getItem(KEY) || "null"); if (d) { migrateProviders(d); return d; } } catch {}
    return { password: null, classes: [], students: [], lessons: [], attendance: [], corrections: [],
      answers: [], questions: [], seq: 1,
      settings: { activeClass: 0, context: "", autoSync: true,
        providers: core.PROVIDERS.map((p) => ({ id: p.id, name: p.name, base: p.base, model: p.model, keyUrl: p.keyUrl || "", enabled: true, checked: "untested" })) } };
  }
  function migrateProviders(d) {
    d.settings = d.settings || {}; d.settings.providers = d.settings.providers || [];
    const have = new Set(d.settings.providers.map((p) => p.id));
    for (const p of core.PROVIDERS) if (!have.has(p.id)) d.settings.providers.push({ id: p.id, name: p.name, base: p.base, model: p.model, keyUrl: p.keyUrl || "", enabled: true, checked: "untested" });
    for (const p of d.settings.providers) { const src = core.PROVIDERS.find((x) => x.id === p.id); if (src && !p.keyUrl) p.keyUrl = src.keyUrl || ""; }
    d.settings.providers = d.settings.providers.filter((p) => core.PROVIDERS.some((x) => x.id === p.id) || p.base);
  }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch {} };
  const nid = () => DB.seq++;
  const now = () => Math.floor(Date.now() / 1000);
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (v) => persianNumber.format(v);
  const date = (e) => dateFormat.format(e * 1000);
  const time = (e) => timeFormat.format(e * 1000);

  /* ---------- پل میزبان ---------- */
  let nextReq = 0; const pending = new Map();
  function receive(m) { const s = m && pending.get(m.id); if (!s) return; clearTimeout(s.t); pending.delete(m.id); m.ok ? s.res(m.value) : s.rej(new Error(m.error || "ارتباط با میزبان قطع شد.")); }
  function native(op, args = {}) {
    return new Promise((res, rej) => {
      const id = ++nextReq;
      if (!window.chrome?.webview && !window.ShadHost?.request) return rej(new Error("این صفحه را در برنامهٔ دستیار هوشمند مدیریت کلاس شاد باز کنید."));
      const t = setTimeout(() => { pending.delete(id); rej(new Error("پاسخی از میزبان نیامد.")); }, 120000);
      pending.set(id, { res, rej, t });
      const msg = { id, op, args };
      if (window.chrome?.webview) window.chrome.webview.postMessage(msg); else window.ShadHost.request(JSON.stringify(msg));
    });
  }
  if (window.chrome?.webview) window.chrome.webview.addEventListener("message", (e) => receive(e.data));
  const remote = (command, args = {}) => native("shad", { command, args });

  /* ---------- عملیات محلی ---------- */
  const classes = () => DB.classes;
  const studentsOf = (cid) => DB.students.filter((s) => s.class_id === cid);
  const activeStudents = (cid) => studentsOf(cid).filter((s) => s.active !== false);
  const lessonsOf = (cid) => DB.lessons.filter((l) => l.class_id === cid);
  const activeLesson = (cid) => lessonsOf(cid).find((l) => !l.closed_at && l.ends_at > now()) || null;
  const attendanceOf = (lid) => DB.attendance.filter((a) => a.lesson_id === lid);
  const rowStatus = (a, lesson) => {
    if (a.manual_status) return a.manual_status;
    if (a.self_status) return a.self_status;
    if (!lesson.closed_at) return "pending";
    return lesson.source === "shad" ? (a.shad_offline ? "absent" : "unverified") : "absent";
  };
  const lessonRows = (lesson) => attendanceOf(lesson.id).map((a) => ({ ...a, status: rowStatus(a, lesson) }));
  const counts = (lesson) => { const c = {}; for (const k of Object.keys(statusNames)) c[k] = 0; for (const r of lessonRows(lesson)) c[r.status]++; return c; };

  function classDetail(id) {
    const cls = DB.classes.find((c) => c.id === id); if (!cls) throw new Error("کلاس پیدا نشد.");
    const live = activeLesson(id);
    const history = historyOf(id, 0);
    const waiting = DB.questions.filter((q) => q.class_id === id && (q.state === "pending" || q.state === "nonlesson")).length;
    const aiWaiting = DB.questions.filter((q) => q.class_id === id && ["ai_queue", "ai_running"].includes(q.state)).length;
    return { ...cls, slug: "local-" + id, students: studentsOf(id), live: live ? lessonDetail(live) : null,
      history, waiting, ai_waiting: aiWaiting, answer_count: DB.answers.filter((a) => a.class_id === id).length };
  }
  function lessonDetail(lesson) {
    const rows = lessonRows(lesson); const c = counts(lesson);
    const audit = DB.corrections.filter((x) => x.lesson_id === lesson.id).slice(-40).reverse();
    return { ...lesson, rows, counts: c, audit };
  }
  function historyOf(cid, offset) {
    const done = lessonsOf(cid).filter((l) => l.closed_at).sort((a, b) => b.id - a.id);
    const items = done.slice(offset, offset + 20).map((l) => ({ id: l.id, title: l.title, opened_at: l.opened_at, closed_at: l.closed_at,
      closed_by: l.closed_by, source: l.source, total: attendanceOf(l.id).length,
      attended: lessonRows(l).filter((r) => ["present", "late"].includes(r.status)).length }));
    return { items, more: done.length > offset + 20 };
  }

  let signedIn = false;

  /* ---------- مسیریاب api (مطابق رابط قبلی) ---------- */
  async function api(path, data) {
    const [p, qs] = path.split("?"); const query = new URLSearchParams(qs || "");
    const seg = p.replace(/^\/api\//, "").split("/").filter(Boolean);
    const m = seg[0];
    if (m === "teacher" && seg.length === 1 && data === undefined) {
      return { signed_in: signedIn, demo: false, published: false, needs_setup: false,
        classes: signedIn ? classes().map((c) => ({ id: c.id, name: c.name, subject: c.subject, grade: c.grade, qa_auto: c.qa_auto })) : [],
        ai: signedIn ? aiStatus() : null };
    }
    if (m === "teacher" && seg[1] === "setup") { if (DB.password) throw err("رمز قبلاً تنظیم شده."); await setPassword(data.password); signedIn = true; return { ok: true }; }
    if (m === "teacher" && seg[1] === "login") { signedIn = await checkPassword(data.password); if (!signedIn) throw err("رمز ورود دبیر درست نیست."); return { ok: true }; }
    if (m === "teacher" && seg[1] === "logout") { signedIn = false; return { ok: true }; }
    if (m === "teacher" && seg[1] === "change") { if (String(data.current || "") !== DEFAULT_PW) throw err("برای تغییر رمز، باید رمز پیش‌فرض را بدانید."); if (!data.password || String(data.password).length < 4) throw err("رمز جدید باید حداقل ۴ نویسه باشد."); if (String(data.password) === DEFAULT_PW) throw err("رمز جدید نباید همان رمز پیش‌فرض باشد."); await setPassword(data.password); signedIn = true; return { ok: true }; }
    if (!signedIn) throw err("برای دیدن پنل دبیر وارد شوید.", 401);

    if (m === "shad" && seg.length === 1) return shadStatus();
    if (m === "shad" && seg.length === 3) return shadCommand(seg[2], Number(seg[1]), data);
    if (m === "ai" && seg.length === 1) return aiStatus();
    if (m === "ai" && seg[1] === "priority") { reorder(data.order); return aiStatus(); }
    if (m === "ai" && seg[2] === "test") return testProvider(seg[1]);
    if (m === "ai" && seg.length === 2) { if (data.action === "model") setModel(seg[1], data.model); else if (data.action === "remove") await saveKey(seg[1], ""); else await saveKey(seg[1], data.key); return aiStatus(); }

    if (m === "classes" && seg.length === 1 && !seg[1]) { const c = { id: nid(), name: data.name, subject: data.subject, grade: data.grade || "", qa_auto: 0, qa_topics: "" }; DB.classes.push(c); save(); return { id: c.id }; }
    if (m === "classes") {
      const id = Number(seg[1]);
      if (seg.length === 2 && data === undefined) return classDetail(id);
      if (seg.length === 2 && data && data.action === "delete") { DB.classes = DB.classes.filter((x) => x.id !== id); DB.students = DB.students.filter((x) => x.class_id !== id); DB.lessons = DB.lessons.filter((x) => x.class_id !== id); const lids = new Set(DB.attendance.map((a) => a.lesson_id)); DB.attendance = DB.attendance.filter((a) => { const l = DB.lessons.find((x) => x.id === a.lesson_id); return l && l.class_id !== id; }); DB.questions = DB.questions.filter((x) => x.class_id !== id); DB.answers = DB.answers.filter((x) => x.class_id !== id); DB.corrections = DB.corrections.filter((x) => { const l = DB.lessons.find((y) => y.id === x.lesson_id); return l && l.class_id !== id; }); if (shadState.class_id === id) { shadState.class_id = null; shadState.phase = "idle"; shadState.groupObj = null; } save(); return { ok: true }; }
      if (seg.length === 2) { const c = DB.classes.find((x) => x.id === id); Object.assign(c, { name: data.name, subject: data.subject, grade: data.grade }); save(); return { id }; }
      if (seg[2] === "qa-settings") { const c = DB.classes.find((x) => x.id === id); c.qa_auto = data.automatic ? 1 : 0; c.qa_topics = data.topics || ""; save(); return { ok: true }; }
      if (seg[2] === "history") return historyOf(id, Number(query.get("offset") || 0));
      if (seg[2] === "students" && seg.length === 3) { const inv = addStudents(id, data); return { invitations: inv }; }
      if (seg[2] === "roster-sheets") return { sheets: [] };
      if (seg[2] === "students") return { invitations: editStudent(id, Number(seg[3]), data) };
      if (seg[2] === "lessons") return { id: startLesson(id, data) };
      if (seg[2] === "answers" && seg.length === 3 && data === undefined) return { items: DB.answers.filter((a) => a.class_id === id).sort((a, b) => b.id - a.id) };
      if (seg[2] === "answers" && seg.length === 3) return { id: saveAnswer(id, data) };
      if (seg[2] === "answers") return { id: saveAnswer(id, data, Number(seg[3])) };
      if (seg[2] === "questions" && seg.length === 3) return reviewQueue(id, Number(query.get("offset") || 0));
      if (seg[2] === "questions" && seg[3] === "ai-answers") return aiAnswers(id, Number(query.get("offset") || 0));
      if (seg[2] === "questions") { review(id, Number(seg[3]), data); return { ok: true }; }
    }
    if (m === "lessons") {
      const id = Number(seg[1]); const lesson = DB.lessons.find((l) => l.id === id);
      if (seg.length === 2) return lessonDetail(lesson);
      if (seg[2] === "finish") { finish(id); if (shadState.lesson_id === id) { shadState.phase = "finished"; } return { ok: true }; }
      if (seg[2] === "attendance") { changeAttendance(id, data); return { ok: true }; }
    }
    throw err("این عملیات پیدا نشد.", 404);
  }
  const err = (msg, status) => { const e = new Error(msg); e.status = status || 400; return e; };

  /* ---------- رمز ---------- */
  const DEFAULT_PW = "dabir"; // رمز پیش‌فرض همیشه معتبر است تا دبیر قفل نشود
  async function hash(text, salt) {
    if (crypto?.subtle) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + "|" + text)); return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join(""); }
    let h = 5381; const s = salt + "|" + text; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(16);
  }
  async function setPassword(pw) { if (!pw || pw.length < 4) throw err("رمز دبیر باید حداقل ۴ نویسه باشد."); const salt = Math.random().toString(36).slice(2); DB.password = { salt, hash: await hash(pw, salt) }; save(); }
  async function checkPassword(pw) { if (pw === DEFAULT_PW) return true; if (!DB.password) return false; return (await hash(pw || "", DB.password.salt)) === DB.password.hash; }

  /* ---------- دانش‌آموزان ---------- */
  function addStudents(cid, data) {
    const cls = DB.classes.find((c) => c.id === cid); const lesson = activeLesson(cid); const list = [];
    if (data.csv) {
      for (const line of String(data.csv).replace(/^\ufeff/, "").split(/\r?\n/).filter((l) => l.trim())) {
        const parts = line.split(/[,؛;]/).map((x) => x.trim()); if (parts.length < 2) continue;
        const name = parts.find((p) => /[؀-ۿ]/.test(p) && p.length > 2) || parts[1]; const id = parts.find((p) => /^\d+$/.test(p)) || parts[0];
        list.push(pushStudent(cid, id === name ? "" : id, name, lesson));
      }
    } else if (data.name) list.push(pushStudent(cid, data.identifier || "", data.name, lesson));
    save(); return list;
  }
  function pushStudent(cid, identifier, name, lesson) {
    const s = { id: nid(), class_id: cid, identifier: identifier || "", name, shad_name: "", active: true }; DB.students.push(s);
    if (lesson) DB.attendance.push({ lesson_id: lesson.id, student_id: s.id, identifier: s.identifier, name: s.name, checkin_at: null, self_status: null, manual_status: null, note: "", self_source: null, online_seconds: 0, online_since: null, shad_offline: 0 });
    return { id: s.id, identifier: s.identifier, name: s.name, code: "محلی" };
  }
  function editStudent(cid, sid, data) {
    const s = DB.students.find((x) => x.id === sid && x.class_id === cid); if (!s) throw err("دانش‌آموز پیدا نشد.", 404);
    if (data.action === "delete") { DB.students = DB.students.filter((x) => x.id !== sid); DB.attendance = DB.attendance.filter((a) => a.student_id !== sid); DB.questions = DB.questions.filter((q) => q.student_id !== sid); save(); return []; }
    if (data.action === "edit") { Object.assign(s, { identifier: data.identifier, name: data.name, shad_name: data.shad_name || "", active: data.active !== false }); save(); return []; }
    return [];
  }
  function startLesson(cid, data) {
    const cls = DB.classes.find((c) => c.id === cid); const t = now();
    const dur = Number(data.duration) || 45, late = Number(data.late) || 8;
    const lesson = { id: nid(), class_id: cid, title: data.title || "جلسه", source: "portal", opened_at: t, late_at: t + late * 60, ends_at: t + dur * 60, closed_at: null, closed_by: null, class_name: cls.name, subject: cls.subject, grade: cls.grade };
    DB.lessons.push(lesson);
    for (const s of activeStudents(cid)) DB.attendance.push({ lesson_id: lesson.id, student_id: s.id, identifier: s.identifier, name: s.name, checkin_at: null, self_status: null, manual_status: null, note: "", self_source: null, online_seconds: 0, online_since: null, shad_offline: 0 });
    save(); return lesson.id;
  }
  function finish(lid) { const l = DB.lessons.find((x) => x.id === lid); if (l && !l.closed_at) { l.closed_at = now(); l.closed_by = "teacher"; for (const a of attendanceOf(lid)) if (a.online_since != null) { a.online_seconds += Math.max(0, now() - a.online_since); a.online_since = null; } save(); } }
  function changeAttendance(lid, data) {
    const a = DB.attendance.find((x) => x.lesson_id === lid && x.student_id === data.student_id); if (!a) throw err("در فهرست نیست.", 404);
    const before = a.manual_status || a.self_status || "pending"; a.manual_status = data.status === "auto" ? null : data.status; a.note = data.note || "";
    DB.corrections.push({ lesson_id: lid, student_id: a.student_id, name: a.name, before_status: before, after_status: a.manual_status || a.self_status || "pending", note: a.note, changed_at: now() }); save();
  }

  /* ---------- بانک پاسخ / پرسش‌ها ---------- */
  function saveAnswer(cid, data, aid) {
    if (data.action === "remove" && aid) { DB.answers = DB.answers.filter((a) => a.id !== aid); save(); return null; }
    const item = { id: aid || nid(), class_id: cid, question: data.question, aliases: data.aliases || "", body: data.body, source: "teacher" };
    if (aid) Object.assign(DB.answers.find((a) => a.id === aid), item); else DB.answers.push(item); save(); return item.id;
  }
  function reviewQueue(cid, off) { const items = DB.questions.filter((q) => q.class_id === cid && (q.state === "pending" || q.state === "nonlesson")).sort((a, b) => a.id - b.id).slice(off, off + 30).map((q) => ({ ...q, name: (DB.students.find((s) => s.id === q.student_id) || {}).name || "دانش‌آموز" })); return { items, more: false }; }
  function aiAnswers(cid, off) { const items = DB.questions.filter((q) => q.class_id === cid && q.ai_answer).sort((a, b) => b.id - a.id).slice(off, off + 30).map((q) => ({ ...q, answer: q.ai_answer, name: (DB.students.find((s) => s.id === q.student_id) || {}).name || "دانش‌آموز" })); return { items, more: false }; }
  function review(cid, qid, data) { const q = DB.questions.find((x) => x.id === qid); if (!q) throw err("پرسش پیدا نشد.", 404); q.state = data.action === "dismiss" ? "dismissed" : "teacher"; q.answer = data.body || null; if (data.action === "publish") saveAnswer(cid, { question: q.body, body: data.body }); save(); }

  /* ---------- AI ---------- */
  const provider = (id) => DB.settings.providers.find((p) => p.id === id);
  const isConfigured = (p) => p.checked === "ok" || p.checked === "configured";
  function aiStatus() { return { enabled: true, configured: DB.settings.providers.some((p) => p.enabled && p.base && p.model && isConfigured(p)), providers: DB.settings.providers.map((p) => ({ id: p.id, name: p.name, base: p.base, model: p.model, key_url: p.keyUrl || "", enabled: p.enabled, checked: p.checked, http_status: p.http_status || null, configured: isConfigured(p) })) }; }
  async function saveKey(id, key) { const p = provider(id); await native("saveKey", { provider: id, base: p.base, key }); p.checked = key ? "configured" : "untested"; p.http_status = null; save(); }
  function setModel(id, model) { provider(id).model = model || provider(id).model; provider(id).http_status = null; save(); }
  function reorder(order) { if (Array.isArray(order)) DB.settings.providers.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)); save(); }
  function mapAiError(p, message) {
    const m = String(message || ""); const code = (m.match(/HTTP\s+(\d{3})/) || [])[1];
    p.http_status = code ? Number(code) : null;
    if (/کلید این سرویس|no_key|کلید ذخیره/.test(m)) p.checked = "no_key";
    else if (code === "401" || code === "403") p.checked = "auth";
    else if (code === "402") p.checked = "quota";
    else if (code === "429") p.checked = "busy";
    else if (code === "404") p.checked = "model";
    else if (code === "400" || code === "422") p.checked = "request";
    else if (/HTTP/.test(m)) p.checked = "request";
    else p.checked = "unavailable";
  }
  async function testProvider(id) { const p = provider(id); try { const a = await native("answer", { base: p.base, model: p.model, system: "معلم باش. فقط عدد پاسخ بده.", question: "۲ به‌علاوه ۳ چند می‌شود؟" }); if (a && String(a).trim()) { p.checked = "ok"; p.http_status = null; } else { p.checked = "format"; } save(); return aiStatus(); } catch (e) { mapAiError(p, e.message); save(); throw err(aiNotes[p.checked] ? aiNotes[p.checked] + (p.http_status ? ` (HTTP ${p.http_status})` : "") : (e.message || "خطای اتصال"), 502); } }

  /* ---------- شاد ---------- */
  let shadState = { available: true, phase: "idle", class_id: null, group: "", groupObj: null, registered: 0, registered_names: null, member_presence: 0, member_list: false, member_import: null, lesson_id: null, message: "", manual_pick: false };
  async function shadStatus() {
    try { await remote("connected"); shadState.available = true; } catch (e) { shadState.available = false; }
    return shadState;
  }
  let groupWatchTimer = null;
  function stopGroupWatch() { if (groupWatchTimer) { clearInterval(groupWatchTimer); groupWatchTimer = null; } }
  function startGroupWatch() {
    stopGroupWatch();
    let tries = 0;
    groupWatchTimer = setInterval(async () => {
      if (++tries > 150) { stopGroupWatch(); return; }
      let r = {}; try { r = await remote("inspect", {}); } catch (e) { return; }
      if (!r || !r.group) return;
      stopGroupWatch();
      const cls = DB.classes.find((c) => c.id === state.classId); if (!cls) return;
      DB.groups = DB.groups || {}; cls.group = r.group.id; DB.groups[r.group.id] = r.group;
      shadState.groupObj = r.group; shadState.group = r.group.title; shadState.class_id = state.classId; shadState.phase = "selected"; shadState.available = true; shadState.manual_pick = false; shadState.message = ""; save();
      try { await shadCommand("import-members", state.classId, {}); } catch (e) { /* اعضا بعداً دستی */ }
      await native("view", { visible: false }).catch(() => {});
      state.page = "shad"; resetView(); state.shad = shadState; await loadPage(); render(); toast("گروه شناسایی و اعضا وارد شد: " + r.group.title);
    }, 2000);
  }
  async function shadCommand(action, cid, data) {
    const cls = DB.classes.find((c) => c.id === cid); if (!cls) throw err("کلاس پیدا نشد.", 404);
    DB.groups = DB.groups || {};
    const setGroup = (g) => { cls.group = g.id; DB.groups[g.id] = g; shadState.groupObj = g; shadState.group = g.title; shadState.class_id = cid; shadState.phase = "selected"; shadState.available = true; shadState.manual_pick = false; shadState.message = ""; save(); };
    if (action === "open") { await native("view", { visible: true }).catch(() => {}); if (shadState.phase === "idle") shadState.phase = "browser"; shadState.available = true; shadState.message = ""; startGroupWatch(); return shadState; }
    if (action === "open-external") { await native("openExternal", { url: "https://web.shad.ir/" }).catch(() => {}); return shadState; }
    if (action === "inspect") {
      let r = {}; try { r = await remote("inspect", {}); } catch (e) { r = { error: e.message }; }
      if (r && r.group) setGroup(r.group);
      else { shadState.phase = "searching"; shadState.manual_pick = false; shadState.message = r && r.error === "notgroup" ? "گفتگوی فعلی گروه نیست (چت خصوصی است). لطفاً گروه کلاس را در تب شاد باز کنید." : "گروهی باز پیدا نشد. گروه کلاس را در تب «شاد» باز کنید یا «انتخاب دستی در شاد» را بزنید."; }
      return shadState;
    }
    if (action === "cancel-inspect") { shadState.phase = "idle"; shadState.manual_pick = false; shadState.message = ""; return shadState; }
    if (action === "pick") {
      shadState.phase = "searching"; shadState.manual_pick = true; shadState.message = "در تب شاد روی نام گروه و سپس روی یکی از پیام‌های آن کلیک کنید.";
      await native("view", { visible: true }).catch(() => {});
      try { const r = await remote("pick", {}); if (r && r.group) setGroup(r.group); else { shadState.message = "گروهی انتخاب نشد."; } }
      catch (e) { shadState.message = e.message || "انتخاب ممکن نشد."; }
      finally { await native("view", { visible: false }).catch(() => {}); }
      return shadState;
    }
    if (action === "import-members") {
      if (!shadState.groupObj) throw err("ابتدا گروه را شناسایی کنید.", 409);
      await remote("open", { group: shadState.groupObj });
      await remote("openGroupInfo").catch(() => {});
      await new Promise((res) => setTimeout(res, 900));
      let members = await remote("members", {}).catch(() => []);
      // اگر اعضا خالی بود، فقط در صورتی دوباره باز کن که پنل واقعاً بسته باشد (کور‌کردن توگل از باز به بسته)
      if (!members.length) {
        const open = await remote("groupInfoOpen").catch(() => true);
        if (!open) await remote("openGroupInfo").catch(() => {});
        await new Promise((res) => setTimeout(res, 900));
        members = await remote("members", {}).catch(() => []);
      }
      const outcome = importMembers(cid, members);
      shadState.member_import = outcome; shadState.member_list = members.length > 0; shadState.member_presence = members.length; save();
      // بستن مطمئن پنل/منوی اطلاعات گروه بعد از وارد کردن اعضا:
      // یک‌بار force (توگل قطعی چون تازه باز کرده‌ایم)؛ اگر باز ماند، تلاش دوم فقط بر اساس تشخیص
      // بستن مطمئن پنل/منوی اطلاعات گروه بعد از وارد کردن اعضا (توگل قطعی، سپس تلاش‌های تکمیلی)
      let cr = await remote("closeGroupInfo", { force: true }).catch(() => ({ stillOpen: true }));
      if (cr && cr.stillOpen) { await new Promise((res) => setTimeout(res, 350)); cr = await remote("closeGroupInfo", { force: true }).catch(() => cr); }
      if (cr && cr.stillOpen) { await new Promise((res) => setTimeout(res, 350)); cr = await remote("closeGroupInfo").catch(() => cr); }
      if (cr && cr.stillOpen) {
        // هنوز باز است: ساختار واقعی پنل را ذخیره کن تا سلکتور بستن را دقیق کنم
        const d = await remote("dumpGroupInfo").catch(() => ({}));
        await native("saveDebug", { name: "group-info", html: JSON.stringify(d || {}, null, 1) }).catch(() => {});
        shadState.message = "پنل اطلاعات گروه بسته نشد؛ ساختارش در فایل group-info.html ذخیره شد، آن را برایم بفرست.";
      }
      await new Promise((res) => setTimeout(res, 300));
      await remote("open", { group: shadState.groupObj }).catch(() => {});
      return shadState;
    }
    if (action === "start") {
      if (!shadState.groupObj) throw err("ابتدا گروه را شناسایی کنید.", 409);
      const lesson = ensureShadLesson(cid, data); shadState.phase = "active"; shadState.lesson_id = lesson.id; shadState.message = ""; shadState.registered_names = null;
      await baselineMessages(lesson);
      runMonitorSetup(cid);
      return shadState;
    }
    if (action === "make-poll") { await ensurePoll(true); return shadState; }
    if (action === "poll-dump") { const d = await remote("pollDump", {}).catch(() => ({})); await native("saveDebug", { name: "poll-editor", html: JSON.stringify(d, null, 1) }).catch(() => {}); shadState.message = "ساختار پنجرهٔ نظرسنجی در فایل poll-editor.html ذخیره شد؛ آن را برایم بفرستید."; return shadState; }
    if (action === "dump-voters") { await dumpVotersModal(); return shadState; }
    if (action === "grab-overlay") { await new Promise((res) => setTimeout(res, 400)); const g = await remote("grabOpenOverlay").catch(() => ({})); await native("saveDebug", { name: "results-modal", html: JSON.stringify(g || {}, null, 1) }).catch(() => {}); shadState.message = "پنجرهٔ باز در فایل results-modal.html ذخیره شد؛ آن را بفرستید."; return shadState; }
    if (action === "sync") { if (!shadState.groupObj) throw err("ابتدا گروه را شناسایی کنید.", 409); await doSync(cid); return shadState; }
    if (action === "finish") { const l = DB.lessons.find((x) => x.id === (shadState.lesson_id || (activeLesson(cid) || {}).id)); if (l) finish(l.id); shadState.lesson_id = l && l.id; shadState.phase = "finished"; return shadState; }
    throw err("این عملیات شاد پیدا نشد.", 404);
  }
  function importMembers(cid, members) {
    const cls = DB.classes.find((c) => c.id === cid); const roster = activeStudents(cid); const lesson = activeLesson(cid) || (shadState.phase === "active" && DB.lessons.find((l) => l.id === shadState.lesson_id));
    let added = 0, linked = 0, skipped = 0;
    for (const m of members) {
      if (!m.name) { skipped++; continue; }
      const s = core.matchStudent(roster, { name: m.name, member_id: m.member_id });
      if (s) { s.shad_name = s.shad_name || m.name; if (m.member_id) s.member_id = m.member_id; linked++; }
      else { const ns = pushStudent(cid, "SH-" + String(roster.length + added + 1).padStart(3, "0"), m.name, lesson); ns.shad_name = m.name; ns.member_id = m.member_id || ""; roster.push(DB.students.find((x) => x.id === ns.id)); added++; }
    }
    save(); return { added, linked, skipped };
  }
  let setupRunning = false;
  async function runMonitorSetup(cid) {
    if (setupRunning) return; setupRunning = true;
    try {
      if (shadState.groupObj) await remote("open", { group: shadState.groupObj }).catch(() => {});
      await ensurePoll();
      if (shadState.groupObj) { try { await shadCommand("import-members", cid, {}); } catch (e) { /* اعضا بعداً */ } }
      await doSync(cid);
    } catch (e) { shadState.message = "راه‌اندازی رصد: " + e.message; }
    finally { setupRunning = false; state.shad = shadState; if (state.classroom) state.classroom = classDetail(state.classId); if (state.page === "shad" || state.page === "overview") render(); }
  }
  async function ensurePoll(force) {
    let hasP = false; try { hasP = await remote("hasPoll"); } catch (e) { hasP = false; }
    if (hasP && !force) { shadState.has_poll = true; return; }
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    let created = false;
    try {
      if (shadState.groupObj) await remote("open", { group: shadState.groupObj }).catch(() => {});
      await remote("closeAllOverlays").catch(() => {});
      await wait(300);
      if (!(await remote("openPollEditor").catch(() => false))) throw new Error("پنجرهٔ ساخت نظرسنجی باز نشد.");
      const fill = await remote("pollFillBody", { question: "حضور و غیاب", options: ["حاضرم", "تایید دبیر"], anonymous: false });
      if (fill && fill.error === "anon") throw new Error("برداشتن تیک «ناشناس» ممکن نشد.");
      for (let i = 0; i < 12 && !created; i++) {
        const cp = await remote("createBtnPoint").catch(() => null);
        if (cp) { await native("cdpClick", { x: cp.x, y: cp.y }); await wait(700); created = await remote("hasPoll").catch(() => false); }
        else await wait(400);
      }
    } catch (e) { shadState.message = "ساخت نظرسنجی: " + e.message; }
    // اگر نظرسنجی از قبل در گروه هست (مثلاً دیر بارگذاری شد)، ساخت را موفق بدان و خطا نده
    if (!created) { const exists = await remote("hasPoll").catch(() => false); if (exists) { shadState.has_poll = true; shadState.poll_created = false; shadState.message = "نظرسنجی حضور از قبل در گروه موجود است؛ همان استفاده می‌شود."; return; } }
    if (created) { shadState.has_poll = true; shadState.poll_created = true; shadState.message = "نظرسنجی «حضور و غیاب» ساخته شد؛ انتخاب گزینهٔ اول «حاضرم» حضور را ثبت می‌کند."; return; }
    const d = await remote("pollDump", {}).catch(() => ({}));
    await native("saveDebug", { name: "poll-editor", html: JSON.stringify({ dump: d }, null, 1) }).catch(() => {});
    shadState.message = (shadState.message ? shadState.message + " — " : "") + "نظرسنجی ساخته نشد؛ فایل poll-editor.html ذخیره شد.";
  }
  let voterRunning = false, lastVoterRun = 0;
  async function runVoterFlow() {
    if (voterRunning) return;
    const lesson = DB.lessons.find((l) => l.id === shadState.lesson_id) || activeLesson(state.classId);
    if (!lesson || !lesson.opened_at || (now() - lesson.opened_at) < 30) return;
    if (Date.now() - lastVoterRun < 28000) return;
    lastVoterRun = Date.now(); voterRunning = true;
    try {
      await new Promise((res) => setTimeout(res, 500));
      await remote("scrollBottom").catch(() => {});
      await new Promise((res) => setTimeout(res, 900));
      const opt = await remote("pollOptionPoint", { text: "تایید دبیر" }).catch(() => null);
      if (opt) { await native("cdpClick", { x: opt.x, y: opt.y }).catch(() => {}); await new Promise((res) => setTimeout(res, 1000)); }
      const rp = await remote("pollResultsPoint").catch(() => null);
      if (rp) { await native("cdpClick", { x: rp.x, y: rp.y }).catch(() => {}); await new Promise((res) => setTimeout(res, 1200)); }
      let names = [];
      for (let i = 0; i < 6; i++) {
        const res = await remote("readResultsNames").catch(() => null);
        if (res && res.names && res.names.length) { names = res.names; break; }
        await new Promise((res) => setTimeout(res, 800));
      }
      await remote("closePanels").catch(() => {});
      await native("saveDebug", { name: "results-modal", html: JSON.stringify({ names }, null, 1) }).catch(() => {});
      if (names.length) {
        const roster = activeStudents(state.classId);
        names.forEach((n) => { const s = core.matchStudent(roster, { name: n }); if (s) registerPresent(lesson, s, "shad_vote"); });
        save();
        if (state.page === "shad" || state.page === "overview") { state.classroom = classDetail(state.classId); render(); }
      }
    } catch (e) { /* noop */ } finally {
      voterRunning = false;
    }
  }
  async function dumpVotersModal() {
    await new Promise((res) => setTimeout(res, 500));
    let pt = await remote("pollCounterPoint").catch(() => null);
    if (pt) { await native("cdpClick", { x: pt.x, y: pt.y }).catch(() => {}); await new Promise((res) => setTimeout(res, 1400)); }
    const raw = await remote("pollRaw").catch(() => ({}));
    const modal = await remote("readVotersModal").catch(() => null);
    await remote("closePanels").catch(() => {});
    await native("saveDebug", { name: "voters-modal", html: JSON.stringify({ counterFound: Boolean(pt), raw, modal }, null, 1) }).catch(() => {});
    shadState.message = "ساختار نظرسنجی/رأی‌دهندگان در فایل voters-modal.html ذخیره شد؛ آن را بفرستید.";
  }
  async function baselineMessages(lesson) {
    lesson.seen = lesson.seen || [];
    try {
      const msgs = await remote("messages", {});
      for (const m of msgs) if (m.sig && !lesson.seen.includes(m.sig)) lesson.seen.push(m.sig);
      if (lesson.seen.length > 400) lesson.seen = lesson.seen.slice(-400);
      save();
    } catch (e) { /* noop */ }
  }
  async function doSync(cid) {
    const cls = DB.classes.find((c) => c.id === cid); const lesson = ensureShadLesson(cid); const roster = activeStudents(cid);
    if (shadState.groupObj) { await remote("open", { group: shadState.groupObj }).catch(() => {}); }
    const [messages, hasPoll] = await Promise.all([
      remote("messages", {}).catch(() => []),
      remote("hasPoll").catch(() => false),
    ]);
    // ردیابی «مدت آنلاین» غیرفعال شد تا پنل اطلاعات گروه هرگز باز نشود
    const presence = [];
    const voters = hasPoll ? (await remote("pollVoters").catch(() => [])) : [];
    // ردیابی مدت آنلاین (بدون ثبت حضور)
    const trackOnline = (probe, online) => {
      const s = core.matchStudent(roster, probe); if (!s) return;
      const row = DB.attendance.find((a) => a.lesson_id === lesson.id && a.student_id === s.id); if (!row) return;
      const t = now();
      if (online === true && row.online_since == null) row.online_since = t;
      if (online === false && row.online_since != null) { row.online_seconds += Math.max(0, t - row.online_since); row.online_since = null; }
    };
    for (const m of presence) { if (m.presence === "online") trackOnline({ name: m.name, member_id: m.member_id }, true); else if (m.presence === "offline") trackOnline({ name: m.name, member_id: m.member_id }, false); }
    // ثبت حضور و ضبط پرسش: پیام/رأیِ جدید (پیام قدیمی و آنلاین‌بودن حساب نمی‌شوند)
    lesson.seen = lesson.seen || [];
    let added = 0;
    const mark = (probe, source) => { const s = core.matchStudent(roster, probe); if (!s) return; const row = registerPresent(lesson, s, source); if (row && !row._c) { row._c = true; added++; } };
    const markStudent = (s, source) => { const row = registerPresent(lesson, s, source); if (row && !row._c) { row._c = true; added++; } };
    for (const v of voters) mark(v, "shad_vote");
    const nameKeys = roster.map((s) => ({ s, key: core.words(s.name) })).filter((x) => x.key && x.key.length >= 5);
    for (const msg of messages) {
      if (!msg.text) continue;
      if (msg.sig && lesson.seen.includes(msg.sig)) continue;
      if (msg.sig) lesson.seen.push(msg.sig);
      // ۱) ثبت بر اساس فرستندهٔ پیام (غیر از خود دبیر)
      if (msg.sender && !msg.own) mark({ name: msg.sender.name }, "shad_message");
      // ۲) ثبت بر اساس نام/نام‌خانوادگی که داخل متن پیام آمده (حتی اگر فرستنده خوانده نشد)
      const w = core.words(msg.text);
      for (const nk of nameKeys) if (w.includes(nk.key)) markStudent(nk.s, "shad_message");
      // ۳) ضبط پرسش درسی
      const bank = findBankAnswer(cid, msg.text);
      if (bank || core.questionLike(msg.text)) {
        const student = core.matchStudent(roster, { name: (msg.sender && msg.sender.name) || "" }) || nameKeys.find((nk) => w.includes(nk.key))?.s;
        DB.questions.push({ id: nid(), class_id: cid, student_id: student && student.id, body: msg.text.slice(0, 400), created_at: now(), state: "pending", ai_answer: null, answer: null, mid: msg.id, sig: msg.sig, name: (student && student.name) || (msg.sender && msg.sender.name) || "دانش‌آموز" });
        shadState.reply = { state: "pending", question: msg.text.slice(0, 120), name: (student && student.name) || (msg.sender && msg.sender.name) || "دانش‌آموز", at: now() };
      }
    }
    if (lesson.seen.length > 400) lesson.seen = lesson.seen.slice(-400);
    const rows = lessonRows(lesson).filter((r) => r.self_source && r.self_source.startsWith("shad"));
    shadState.class_id = cid; shadState.registered = rows.length; shadState.registered_names = rows.map((r) => r.name); shadState.member_presence = presence.length; shadState.has_poll = Boolean(hasPoll); shadState.lesson_id = lesson.id; shadState.phase = "active";
    save(); return added;
  }
  function ensureShadLesson(cid, data = {}) {
    const cls = DB.classes.find((c) => c.id === cid); let l = activeLesson(cid);
    if (!l) { const t = now(); const dur = Number(data.duration) || 240, late = Number(data.late) || 8; l = { id: nid(), class_id: cid, title: (data.title || (DB.groups && DB.groups[cls.group] || {}).title || cls.name).slice(0, 110), source: "shad", opened_at: t, late_at: t + late * 60, ends_at: t + dur * 60, closed_at: null, closed_by: null, class_name: cls.name, subject: cls.subject, grade: cls.grade }; DB.lessons.push(l); for (const s of activeStudents(cid)) DB.attendance.push({ lesson_id: l.id, student_id: s.id, identifier: s.identifier, name: s.name, checkin_at: null, self_status: null, manual_status: null, note: "", self_source: null, online_seconds: 0, online_since: null, shad_offline: 0 }); save(); }
    return l;
  }
  function registerPresent(lesson, student, source) {
    let a = DB.attendance.find((x) => x.lesson_id === lesson.id && x.student_id === student.id);
    if (!a) { DB.attendance.push({ lesson_id: lesson.id, student_id: student.id, identifier: student.identifier, name: student.name, checkin_at: null, self_status: null, manual_status: null, note: "", self_source: null, online_seconds: 0, online_since: null, shad_offline: 0 }); a = DB.attendance.find((x) => x.lesson_id === lesson.id && x.student_id === student.id); }
    const t = now(); if (a.checkin_at == null) { a.checkin_at = t; a.self_status = core.statusFor(t, lesson); a.self_source = source; } return a;
  }

  /* ---------- خروجی اکسل (xlsx) در میزبان ---------- */
  const sourceName = (row) => row.manual_status ? "اصلاح دبیر" : row.self_source === "shad_message" ? "پیام در گروه شاد" : row.self_source === "shad_vote" ? "رأی نظرسنجی شاد" : row.self_source === "shad_online" ? "آنلاین در اعضا" : row.self_source === "shad_live" ? "فهرست حاضرین شاد" : row.self_source ? "ثبت دانش‌آموز" : "";
  async function exportLesson(lid) {
    const lesson = DB.lessons.find((l) => l.id === lid); if (!lesson) return;
    const rows = lessonRows(lesson);
    const payload = {
      id: lid,
      info: { class_name: lesson.class_name || "", subject: lesson.subject || "", grade: lesson.grade || "", title: lesson.title || "", opened_at: lesson.opened_at, closed_at: lesson.closed_at, closed_by: lesson.closed_by || "" },
      rows: rows.map((r, i) => ({ n: i + 1, identifier: r.identifier || "", name: r.name || "", status: core.STATUSES[r.status] || r.status, checkin: r.checkin_at ? new Date(r.checkin_at * 1000).toLocaleString("fa-IR") : "", online: core.formatDuration(r.online_seconds || 0), source: sourceName(r), note: r.note || "" })),
    };
    try { const r = await native("report", payload); toast("فایل اکسل ساخته شد: " + (r && r.path ? r.path : "")); }
    catch (e) { toast("ساخت اکسل: " + e.message, true); }
  }

  /* ==================== رندر (مطابق پنل قبلی) ==================== */
  const state = { teacher: null, classroom: null, classId: 0, page: "overview", lesson: null, questionTab: "queue", questions: null, aiAnswers: null, answers: null, offset: 0, history: null, filter: "", query: "", visible: 20, selected: [], shad: null, shadBrowser: "chrome" };
  let modalWork, modalBusy = false, toastTimer, polling = false;
  const icon = (m) => `<span class="icon" aria-hidden="true">${m}</span>`;
  const brand = (mode) => `<div class="brand"><span class="brand-mark" aria-hidden="true"></span><span><strong>دستیار هوشمند مدیریت کلاس شاد</strong><small>${mode}</small></span></div>`;
  const guide = (style = "btn") => `<a class="${style}" href="#" data-action="guide">${icon("ⓘ")} راهنما</a>`;
  const course = (cl) => [cl.subject, cl.grade ? "پایهٔ " + cl.grade : ""].filter(Boolean).join(" / ");
  const classApi = () => "/api/classes/" + state.classId;
  const btn = (action, label, css = "", key = "", mark = "", attr = "") => `<button type="button" class="btn ${css}" data-action="${action}" data-key="${esc(key)}" ${attr}>${mark ? icon(mark) : ""}${label}</button>`;
  const statTag = (k) => `<span class="status tone-${k}">${statusNames[k]}</span>`;
  const submit = (l) => `<button class="btn primary" type="submit">${l}</button>`;
  const formError = '<p class="form-error" role="alert" hidden></p>';
  const formActions = (l) => `<div class="actions">${submit(l)}${btn("cancel", "انصراف", "subtle")}</div>`;
  const empty = (t) => `<p class="empty">${t}</p>`;
  const detailLink = (id) => `<button type="button" class="btn compact" data-action="export" data-key="${id}">اکسل ${icon("↓")}</button>`;
  const field = (label, name, value = "", attr = "") => `<label class="field">${label}<input name="${name}" value="${esc(value)}" ${attr}></label>`;
  const textarea = (label, name, value = "", attr = "") => `<label class="field">${label}<textarea name="${name}" ${attr}>${esc(value)}</textarea></label>`;
  const countdown = (end) => `<strong class="code" data-countdown="${end}">—</strong>`;

  function authShell(title, content, form) { return `<div class="auth-shell"><header class="student-header">${brand("پنل دبیر")}${guide()}</header><main class="auth-wrap" id="main"><section class="auth-card"><div class="hero"><div><h1>${title}</h1><p>${content}</p></div></div><div class="auth-fields">${form}</div></section></main></div>`; }
  function teacherLogin() {
    return authShell("حضور و غیاب کلاس", "ثبت حضور، گزارش و پرسش‌های درسی", `<h2>ورود دبیر</h2><form class="form" data-form="teacher-login">${field("رمز دبیر", "password", "", 'type="password" required maxlength="128" autocomplete="current-password"')}${formError}${submit("ورود به پنل")}</form><div class="auth-aux">${btn("change-password", "تغییر رمز دبیر", "link subtle")}</div>`);
  }
  function teacherShell(content) {
    const cl = state.classroom;
    const options = state.teacher.classes.map((c) => `<option value="${c.id}" ${c.id === state.classId ? "selected" : ""}>${esc(c.name)}</option>`).join("");
    const links = cl ? navigation.map(([k, l, ic]) => btn("page", l, "", k, ic, state.page === k || (state.page === "lesson" && k === "history") ? 'aria-current="page"' : "")).join("") : "";
    return `<div class="shell"><aside class="sidebar">${brand("پنل دبیر")}
      <div class="side-select"><label class="side-label" for="class-select">کلاس‌های من <span class="side-count">${num(state.teacher.classes.length)}</span></label>
      <div class="actions">${options ? `<div class="select-wrap"><select id="class-select" aria-label="انتخاب کلاس">${options}</select></div><button type="button" class="icon-button" data-action="new-class" aria-label="کلاس جدید" title="کلاس جدید">+</button>` : btn("new-class", "کلاس جدید", "primary full", "", "+")}</div>
      <nav class="nav" aria-label="مدیریت کلاس">${links}</nav>
      <div class="side-bottom">${btn("api-settings", "تنظیمات API", "side-link", "", "⚙")}${guide("btn side-link")}${btn("teacher-logout", "خروج دبیر", "side-link", "", "↪")}</div></aside>
      <div class="shell-content"><header class="topbar"><div class="breadcrumb"><span class="muted">کلاس‌ها</span>${cl ? `<span aria-hidden="true">‹</span><strong>${esc(cl.name)}</strong>` : ""}</div><div class="topmeta">${icon("▤")}<time class="date-label">${date(Date.now() / 1000)}</time></div></header>
      <main class="main" id="main">${content}</main></div></div>`;
  }
  function statusHeading() { const cl = state.classroom; const [, label] = navigation.find(([n]) => n === state.page) || navigation[0]; const actions = state.page === "overview" && cl ? `${btn("edit-class", "تنظیمات کلاس", "", "", "⚙")}${btn("delete-class", "حذف کلاس", "subtle", "", "🗑")}${btn("share", "پیوند دانش‌آموز", "subtle")}${btn("page", "گروه شاد", "primary", "shad", "↗")}` : ""; return `<div class="heading"><div><h1>${label}${state.page === "overview" ? " کلاس" : ""}</h1>${cl ? `<p class="muted small">${esc(course(cl))}</p>` : ""}</div><div class="actions">${actions}</div></div>`; }
  function liveHero(l) { if (!l) return `<section class="hero"><div class="hero-copy"><h2>جلسه‌ای در جریان نیست</h2><p>برای ثبت حضور، مدت جلسه و مهلت حضور به‌موقع را تعیین کنید.</p><div class="actions">${btn("page", "رصد گروه شاد", "primary", "shad", "↗")}${btn("start", "جلسه با پیوند")}</div></div></section>`; return `<section class="hero"><div class="hero-copy"><span class="live-label">جلسه در حال برگزاری است</span><h2>${esc(l.title)}</h2><p>مهلت حضور به‌موقع تا ${time(l.late_at)} و مهلت ثبت تا ${time(l.ends_at)}</p><div class="actions">${btn("finish", "پایان جلسه و تهیهٔ اکسل", "", l.id, "■")}</div></div><div class="hero-meta"><div class="hero-tile"><span>تا پایان جلسه</span>${countdown(l.ends_at)}</div></div></section>`; }
  function stats(l) { const keys = Object.keys(l.counts).filter((k) => k === "unverified" ? Boolean(l.closed_at) : (k !== "pending" || !l.closed_at)); return `<div class="stats">${keys.map((k) => `<button class="stat" type="button" data-action="status-filter" data-key="${k}" aria-pressed="${k === state.filter}"><span class="stat-icon tone-${k}">${statMarks[k]}</span><div><strong>${num(l.counts[k])}</strong><span>${statusNames[k]}</span></div></button>`).join("")}</div>`; }
  const searchText = (t) => core.words(t);
  function person(name, identifier) { return `<div class="who"><span class="avatar">${esc([...(name || "؟")][0])}</span><div><strong>${esc(name)}</strong><small><bdi>${esc(identifier)}</bdi></small></div></div>`; }
  function activeTableData() { const att = state.page !== "students"; const rows = att ? (state.lesson || state.classroom.live)?.rows || [] : state.classroom.students; const q = searchText(state.query); return rows.filter((r) => (!att || !state.filter || r.status === state.filter) && (!q || searchText(`${r.name} ${r.identifier}`).includes(q))); }
  function tableBody() { const att = state.page !== "students"; const sel = (id) => state.selected.includes(id); return activeTableData().slice(0, state.visible).map((r) => `<tr>${att ? "" : `<td class="cell-check"><input type="checkbox" data-action="select-student" data-key="${r.id}" ${sel(r.id) ? "checked" : ""} aria-label="انتخاب ${esc(r.name)}"></td>`}<td>${person(r.name, r.identifier)}</td><td>${att ? statTag(r.status) : r.active !== false ? '<span class="status tone-present">فعال</span>' : '<span class="status tone-pending">غیرفعال</span>'}</td>${att ? `<td>${r.checkin_at ? time(r.checkin_at) : "—"}${r.online_seconds ? `<div class="muted small">آنلاین: ${esc(core.formatDuration(r.online_seconds))}</div>` : ""}</td>` : ""}<td>${att ? btn("override", "اصلاح", "compact subtle", r.student_id) : `<div class="actions">${btn("edit-student", "ویرایش", "compact subtle", r.id)}${btn("delete-student", "حذف", "compact danger", r.id)}</div>`}</td></tr>`).join("") || `<tr><td colspan="${att ? 4 : 4}">${empty(state.query || state.filter ? "نتیجه‌ای نیست." : "فهرست خالی است.")}</td></tr>`; }
  function resultCount() { const c = activeTableData().length; return `${num(Math.min(state.visible, c))} از ${num(c)} نفر ${c > state.visible ? btn("more-rows", "نمایش بیشتر", "compact subtle") : ""}`; }
  function rosterTable(l = null) { const att = l !== null; const count = att ? l.rows.length : state.classroom.students.filter((s) => s.active !== false).length; const selCount = state.selected.length; const controls = att ? "" : `${selCount ? btn("delete-selected", `حذف انتخاب‌شده‌ها (${num(selCount)})`, "danger", "", "🗑") : ""}${btn("import", "ورود فایل فهرست", "", "", "↑")}${btn("add-student", "دانش‌آموز جدید", "primary", "", "+")}`; return `<section class="panel"><div class="panel-head"><div><h2>${att ? "وضعیت دانش‌آموزان" : "فهرست کلاس"}</h2><p class="small muted">${num(count)} نفر${!att && selCount ? ` · ${num(selCount)} انتخاب شده` : ""}</p></div><div class="actions">${controls}</div></div><div class="filters"><input id="table-search" type="search" placeholder="جست‌وجوی نام یا شناسه" value="${esc(state.query)}">${att ? `<select id="status-filter" aria-label="فیلتر وضعیت"><option value="">همهٔ وضعیت‌ها</option>${Object.entries(statusNames).filter(([k]) => k in l.counts && (!l.closed_at || k !== "pending")).map(([k, v]) => `<option value="${k}" ${k === state.filter ? "selected" : ""}>${v}</option>`).join("")}</select>` : ""}</div><div class="table-wrap"><table><thead><tr>${att ? "" : `<th class="cell-check"><input type="checkbox" data-action="select-all-students" aria-label="انتخاب همه"></th>`}<th>دانش‌آموز</th><th>وضعیت</th>${att ? "<th>زمان ثبت و آنلاین</th>" : ""}<th>عملیات</th></tr></thead><tbody id="table-body">${tableBody()}</tbody></table></div><div class="filter-count muted small" id="table-result">${resultCount()}</div></section>`; }
  function reportRow(l) { return `<div class="file-row"><div class="file-info"><span class="file-mark">XLSX</span><div class="file-name"><strong>${esc(l.title)}</strong><small>${date(l.opened_at)} / ${num(l.attended)} از ${num(l.total)} حاضر</small></div></div><div class="actions">${btn("view-lesson", "جزئیات", "compact subtle", l.id)}${detailLink(l.id)}</div></div>`; }
  function recentReports() { const rows = state.classroom.history.items.slice(0, 2); return `<section class="panel cluster"><div class="panel-head"><h2>گزارش‌های اخیر</h2></div>${rows.length ? rows.map(reportRow).join("") : '<p class="small muted">گزارش پس از پایان جلسه ساخته می‌شود.</p>'}${rows.length ? `<div class="link-line">${btn("page", "آرشیو گزارش‌ها ‹", "compact subtle", "history")}</div>` : ""}</section>`; }
  function questionPreview() { const w = state.classroom.waiting; return `<section class="panel cluster"><div class="panel-head"><h2>پرسش‌های درسی</h2><span class="queue-total">${num(w)}</span></div><p class="small muted">${w ? "در انتظار بررسی دبیر" : "صف خالی است."}</p><div class="link-line">${btn("page", "باز کردن پرسش‌ها ‹", "compact subtle", "questions")}</div></section>`; }
  function overview() { const live = state.classroom.live; const active = state.classroom.students.filter((s) => s.active !== false).length; return `${statusHeading()}${liveHero(live)}${live && shadState.reply ? `<p class="notice qa-reply" role="status">${esc(replyText(shadState.reply))}</p>` : ""}${live ? `<div class="section-title"><h2>ثبت حضور جلسه</h2><span class="small muted">${num(live.rows.length)} دانش‌آموز</span></div>${stats(live)}` : ""}<div class="split"><div>${live ? rosterTable(live) : `<section class="panel empty full-empty"><h2>آماده‌سازی کلاس</h2><p>${active ? `${num(active)} دانش‌آموز فعال.` : "دانش‌آموزان را اضافه کنید."}</p><div class="actions">${btn("page", "فهرست دانش‌آموزان", "", "students")}${active ? "" : btn("add-student", "دانش‌آموز جدید", "primary")}</div></section>`}</div><div>${questionPreview()}${recentReports()}</div></div>`; }
  function shadPage() {
    const c = state.shad; if (!c) return `${statusHeading()}${empty("در حال بررسی اتصال…")}`;
    if (!c.available) return `${statusHeading()}<section class="panel cluster flow"><h2>شاد در این پنجره باز نیست</h2><p>با «باز کردن شاد وب» وارد شوید و گروه کلاس را باز کنید.</p><div class="actions">${btn("shad-action", "باز کردن شاد وب", "primary", "open", "↗")}${btn("shad-action", "باز کردن در مرورگر بیرونی", "", "open-external", "↗")}${guide()}</div></section>`;
    const own = c.class_id === state.classId;
    const running = c.phase === "active";
    const status = own ? c : { phase: "idle" };
    if (running && !own) return `${statusHeading()}<section class="panel cluster flow"><h2>یک جلسهٔ دیگر در حال رصد است</h2><p>برای دیدن وضعیت، همان کلاس را از فهرست انتخاب کنید.</p></section>`;
    const labels = { idle: "در انتظار اتصال", browser: "پنجرهٔ شاد", searching: "در انتظار بازشدن گروه", selected: "گروه شناسایی شد", active: "رصد فعال", finished: "جلسه پایان یافت" };
    const currentLesson = state.classroom.live;
    const selected = status.phase === "selected";
    const searching = status.phase === "searching";
    const manual = searching && status.manual_pick;
    const showing = running || status.phase === "finished";
    return `${statusHeading()}<section class="hero"><div class="hero-copy"><span class="live-label">${labels[status.phase] || "آماده"}</span>
      <h2>${esc((own && status.group) || "اتصال به گروه کلاس")}</h2>
      <p>${running ? "حضور و پاسخ‌ها در همین گروه پیگیری می‌شوند." : manual ? "در پنجرهٔ شاد روی نام گروه و بعد روی یکی از پیام‌های آن کلیک کنید." : searching ? "گروه را در پنجرهٔ شاد باز کنید. نام گروه پس از شناسایی در همین پنل ظاهر می‌شود." : "در پنجره‌ای که برنامه باز می‌کند وارد شاد شوید و گروه کلاس را باز کنید."}</p>
      <div class="actions">
        ${btn("shad-action", running ? "نمایش پنجرهٔ شاد" : "باز کردن شاد وب", selected ? "" : "primary", "open", "↗")}
        ${!running ? btn("shad-action", "شناسایی گروه باز", "", "inspect") : ""}
        ${searching && !manual ? btn("shad-action", "توقف شناسایی", "", "cancel-inspect") : ""}
        ${!running && !manual && own && status.phase !== "idle" ? btn("shad-action", "انتخاب دستی در شاد", "", "pick") : ""}
        ${selected || running ? btn("shad-action", "وارد کردن اعضای گروه", "", "import-members") : ""}
        ${selected || running ? btn("shad-action", "ساخت نظرسنجی حضور", "compact", "make-poll", "✚") : ""}
        ${selected ? btn("shad-start", currentLesson && currentLesson.source === "shad" ? "ادامهٔ رصد همین گروه" : "شروع رصد همین گروه", "primary") : ""}
        ${running ? btn("shad-action", "همگام‌سازی", "compact subtle", "sync") : ""}
        ${running ? btn("shad-action", "پایان جلسه", "", "finish") : ""}
        ${status.phase === "finished" && status.lesson_id ? detailLink(status.lesson_id) : ""}
      </div></div></section>
      ${status.message ? `<p class="notice caution shad-notice" role="status">${esc(status.message)}</p>` : ""}
      ${c.member_import ? `<p class="notice shad-notice" role="status">${num(c.member_import.added)} عضو به فهرست اضافه شد و ${num(c.member_import.linked)} تطبیق داده شد.${c.member_import.skipped ? " " + num(c.member_import.skipped) + " نیاز به بررسی." : ""}</p>` : ""}
      <div class="split"><section class="panel cluster flow"><h2>حضور در همین گروه</h2>
        ${showing ? `<p><strong>${num((c.registered_names && c.registered_names.length) || c.registered)} نفر ثبت شدند</strong> · ${num(c.member_presence || 0)} عضو دیده شد · حضور فقط از رأیِ گزینهٔ اول یا ارسال پیامِ تازه</p>` : ""}
        ${showing ? (c.registered_names && c.registered_names.length ? `<ul class="shad-roster">${c.registered_names.map((n) => `<li><bdi>${esc(n)}</bdi></li>`).join("")}</ul>` : `<p class="small muted">${c.registered_names ? "هنوز حضوری ثبت نشده است." : "در حال دریافت فهرست حاضران…"}</p>`) : '<p class="small muted">اگر نظرسنجی حضور باشد، فقط انتخاب گزینهٔ اول («حاضر») حضور را ثبت می‌کند؛ اگر نباشد، فرستادن پیام حضور را ثبت می‌کند. آنلاین‌بودن به‌تنهایی حضور نیست.</p>'}
        ${running ? `<p class="small notice">ردیابی «مدت آنلاین» غیرفعال است؛ پنل اطلاعات گروه بسته می‌ماند و حضور فقط از رأیِ گزینهٔ اول یا پیامِ تازه ثبت می‌شود.</p>` : ""}
      </section><section class="panel cluster flow">
        <label class="field">مرورگر شاد<select id="shad-browser"><option value="chrome" ${state.shadBrowser === "chrome" ? "selected" : ""}>Google Chrome</option><option value="msedge" ${state.shadBrowser === "msedge" ? "selected" : ""}>Microsoft Edge</option></select></label>
        <p class="small muted">حالت پاسخ‌گویی: ${state.classroom.qa_auto ? "خودکار" : "دستی"}</p>
        ${replyText(c.reply) ? `<p class="small notice qa-reply" role="status">${esc(replyText(c.reply))}</p>` : ""}
        <div class="actions">${btn("shad-action", "باز کردن شاد در مرورگر بیرونی", "compact subtle", "open-external", "↗")}${btn("page", "تنظیم پاسخ‌گویی این کلاس", "compact subtle", "questions")}</div>
      </section></div>`;
  }
  function pagination(more, step) { if (!more && !state.offset) return ""; return `<div class="record actions">${state.offset ? btn("step", "صفحهٔ قبل", "", -step) : ""}${more ? btn("step", "صفحهٔ بعد", "", step) : ""}</div>`; }
  function questionSettings() { const cl = state.classroom; const auto = Boolean(cl.qa_auto); const configured = state.teacher.ai?.configured; const desc = auto ? (configured ? "پاسخ‌ها خودکار از بانک و هوش مصنوعی." : "برای پاسخ خودکار، کلید AI را وارد کنید.") : "پرسش‌ها به صف بررسی دبیر می‌روند."; return `<section class="panel cluster qa-settings"><div class="qa-settings-row"><div><h2>حالت پاسخ‌گویی</h2><p class="muted small">${desc}</p></div><div class="actions"><div class="segments">${btn("qa-mode", "دستی", "compact", "manual", "", `aria-pressed="${!auto}"`)}${btn("qa-mode", "خودکار", "compact", "auto", "", `aria-pressed="${auto}"`)}</div>${btn("qa-topics", "سرفصل‌ها", "compact")}</div></div></section>`; }
  function questionPage() { const bank = state.questionTab === "bank", ai = state.questionTab === "ai"; const d = bank ? state.answers : ai ? state.aiAnswers : state.questions; let content = empty("در حال دریافت…"); if (d && bank) content = d.items.map((it) => `<article class="record"><h3>${esc(it.question)}</h3><p class="record-body">${esc(it.body)}</p><div class="actions">${btn("edit-answer", "ویرایش", "compact", it.id)}${btn("remove-answer", "حذف", "compact danger", it.id)}</div></article>`).join("") || empty("پاسخ آماده‌ای نیست."); if (d && ai) content = d.items.map((it) => `<article class="record"><h3>${esc(it.body)}</h3><p class="small muted">${esc(it.name)} / ${date(it.created_at)}</p><p class="record-body">${esc(it.answer)}</p></article>`).join("") || empty("هنوز پاسخ AI ثبت نشده."); if (d && !bank && !ai) content = d.items.map((it) => `<article class="record">${it.state === "nonlesson" ? '<span class="status tone-pending">خارج از درس · بدون پاسخ خودکار</span>' : ""}<h3>${esc(it.body)}</h3><p class="record-body small muted">${esc(it.name)}</p><div class="actions">${btn("review", "پاسخ دبیر", "compact primary", it.id)}${btn("dismiss", "خارج از صف", "compact subtle", it.id)}</div></article>`).join("") || empty("پرسشی در انتظار نیست."); return `${statusHeading()}${questionSettings()}<div class="tabs" role="group">${btn("q-tab", `در انتظار بررسی (${num(state.classroom.waiting)})`, "compact", "queue", "", `aria-pressed="${!bank && !ai}"`)}${btn("q-tab", "پاسخ‌های هوش مصنوعی", "compact", "ai", "", `aria-pressed="${ai}"`)}${btn("q-tab", "بانک پاسخ‌ها", "compact", "bank", "", `aria-pressed="${bank}"`)}</div><section class="panel"><div class="panel-head"><div><h2>${bank ? "بانک پاسخ‌ها" : ai ? "پاسخ‌های AI" : "صف بررسی"}</h2></div>${bank ? btn("add-answer", "پاسخ جدید", "primary", "", "+") : ""}</div>${content}${ai || (!bank && !ai) ? pagination(d?.more, 30) : ""}</section>`; }
  function historyPage() { const h = state.history || state.classroom.history; return `${statusHeading()}<section class="panel cluster"><div class="panel-head"><div><h2>جلسه‌های پایان‌یافته</h2><p class="small muted">برای دانلود اکسل یا اصلاح، جلسه را انتخاب کنید.</p></div></div>${h.items.length ? h.items.map(reportRow).join("") : empty("هنوز جلسه‌ای پایان نیافته.")}${pagination(h.more, 20)}</section>`; }
  function lessonPage() { const l = state.lesson; if (!l) return empty("در حال دریافت…"); const audit = l.audit.map((x) => `<li><strong>${esc(x.name)}</strong> / ${statusNames[x.before_status]} ← ${statusNames[x.after_status]}<div class="muted small">${esc(x.note)} / ${date(x.changed_at)}</div></li>`).join(""); return `<div class="heading"><div><h1>${esc(l.title)}</h1><p class="small muted">${date(l.opened_at)} تا ${time(l.closed_at)}</p></div><div class="actions">${btn("page", "بازگشت به گزارش‌ها", "", "history")}${detailLink(l.id)}</div></div>${stats(l)}${rosterTable(l)}${audit ? `<details class="panel audit"><summary>اصلاح‌های اخیر</summary><ul>${audit}</ul></details>` : ""}`; }
  function renderTeacher() { if (!state.teacher.signed_in) return teacherLogin(); let content = `<section class="panel empty full-empty"><h1>اولین کلاس را اضافه کنید</h1><p>نام کلاس و درس را وارد کنید.</p><div class="actions">${btn("new-class", "کلاس جدید", "primary", "", "+")}</div></section>`; if (state.classroom) { if (state.page === "overview") content = overview(); if (state.page === "shad") content = shadPage(); if (state.page === "students") content = `${statusHeading()}${rosterTable()}`; if (state.page === "questions") content = questionPage(); if (state.page === "history") content = historyPage(); if (state.page === "lesson") content = lessonPage(); } return teacherShell(content); }
  function render() { const focused = document.activeElement; const { action, key } = focused?.dataset || {}; const had = app.contains(focused); app.innerHTML = renderTeacher(); countdowns(); if (had && !dialog.open) { const rep = focused.id ? document.getElementById(focused.id) : action ? Array.from(app.querySelectorAll("[data-action]")).find((i) => i.dataset.action === action && i.dataset.key === key) : null; rep?.focus({ preventScroll: true }); } }
  function countdowns() { for (const n of document.querySelectorAll("[data-countdown]")) { const s = Math.max(0, Number(n.dataset.countdown) - Math.floor(Date.now() / 1000)); const t = [Math.floor(s / 60), s % 60].map((v) => String(v).padStart(2, "0")).join(":"); if (n.textContent !== t) n.textContent = t; } }
  function filterRows() { if (!$("#table-body")) return; $("#table-body").innerHTML = tableBody(); $("#table-result").innerHTML = resultCount(); if ($("#status-filter")) $("#status-filter").value = state.filter; }
  const resetView = () => Object.assign(state, { query: "", filter: "", visible: 20, selected: [], lesson: null, offset: 0, history: null, questions: null, aiAnswers: null, answers: null });

  async function loadTeacher(preferred = state.classId) { state.teacher = await api("/api/teacher"); if (!state.teacher.signed_in || !state.teacher.classes.length) { state.classroom = null; state.classId = 0; state.page = "overview"; return render(); } const id = [preferred, state.teacher.classes[0].id].find((v) => state.teacher.classes.some((c) => c.id === v)); await selectClass(id); }
  async function selectClass(id) { state.classroom = await api(`/api/classes/${id}`); state.classId = id; state.page = "overview"; state.questionTab = "queue"; resetView(); render(); }
  async function loadPage() { const page = state.page, tab = state.questionTab, off = state.offset; let r; if (page === "history") r = await api(`${classApi()}/history?offset=${off}`); if (page === "questions") r = await api(tab === "bank" ? `${classApi()}/answers` : `${classApi()}/${tab === "ai" ? "questions/ai-answers" : "questions"}?offset=${off}`); if (page === "shad") r = await api("/api/shad"); if (state.page !== page || state.questionTab !== tab || state.offset !== off) return; if (page === "history") state.history = r; if (page === "shad") state.shad = r; if (page === "questions") { const f = tab === "bank" ? "answers" : tab === "ai" ? "aiAnswers" : "questions"; state[f] = r; } render(); }
  async function go(page) { if (!navigation.some(([k]) => k === page)) return; stopGroupWatch(); state.page = page; resetView(); await loadPage(); }
  async function refreshTeacher() { const fresh = await api(classApi()); state.classroom = fresh; await loadPage(); }
  async function viewLesson(id) { resetView(); state.lesson = await api(`/api/lessons/${id}`); state.page = "lesson"; render(); }

  function toast(t, bad = false) { const n = $("#toast"); n.textContent = t; n.classList.toggle("error", bad); n.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { n.hidden = true; }, 4300); }
  function errorIn(form, e) { const n = form.querySelector(".form-error"); if (!n) return toast(e.message, true); n.textContent = e.message; n.hidden = false; }
  function showDialog(title, markup, work = null) { $("#dialog-title").textContent = title; dialogBody.innerHTML = work ? `<form class="form" data-form="dialog">${markup}</form>` : markup; modalWork = work; if (!dialog.open) dialog.showModal(); }
  function confirmAction(title, text, proceed, work) { showDialog(title, `<p>${text}</p>${formError}${formActions(proceed)}`, work); }
  function classForm(edit) { const cl = edit ? state.classroom : {}; showDialog(edit ? "تنظیمات کلاس" : "کلاس جدید", `${field("نام کلاس", "name", cl.name, 'required maxlength="75"')}<div class="two-fields">${field("درس", "subject", cl.subject, 'required maxlength="75"')}${field("پایه", "grade", cl.grade, 'maxlength="40"')}</div>${formError}${formActions(edit ? "ذخیره" : "ساخت کلاس")}`, async (form) => { const r = await api(edit ? classApi() : "/api/classes", Object.fromEntries(new FormData(form))); await loadTeacher(r.id); toast(edit ? "ذخیره شد." : "کلاس ساخته شد."); }); }
  function startForm() { if (!state.classroom.students.some((s) => s.active !== false)) return showDialog("فهرست خالی", "<p>اول دانش‌آموز اضافه کنید.</p>"); showDialog("شروع جلسه", `${field("عنوان جلسه", "title", "", 'required maxlength="110"')}<div class="two-fields">${field("مدت (دقیقه)", "duration", "45", 'inputmode="numeric" required')} ${field("مهلت به‌موقع (دقیقه)", "late", "8", 'inputmode="numeric" required')}</div>${formError}${formActions("شروع ثبت حضور")}`, async (form) => { await api(`${classApi()}/lessons`, Object.fromEntries(new FormData(form))); await refreshTeacher(); toast("ثبت حضور باز شد."); }); }
  function shadStartForm() {
    if (!state.shad || !state.shad.groupObj) return toast("ابتدا گروه را شناسایی کنید.", true);
    const lesson = state.classroom.live;
    if (lesson && lesson.source === "shad") return confirmAction("ادامهٔ رصد شاد", `رصد «${esc(state.shad.group)}» در جلسهٔ جاری ادامه پیدا می‌کند.`, "ادامهٔ رصد", async () => { state.shad = await api(`/api/shad/${state.classId}/start`, {}); await refreshTeacher(); toast("رصد ادامه یافت."); });
    showDialog("شروع رصد گروه شاد", `<p class="notice">گروه انتخاب‌شده <strong>${esc(state.shad.group)}</strong></p>${field("عنوان جلسه", "title", (state.shad.group || "").slice(0, 110), 'required maxlength="110"')}<div class="two-fields">${field("مدت جلسه به دقیقه", "duration", "45", 'inputmode="numeric" required maxlength="3"')}${field("مهلت حضور به‌موقع به دقیقه", "late", "8", 'inputmode="numeric" required maxlength="3"')}</div><p class="small muted">ثبت بر اساس پیام تازه و رأی نظرسنجی انجام می‌شود.</p>${formError}${formActions("تأیید گروه و شروع رصد")}`, async (form) => { state.shad = await api(`/api/shad/${state.classId}/start`, Object.fromEntries(new FormData(form))); await refreshTeacher(); toast("رصد در گروه انتخاب‌شده شروع شد."); });
  }
  function attendanceForm(id) { const l = state.lesson || state.classroom.live; const st = l?.rows.find((r) => r.student_id === id); if (!st) return; const avail = ["auto", "present", "late", "absent", "excused"]; showDialog("اصلاح حضور " + st.name, `<p class="small muted">وضعیت فعلی ${statTag(st.status)}</p><label class="field">وضعیت تازه<select name="status">${avail.map((k) => `<option value="${k}" ${(st.manual_status || (st.status === "pending" ? "auto" : st.status)) === k ? "selected" : ""}>${k === "auto" ? "بازگشت به خودکار" : statusNames[k]}</option>`).join("")}</select></label>${field("دلیل", "note", "", 'required maxlength="180"')}${formError}${formActions("ذخیره")}`, async (form) => { await api(`/api/lessons/${l.id}/attendance`, { student_id: id, ...Object.fromEntries(new FormData(form)) }); await refreshTeacher(); toast("اصلاح شد."); }); }
  function studentForm(id) { const s = state.classroom.students.find((x) => x.id === id); showDialog(s ? "ویرایش دانش‌آموز" : "دانش‌آموز جدید", `${field("نام و نام خانوادگی", "name", s?.name, 'required maxlength="100"')}${field("شناسهٔ کلاسی", "identifier", s?.identifier, 'maxlength="32"')}${s ? field("نام در شاد", "shad_name", s.shad_name, 'maxlength="100"') : ""}${formError}${formActions(s ? "ذخیره" : "افزودن")}`, async (form) => { const v = Object.fromEntries(new FormData(form)); if (s) { await api(`${classApi()}/students/${id}`, { ...v, action: "edit", active: true }); await refreshTeacher(); toast("به‌روزرسانی شد."); } else { await api(`${classApi()}/students`, v); await refreshTeacher(); toast("دانش‌آموز اضافه شد."); } }); }
  function importForm() { showDialog("ورود فایل فهرست", `<p class="small muted">فایل CSV با دو ستون «شناسه» و «نام».</p>${field("فایل", "roster", "", 'type="file" accept=".csv,text/csv" required')}${formError}${formActions("ادامه")}`, async (form) => { const f = form.elements.roster.files[0]; if (!f) throw new Error("فایل انتخاب کنید."); if (f.size > 400000) throw new Error("حداکثر ۴۰۰ کیلوبایت."); const csv = await f.text(); await api(`${classApi()}/students`, { csv }); await refreshTeacher(); toast("فهرست وارد شد."); }); }
  function answerForm(id) { const a = state.answers?.items.find((x) => x.id === id); showDialog(a ? "ویرایش پاسخ" : "پاسخ جدید", `${field("پرسش", "question", a?.question, 'required minlength="3" maxlength="400"')}${textarea("عبارت‌های جایگزین", "aliases", a?.aliases, 'rows="2"')}${textarea("پاسخ", "body", a?.body, 'rows="4" required maxlength="2500"')}${formError}${formActions("ذخیره در بانک")}`, async (form) => { const path = `${classApi()}/answers${a ? `/${id}` : ""}`; await api(path, Object.fromEntries(new FormData(form))); await refreshTeacher(); toast("ذخیره شد."); }); }
  function reviewForm(id) { const q = state.questions?.items.find((x) => x.id === id); if (!q) return; showDialog("پاسخ دبیر", `<p class="notice">${esc(q.body)}</p>${textarea("پاسخ", "body", "", 'rows="4" required maxlength="2500"')}${formError}${formActions("ثبت پاسخ")}`, async (form) => { await api(`${classApi()}/questions/${id}`, { action: "reply", body: form.elements.body.value }); state.offset = 0; await refreshTeacher(); toast("پاسخ ثبت شد."); }); }
  function topicsForm() { const cl = state.classroom; showDialog("سرفصل‌ها", `${textarea("سرفصل‌ها، هرکدام یک خط", "topics", cl.qa_topics, 'rows="6" maxlength="1600"')}${formError}${formActions("ذخیره")}`, async (form) => { await api(`${classApi()}/qa-settings`, { automatic: Boolean(cl.qa_auto), topics: form.elements.topics.value }); await refreshTeacher(); toast("ذخیره شد."); }); }
  function apiSettings(config) {
    state.teacher.ai = config || state.teacher.ai;
    const cfg = state.teacher.ai;
    const rows = cfg.providers.map((provider, index) => {
      const up = `aria-label="بالا بردن اولویت ${esc(provider.name)}" ${index === 0 ? "disabled" : ""}`;
      const down = `aria-label="پایین بردن اولویت ${esc(provider.name)}" ${index === cfg.providers.length - 1 ? "disabled" : ""}`;
      const status = provider.checked === "ok" ? "مدل پاسخ داد" : (provider.configured ? (apiFailureLabels[provider.checked] || "کلید ثبت شده") : "در انتظار کلید");
      return `<li><span class="api-rank" aria-hidden="true">${num(index + 1)}</span>
        <div class="api-provider-name"><strong>${esc(provider.name)}</strong><small class="muted">${status}${provider.http_status ? ` · <bdi>HTTP ${esc(provider.http_status)}</bdi>` : ""}</small></div>
        <div class="actions api-provider-actions">
          ${btn("provider-edit", "تنظیم کلید", "compact", provider.id, "", `aria-label="تنظیم کلید ${esc(provider.name)}"`)}
          ${btn("provider-priority", "↑", "compact subtle", `${provider.id}:up`, "", up)}
          ${btn("provider-priority", "↓", "compact subtle", `${provider.id}:down`, "", down)}
        </div></li>`;
    }).join("");
    showDialog("تنظیمات API", `<div class="flow">
      <p class="small muted">با پیکان‌ها اولویت را تغییر دهید. پاسخ‌گویی از بالاترین سرویسِ دارای کلید شروع می‌شود.</p>
      <ol class="api-providers" aria-label="اولویت سرویس‌های هوش مصنوعی">${rows}</ol>
      <p class="small muted">در حالت خودکار، متن پرسش و اطلاعات درس برای بررسی به سرویس انتخاب‌شده فرستاده می‌شوند.</p>
    </div>`);
  }
  function providerInfo(config) {
    if (!config.configured) return "کلید API این سرویس هنوز تنظیم نشده است.";
    if (config.checked === "ok") return "مدل به آخرین درخواست پاسخ داد.";
    if (aiNotes[config.checked]) return aiNotes[config.checked] + (config.http_status ? ` (HTTP ${config.http_status})` : "");
    return "کلید API تنظیم شده است. برای تأیید آن، آزمون اتصال را بزنید.";
  }
  async function runProviderTest(id) {
    const info = dialogBody.querySelector("[data-provider-info]");
    if (info) info.textContent = "مدل در حال پاسخ به درخواست آزمایشی است…";
    try {
      state.teacher.ai = await api(`/api/ai/${id}/test`, {});
      const config = state.teacher.ai.providers.find((x) => x.id === id);
      if (info && config) info.textContent = providerInfo(config);
      toast("آزمون تولید پاسخ موفق بود.");
    } catch (error) {
      if (info) info.textContent = error.message;
      state.teacher.ai = await api("/api/ai").catch(() => state.teacher.ai);
      toast(error.message, true);
    }
  }
  function providerDialog(id) {
    const config = state.teacher.ai.providers.find((x) => x.id === id); if (!config) return;
    const body = `<div class="flow"><p class="notice" data-provider-info>${esc(providerInfo(config))}</p>
      <p class="small muted">مدل <bdi class="code">${esc(config.model)}</bdi></p>
      <div class="actions">
        ${btn("api-settings", "بازگشت به اولویت‌ها", "subtle")}
        ${config.key_url ? btn("provider-keyurl", "دریافت کلید API ↗", "", id) : ""}
        ${btn("provider-model", "تغییر مدل", "", id)}
        ${config.configured ? btn("provider-test", "آزمون اتصال", "", id, "↗") : ""}
        ${config.configured ? btn("provider-remove", "حذف کلید", "danger", id) : ""}
      </div></div>
      ${field("کلید API", "api_key", "", 'type="password" dir="ltr" autocomplete="off" spellcheck="false" required minlength="12" maxlength="256" placeholder="در میزبان ذخیره می‌شود"')}
      ${formError}${formActions("ذخیرهٔ کلید")}`;
    showDialog(config.name, body, async (form) => {
      state.teacher.ai = await api(`/api/ai/${id}`, { action: "save", key: form.elements.api_key.value });
      render(); toast("کلید API ذخیره شد.");
      return () => providerDialog(id);
    });
  }
  function providerModelDialog(id) {
    const config = state.teacher.ai.providers.find((x) => x.id === id); if (!config) return;
    showDialog(`مدل ${config.name}`,
      `<p class="small muted">شناسهٔ مدلی را وارد کنید که در حساب همین سرویس فعال است. فیلد خالی از تنظیم پیش‌فرض استفاده می‌کند.</p>
       ${field("شناسهٔ مدل", "model", config.model, 'dir="ltr" autocomplete="off" spellcheck="false" maxlength="128"')}
       ${formError}<div class="actions">${submit("ذخیرهٔ مدل")}${btn("provider-edit", "بازگشت به تنظیمات سرویس", "subtle", id)}</div>`,
      async (form) => {
        state.teacher.ai = await api(`/api/ai/${id}`, { action: "model", model: form.elements.model.value });
        toast("مدل ذخیره شد.");
        return () => providerDialog(id);
      });
  }
  function shareDialog() { showDialog("پیوند دانش‌آموز", `<div class="flow"><p class="notice caution">این نسخهٔ میزبان، صفحهٔ لینک دانش‌آموز ندارد؛ حضور از همان گروه شاد ثبت می‌شود.</p></div>`); }
  async function moveProvider(key) {
    const [id, direction] = key.split(":");
    const order = state.teacher.ai.providers.map((p) => p.id);
    const index = order.indexOf(id); const next = index + (direction === "up" ? -1 : 1);
    if (index < 0 || next < 0 || next >= order.length) return;
    [order[index], order[next]] = [order[next], order[index]];
    const list = dialogBody.querySelector(".api-providers");
    const buttons = list ? [...list.querySelectorAll("button:not(:disabled)")] : [];
    buttons.forEach((b) => { b.disabled = true; });
    try { const config = await api("/api/ai/priority", { order }); state.teacher.ai = config; if (dialog.open && list && list.isConnected) apiSettings(config); }
    finally { buttons.forEach((b) => { b.disabled = false; }); }
  }

  async function handleClick(action, key, control) {
    const id = Number(key);
    switch (action) {
      case "cancel": if (!modalBusy) dialog.close(); return;
      case "guide": toast("راهنما در README برنامه است."); return;
      case "new-class": return classForm(false);
      case "edit-class": return classForm(true);
      case "delete-class": return confirmAction("حذف کلاس", `کلاس «${esc(state.classroom.name)}» و همهٔ دانش‌آموزان/جلسات/سوابق آن حذف شود؟ این عمل برگشت‌پذیر نیست.`, "حذف کلاس", async () => { await api(`${classApi()}`, { action: "delete" }); await loadTeacher(0); toast("کلاس حذف شد."); });
      case "api-settings": return apiSettings();
      case "provider-edit": return providerDialog(key);
      case "provider-model": return providerModelDialog(key);
      case "provider-keyurl": { const p = state.teacher.ai.providers.find((x) => x.id === key); if (p && p.key_url) await native("openExternal", { url: p.key_url }).catch(() => {}); return; }
      case "provider-test": { control.disabled = true; try { await runProviderTest(key); } finally { control.disabled = false; } return; }
      case "provider-remove": return confirmAction("حذف کلید", `کلید «${esc((state.teacher.ai.providers.find((x) => x.id === key) || {}).name || "")}» حذف شود؟`, "حذف کلید", async () => { await api(`/api/ai/${key}`, { action: "remove" }); state.teacher.ai = await api("/api/ai"); toast("کلید حذف شد."); return () => providerDialog(key); });
      case "provider-priority": return moveProvider(key);
      case "share": return shareDialog();
      case "page": return go(key);
      case "start": return startForm();
      case "finish": return confirmAction("پایان جلسه", "جلسه بسته می‌شود. برای گرفتن گزارش اکسل به بخش «گزارش‌ها» بروید.", "پایان جلسه", async () => { await api(`/api/lessons/${id}/finish`, {}); await refreshTeacher(); toast("جلسه بسته شد؛ گزارش از بخش گزارش‌ها قابل دریافت است."); });
      case "view-lesson": return viewLesson(id);
      case "export": return exportLesson(id);
      case "add-student": return studentForm(0);
      case "edit-student": return studentForm(id);
      case "delete-student": return confirmAction("حذف دانش‌آموز", "دانش‌آموز و ثبت‌های او حذف شود؟", "حذف", async () => { await api(`${classApi()}/students/${id}`, { action: "delete" }); state.selected = state.selected.filter((x) => x !== Number(id)); await refreshTeacher(); toast("حذف شد."); });
      case "select-student": { const sid = Number(key); const at = state.selected.indexOf(sid); if (at >= 0) state.selected.splice(at, 1); else state.selected.push(sid); return render(); }
      case "select-all-students": { const ids = activeTableData().map((r) => r.id); const allSel = ids.length > 0 && ids.every((x) => state.selected.includes(x)); state.selected = allSel ? [] : ids.slice(); return render(); }
      case "delete-selected": { const ids = state.selected.slice(); if (!ids.length) return; return confirmAction("حذف گروهی دانش‌آموزان", `${num(ids.length)} دانش‌آموز و همهٔ ثبت‌های آن‌ها حذف شود؟ این کار بازگشت‌ناپذیر است.`, "حذف انتخاب‌ها", async () => { for (const sid of ids) await api(`${classApi()}/students/${sid}`, { action: "delete" }); state.selected = []; await refreshTeacher(); toast(`${num(ids.length)} دانش‌آموز حذف شد.`); }); }
      case "import": return importForm();
      case "override": return attendanceForm(id);
      case "status-filter": state.filter = state.filter === key ? "" : key; state.visible = 20; return filterRows();
      case "more-rows": state.visible += 20; return filterRows();
      case "q-tab": state.questionTab = key; state.offset = 0; return loadPage();
      case "step": state.offset = Math.max(0, state.offset + id); return loadPage();
      case "add-answer": return answerForm(0);
      case "edit-answer": return answerForm(id);
      case "remove-answer": return confirmAction("حذف پاسخ", "این پاسخ از بانک حذف شود؟", "حذف", async () => { await api(`${classApi()}/answers/${id}`, { action: "remove" }); await refreshTeacher(); toast("حذف شد."); });
      case "review": return reviewForm(id);
      case "qa-mode": { const auto = key === "auto"; await api(`${classApi()}/qa-settings`, { automatic: auto, topics: state.classroom.qa_topics }); await refreshTeacher(); toast(auto ? "خودکار شد." : "دستی شد."); return; }
      case "qa-topics": return topicsForm();
      case "dismiss": return confirmAction("بستن پرسش", "خارج از درس بسته شود؟", "بستن", async () => { await api(`${classApi()}/questions/${id}`, { action: "dismiss" }); await refreshTeacher(); });
      case "shad-open": return native("view", { visible: true }).then(() => toast("به تب «شاد» بروید و گروه را باز کنید.")).catch((e) => toast(e.message, true));
      case "shad-start": return shadStartForm();
      case "shad-action": { control.disabled = true; try { state.shad = await api(`/api/shad/${state.classId}/${key}`, {}); await refreshTeacher(); } catch (e) { toast(e.message, true); } finally { control.disabled = false; } return; }
      case "teacher-logout": return api("/api/teacher/logout", {}).then(() => loadTeacher());
      case "change-password": return showDialog("تغییر رمز دبیر", `<p class="small muted">برای تغییر، باید رمز پیش‌فرض را وارد کنید. پس از تغییر، رمز پیش‌فرض همچنان برای ورود معتبر می‌ماند.</p>${field("رمز پیش‌فرض", "current", "", 'type="password" required maxlength="128" autocomplete="off"')}${field("رمز جدید", "password", "", 'type="password" required minlength="4" maxlength="128" autocomplete="new-password"')}${field("تکرار رمز جدید", "confirmation", "", 'type="password" required minlength="4" maxlength="128" autocomplete="new-password"')}${formError}${formActions("ذخیرهٔ رمز جدید")}`, async (form) => { const v = Object.fromEntries(new FormData(form)); if (v.password !== v.confirmation) throw new Error("دو رمز یکسان نیستند."); await api("/api/teacher/change", v); await loadTeacher(); toast("رمز جدید ذخیره شد؛ وارد پنل شدید."); });
    }
  }
  async function handleSubmit(form) {
    const values = Object.fromEntries(new FormData(form));
    if (form.dataset.form === "dialog") { const after = await modalWork(form); dialog.close(); if (after) after(); return; }
    if (form.dataset.form === "teacher-setup") { if (values.password !== values.confirmation) throw new Error("دو رمز یکسان نیستند."); await api("/api/teacher/setup", values); await loadTeacher(); return; }
    if (form.dataset.form === "teacher-login") { await api("/api/teacher/login", values); await loadTeacher(); return; }
  }

  document.addEventListener("click", async (e) => { const c = e.target.closest("[data-action]"); if (!c) return; try { await handleClick(c.dataset.action, c.dataset.key || "", c); } catch (error) { toast(error.message, true); } });
  document.addEventListener("submit", async (e) => { const form = e.target; if (!form.dataset.form) return; e.preventDefault(); if (form.dataset.busy) return; form.dataset.busy = "true"; if (form.dataset.form === "dialog") modalBusy = true; const b = form.querySelector('[type="submit"]'); if (b) b.disabled = true; const en = form.querySelector(".form-error"); if (en) en.hidden = true; try { await handleSubmit(form); } catch (error) { errorIn(form, error); } finally { if (b) b.disabled = false; delete form.dataset.busy; modalBusy = false; } });
  dialog.addEventListener("cancel", (e) => { if (modalBusy) e.preventDefault(); });
  dialog.addEventListener("close", () => { if (!dialog.open) { modalWork = null; dialogBody.replaceChildren(); } });
  document.addEventListener("input", (e) => { if (e.target.id !== "table-search") return; state.query = e.target.value; state.visible = 20; filterRows(); });
  document.addEventListener("change", async (e) => { try { if (e.target.id === "class-select") { e.target.disabled = true; try { await selectClass(Number(e.target.value)); } finally { e.target.disabled = false; } } if (e.target.id === "status-filter") { state.filter = e.target.value; state.visible = 20; filterRows(); } if (e.target.id === "shad-browser") { state.shadBrowser = e.target.value; } } catch (error) { toast(error.message, true); } });

  function findBankAnswer(cid, qtext) {
    const q = core.words(qtext); if (!q) return null;
    for (const a of DB.answers.filter((x) => x.class_id === cid)) {
      const keys = [a.question, ...String(a.aliases || "").split(/\r?\n/)].map(core.words).filter(Boolean);
      if (keys.some((k) => k === q || (k.length > 3 && q.includes(k)) || (q.length > 3 && k.includes(q)))) return a;
    }
    return null;
  }
  async function dumpSendDebug(reason) {
    const d = await remote("composerDump").catch(() => ({}));
    await native("saveDebug", { name: "send-debug", html: JSON.stringify({ reason, dump: d || {} }, null, 1) }).catch(() => {});
  }
  async function trustedSend(text) {
    try {
      if (!shadState.groupObj) return false;
      const body = String(text).slice(0, 1500);
      // مهم: عمداً closeGroupInfo صدا زده نمی‌شود. کلیک روی هدر (.person) همان آیکون «اطلاعات گروه» است
      // که پنل اعضا را باز می‌کند؛ سپس کلیک روی کادر می‌تواند روی ردیف یک عضو بیفتد و چت خصوصی را فعال کند.
      // فقط پنل‌ها/مودال‌ها را با دکمهٔ بستن (بدون توگل هدر) می‌بندیم و گروه را از فهرست باز می‌کنیم.
      await remote("closePanels").catch(() => {});
      await new Promise((r) => setTimeout(r, 250));
      await remote("open", { group: shadState.groupObj }).catch(() => {});
      await new Promise((r) => setTimeout(r, 450));
      let cg = await remote("composerGroupOk", { group: shadState.groupObj }).catch(() => ({ ok: false, why: "rpc" }));
      if (!cg.ok) {
        await remote("closePanels").catch(() => {});
        await new Promise((r) => setTimeout(r, 350));
        await remote("open", { group: shadState.groupObj }).catch(() => {});
        await new Promise((r) => setTimeout(r, 450));
        cg = await remote("composerGroupOk", { group: shadState.groupObj }).catch(() => ({ ok: false, why: "rpc" }));
      }
      if (!cg.ok) { await native("saveDebug", { name: "send-debug", html: JSON.stringify({ reason: "not-in-group", want: shadState.groupObj.title, composer: cg }, null, 1) }).catch(() => {}); return false; }
      let cp = await remote("composerPoint").catch(() => null);
      if (!cp) { await dumpSendDebug("no-composer"); return false; }
      await native("cdpClick", { x: cp.x, y: cp.y }).catch(() => {});
      await new Promise((r) => setTimeout(r, 250));
      // پس از فوکوس، دوباره تأیید کن همان گروه فعال مانده (شاید کلیک روی ردیف عضو افتاده باشد)
      cg = await remote("composerGroupOk", { group: shadState.groupObj }).catch(() => ({ ok: false }));
      if (!cg.ok) { await native("saveDebug", { name: "send-debug", html: JSON.stringify({ reason: "switched-after-focus", want: shadState.groupObj.title, composer: cg }, null, 1) }).catch(() => {}); return false; }
      await native("cdpTypeText", { text: body }).catch(() => {});
      await new Promise((r) => setTimeout(r, 300));
      let st = await remote("nudgeComposer").catch(() => ({}));
      if (!st || !st.hasText) { await remote("typeComposer", { text: body }).catch(() => false); st = await remote("nudgeComposer").catch(() => st); }
      if (!st || !st.hasText) { await native("saveDebug", { name: "send-debug", html: JSON.stringify({ reason: "type-failed", state: st }, null, 1) }).catch(() => {}); return false; }
      const btnReady = st && Array.isArray(st.buttons) && st.buttons.some(b => /btn-send/.test(b.cls) && !/record|is-record/.test(b.cls) && !b.disabled);
      let sent = false;
      for (let attempt = 0; attempt < 4 && !sent; attempt++) {
        // قبل از هر کلیک ارسال، دوباره مطمئن شو همان گروه است؛ اگر عوض شد، ارسال نکن
        cg = await remote("composerGroupOk", { group: shadState.groupObj }).catch(() => ({ ok: false }));
        if (!cg.ok) { await native("saveDebug", { name: "send-debug", html: JSON.stringify({ reason: "switched-before-send", want: shadState.groupObj.title, composer: cg }, null, 1) }).catch(() => {}); break; }
        const bp = attempt >= 2 ? await remote("sendAnyPoint").catch(() => null) : await remote("sendButtonPoint").catch(() => null);
        if (bp) await native("cdpClick", { x: bp.x, y: bp.y }).catch(() => {});
        await new Promise((r) => setTimeout(r, 500));
        sent = await remote("ownHasText", { text: body.slice(0, 40) }).catch(() => false);
        if (!sent) { await native("cdpClick", { x: cp.x, y: cp.y }).catch(() => {}); await native("cdpKey", { code: "Enter" }).catch(() => {}); await new Promise((r) => setTimeout(r, 600)); sent = await remote("ownHasText", { text: body.slice(0, 40) }).catch(() => false); }
      }
      await native("saveDebug", { name: "send-debug", html: JSON.stringify({ reason: sent ? "sent-confirmed" : "send-not-confirmed", btnReady, composer: cg, state: await remote("sendState").catch(() => ({})) }, null, 1) }).catch(() => {});
      return sent;
    } catch (e) { return false }
  }
  let answering = false;
  async function answerPending() {
    if (answering) return;
    const cls = DB.classes.find((c) => c.id === state.classId); if (!cls || !cls.qa_auto || !shadState.groupObj) return;
    const pending = DB.questions.filter((q) => q.class_id === cls.id && q.state === "pending").sort((a, b) => a.id - b.id);
    if (!pending.length) return;
    const prov = DB.settings.providers.find((p) => p.enabled && p.base && p.model);
    answering = true;
    try {
      const q = pending[0];
      let answer = "", fromBank = false;
      // ۱) بانک اول: پاسخ منتخب دبیر (سازگار و بدون هزینه)
      const bank = findBankAnswer(cls.id, q.body);
      if (bank) { answer = bank.body; fromBank = true; }
      else {
        // ۲) غربال محلی: پرسش کاملاً غیردرسی → پاسخ خودکار نه
        if (core.isNonLesson(q.body)) { markNonLesson(q, "local"); return; }
        // ۳) هوش مصنوعی
        shadState.reply = { state: "ai_running", question: q.body.slice(0, 120), name: q.name || "دانش‌آموز", at: now() }; render();
        if (prov) { try { answer = await native("answer", { base: prov.base, model: prov.model, system: "معلم باش. به فارسی ساده، کوتاه و روان پاسخ بده." + (DB.settings.context ? " زمینه: " + DB.settings.context : "") + " اگر این پرسش درسی/آموزشی نیست (مثلاً دربارهٔ ساعت یا روز تمام/شروع کلاس، زمان امتحان، تعطیلی، مرخصی، غیبت، نمره، ارسال تکلیف، سلام و احوالپرسی یا هر موضوع غیرآموزشی) دقیقاً و فقط همین یک کلمه را برگردان و چیز دیگری ننویس: NONLESSON", question: q.body.slice(0, 1500) }); } catch (e) { answer = ""; } }
        answer = String(answer || "").trim();
        // ۴) داوری مدل: پرسش غیردرسی → ارسال نشود
        if (/^\W*NONLESSON\W*$/i.test(answer) || /(^|\s)NONLESSON(\s|$)/.test(answer)) { markNonLesson(q, "ai"); return; }
        // ۵) اگر هوش مصنوعی به هر دلیلی جواب نداد (خطا/خالی/نبود کلید)، پاسخ از بانک برداشته شود
        if (!answer) { const fb = findBankAnswer(cls.id, q.body); if (fb) { answer = fb.body; fromBank = true; } }
      }
      answer = String(answer || "").trim();
      if (!answer) { shadState.reply = { state: "failed", question: q.body.slice(0, 120), name: q.name || "دانش‌آموز", at: now() }; save(); render(); return; }
      q.state = fromBank ? "auto" : "deepseek"; q.answer = answer; q.ai_answer = fromBank ? null : answer;
      // ۶) پرسش و پاسخِ درسی در بانک ذخیره شود (بدون تکراری‌سازی)
      if (!fromBank) { const ex = DB.answers.find((a) => a.class_id === cls.id && core.words(a.question) === core.words(q.body)); if (ex) ex.body = answer; else DB.answers.push({ id: nid(), class_id: cls.id, question: q.body.slice(0, 400), aliases: "", body: answer, source: "ai" }); }
      shadState.reply = { state: "ready", question: q.body.slice(0, 120), name: q.name || "دانش‌آموز", answer: answer.slice(0, 160), at: now() }; save(); render();
      const sent = await trustedSend(answer);
      shadState.reply = { state: sent ? "sent" : "unconfirmed", question: q.body.slice(0, 120), name: q.name || "دانش‌آموز", answer: answer.slice(0, 160), at: now() }; save(); render();
    } finally { answering = false; }
  }
  function markNonLesson(q, via) { q.state = "nonlesson"; q.answer = null; q.nonlesson_via = via; shadState.reply = { state: "nonlesson", question: q.body.slice(0, 120), name: q.name || "دانش‌آموز", at: now() }; save(); render(); }
  function replyText(r) {
    if (!r) return "";
    const map = { pending: "پرسش در صف بررسی است…", ai_running: "در حال دریافت پاسخ از هوش مصنوعی…", ready: "پاسخ آماده شد؛ در حال ارسال به شاد…", sent: "پاسخ در شاد ارسال شد ✓", unconfirmed: "پاسخ آماده شد؛ ارسال خودکار تأیید نشد — در کادر شاد Enter بزنید.", failed: "پاسخ‌گویی ناموفق بود (کلید/اتصال سرویس را در تنظیمات API بررسی کنید).", nonlesson: "این پرسش درسی تشخیص داده نشد؛ پاسخ خودکار ارسال نشد (در صف «خارج از درس» برای دبیر ماند)." };
    return (map[r.state] || "") + (r.name ? ` — ${r.name}: «${r.question}»` : "");
  }
  async function poll() {
    if (polling || document.hidden || dialog.open) return; polling = true;
    try {
      if (signedIn && state.classId && shadState.phase === "active") {
        await doSync(state.classId);
        if (state.page === "shad" || state.page === "overview" || state.page === "questions") { state.shad = shadState; state.classroom = classDetail(state.classId); render(); }
        (async () => { try { await runVoterFlow(); } catch (e) {} try { await answerPending(); } catch (e) {} })();
      }
    } catch (e) { shadState.message = e.message; } finally { polling = false; }
  }

  async function boot() { try { await loadTeacher(); setInterval(countdowns, 1000); setInterval(poll, 20000); } catch (error) { app.innerHTML = authShell("دستیار هوشمند مدیریت کلاس شاد", esc(error.message), '<a class="btn primary" href="">تلاش دوباره</a>'); } }
  boot();
})();
