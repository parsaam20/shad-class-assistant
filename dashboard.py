"""پنل وب محلی و فارسی (RTL) برای مدیریت آسان کلاس توسط دبیران."""

from __future__ import annotations

import json
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, urlparse

from academic_qa import AcademicQAAssistant
from attendance import AttendanceTracker, QALogEntry, format_time, list_available_rosters
from config import BASE_DIR, AppConfig
from shad_client import MockShadClient, PlaywrightShadClient


class ClassSessionManager:
    """مدیریت چرخه حیات کلاس فعال در پس‌زمینه برای داشبورد وب."""

    def __init__(self, config: AppConfig) -> None:
        self.config = config
        self.lock = threading.Lock()
        self.running = False
        self.mode = "demo"
        self.tracker = self._new_tracker()
        self.qa = AcademicQAAssistant(self.config)
        self.client = None
        self.worker_thread: threading.Thread | None = None
        self.last_excel_path: Path | None = None

    def _new_tracker(self) -> AttendanceTracker:
        roster = BASE_DIR / self.config.roster_path
        return AttendanceTracker(
            class_name=self.config.class_name,
            subject_name=self.config.subject_name,
            teacher_name=self.config.teacher_name,
            late_threshold_minutes=self.config.late_threshold_minutes,
            roster_path=roster if roster.exists() else None,
            roster_sheet=self.config.roster_sheet or None,
        )

    def set_auto_reply(self, enabled: bool) -> dict:
        with self.lock:
            self.config.auto_reply_enabled = enabled
            self.config.save_to_env()
            return {"ok": True, "auto_reply_enabled": self.config.auto_reply_enabled}

    def start(self, mode: str = "demo") -> dict:
        with self.lock:
            if self.running:
                return {"ok": False, "message": "کلاس هم‌اکنون در حال اجراست."}
            self.mode = mode
            self.tracker = self._new_tracker()
            self.qa = AcademicQAAssistant(self.config)
            self.last_excel_path = None
            self.client = (
                MockShadClient()
                if mode == "demo"
                else PlaywrightShadClient(self.config)
            )
            self.client.connect()
            self.running = True
            self.worker_thread = threading.Thread(target=self._loop, daemon=True)
            self.worker_thread.start()
            return {"ok": True, "message": "کلاس با موفقیت شروع شد."}

    def _loop(self) -> None:
        while self.running and self.client is not None:
            try:
                participants = self.client.fetch_active_participants()
                with self.lock:
                    self.tracker.mark_participants_batch(participants)

                messages = self.client.fetch_new_messages()
                for msg in messages:
                    if not self.running:
                        break
                    if msg.sender_name.strip() == self.config.teacher_name.strip():
                        continue
                    if msg.text.strip() in {"/پایان", "/توقف", "/end"}:
                        self.stop_and_export()
                        return

                    sent = False
                    reply_text = ""

                    if self.config.auto_reply_enabled:
                        decision = self.qa.evaluate_and_answer(msg.sender_name, msg.text)
                        if decision.is_academic and decision.answer:
                            reply_text = f"پاسخ به {msg.sender_name}:\n{decision.answer}"
                            sent = self.client.send_message(reply_text)
                        is_acad = decision.is_academic
                        reason = decision.reason
                    else:
                        is_acad = False
                        reason = "پاسخگویی خودکار توسط دبیر خاموش است"

                    with self.lock:
                        self.tracker.mark_seen(
                            msg.sender_name,
                            timestamp=msg.timestamp,
                            from_message=True,
                            is_academic_question=is_acad,
                        )
                        self.tracker.add_qa_log(
                            QALogEntry(
                                timestamp=msg.timestamp,
                                student_name=msg.sender_name,
                                question=msg.text,
                                is_academic=is_acad,
                                reason=reason,
                                reply=reply_text,
                                sent_to_chat=sent,
                            )
                        )
            except Exception as exc:
                print(f"[خطا در حلقه کلاس]: {exc}")

            time.sleep(max(1, self.config.poll_interval_seconds))

    def stop_and_export(self) -> Path:
        with self.lock:
            self.running = False
            if self.client is not None:
                self.client.close()
                self.client = None
            out_dir = BASE_DIR / self.config.output_dir
            self.last_excel_path = self.tracker.export_excel(out_dir)
            return self.last_excel_path

    def snapshot(self) -> dict:
        with self.lock:
            students = [
                {
                    "id": s.student_id,
                    "name": s.full_name,
                    "status": s.status,
                    "first_seen": format_time(s.first_seen),
                    "last_seen": format_time(s.last_seen),
                    "messages": s.message_count,
                    "note": s.note or "-",
                }
                for s in self.tracker.students.values()
            ]
            qa_logs = [
                {
                    "time": format_time(q.timestamp),
                    "student": q.student_name,
                    "question": q.question,
                    "is_academic": q.is_academic,
                    "reason": q.reason,
                    "reply": q.reply,
                    "sent": q.sent_to_chat,
                }
                for q in reversed(self.tracker.qa_logs[-30:])
            ]
            return {
                "running": self.running,
                "mode": self.mode,
                "auto_reply_enabled": self.config.auto_reply_enabled,
                "summary": self.tracker.get_summary(),
                "students": students,
                "qa_logs": qa_logs,
                "last_excel": self.last_excel_path.name if self.last_excel_path else None,
                "rosters": list_available_rosters(BASE_DIR / "data"),
                "config": {
                    "class_name": self.config.class_name,
                    "subject_name": self.config.subject_name,
                    "grade_level": self.config.grade_level,
                    "teacher_name": self.config.teacher_name,
                    "late_threshold_minutes": self.config.late_threshold_minutes,
                    "llm_provider": self.config.llm_provider,
                    "roster_path": self.config.roster_path,
                    "roster_sheet": self.config.roster_sheet,
                },
            }


