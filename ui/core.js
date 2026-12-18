/* دستیار هوشمند مدیریت کلاس شاد — منطق مشترک: متن فارسی، تطبیق دانش‌آموز، برنامهٔ زمانی، CSV */
(() => {
  "use strict";
  const faDigits = v => String(v == null ? "" : v).replace(/\d/g, d => "۰۱۲۳۴۵۶۷۸۹"[d]);
  const asciiDigits = v => String(v == null ? "" : v).replace(/[۰-۹٠-٩]/g, d => String(d.charCodeAt(0) & 15));

  function words(value) {
    return asciiDigits(value).normalize("NFKC")
      .replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/ـ/g, "")
      .replace(/[\u064b-\u065f\u0670\u200e\u200f\u202a-\u202e\ufeff]/g, "")
      .replace(/[\u200c\u200d]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  }
  const displayKey = value => words(value).replace(/\s/g, "");
  function initialsOf(value) {
    return words(value).split(" ").filter(Boolean).map(w => w[0]).join("");
  }

  // تطبیق یک نفر (نام/شناسه/حروف‌اول) با فهرست؛ فقط وقتی یکتا باشد.
  function matchStudent(students, probe) {
    if (probe.member_id) {
      const exact = students.find(s => s.member_id && s.member_id === probe.member_id);
      if (exact) return exact;
    }
    const nameKey = probe.name ? displayKey(probe.name) : "";
    if (nameKey) {
      const byName = students.filter(s =>
        nameKey === displayKey(s.shad_name || s.name) || nameKey === displayKey(s.member_name || ""));
      if (byName.length === 1) return byName[0];
    }
    const ini = probe.initials ? words(probe.initials).replace(/\s/g, "") : "";
    if (ini && ini.length >= 2) {
      const byIni = students.filter(s => {
        const a = initialsOf(s.shad_name || s.name);
        const b = initialsOf(s.member_name || "");
        return ini === a || ini === b;
      });
      if (byIni.length === 1) return byIni[0];
    }
    return null;
  }

  const STATUSES = { present: "حاضر", late: "با تأخیر", absent: "غایب", excused: "غیبت موجه", pending: "در انتظار", unverified: "نامشخص" };
  const statusFor = (nowSec, lesson) => (nowSec >= lesson.late_at ? "late" : "present");

  function formatDuration(total) {
    total = Math.max(0, Math.floor(Number(total) || 0));
    if (!total) return "";
    const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
    const parts = [];
    if (h) parts.push(faDigits(h) + " ساعت");
    if (m) parts.push(faDigits(m) + " دقیقه");
    if (!h && s) parts.push(faDigits(s) + " ثانیه");
    return parts.join(" و ");
  }

  function questionLike(text) {
    return /[؟?]/.test(text) ||
      /(?:^|\s)(?:آیا|چه|چرا|چطور|چگونه|چند|کدام|کی|کجا|چیه|چیست|بگو|توضیح|تعریف|حل|مثال|یعنی|فرق|معنی)(?:\s|[،.:!؟?]|$)/.test(words(text));
  }

  // تشخیص پرسشِ غیردرسی (زمان/برنامه/امتحان/تعطیلی/غیبت/نمره/تکلیف اداری/سلام‌ودرو) که نباید به‌صورت خودکار پاسخ گرفته شود.
  // این فقط یک غربال سریع و محافظه‌کار است؛ لایهٔ دوم، داوری خودِ مدل است (توکن NONLESSON).
  function isNonLesson(value) {
    const t = words(value);
    if (!t) return false;
    // سلام/درود/تشکر/خداحافظ بدون علامت سؤال
    if (/^(سلام|درود|صبح|ظهور|صباه|شب بخیر|روز بخیر|ممنون|مرسی|تشکر|خداحافظ|خسته نباشید|خداقوت|لطفا|بفرمایید|ارادت|قربان)/.test(t) && !/[؟?]/.test(value)) return true;
    const strong = /(امتحان|امتحا|میان\s*ترم|نوبت|تعطیل|تعطیلات|مرخصی|غیبت|غایب|غیاب|حضور\s*و\s*غیاب|نمره|نمرات|معدل|ارزشیابی|تکلیف|تکالیف|جزوه|سوال\s*امتحان|سؤال\s*امتحان|ساعت\s*کلاس|ساعت\s*امتحان|ساعت\s*جلسه|کی\s*تموم|کی\s*تمام|کی\s*تمام\s*میشه|کی\s*تموم\s*میشه|کی\s*شروع|کی\s*برگزار|کی\s*است|کی\s*هست|کی\s*میاد|کی\s*میایید|کی\s*میاییم|چه\s*وقت|چه\s*وقتی|چه\s*زمان|کلاس\s*کی|امتحان\s*کی|جلسه\s*کی|تعطیل\s*کی|کلاس\s*ساعت|امتحان\s*ساعت|چند\s*شنبه|کدوم\s*روز|کدام\s*روز)/;
    if (strong.test(t)) return true;
    return false;
  }

  const dateTime = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  function tehran(date) {
    const parts = Object.fromEntries(dateTime.formatToParts(date).filter(p => p.type !== "literal").map(p => [p.type, Number(p.value)]));
    return { midnight: Date.UTC(parts.year, parts.month - 1, parts.day), minute: parts.hour * 60 + parts.minute };
  }
  function readTime(value) {
    const input = asciiDigits(value).normalize("NFKC").replace(/[\u200e\u200f]/g, "").trim();
    const m = /^(\d{1,2})(?:\s*[:∶.]\s*(\d{1,2}))?$/.exec(input);
    if (!m || Number(m[1]) > 23 || Number(m[2] || 0) > 59) return null;
    return Number(m[1]) * 60 + Number(m[2] || 0);
  }
  const printTime = minutes => String(Math.floor(minutes / 60)).padStart(2, "0") + ":" + String(minutes % 60).padStart(2, "0");

  function buildCsv(rows, lesson) {
    const header = ["ردیف", "شناسه", "نام", "وضعیت", "زمان ثبت", "مدت آنلاین", "منبع", "یادداشت"];
    const lines = [header.join(",")];
    lines.push(`جلسه,${lesson.class_name || ""},${lesson.subject || ""},${lesson.grade || ""},${lesson.title || ""}`);
    rows.forEach((row, index) => {
      lines.push([
        index + 1, row.identifier || "", (row.name || "").replace(/,/g, "،"),
        STATUSES[row.status] || row.status,
        row.checkin_at ? new Date(row.checkin_at * 1000).toLocaleString("fa-IR") : "",
        formatDuration(row.online_seconds), row.self_source || "", (row.note || "").replace(/,/g, "،"),
      ].join(","));
    });
    return "\ufeff" + lines.join("\r\n");
  }

  function apiBase(value) {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) throw new Error("آدرس API باید HTTPS و بدون نام‌کاربری/رمز باشد.");
    return url.href.replace(/\/+$/, "");
  }

  // سرویس‌های آماده؛ کاربر می‌تواند آدرس/مدل دلخواه (سازگار OpenAI) بدهد.
  const PROVIDERS = [
    { id: "openrouter", name: "OpenRouter (رایگان)", base: "https://openrouter.ai/api/v1", model: "meta-llama/llama-3.3-70b-instruct:free", keyUrl: "https://openrouter.ai/keys" },
    { id: "dahl", name: "Dahl Inference (رایگان)", base: "https://inference.dahl.global/v1", model: "MiniMaxAI/MiniMax-M2.7", keyUrl: "https://inference.dahl.global" },
    { id: "gemini", name: "گوگل جمینای", base: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-flash-lite-latest", keyUrl: "https://aistudio.google.com/app/apikey" },
    { id: "deepseek", name: "دیپ‌سیک", base: "https://api.deepseek.com/v1", model: "deepseek-chat", keyUrl: "https://platform.deepseek.com/api_keys" },
    { id: "openai", name: "چت‌جی‌پی‌تی (OpenAI)", base: "https://api.openai.com/v1", model: "gpt-4o-mini", keyUrl: "https://platform.openai.com/api-keys" },
    { id: "claude", name: "کلود (Anthropic)", base: "https://api.anthropic.com/v1", model: "claude-haiku-4-5", keyUrl: "https://console.anthropic.com/settings/keys" },
    { id: "groq", name: "Groq (رایگان)", base: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile", keyUrl: "https://console.groq.com/keys" },
    { id: "together", name: "Together AI (رایگان)", base: "https://api.together.xyz/v1", model: "meta-llama/Llama-3.3-70B-Instruct-Turbo-Free", keyUrl: "https://api.together.xyz/settings/api-keys" },
    { id: "mistral", name: "Mistral", base: "https://api.mistral.ai/v1", model: "mistral-small-latest", keyUrl: "https://console.mistral.ai/api-keys" },
  ];

  globalThis.ClassCore = {
    faDigits, asciiDigits, words, displayKey, initialsOf, matchStudent, STATUSES, statusFor,
    formatDuration, questionLike, isNonLesson, tehran, readTime, printTime, buildCsv, apiBase, PROVIDERS,
  };
})();
