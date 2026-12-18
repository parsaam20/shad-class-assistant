/* دستیار هوشمند مدیریت کلاس شاد — اسکریپت تزریق‌شده در صفحهٔ شاد (سمت دبیر). فقط متن قابل‌مشاهده را می‌خواند؛ هیچ نشانهٔ ورودی را نمی‌خواند. */
(() => {
  "use strict";
  if (window.__classAssist) return;
  const core = window.ClassCore;
  const slots = new Map();

  const bodyClass = ".bubble,[data-message-id].message,.im_message_wrap,.message-row";
  const rowClass = ".chatlist-chat,.im_dialog_peer";
  const pollClass = ".poll-element,[data-poll]";
  const chatRoute = /^#(?:-?\d+|im\?p=[\w@-]+|@[\w.]+|(?:c=)?[gucbs][a-z0-9_-]{8,80})$/i;

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const selected = (root, sel) => [...(root || document).querySelectorAll(sel)];
  const visible = el => Boolean(el && el.getClientRects().length && getComputedStyle(el).visibility !== "hidden");
  const all = (root, sel) => selected(root, sel).filter(visible);
  const text = el => ((el && (el.innerText || el.textContent)) || "").trim().slice(0, 4000);
  const shortText = (el, n = 140) => text(el).replace(/\s+/g, " ").slice(0, n);
  const attr = (el, ...names) => names.map(n => el && el.getAttribute(n)).find(Boolean) || "";
  const peer = el => attr(el, "data-peer-id", "data-peer", "peer-id");
  const idOf = el => attr(el, "data-mid", "data-message-id", "data-msg-id", "data-id");
  const isOwn = el => el.matches(".is-out,.outgoing,.own,.im_message_out,[data-outgoing=true]");

  async function waitFor(check, timeout = 4200) {
    const limit = Date.now() + timeout;
    do { const v = check(); if (v) return v; await sleep(100); } while (Date.now() < limit);
    return null;
  }

  function rowTitle(row) { return shortText(row.querySelector(".peer-title,.dialog-title,.im_dialog_peer_name,.peer_name,.row-title")); }
  function rowPeer(row) { return peer(row) || peer(row.querySelector("[data-peer-id],[peer-id]")); }

  function isGroupHeader(header) {
    const t = text(header).replace(/\u200c/g, " ");
    // گروه حتماً شمار عضو دارد: مثل «۳۴ عضو» / «33 members»
    if (/[0-9۰-۹٠-٩]+\s*(عضو|اعضا)/.test(t) || /[0-9۰-۹]+\s*members?/i.test(t)) return true;
    return false;
  }
  function active() {
    const headers = all(document, ".topbar .chat-info, .topbar .chat-info-container, tab-conversation .im_page_peer, .chat-topbar, .MiddleHeader");
    for (const header of headers) {
      const titleNode = header.querySelector(".peer-title,.peer_name,.im_page_peer_name,.person-name,.title");
      const title = shortText(titleNode);
      if (!title) continue;
      const root = header.closest(".chat,tab-conversation") || header.closest(".topbar")?.parentElement || header.parentElement;
      if (!root || !root.querySelector(".bubbles,.chat-input,.im_history_wrap,.im_send_panel")) continue;
      const groupPeer = peer(titleNode) || peer(header) || peer(root);
      const route = chatRoute.test(location.hash) ? location.hash : "";
      const id = groupPeer ? "peer:" + groupPeer : route ? "route:" + route : "title:" + core.words(title);
      return { root, group: { id, title, peer: groupPeer, route, isGroup: isGroupHeader(header) } };
    }
    return null;
  }
  function matches(current, saved) {
    if (!current || !saved) return false;
    if (saved.peer) return current.peer === saved.peer;
    return core.words(current.title) === core.words(saved.title);
  }
  function checked(group) {
    const current = active();
    if (!matches(current && current.group, group)) throw new Error("گفت‌وگوی موردنظر در شاد باز نیست.");
    return current;
  }
  function bubbles(ctx) {
    const history = ctx.root.querySelector(".bubbles,.im_history_wrap");
    if (!history) return [];
    return all(history, bodyClass).filter(el => !el.parentElement.closest(bodyClass) && !el.matches(".service,.is-service,.is-date"));
  }
  function messageText(message) {
    const body = message.querySelector(".message-text,.translatable-message,.text-content,.message,.im_message_text");
    if (!body) return "";
    const copy = body.cloneNode(true);
    for (const n of selected(copy, ".time,.message-time,.reply,.name,.sender,.message-status")) n.remove();
    return text(copy);
  }
  function senderOf(message) {
    const label = [...message.querySelectorAll(".name,.sender,[data-sender-name],.im_message_author,.bubble-name")]
      .find(el => !el.closest(".reply,.forwarded,.message_forwarded_message"));
    const name = shortText(label) || attr(message, "data-sender-name");
    const stable = attr(message, "data-sender-id", "data-from-id", "data-author-id") || peer(label) || peer(label && label.querySelector("[data-peer-id],[peer-id]"));
    return name || stable ? { name, key: stable ? "peer:" + stable : "name:" + core.words(name) } : null;
  }
  function timeOf(message) {
    const clock = message.querySelector("time,.time,.message-time,.im_message_date_text");
    const raw = [attr(message, "data-timestamp"), attr(message, "data-date"), attr(clock, "datetime"), attr(clock, "title")]
      .map(v => core.asciiDigits(v).trim()).find(Boolean);
    const n = Number(raw);
    if (raw && /^\d{10}$/.test(raw)) return n * 1000;
    if (raw && /^\d{13}$/.test(raw)) return n;
    return 0;
  }

  // اعضا با وضعیت آنلاین/آفلاین (برای ثبت حضور از فهرست اعضا)
  function readPresence() {
    const rows = all(document, ".chatlist-chat, [role=listitem], [role=option], .ListItem, .member-row, .user-item");
    const out = [];
    for (const row of rows) {
      const nameEl = row.querySelector(".peer-title,.display-name,.name,[data-member-name],.user-title");
      const name = shortText(nameEl) || shortText(row);
      if (!name || name.length > 100) continue;
      const statusEl = row.querySelector("[data-presence],[data-online],.member-status,.peer-status,.status,.dialog-subtitle");
      const raw = (row.getAttribute("data-online") || (statusEl && (statusEl.getAttribute("data-presence") || text(statusEl))) || "").toLowerCase();
      let presence = null;
      if (row.getAttribute("data-online") === "true" || /آنلاین|انلاین|برخط|online/.test(raw)) presence = "online";
      else if (row.getAttribute("data-online") === "false" || /آفلاین|افلاین|offline/.test(raw)) presence = "offline";
      const memberId = peer(row) || attr(row, "data-user-id", "data-member-id") || (/peer-([a-z0-9:_-]+)/i.exec(row.className) || [])[1] || "";
      out.push({ name, member_id: memberId || undefined, initials: /\s/.test(name) ? undefined : name, presence });
    }
    return out;
  }
  // باز کردن پنل اطلاعات گروه با کلیک روی عنوان (برای پایش اعضا و آنلاین)
  function openGroupInfo() {
    const head = all(document, ".chat-info .person, .chat-info-container .person, .topbar .person, tab-conversation .person, .chat-info .content").find(visible);
    const title = head ? null : all(document, ".chat-info .peer-title, .topbar .peer-title, .person-name, .user-title").find(visible);
    const target = head || title;
    if (!target) return false;
    target.click();
    return true;
  }
  function infoPanel() { return document.querySelector("#column-right, .sidebar-right, .profile-content, .right-sidebar, .group-info-panel"); }
  function readMembers() {
    const scope = infoPanel();
    if (!scope) return [];
    const rows = all(scope, ".chatlist-chat, [role=listitem], .im_dialog_peer, .user-item, .member-row, .dialog-row");
    const out = [];
    for (const row of rows) {
      const nameEl = row.querySelector(".peer-title,.dialog-title,.user-title,.display-name,[data-member-name]");
      const name = shortText(nameEl) || shortText(row);
      if (!name || name.length > 100) continue;
      const sub = row.querySelector(".dialog-subtitle,.peer-status,.member-status,[data-presence],.status");
      const raw = (row.getAttribute("data-online") || (sub && (sub.getAttribute("data-presence") || text(sub))) || "").toLowerCase();
      let presence = null;
      if (row.getAttribute("data-online") === "true" || /آنلاین|انلاین|برخط|online/.test(raw)) presence = "online";
      else if (row.getAttribute("data-online") === "false" || /آفلاین|افلاین|offline|آخرین بازدید|last seen/.test(raw)) presence = "offline";
      const memberId = peer(row) || attr(row, "data-user-id", "data-member-id") || (/peer-([a-z0-9:_-]+)/i.exec(row.className) || [])[1] || "";
      out.push({ name, member_id: memberId || undefined, initials: /\s/.test(name) ? undefined : name, presence });
    }
    return out;
  }

  // رأی‌دهندگان نظرسنجی حضور (نام/شناسه/حروف‌اول)
  const ATT_TITLE = /حضور|غیاب|حاضری|attendance/i;
  const PRESENT_OPT = /^(?:حاضر(?:م| ?هستم| ?حستم)?|تأیید ?حاضر|تایید ?حاضر|هستم|present|✅|بله)$/i;
  function attendancePolls() {
    const out = [];
    for (const poll of all(document, pollClass)) {
      const title = shortText(poll.querySelector(".poll-title,[data-poll-title]"));
      if (!title || !ATT_TITLE.test(core.words(title))) continue;
      out.push({ poll, title });
    }
    return out;
  }
  function hasAttendancePoll() { for (const poll of [...document.querySelectorAll(pollClass)]) { const title = shortText(poll.querySelector(".poll-title,[data-poll-title]")); if (title && ATT_TITLE.test(core.words(title))) return true; } return false; }
  function avatarsOf(poll) {
    const answers = all(poll, ".poll-answer,[data-option]");
    const present = answers.filter(a => PRESENT_OPT.test(core.words(shortText(a.querySelector(".poll-answer-text,[data-option-label]") || a))));
    const avatars = [...all(poll, ".poll-avatars > *"), ...all(poll, ".poll-voters > *"),
      ...(present.length ? all(present[0], ".poll-avatars > *, .poll-voters > *") : [])];
    const res = [];
    for (const av of avatars) {
      const label = shortText(av);
      const memberId = attr(av, "data-peer-id", "data-user-id", "data-member-id") || (/peer-([a-z0-9:_-]+)/i.exec(av.className) || [])[1] || "";
      if (memberId || label) res.push({ name: /\s/.test(label) ? label : undefined, initials: /\s/.test(label) ? undefined : label, member_id: memberId || undefined });
    }
    return res;
  }
  function votersModal() {
    return all(document, ".popup.active,.popup,[role=dialog],.modal").filter(e => visible(e) && !e.querySelector(".poll-create-questions") && !e.querySelector(".poll-title"))
      .find(e => all(e, ".peer-title,.dialog-title,.user-title,.im_dialog_peer_name,.chatlist-chat").length);
  }
  function votersFromModal(modal) {
    return all(modal, ".peer-title,.dialog-title,.user-title,.im_dialog_peer_name").map(shortText).filter(n => n && n.length <= 100);
  }
  function readPollVoters() {
    const out = [];
    for (const { poll } of attendancePolls()) out.push(...avatarsOf(poll));
    return out;
  }
  function pollCounterPoint() {
    for (const { poll } of attendancePolls()) {
      const c = poll.querySelector(".poll-votes-count, .poll-footer, .poll-avatars, [class*=vote]");
      if (!c) continue;
      const r = c.getBoundingClientRect();
      if (r.width && r.height) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    return null;
  }
  function scrollBottom() {
    const sc = all(document, ".bubbles .scrollable, .chat .scrollable, .bubbles-inner, .scrollable").find(e => e.scrollHeight > e.clientHeight + 20);
    if (!sc) return false;
    sc.scrollTop = sc.scrollHeight;
    return true;
  }
  function pollOptionPoint({ text }) {
    const want = core.words(text || "");
    for (const { poll } of attendancePolls()) {
      const hit = all(poll, ".poll-answer").find(a => core.words(shortText(a.querySelector(".poll-answer-text") || a)).includes(want));
      if (hit) { const r = hit.getBoundingClientRect(); if (r.width && r.height) return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
    }
    return null;
  }
  function pollResultsPoint() {
    for (const { poll } of attendancePolls()) {
      const c = poll.querySelector(".poll-votes-count, .poll-footer [class*=result], .poll-footer");
      if (!c) continue; const r = c.getBoundingClientRect();
      if (r.width && r.height) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    return null;
  }
  const NAME_SEL = ".peer-title,.dialog-title,.user-title,.im_dialog_peer_name,.member-name,.peer_name,.user-name,.name,[class*=name]";
  function topOverlay() {
    const cands = [...document.querySelectorAll("body *")].filter(visible).map(e => ({ e, z: parseInt(getComputedStyle(e).zIndex || "0", 10), n: e.querySelectorAll("*").length })).filter(x => x.z > 10 && x.n > 5);
    const scored = cands.map(x => ({ ...x, score: (core.words(text(x.e)).includes("پاسخ") ? 3 : 0) + (core.words(text(x.e)).includes("نتایج") ? 3 : 0) + x.e.querySelectorAll(NAME_SEL).length })).sort((a, b) => b.score - a.score || b.z - a.z);
    return scored[0] && scored[0].e;
  }
  function readResultsNames() {
    const modal = document.querySelector("#modal-votters, .popup-forward");
    if (!modal || !visible(modal)) return { names: [], html: null, loading: true };
    const blocks = [...modal.querySelectorAll(".poll-options-wrapper")];
    const names = [];
    let loading = false;
    for (const w of blocks) {
      const label = shortText(w.querySelector(".poll-options-result span"));
      if (!PRESENT_OPT.test(core.words(label))) continue;
      const cl = w.parentElement && w.parentElement.querySelector("ul.chatlist");
      if (!cl) continue;
      if (cl.hasAttribute("hidden") || modal.querySelector(".im_modal_poll_loading_wrapper.loading")) loading = true;
      all(cl, ".peer-title,.dialog-title,.user-title,.im_dialog_peer_name,.name").forEach((e) => { const n = shortText(e); if (n && n.length <= 100) names.push(n); });
    }
    return { names, html: modal.outerHTML.slice(0, 80000), loading };
  }
  function grabOpenOverlay() {
    const el = topOverlay();
    return el ? { cls: String(el.className).slice(0, 120), nameCount: el.querySelectorAll(NAME_SEL).length, html: el.outerHTML.slice(0, 90000) } : { cls: null, nameCount: 0, html: null };
  }
  function readVotersModal() {
    const modal = votersModal();
    if (!modal) return { names: [], html: null };
    return { names: votersFromModal(modal), html: modal.outerHTML.slice(0, 40000) };
  }
  function pollRaw() {
    const ps = attendancePolls();
    const first = ps[0] && ps[0].poll;
    const popups = all(document, ".popup.active,.popup,[role=dialog],.modal,.modal-master,page-container,.c-modal,[class*=Modal],[class*=modal]").filter(visible)
      .map(e => ({ cls: String(e.className).slice(0, 90), html: e.outerHTML.slice(0, 16000) }));
    const top = [...document.querySelectorAll("body *")].filter(e => visible(e)).map(e => ({ el: e, z: parseInt(getComputedStyle(e).zIndex || "0", 10) }))
      .filter(x => x.z > 50 && x.el !== first && x.el.querySelectorAll("*").length > 3).sort((a, b) => b.z - a.z)[0];
    return { pollCount: ps.length, titles: ps.map(p => p.title), pollHtml: first ? first.outerHTML.slice(0, 20000) : null, popups, topHtml: top ? top.el.outerHTML.slice(0, 30000) : null };
  }

  function readMessages() {
    const ctx = active();
    if (!ctx) return [];
    return bubbles(ctx).slice(-90).map(message => {
      const sender = senderOf(message);
      const body = messageText(message).slice(0, 3500);
      const sig = idOf(message) || (sender ? sender.key : "") + "\u0001" + core.words(body).slice(0, 120);
      return { id: idOf(message), sig, timestamp: timeOf(message), sender, text: body, own: isOwn(message) };
    }).filter(m => m.sender && !m.own);
  }

  // پاسخ خودکار به دانش‌آموز: درج در کادر + کلیک دکمهٔ ارسال
  function composer(ctx) {
    return all(ctx.root, ".chat-input [contenteditable=true],.chat-input textarea,.composer_rich_textarea[contenteditable=true],[contenteditable=true][role=textbox],.im_send_panel [contenteditable=true]")
      .find(el => visible(el) && !el.closest(".popup,.is-chat-input-hidden"));
  }
  function sendButtonPoint() {
    const ctx = active(); if (!ctx) return null;
    const btn = all(ctx.root, ".chat-input .btn-send,[data-send-message],.im_send_panel button[type=submit]")
      .find(b => visible(b) && !b.matches(":disabled") && !b.matches(".record,.is-record,.is-edit,.is-forward,.is-schedule"));
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  function sendAnyPoint() {
    const ctx = active(); if (!ctx) return null;
    const btn = all(ctx.root, ".btn-send,[data-send-message],.btn-send-container button,.im_send_panel button[type=submit]").find(b => visible(b) && !b.matches(":disabled"));
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, cls: String(btn.className).slice(0, 120) };
  }
  function composerDump() {
    const ctx = active(); if (!ctx) return { composer: null, send: null };
    const input = composer(ctx);
    const btns = all(ctx.root, ".btn-send,[data-send-message],.btn-send-container button,.chat-input button").map(b => ({ cls: String(b.className).slice(0, 120), txt: shortText(b).slice(0, 20), disabled: b.disabled, box: (() => { const r = b.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })() })).filter(b => b.box[2] > 0);
    return { composer: input ? input.outerHTML.slice(0, 4000) : null, hasText: composerHasText(), send: btns };
  }
  function composerPoint() { const ctx = active(); if (!ctx) return null; const input = composer(ctx); if (!input) return null; const r = input.getBoundingClientRect(); return (r.width && r.height) ? { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 12) } : null; }
  function groupActive(g) { const cur = active(); return Boolean(cur && cur.group.isGroup && g && matches(cur.group, g)); }
  // مهم: بررسی می‌کند که «کادری که واقعاً در آن تایپ می‌کنیم» متعلق به همان گروه است،
  // نه چت خصوصی یک عضو که به‌صورت ستون جلو باز مانده. با پیمایش از خودِ کامپوزر به بالا
  // به نزدیک‌ترین هدرِ همان ستون می‌رسیم و آن را ملاک قرار می‌دهیم.
  function composerGroupOk(g) {
    const comp = all(document, ".chat-input [contenteditable=true],.chat-input textarea,.composer_rich_textarea[contenteditable=true],[contenteditable=true][role=textbox],.im_send_panel [contenteditable=true]")
      .find(el => visible(el) && !el.closest(".popup,.is-chat-input-hidden"));
    if (!comp) return { ok: false, why: "no-composer" };
    let node = comp, header = null;
    for (let i = 0; i < 12 && node && node !== document.body; i++) {
      node = node.parentElement;
      if (!node) break;
      const h = node.querySelector(".topbar .chat-info, .topbar .chat-info-container, tab-conversation .im_page_peer, .chat-topbar, .MiddleHeader");
      if (h) { header = h; break; }
    }
    if (!header) return { ok: false, why: "no-header" };
    const titleNode = header.querySelector(".peer-title,.peer_name,.im_page_peer_name,.person-name,.title");
    const title = shortText(titleNode);
    const isGroup = isGroupHeader(header);
    const cur = { id: "col", title, peer: peer(titleNode) || peer(header), isGroup };
    const ok = Boolean(title && isGroup && g && matches(cur, g));
    return { ok, title, isGroup, why: ok ? "ok" : (isGroup ? "title-mismatch" : "not-group") };
  }
  function sendState() {
    const ctx = active(); if (!ctx) return { hasText: false, buttons: [] };
    const input = composer(ctx);
    const buttons = all(ctx.root, ".btn-send,[data-send-message],.btn-send-container button").map(b => ({ cls: String(b.className).slice(0, 140), disabled: b.disabled, box: (() => { const r = b.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })() }));
    return { hasText: composerHasText(), composerCls: input ? String(input.className).slice(0, 140) : null, buttons };
  }
  function nudgeComposer() {
    const ctx = active(); if (!ctx) return sendState();
    const input = composer(ctx); if (!input) return sendState();
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "x" }));
    return sendState();
  }
  function ownHasText(sub) {
    const ctx = active(); if (!ctx) return false;
    const want = core.words(sub).slice(0, 40);
    const mine = bubbles(ctx).filter(b => isOwn(b));
    return mine.some(b => core.words(messageText(b)).includes(want) && want.length > 3);
  }
  function typeComposer(text) {
    const ctx = active(); if (!ctx) return false;
    const input = composer(ctx); if (!input) return false;
    input.focus();
    try { document.execCommand("insertText", false, text); } catch (e) { }
    if (!composerHasText()) { input.textContent = text; input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text })); }
    input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
    return composerHasText();
  }
  async function send({ group, body, reply }) {
    const ctx = checked(group);
    if (typeof body !== "string" || !body.trim() || body.length > 1600) throw new Error("متن پاسخ معتبر نیست.");
    const input = composer(ctx);
    if (!input) return { state: "retry", note: "کادر ارسال پیدا نشد." };
    input.focus();
    if (document.activeElement === input) document.execCommand("insertText", false, body);
    const draft = () => (typeof input.value === "string" ? input.value : text(input)).replace(/[\s\u200b\u200c]/g, "");
    if (!draft()) { input.textContent = body; input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: body })); }
    const btn = await waitFor(() => {
      if (!matches(active() && active().group, group) || core.words(draft()) !== core.words(body)) return null;
      return all(ctx.root, ".chat-input .btn-send,[data-send-message],.im_send_panel button[type=submit]")
        .find(b => visible(b) && !b.matches(":disabled") && !b.matches(".record,.is-record,.is-edit,.is-forward,.is-schedule"));
    }, 1600);
    if (!btn) return { state: "retry", note: "دکمهٔ ارسال آماده نشد؛ پاسخ در کادر است (Enter بزنید)." };
    btn.click();
    return { state: "done", note: "پاسخ ارسال شد." };
  }

  // ---------- ساخت نظرسنجی حضور از داخل رابط شاد (ساختار قطعی modal-poll) ----------
  const setField = (el, value) => {
    if (!el) return false;
    el.focus();
    if (el.isContentEditable) { document.execCommand("insertText", false, value); if (!text(el)) { el.textContent = value; el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: value })); } return true; }
    if ("value" in el) { try { const d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value"); if (d && d.set) d.set.call(el, value); else el.value = value; } catch { el.value = value; } el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); el.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true })); return true; }
    el.textContent = value; el.dispatchEvent(new InputEvent("input", { bubbles: true })); return true;
  };
  const pollEditor = () => { const e = document.querySelector("#modal-poll, .popup-create-poll"); return e && visible(e) ? e : null; };
  const isChecked = (el) => {
    const cb = el.querySelector("input[type=checkbox]"); if (cb) return cb.checked;
    const mark = el.querySelector(".checkbox-box-check, .checkbox-box-background, [class*=check]");
    if (mark) { const cs = getComputedStyle(mark); return cs.visibility !== "hidden" && cs.opacity !== "0" && !/scale\(0/.test(cs.transform); }
    return /(^|\s)(is-)?checked(\s|$)|active/i.test(String(el.className));
  };
  const setNative = (el, value) => { try { const d = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value"); if (d && d.set) d.set.call(el, value); else el.value = value; } catch { el.value = value; } };
  async function typeInto(el, value) {
    if (!el) return;
    el.focus();
    setNative(el, ""); el.dispatchEvent(new Event("input", { bubbles: true }));
    for (const ch of String(value)) {
      setNative(el, el.value + ch);
      el.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: ch }));
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: ch }));
      el.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: ch }));
      await sleep(25);
    }
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  async function openPollEditor() {
    if (pollEditor()) return true;
    // هر لایه/منوی باز (مثل پنل گفتگوها) مانع باز شدن منوی ضمیمه می‌شود؛ فقط با دکمهٔ بستن بسته می‌شوند
    await closeAllOverlays();
    if (pollEditor()) return true;
    for (let attempt = 0; attempt < 2; attempt++) {
      const attach = all(document, ".rbico-attach, [class*=attach-file]").find(visible);
      if (!attach) return false;
      attach.click();
      // فقط آیتمِ «نظرسنجی» در منو؛ هرگز [class*=poll] نه، چون با .poll-element داخل پیام‌های قبلی اشتباه می‌شود
      const item = await waitFor(() => all(document, ".btn-menu-item").find(e => visible(e) && (core.words(text(e)).includes("نظرسنجی") || String(e.className).includes("poll"))), 2500);
      if (item) {
        item.click();
        if (await waitFor(pollEditor, 4000)) return true;
      }
      await dismissMenus();
      await sleep(300);
    }
    return false;
  }
  async function createPoll({ question = "حضور و غیاب", options = ["حاضرم", "تایید دبیر"], anonymous = false } = {}) {
    const ctx = active(); if (!ctx) throw new Error("گروهی باز نیست.");
    let editor = pollEditor();
    if (!editor) {
      const attach = all(document, ".rbico-attach, [class*=attach-file]").find(visible);
      if (!attach) throw new Error("دکمه ضمیمه پیدا نشد.");
      attach.click();
      const pollItem = await waitFor(() => all(document, ".btn-menu-item").find(e => visible(e) && (core.words(text(e)).includes("نظرسنجی") || String(e.className).includes("poll"))), 2500);
      if (!pollItem) throw new Error("گزینه «نظرسنجی» در منو پیدا نشد.");
      pollItem.click();
      editor = await waitFor(pollEditor, 4000);
      if (!editor) throw new Error("پنجره ساخت نظرسنجی باز نشد.");
    }
    const qField = editor.querySelector(".popup-header [contenteditable=true], .popup-header .input-field-input");
    setField(qField, question);
    await sleep(150);
    const visibleOpts = () => [...editor.querySelectorAll(".poll-create-questions input[type=text]")].filter(visible);
    for (let i = 0; i < options.length; i++) {
      const inp = await waitFor(() => visibleOpts()[i] || null, 2500);
      if (inp) { await typeInto(inp, options[i]); await sleep(250); }
    }
    if (!anonymous) {
      const anon = [...editor.querySelectorAll(".poll-create-settings .checkbox-field")].find(e => /ناشناس|بی\s*نام|anonym/i.test(text(e)) || e.querySelector("[rb-localize=anonymous_voting]"));
      const on = () => Boolean(anon && anon.classList.contains("is-selected"));
      if (anon && on()) {
        const box = anon.querySelector(".checkbox-box");
        const cap = anon.querySelector(".checkbox-caption");
        const gesture = (el) => { if (!el) return; ["pointerdown", "mousedown", "pointerup", "mouseup", "click"].forEach(t => el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }))); };
        const steps = [() => anon.click(), () => box && box.click(), () => gesture(anon), () => cap && cap.click(), () => gesture(box), () => anon.click()];
        for (let i = 0; i < steps.length && on(); i++) { steps[i](); await sleep(400); }
        if (on()) throw new Error("برداشتن تیک «ناشناس» ممکن نشد؛ ساخت متوقف شد تا رأی‌ها بی‌نام نمانند.");
      }
    }
    await sleep(200);
    const findCreate = () => [...editor.querySelectorAll("button")].find(b => b.querySelector("[rb-localize=create_poll]") || core.words(text(b)).includes("ایجاد"));
    if (!findCreate()) throw new Error("دکمه «ایجاد» پیدا نشد.");
    const enabled = await waitFor(() => { const b = findCreate(); return b && !b.disabled; }, 4000);
    if (!enabled) throw new Error("دکمه «ایجاد» فعال نشد (احتمالاً گزینه‌ها به مدل نرسیده).");
    const realClick = () => {
      const b = findCreate(); if (!b || b.disabled) return false;
      const r = b.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0 };
      b.dispatchEvent(new PointerEvent("pointerdown", Object.assign({ pointerId: 1, pointerType: "mouse", isPrimary: true }, opts)));
      b.dispatchEvent(new MouseEvent("mousedown", opts));
      b.dispatchEvent(new PointerEvent("pointerup", Object.assign({ pointerId: 1, pointerType: "mouse", isPrimary: true }, opts)));
      b.dispatchEvent(new MouseEvent("mouseup", opts));
      b.dispatchEvent(new MouseEvent("click", opts));
      b.click();
      return true;
    };
    let done = false;
    for (let attempt = 0; attempt < 4 && !done; attempt++) {
      if (!realClick()) break;
      done = await waitFor(() => !pollEditor() || hasAttendancePoll(), 4000);
      if (!done) await sleep(400);
    }
    return { created: Boolean(done) };
  }
  async function pollFillBody({ question = "حضور و غیاب", options = ["حاضرم", "تایید دبیر"], anonymous = false } = {}) {
    const editor = pollEditor(); if (!editor) return { ok: false, error: "mode" };
    const qField = editor.querySelector(".popup-header [contenteditable=true], .popup-header .input-field-input");
    setField(qField, question);
    await sleep(150);
    const visibleOpts = () => [...editor.querySelectorAll(".poll-create-questions input[type=text]")].filter(visible);
    for (let i = 0; i < options.length; i++) {
      const inp = await waitFor(() => visibleOpts()[i] || null, 2500);
      if (inp) { await typeInto(inp, options[i]); await sleep(250); }
    }
    if (!anonymous) {
      const anon = [...editor.querySelectorAll(".poll-create-settings .checkbox-field")].find(e => /ناشناس|بی\s*نام|anonym/i.test(text(e)) || e.querySelector("[rb-localize=anonymous_voting]"));
      const on = () => Boolean(anon && anon.classList.contains("is-selected"));
      if (anon && on()) {
        const box = anon.querySelector(".checkbox-box");
        const cap = anon.querySelector(".checkbox-caption");
        const gesture = (el) => { if (!el) return; ["pointerdown", "mousedown", "pointerup", "mouseup", "click"].forEach(t => el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }))); };
        const steps = [() => anon.click(), () => box && box.click(), () => gesture(anon), () => cap && cap.click(), () => gesture(box), () => anon.click()];
        for (let i = 0; i < steps.length && on(); i++) { steps[i](); await sleep(400); }
        if (on()) return { ok: false, error: "anon" };
      }
    }
    return { ok: true };
  }
  function pollDump() {
    const r = el => { const b = el.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; };
    const inputs = all(document, "input,textarea,[contenteditable=true]").filter(visible).map(e => ({ tag: e.tagName, type: e.getAttribute("type") || "", ph: e.getAttribute("placeholder") || "", aria: e.getAttribute("aria-label") || "", name: e.getAttribute("name") || "", cls: String(e.className).slice(0, 90), val: String(e.value || text(e)).slice(0, 40), box: r(e) }));
    const btns = all(document, "button,[role=button],.btn,[class*=btn]").filter(visible).map(e => ({ tag: e.tagName, txt: text(e).replace(/\s+/g, " ").slice(0, 30), cls: String(e.className).slice(0, 90), box: r(e) })).filter(b => b.txt || /send|create|add|poll|submit/i.test(b.cls));
    const overlays = all(document, "[role=dialog],.popup,.modal,.dialog,[class*=modal],[class*=popup],[class*=Modal],[class*=Popup],.c-modal,.modal-master,.sidebar-slider-item.active").filter(visible).map(e => ({ cls: String(e.className).slice(0, 90), inputs: e.querySelectorAll("input,textarea,[contenteditable=true]").length, box: r(e), closeCands: [...e.querySelectorAll("[class*=close],.popup-close,.rbico-close,.sidebar-close-button,[aria-label*=close],[aria-label*=بستن]")].filter(visible).map(c => ({ cls: String(c.className).slice(0, 90), box: r(c) })) }));
    const zTop = [...document.querySelectorAll("body *")].filter(e => visible(e)).map(e => ({ el: e, z: parseInt(getComputedStyle(e).zIndex || "0", 10) })).filter(x => x.z > 5 && x.el.querySelectorAll("input,textarea,[contenteditable=true]").length > 0).sort((a, b) => b.z - a.z)[0];
    const topHtml = zTop ? zTop.el.outerHTML.slice(0, 40000) : null;
    const ed = pollEditor();
    const settings = ed && ed.querySelector(".poll-create-settings");
    const createBtn = ed && [...ed.querySelectorAll("button")].find(b => b.querySelector("[rb-localize=create_poll]") || core.words(text(b)).includes("ایجاد"));
    // تشخیص: وضعیت منوی ضمیمه و آیتم‌های قابل‌مشاهده + همهٔ عناصر نظرسنجی در DOM
    const menus = all(document, ".btn-menu, .btn-menu-toggle").map(e => ({ cls: String(e.className).slice(0, 120), active: e.classList.contains("active"), visible: visible(e), box: r(e) }));
    const menuItems = all(document, ".btn-menu-item").map(e => ({ txt: shortText(e, 30), visible: visible(e), poll: String(e.className).includes("poll") || core.words(text(e)).includes("نظرسنجی"), box: r(e) })).filter(m => m.visible);
    const pollEls = [...document.querySelectorAll(pollClass)].map(e => ({ cls: String(e.className).slice(0, 90), visible: visible(e), title: shortText(e.querySelector(".poll-title,[data-poll-title]"), 60), full: shortText(e, 120) }));
    return { url: location.href, hash: location.hash, active: Boolean(active()), attach: Boolean(attachPoint()), pollEditorOpen: Boolean(pollEditor()),
      overlays, inputs, btns, topHtml, menus, menuItems, pollEls,
      settingsHtml: settings ? settings.outerHTML.slice(0, 20000) : null,
      createBtnHtml: createBtn ? createBtn.outerHTML.slice(0, 4000) : null,
      createDisabled: createBtn ? Boolean(createBtn.disabled) : null };
  }

  function focusComposer() {
    const ctx = active(); if (!ctx) return false;
    const input = composer(ctx); if (!input) return false;
    input.focus();
    try { document.execCommand("selectAll"); document.execCommand("delete"); } catch (e) { input.textContent = ""; }
    return document.activeElement === input;
  }
  function closeModals() {
    let n = 0;
    for (const c of all(document, ".popup.active .popup-close, .popup .popup-close, [role=dialog] [class*=close]")) { if (visible(c)) { c.click(); n++; } }
    return n;
  }
  function closePanels() {
    let n = closeModals();
    // فقط دکمه‌های «واقعاً بستن» پنل کناری (نه هر آیکون)
    for (const c of all(document, ".sidebar-close-button, .animated-close-icon, #column-right .popup-close, #column-right .rbico-close, .sidebar-right .popup-close, .sidebar-right .rbico-close, .profile-content .rbico-close, [class*=sidebar] .popup-close")) {
      if (visible(c)) { c.click(); n++; }
    }
    return n;
  }
  // بستن هر نوع لایه/پنل/مودال باز (از جمله modal-master سمت راست) که مانع باز شدن پنجرهٔ نظرسنجی می‌شود
  async function closeAllOverlays() {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const vw = () => window.innerWidth || 1280;
    const onScreen = (el) => { const r = el.getBoundingClientRect(); return r.width > 120 && r.height > 120 && r.right > 80 && r.left < vw() - 80; };
    const OVERLAY_SEL = "[role=dialog], .popup.active, .modal, .modal-master, [class*=modal-master], .sidebar-slider-item.active";
    // فقط دکمه‌های «بستن» صریح؛ هرگز روی بک‌دراپ/ناحیهٔ خالی کلیک نمی‌کنیم چون ممکن است دکمهٔ «+» را بزند و منوی جدید باز کند
    const CLOSE_SEL = ".popup-close, .rbico-close, .sidebar-close-button, .animated-close-icon, [class*=close-button], [class*=closeButton], [class*=btn-close], [class*=modal] [class*=close], [class*=sidebar] [class*=close], [aria-label*=close], [aria-label*=بستن], [rb-localize*=close]";
    // لایهٔ باز = پنل/مودال واقعی است، نه کانتینر همیشگی چت (conv-tab)
    const isPanel = (el) => {
      if (el.classList.contains("conv-tab")) return false;
      if (el.matches(".modal-master, [class*=modal-master], .popup.active, [role=dialog], .modal")) return true;
      return Boolean(el.querySelector(".profile-container, modal-chat-info, .popup-close, .sidebar-close-button, .animated-close-icon, .input-search-input"));
    };
    const hasOverlay = () => all(document, OVERLAY_SEL).some((el) => onScreen(el) && isPanel(el));
    let clicked = 0;
    for (let round = 0; round < 4 && hasOverlay(); round++) {
      for (const c of all(document, CLOSE_SEL)) { if (visible(c)) { try { c.click(); clicked++; } catch (e) {} } }
      await wait(280);
    }
    return { clicked, remaining: hasOverlay() };
  }
  // بستن منوی شناور باز (مثل «پیام جدید/کانال جدید/گروه جدید») بدون باز کردن چیز جدید: فقط کلیک روی ناحیهٔ خالیِ بالای گفتگو
  async function dismissMenus() {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const menu = () => all(document, ".btn-menu.active, .btn-menu").find((m) => visible(m) && m.getBoundingClientRect().width > 60);
    if (!menu()) return false;
    // کلیک روی کادر پیام (امن): منوی شناور بیرون-کلیکی را می‌بندد، بر خلاف هدر که ممکن است دکمهٔ «+» باشد
    const comp = all(document, ".composer_rich_textarea, .chat-input [contenteditable=true], [contenteditable=true][role=textbox]").find(visible);
    if (comp) { try { comp.click(); } catch (e) {} await wait(220); }
    return Boolean(menu());
  }
  function infoPanelOpen() { const p = infoPanel(); return Boolean(p && visible(p) && p.getBoundingClientRect().width > 40); }
  // «باز بودن پنل اطلاعات گروه» = پنل روی صفحه است (نه کشیده‌شده به بیرون مثل x=-420) و محتوای اعضا/پروفایل دارد.
  // نکته: کانتینر #column-right حتی وقتی بسته است در DOM می‌ماند و عرض ۴۲۰ دارد، پس «عرض» تنها کافی نیست.
  function groupInfoOpen() {
    const sel = "#column-right, .sidebar-right, .profile-content, .right-sidebar, .group-info-panel, [class*=group-info], [class*=member-list], [class*=peer-info], [class*=column-right]";
    const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
    for (const p of all(document, sel)) {
      const r = p.getBoundingClientRect();
      const onScreen = r.width > 120 && r.right > 80 && r.left < vw - 80;
      if (!onScreen) continue;
      const hasContent = Boolean(p.querySelector(".profile-container, modal-chat-info, .chatlist-chat, [role=listitem], .member-row, .user-item, .dialog-row")) || p.querySelectorAll(".avatar, img.avatar, .peer-photo, .user-photo").length > 1;
      if (hasContent) return true;
    }
    return false;
  }
  async function closeGroupInfo(opts) {
    const force = Boolean(opts && opts.force);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const CLOSE_SEL = ".sidebar-close-button, .animated-close-icon, #column-right .sidebar-close-button, .sidebar-right .sidebar-close-button, #column-right .popup-close, #column-right .rbico-close, .sidebar-right .popup-close, .sidebar-right .rbico-close, .profile-content .rbico-close, [class*=sidebar] .popup-close, [class*=sidebar] .sidebar-close-button, [class*=group-info] [class*=close], [class*=column-right] .rbico-close, [class*=column-right] .popup-close, .im_page_peer_info [class*=close]";
    const HEAD_SEL = ".chat-info .person, .chat-info-container .person, .topbar .person, tab-conversation .person, .chat-info .content";
    const head = () => all(document, HEAD_SEL).find(visible);
    const clickCloseButtons = () => { let k = 0; for (const c of all(document, CLOSE_SEL)) { if (visible(c)) { c.click(); k++; } } return k; };
    let n = 0;
    // روش قطعی: دکمهٔ بستن پنل (.sidebar-close-button). اگر پنل بسته باشد هیچ دکمه‌ای دیده نمی‌شود و کاری نمی‌کند.
    n += clickCloseButtons(); await wait(320);
    // اگر بسته نشد، توگل روی هدر (فقط وقتی پنل واقعاً باز است تا اشتباهاً باز نشود)
    if (groupInfoOpen()) { const h = head(); if (h) { h.click(); n++; await wait(320); } }
    if (groupInfoOpen()) { n += clickCloseButtons(); await wait(300); }
    if (groupInfoOpen() && force) { const h2 = head(); if (h2) { h2.click(); n++; await wait(300); } }
    return { closed: n, stillOpen: groupInfoOpen() };
  }
  // دامپ ساختار واقعی پنل اطلاعات گروه (برای تنظیم دقیق سلکتورها)
  function dumpGroupInfo() {
    const r = (el) => { const b = el.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; };
    const panel = infoPanel() || all(document, "#column-right, .sidebar-right, .profile-content, [class*=group-info], [class*=member-list], [class*=peer-info], [class*=column-right]").find((e) => visible(e) && e.getBoundingClientRect().width > 120);
    const closeCands = all(document, ".popup-close, .rbico-close, [class*=close], [aria-label*=close], [role=button] svg").filter((e) => visible(e) && panel && panel.contains(e)).map((e) => ({ cls: String(e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className).slice(0, 90), tag: e.tagName, box: r(e) }));
    return {
      open: groupInfoOpen(),
      panelFound: Boolean(panel),
      panelCls: panel ? String(panel.className && panel.className.baseVal !== undefined ? panel.className.baseVal : panel.className).slice(0, 160) : null,
      panelBox: panel ? r(panel) : null,
      closeCands,
      panelHtml: panel ? panel.outerHTML.slice(0, 60000) : null,
    };
  }
  function activeTitle() { const c = active(); return c && c.group ? c.group.title : null; }
  function center(el) { const r = el.getBoundingClientRect(); return (r.width && r.height) ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; }
  function attachPoint() { const a = all(document, ".rbico-attach, [class*=attach-file]").find(visible); return a ? center(a) : null; }
  function pollMenuItemPoint() { const it = all(document, ".btn-menu-item").find(e => visible(e) && (core.words(text(e)).includes("نظرسنجی") || String(e.className).includes("poll"))); return it ? center(it) : null; }
  function pollEditorReady() { return Boolean(pollEditor()); }
  function fillPollFields({ question, options, anonymous }) {
    const editor = pollEditor(); if (!editor) return false;
    const qField = editor.querySelector(".popup-header [contenteditable=true], .popup-header .input-field-input");
    setField(qField, question);
    return true;
  }
  function composerHasText() {
    const ctx = active(); if (!ctx) return false;
    const input = composer(ctx); if (!input) return false;
    const t = (typeof input.value === "string" ? input.value : text(input)).replace(/[\s\u200b\u200c]/g, "");
    return t.length > 0;
  }

  // انتخاب دستی: کاربر روی نام یک گفت‌وگو در فهرست کلیک می‌کند.
  function pickGroup() {
    return new Promise((resolve, reject) => {
      const hint = document.createElement("div");
      hint.dir = "rtl"; hint.textContent = "روی نام گروه موردنظر در فهرست گفت‌وگوها کلیک کنید.";
      Object.assign(hint.style, { position: "fixed", top: "7px", left: "50%", transform: "translateX(-50%)", padding: "8px 14px",
        background: "#123d32", color: "#fff", zIndex: "2147483647", font: "14px Tahoma", borderRadius: "8px", pointerEvents: "none" });
      document.body.append(hint);
      let timer;
      const done = (error, value) => { clearTimeout(timer); document.removeEventListener("click", pick, true); hint.remove(); error ? reject(new Error(error)) : resolve(value); };
      function pick(event) {
        const row = event.target.closest(rowClass); if (!row) return;
        event.preventDefault(); event.stopImmediatePropagation();
        const title = rowTitle(row); if (!title) return;
        const p = rowPeer(row);
        done(null, { group: { id: p ? "peer:" + p : "title:" + core.words(title), title, peer: p, route: "" } });
      }
      timer = setTimeout(() => done("زمان انتخاب گروه تمام شد."), 30000);
      document.addEventListener("click", pick, true);
    });
  }

  const actions = {
    connected() { if (!active() && !all(document, rowClass).length) throw new Error("ابتدا وارد شاد شوید."); return true; },
    captureGroup() { const c = active(); if (!c) throw new Error("گفت‌گویی باز نیست."); return { group: c.group }; },
    inspect() { const c = active(); if (!c) return { error: "chat" }; if (!c.group.isGroup) return { error: "notgroup" }; if (!c.group.peer && !c.group.route) { const dup = all(document, rowClass).filter(r => core.words(rowTitle(r)) === core.words(c.group.title)); if (dup.length > 1) return { error: "multiple" }; } return { group: c.group }; },
    pick() { return pickGroup(); },
    members() { return readMembers().length ? readMembers() : readPresence(); },
    openGroupInfo() { return openGroupInfo(); },
    open({ group }) {
      if (matches(active() && active().group, group) && composerGroupOk(group).ok) return true;
      const rows = all(document, rowClass);
      const known = group.peer ? rows.filter(r => rowPeer(r) === group.peer) : [];
      const sameTitle = rows.filter(r => core.words(rowTitle(r)) === core.words(group.title));
      const cand = known.length ? known : sameTitle;
      if (cand.length === 1) cand[0].click();
      else if (!cand.length && group.route && chatRoute.test(group.route)) location.hash = group.route;
      else throw new Error(cand.length ? "چند گفت‌وگو با همین نام." : "گروه در فهرست پیدا نشد.");
      return Boolean(waitFor(() => composerGroupOk(group).ok));
    },
    presence() { return readMembers().length ? readMembers() : readPresence(); },
    hasPoll() { return hasAttendancePoll(); },
    pollVoters() { return readPollVoters(); },
    pollCounterPoint() { return pollCounterPoint(); },
    readVotersModal() { return readVotersModal(); },
    pollRaw() { return pollRaw(); },
    scrollBottom() { return scrollBottom(); },
    pollOptionPoint(a) { return pollOptionPoint(a); },
    pollResultsPoint() { return pollResultsPoint(); },
    readResultsNames() { return readResultsNames(); },
    grabOpenOverlay() { return grabOpenOverlay(); },
    createPoll(args) { return createPoll(args); },
    attachPoint() { return attachPoint(); },
    pollMenuItemPoint() { return pollMenuItemPoint(); },
    pollEditorReady() { return pollEditorReady(); },
    openPollEditor() { return openPollEditor(); },
    fillPollFields(a) { return fillPollFields(a); },
    pollFillBody(a) { return pollFillBody(a); },
    closeModals() { return closeModals(); },
    createBtnPoint() { const ed = pollEditor(); const b = ed && [...ed.querySelectorAll("button")].find(x => x.querySelector("[rb-localize=create_poll]") || core.words(text(x)).includes("ایجاد")); if (!b || b.disabled) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; },
    pollDump() { return pollDump(); },
    messages({ minTime }) { return readMessages(minTime); },
    send,
    focusComposer() { return focusComposer(); },
    sendButtonPoint() { return sendButtonPoint(); },
    sendAnyPoint() { return sendAnyPoint(); },
    composerDump() { return composerDump(); },
    composerPoint() { return composerPoint(); },
    groupActive(a) { return groupActive(a && a.group); },
    composerGroupOk(a) { return composerGroupOk(a && a.group); },
    sendState() { return sendState(); },
    nudgeComposer() { return nudgeComposer(); },
    ownHasText(a) { return ownHasText(typeof a === "string" ? a : (a && a.text) || ""); },
    typeComposer(a) { return typeComposer(typeof a === "string" ? a : (a && a.text) || ""); },
    closePanels() { return closePanels(); },
    closeAllOverlays() { return closeAllOverlays(); },
    closeGroupInfo(a) { return closeGroupInfo(a); },
    groupInfoOpen() { return groupInfoOpen(); },
    dumpGroupInfo() { return dumpGroupInfo(); },
    activeTitle() { return activeTitle(); },
    composerHasText() { return composerHasText(); },
  };

  window.__classAssist = Object.freeze({
    start(id, command, args) {
      if (!Object.hasOwn(actions, command)) return false;
      const slot = { time: Date.now() };
      slots.set(id, slot);
      Promise.resolve().then(() => actions[command](args || {})).then(
        value => { slot.result = { ok: true, value }; },
        error => { slot.result = { ok: false, error: error.message || "خواندن/ارسال در شاد ممکن نشد." }; }
      );
      return true;
    },
    take(id) { const s = slots.get(id); if (!s || !s.result) return null; slots.delete(id); return s.result; },
  });
})();