HTML_PAGE = """<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>دستیار هوشمند کلاس مجازی شاد</title>
<style>
  :root { --bg:#f1f5f9; --card:#ffffff; --primary:#1e3a8a; --accent:#0f766e; --text:#0f172a; --muted:#64748b; --border:#e2e8f0; }
  * { box-sizing:border-box; font-family: Tahoma, Vazirmatn, sans-serif; }
  body { margin:0; background:var(--bg); color:var(--text); }
  header { background:linear-gradient(135deg,#1e3a8a,#0f766e); color:#fff; padding:18px 28px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; }
  header h1 { margin:0; font-size:20px; }
  .badge { background:rgba(255,255,255,0.2); padding:6px 12px; border-radius:999px; font-size:13px; }
  main { max-width:1200px; margin:22px auto; padding:0 16px; display:grid; gap:18px; }
  .grid-4 { display:grid; grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); gap:14px; }
  .card { background:var(--card); border:1px solid var(--border); border-radius:14px; padding:18px; box-shadow:0 2px 8px rgba(15,23,42,0.04); }
  .stat-val { font-size:26px; font-weight:bold; color:var(--primary); margin-top:6px; }
  .controls { display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:space-between; }
  .btn-group { display:flex; flex-wrap:wrap; gap:10px; align-items:center; }
  button { border:0; border-radius:10px; padding:10px 16px; cursor:pointer; font-size:13px; font-weight:bold; }
  .btn-primary { background:#1d4ed8; color:#fff; }
  .btn-demo { background:#0f766e; color:#fff; }
  .btn-danger { background:#dc2626; color:#fff; }
  .btn-secondary { background:#e2e8f0; color:#0f172a; }
  .switch-wrap { display:flex; align-items:center; gap:10px; background:#f8fafc; border:1px solid var(--border); padding:8px 14px; border-radius:12px; }
  .switch { position:relative; display:inline-block; width:48px; height:26px; }
  .switch input { opacity:0; width:0; height:0; }
  .slider { position:absolute; cursor:pointer; inset:0; background:#cbd5e1; transition:.25s; border-radius:999px; }
  .slider:before { position:absolute; content:""; height:20px; width:20px; left:3px; bottom:3px; background:#fff; transition:.25s; border-radius:50%; }
  input:checked + .slider { background:#0f766e; }
  input:checked + .slider:before { transform:translateX(22px); }
  .form-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); gap:12px; }
  label.field-lbl { display:block; font-size:12px; color:var(--muted); margin-bottom:4px; }
  input, select { width:100%; padding:8px 10px; border:1px solid var(--border); border-radius:8px; font-size:13px; }
  table { width:100%; border-collapse:collapse; font-size:13px; }
  th, td { padding:10px; border-bottom:1px solid var(--border); text-align:right; }
  th { background:#f8fafc; color:#334155; }
  .pill { padding:3px 9px; border-radius:999px; font-size:12px; font-weight:bold; display:inline-block; }
  .st-present { background:#dcfce7; color:#166534; }
  .st-late { background:#fef3c7; color:#92400e; }
  .st-absent { background:#fee2e2; color:#991b1b; }
  .two-col { display:grid; grid-template-columns:1.1fr 1fr; gap:18px; }
  @media (max-width:900px) { .two-col { grid-template-columns:1fr; } }
</style>
</head>
<body>
<header>
  <div>
    <h1>پنل مدیریت حضور و غیاب و پاسخگویی درسی شاد</h1>
    <div style="font-size:12px;opacity:.85;margin-top:4px;">پاسخگویی کاملاً خودکار هوش مصنوعی فقط به سوالات درسی + خروجی اکسل</div>
  </div>
  <span id="statusBadge" class="badge">آماده شروع</span>
</header>
<main>
  <section class="card">
    <div class="controls">
      <div class="btn-group">
        <button class="btn-primary" onclick="startClass('live')">شروع کلاس واقعی (اتصال به شاد)</button>
        <button class="btn-demo" onclick="startClass('demo')">اجرای آزمایشی (دمو)</button>
        <button class="btn-danger" onclick="stopAndExport()">پایان کلاس و ساخت اکسل</button>
        <a id="downloadLink" href="#" style="display:none;text-decoration:none;"><button class="btn-secondary" type="button">دانلود آخرین فایل اکسل</button></a>
      </div>
      <div class="switch-wrap">
        <label class="switch">
          <input type="checkbox" id="autoReplyToggle" onchange="toggleAutoReply(this.checked)" />
          <span class="slider"></span>
        </label>
        <div>
          <div style="font-size:13px;font-weight:bold;">پاسخگویی خودکار به سوالات درسی</div>
          <div id="autoReplyLabel" style="font-size:11px;color:#0f766e;">خودکار (روشن)</div>
        </div>
      </div>
    </div>
  </section>

  <section class="grid-4">
    <div class="card"><div>حاضرین</div><div id="statPresent" class="stat-val">0</div></div>
    <div class="card"><div>تاخیری‌ها</div><div id="statLate" class="stat-val" style="color:#b45309">0</div></div>
    <div class="card"><div>غایبین</div><div id="statAbsent" class="stat-val" style="color:#dc2626">0</div></div>
    <div class="card"><div>سوالات درسی پاسخ‌داده‌شده</div><div id="statAcad" class="stat-val" style="color:#0f766e">0</div></div>
  </section>

  <section class="card">
    <h3 style="margin-top:0">تنظیمات کلاس</h3>
    <div class="form-grid">
      <div><label class="field-lbl">نام کلاس</label><input id="cfgClass" /></div>
      <div><label class="field-lbl">نام درس</label><input id="cfgSubject" /></div>
      <div><label class="field-lbl">پایه تحصیلی</label><input id="cfgGrade" /></div>
      <div><label class="field-lbl">نام دبیر</label><input id="cfgTeacher" /></div>
      <div><label class="field-lbl">آستانه تاخیر (دقیقه)</label><input id="cfgLate" type="number" /></div>
      <div><label class="field-lbl">سرویس هوش مصنوعی</label>
        <select id="cfgProvider">
          <option value="gemini">Gemini</option>
          <option value="openai">OpenAI</option>
          <option value="offline">آفلاین (تستی)</option>
        </select>
      </div>
      <div><label class="field-lbl">انتخاب کلاس (از ۱۰ کلاس / فایل‌های اکسل)</label>
        <select id="cfgRoster"></select>
      </div>
    </div>
    <div style="margin-top:12px;"><button class="btn-secondary" onclick="saveConfig()">ذخیره تنظیمات</button></div>
  </section>

  <section class="two-col">
    <div class="card">
      <h3 style="margin-top:0">وضعیت لحظه‌ای حضور و غیاب</h3>
      <table>
        <thead><tr><th>نام دانش‌آموز</th><th>وضعیت</th><th>ورود</th><th>پیام</th></tr></thead>
        <tbody id="studentsBody"></tbody>
      </table>
    </div>
    <div class="card">
      <h3 style="margin-top:0">گزارش پاسخگویی خودکار هوش مصنوعی</h3>
      <table>
        <thead><tr><th>دانش‌آموز</th><th>پیام</th><th>تشخیص</th></tr></thead>
        <tbody id="qaBody"></tbody>
      </table>
    </div>
  </section>
</main>
<script>
let configLoaded = false;
function updateToggleUI(enabled) {
  document.getElementById('autoReplyToggle').checked = enabled;
  const lbl = document.getElementById('autoReplyLabel');
  lbl.textContent = enabled ? 'خودکار (هوش مصنوعی پاسخ می‌دهد)' : 'غیرخودکار / خاموش (فقط حضور و غیاب)';
  lbl.style.color = enabled ? '#0f766e' : '#64748b';
}
async function refresh() {
  const res = await fetch('/api/status');
  const data = await res.json();
  document.getElementById('statusBadge').textContent = data.running ? ('در حال اجرا (' + (data.mode === 'demo' ? 'دمو' : 'شاد') + ')') : 'متوقف / آماده';
  document.getElementById('statPresent').textContent = data.summary.present;
  document.getElementById('statLate').textContent = data.summary.late;
  document.getElementById('statAbsent').textContent = data.summary.absent;
  document.getElementById('statAcad').textContent = data.summary.academic_questions;
  updateToggleUI(data.auto_reply_enabled);

  if (!configLoaded) {
    document.getElementById('cfgClass').value = data.config.class_name;
    document.getElementById('cfgSubject').value = data.config.subject_name;
    document.getElementById('cfgGrade').value = data.config.grade_level;
    document.getElementById('cfgTeacher').value = data.config.teacher_name;
    document.getElementById('cfgLate').value = data.config.late_threshold_minutes;
    document.getElementById('cfgProvider').value = data.config.llm_provider;
    const rosterSel = document.getElementById('cfgRoster');
    rosterSel.innerHTML = (data.rosters || []).map(r =>
      `<option value="${r.id}">${r.label}</option>`
    ).join('');
    const currentId = data.config.roster_path + '::' + (data.config.roster_sheet || '');
    const match = (data.rosters || []).find(r => r.id === currentId || r.path === data.config.roster_path);
    if (match) rosterSel.value = match.id;
    configLoaded = true;
  }

  const dl = document.getElementById('downloadLink');
  if (data.last_excel) { dl.style.display = 'inline-block'; dl.href = '/api/download'; }

  const sb = document.getElementById('studentsBody');
  sb.innerHTML = data.students.map(s => {
    const cls = s.status === 'حاضر' ? 'st-present' : (s.status === 'تاخیر' ? 'st-late' : 'st-absent');
    return `<tr><td>${s.name}</td><td><span class="pill ${cls}">${s.status}</span></td><td>${s.first_seen}</td><td>${s.messages}</td></tr>`;
  }).join('');

  const qb = document.getElementById('qaBody');
  qb.innerHTML = data.qa_logs.map(q =>
    `<tr><td>${q.student}</td><td>${q.question}</td><td>${q.is_academic ? '<span class="pill st-present">درسی (پاسخ داده شد)</span>' : '<span class="pill st-absent">غیر درسی / خاموش</span>'}</td></tr>`
  ).join('');
}
async function toggleAutoReply(enabled) {
  await fetch('/api/auto_reply', {
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body: JSON.stringify({enabled})
  });
  updateToggleUI(enabled);
}
async function startClass(mode) { await fetch('/api/start?mode=' + mode, {method:'POST'}); refresh(); }
async function stopAndExport() { await fetch('/api/stop', {method:'POST'}); refresh(); }
async function saveConfig() {
  await fetch('/api/config', {
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body: JSON.stringify({
      class_name: document.getElementById('cfgClass').value,
      subject_name: document.getElementById('cfgSubject').value,
      grade_level: document.getElementById('cfgGrade').value,
      teacher_name: document.getElementById('cfgTeacher').value,
      late_threshold_minutes: Number(document.getElementById('cfgLate').value),
      llm_provider: document.getElementById('cfgProvider').value,
      roster_selection: document.getElementById('cfgRoster').value
    })
  });
  alert('تنظیمات ذخیره شد.');
}
setInterval(refresh, 2500);
refresh();
</script>
</body>
</html>
"""


def run_dashboard(config: AppConfig, open_browser: bool = True) -> None:
    manager = ClassSessionManager(config)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args) -> None:
            return

        def _send_json(self, payload: dict, status: int = 200) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            if parsed.path == "/":
                body = HTML_PAGE.encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            elif parsed.path == "/api/status":
                self._send_json(manager.snapshot())
            elif parsed.path == "/api/download" and manager.last_excel_path and manager.last_excel_path.exists():
                data = manager.last_excel_path.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
                encoded_name = quote(manager.last_excel_path.name, safe="")
                self.send_header(
                    "Content-Disposition",
                    f"attachment; filename=\"attendance_report.xlsx\"; filename*=UTF-8''{encoded_name}",
                )
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            else:
                self.send_error(404)

        def do_POST(self) -> None:
            parsed = urlparse(self.path)
            if parsed.path == "/api/start":
                mode = "live" if "mode=live" in parsed.query else "demo"
                self._send_json(manager.start(mode=mode))
            elif parsed.path == "/api/stop":
                path = manager.stop_and_export()
                self._send_json({"ok": True, "file": path.name})
            elif parsed.path == "/api/auto_reply":
                length = int(self.headers.get("Content-Length", "0"))
                raw = self.rfile.read(length).decode("utf-8")
                data = json.loads(raw)
                self._send_json(manager.set_auto_reply(bool(data.get("enabled", True))))
            elif parsed.path == "/api/config":
                length = int(self.headers.get("Content-Length", "0"))
                raw = self.rfile.read(length).decode("utf-8")
                data = json.loads(raw)
                config.class_name = data.get("class_name", config.class_name)
                config.subject_name = data.get("subject_name", config.subject_name)
                config.grade_level = data.get("grade_level", config.grade_level)
                config.teacher_name = data.get("teacher_name", config.teacher_name)
                config.late_threshold_minutes = int(data.get("late_threshold_minutes", config.late_threshold_minutes))
                config.llm_provider = data.get("llm_provider", config.llm_provider)
                roster_sel = data.get("roster_selection", "")
                if "::" in roster_sel:
                    r_path, r_sheet = roster_sel.split("::", 1)
                    config.roster_path = r_path
                    config.roster_sheet = r_sheet
                config.save_to_env()
                self._send_json({"ok": True})
            else:
                self.send_error(404)

    server = ThreadingHTTPServer(("127.0.0.1", config.dashboard_port), Handler)
    url = f"http://127.0.0.1:{config.dashboard_port}"
    print(f"\n[پنل دبیر] داشبورد در آدرس زیر آماده است:\n  {url}\nبرای خروج Ctrl+C بزنید.")
    if open_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        if manager.running:
            path = manager.stop_and_export()
            print(f"\n[خروجی اکسل] فایل ذخیره شد: {path}")
        server.server_close()
