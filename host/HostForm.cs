using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using ClosedXML.Excel;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace DaftarKelas
{
    internal sealed class HostForm : Form
    {
        private readonly WebView2 panel = new WebView2 { Dock = DockStyle.Fill };
        private readonly WebView2 shad = new WebView2 { Dock = DockStyle.Fill };
        private readonly ToolStrip toolbar = new ToolStrip { Dock = DockStyle.Top, GripStyle = ToolStripGripStyle.Hidden, AutoSize = false, Height = 54, Padding = new Padding(14, 9, 14, 9), BackColor = Color.FromArgb(18, 61, 50), Renderer = new TabStripRenderer() };
        private ToolStripButton tabPanel, tabShad;
        private ToolStripLabel titleLabel;
        private string uiDir;
        private string coreJs = "null", shadJs = "null";
        private static readonly HttpClient Http = new HttpClient { Timeout = TimeSpan.FromSeconds(120) };
        private static readonly JsonSerializerOptions JsonOpts = new JsonSerializerOptions { PropertyNameCaseInsensitive = true };

        public HostForm()
        {
            Text = "دستیار هوشمند مدیریت کلاس شاد"; Width = 1280; Height = 860; StartPosition = FormStartPosition.CenterScreen;
            RightToLeft = RightToLeft.Yes;
            tabPanel = MakeTab("برنامه", true);
            tabShad = MakeTab("شاد", false);
            tabPanel.Click += (s, e) => ShowView(false);
            tabShad.Click += (s, e) => ShowView(true);
            titleLabel = new ToolStripLabel("دستیار هوشمند مدیریت کلاس شاد") { ForeColor = Color.White, Font = new Font("Segoe UI", 12.5F, FontStyle.Bold), BackColor = Color.Transparent, Alignment = ToolStripItemAlignment.Left, AutoSize = true };
            toolbar.Items.Add(tabPanel);
            toolbar.Items.Add(tabShad);
            toolbar.Items.Add(titleLabel);
            // Fill controls added first, then the top toolbar docks above them.
            Controls.Add(shad); Controls.Add(panel); Controls.Add(toolbar);
            panel.BringToFront();
            Load += OnLoad;
        }

        private static ToolStripButton MakeTab(string text, bool check)
        {
            return new ToolStripButton(text)
            {
                Checked = check,
                CheckOnClick = false,
                DisplayStyle = ToolStripItemDisplayStyle.Text,
                ForeColor = Color.White,
                Font = new Font("Segoe UI", 10.5F, FontStyle.Bold),
                AutoSize = false,
                Size = new Size(104, 36),
                Margin = new Padding(5, 0, 5, 0),
                TextAlign = ContentAlignment.MiddleCenter,
            };
        }

        // نوار بالای برنامه: پس‌زمینهٔ برند + تب‌های کپسولی (pill) با هایلایت تب فعال
        private sealed class TabStripRenderer : ToolStripProfessionalRenderer
        {
            private static readonly Color Bar1 = Color.FromArgb(18, 61, 50);
            private static readonly Color Bar2 = Color.FromArgb(24, 84, 68);
            private static readonly Color Active = Color.FromArgb(46, 150, 122);
            private static readonly Color Idle = Color.FromArgb(60, 255, 255, 255);
            private static readonly Color IdleText = Color.FromArgb(205, 231, 223);

            public TabStripRenderer() { RoundedEdges = false; }

            protected override void OnRenderToolStripBackground(ToolStripRenderEventArgs e)
            {
                var g = e.Graphics; g.SmoothingMode = SmoothingMode.AntiAlias;
                var rect = new Rectangle(0, 0, Math.Max(1, e.ToolStrip.Width), Math.Max(1, e.ToolStrip.Height));
                using (var br = new LinearGradientBrush(rect, Bar1, Bar2, LinearGradientMode.Vertical)) g.FillRectangle(br, rect);
                using (var line = new Pen(Color.FromArgb(70, 0, 0, 0))) g.DrawLine(line, 0, rect.Bottom - 1, rect.Right, rect.Bottom - 1);
            }

            protected override void OnRenderButtonBackground(ToolStripItemRenderEventArgs e)
            {
                var g = e.Graphics; g.SmoothingMode = SmoothingMode.AntiAlias;
                var b = new Rectangle(0, 0, e.Item.Width, e.Item.Height);
                b.Inflate(-2, -3);
                bool active = e.Item is ToolStripButton btn && btn.Checked;
                bool hover = e.Item.Selected;
                using (var path = RoundRect(b, 11))
                {
                    if (active)
                    {
                        using var br = new SolidBrush(Active);
                        g.FillPath(br, path);
                        using var pen = new Pen(Color.FromArgb(140, Color.White), 1.2f);
                        g.DrawPath(pen, path);
                    }
                    else
                    {
                        using var br = new SolidBrush(hover ? Color.FromArgb(95, 255, 255, 255) : Idle);
                        g.FillPath(br, path);
                    }
                }
            }

            protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e)
            {
                if (e.Item is ToolStripButton btn) e.TextColor = btn.Checked ? Color.White : IdleText;
                else if (e.Item is ToolStripLabel) e.TextColor = Color.White;
                base.OnRenderItemText(e);
            }

            private static GraphicsPath RoundRect(Rectangle r, int radius)
            {
                int d = radius * 2;
                var p = new GraphicsPath();
                if (r.Width <= 0 || r.Height <= 0) { p.AddRectangle(r); return p; }
                p.AddArc(r.X, r.Y, d, d, 180, 90);
                p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
                p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
                p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
                p.CloseFigure();
                return p;
            }
        }

        private void ShowView(bool showShad)
        {
            // Keep both views rendered (shad stays laid out in the background); only change stacking order.
            if (showShad) shad.BringToFront(); else panel.BringToFront();
            tabShad.Checked = showShad; tabPanel.Checked = !showShad;
        }

        private async void OnLoad(object sender, EventArgs e)
        {
            uiDir = FindUiDir();
            try { coreJs = File.ReadAllText(Path.Combine(uiDir, "core.js")); } catch { }
            try { shadJs = File.ReadAllText(Path.Combine(uiDir, "shad.js")); } catch { }
            var dataDir = Path.Combine(Path.GetTempPath(), "daftar-kelas-host");
            Directory.CreateDirectory(dataDir);
            var env = await CoreWebView2Environment.CreateAsync(null, dataDir);
            await panel.EnsureCoreWebView2Async(env);
            await shad.EnsureCoreWebView2Async(env);

            panel.CoreWebView2.SetVirtualHostNameToFolderMapping("daftar.app", uiDir, CoreWebView2HostResourceAccessKind.Allow);
            panel.CoreWebView2.WebMessageReceived += OnMessage;
            panel.CoreWebView2.Navigate("https://daftar.app/index.html");

            shad.CoreWebView2.NavigationCompleted += async (s, a) =>
            {
                if (!a.IsSuccess) return;
                try { await shad.CoreWebView2.ExecuteScriptAsync(coreJs); await shad.CoreWebView2.ExecuteScriptAsync(shadJs); } catch { }
            };
            shad.CoreWebView2.Navigate("https://web.shad.ir/");
        }

        private static string FindUiDir()
        {
            string[] cands = {
                Path.Combine(AppContext.BaseDirectory, "ui"),
                Path.Combine(AppContext.BaseDirectory, "..", "ui"),
                Path.Combine(Directory.GetCurrentDirectory(), "ui"),
                Path.Combine(Directory.GetCurrentDirectory(), "..", "ui"),
            };
            foreach (var c in cands) if (File.Exists(Path.Combine(c, "index.html"))) return Path.GetFullPath(c);
            return Path.Combine(AppContext.BaseDirectory, "ui");
        }

        private async void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs ev)
        {
            string reply;
            try
            {
                using var doc = JsonDocument.Parse(ev.WebMessageAsJson);
                int id = doc.RootElement.GetProperty("id").GetInt32();
                string op = doc.RootElement.GetProperty("op").GetString();
                var args = doc.RootElement.TryGetProperty("args", out var a) ? a : default;
                var (ok, value, error) = await Dispatch(op, args);
                reply = ok
                    ? "{\"id\":" + id + ",\"ok\":true,\"value\":" + (string.IsNullOrEmpty(value) ? "null" : value) + "}"
                    : JsonSerializer.Serialize(new { id, ok = false, error });
            }
            catch (Exception ex) { reply = JsonSerializer.Serialize(new { id = 0, ok = false, error = ex.Message }); }
            try { panel.CoreWebView2?.PostWebMessageAsJson(reply); } catch { }
        }

        private async Task<(bool ok, string value, string error)> Dispatch(string op, JsonElement args)
        {
            try
            {
                switch (op)
                {
                    case "shad": return (true, await RunShad(args), null);
                    case "answer": return (true, JsonSerializer.Serialize(await AskAi(args)), null);
                    case "saveKey": { SaveKey(GetStr(args, "base"), GetStr(args, "key")); return (true, "true", null); }
                    case "hasKey": return (true, (LoadKey(GetStr(args, "base")) != null).ToString().ToLower(), null);
                    case "forgetKey": { ForgetKey(GetStr(args, "base")); return (true, "true", null); }
                    case "view": { bool vis = args.TryGetProperty("visible", out var v) && v.GetBoolean(); BeginInvoke(new Action(() => ShowView(vis))); return (true, "true", null); }
                    case "openExternal": { string url = GetStr(args, "url"); if (string.IsNullOrEmpty(url)) url = "https://web.shad.ir/"; try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch { } return (true, "true", null); }
                    case "cdpClick": { double cx = GetNum(args, "x"), cy = GetNum(args, "y"); await CdpClick(cx, cy); return (true, "true", null); }
                    case "cdpKey": { await CdpKey(GetStr(args, "code")); return (true, "true", null); }
                    case "cdpTypeText": { string t = GetStr(args, "text"); await shad.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.insertText", "{\"text\":" + JsonSerializer.Serialize(t) + "}"); return (true, "true", null); }
                    case "report": { string path = BuildReport(args); return (true, JsonSerializer.Serialize(new { path }), null); }
                    case "saveDebug": { string name = GetStr(args, "name"); if (string.IsNullOrEmpty(name)) name = "debug"; string html = args.TryGetProperty("html", out var h) && h.ValueKind == JsonValueKind.String ? h.GetString() : ""; var dir = Path.Combine(AppContext.BaseDirectory, "data"); Directory.CreateDirectory(dir); File.WriteAllText(Path.Combine(dir, name + ".html"), html ?? ""); return (true, "true", null); }
                    case "keepAwake": { bool act = args.TryGetProperty("active", out var x) && x.GetBoolean(); SetAwake(act); return (true, "true", null); }
                    case "hint": BeginInvoke(new Action(() => Text = "دستیار هوشمند مدیریت کلاس شاد — " + GetStr(args, "text"))); return (true, "true", null);
                    default: return (false, null, "عملیات ناشناخته: " + op);
                }
            }
            catch (Exception ex) { return (false, null, ex.Message); }
        }

        // اجرای دستور در صفحهٔ شاد و خواندن نتیجه از صف __classAssist
        private async Task<string> RunShad(JsonElement args)
        {
            string command = GetStr(args, "command");
            string inner = args.TryGetProperty("args", out var a) ? a.GetRawText() : "{}";
            int id = Interlocked.Increment(ref shadSeq);
            string start = await shad.CoreWebView2.ExecuteScriptAsync(
                $"window.__classAssist && window.__classAssist.start({id}, {JsonSerializer.Serialize(command)}, {inner})");
            if (start != "true") throw new Exception("اسکریپت شاد آماده نیست. صفحهٔ شاد را باز و وارد شوید.");
            var deadline = DateTime.UtcNow.AddSeconds(100);
            while (DateTime.UtcNow < deadline)
            {
                await Task.Delay(70);
                string raw = await shad.CoreWebView2.ExecuteScriptAsync($"JSON.stringify(window.__classAssist ? window.__classAssist.take({id}) : null)");
                string json = UnwrapString(raw);
                if (json != null && json != "null")
                {
                    using var doc = JsonDocument.Parse(json);
                    var root = doc.RootElement;
                    if (root.TryGetProperty("ok", out var okEl) && okEl.GetBoolean())
                        return root.GetProperty("value").GetRawText();
                    throw new Exception(root.TryGetProperty("error", out var err) ? err.GetString() : "خطای شاد");
                }
            }
            throw new TimeoutException("پاسخ از شاد گرفته نشد.");
        }
        private int shadSeq;

        // کلیک مورداعتماد (isTrusted) از طریق DevTools Protocol روی صفحهٔ شاد
        private async Task CdpClick(double x, double y)
        {
            string cx = x.ToString(System.Globalization.CultureInfo.InvariantCulture);
            string cy = y.ToString(System.Globalization.CultureInfo.InvariantCulture);
            string press = "{\"type\":\"mousePressed\",\"x\":" + cx + ",\"y\":" + cy + ",\"button\":\"left\",\"buttons\":1,\"clickCount\":1}";
            string release = "{\"type\":\"mouseReleased\",\"x\":" + cx + ",\"y\":" + cy + ",\"button\":\"left\",\"buttons\":0,\"clickCount\":1}";
            await shad.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent", press);
            await Task.Delay(40);
            await shad.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent", release);
        }
        private async Task CdpKey(string code)
        {
            if (string.IsNullOrEmpty(code)) code = "Escape";
            int vk = code == "Enter" ? 13 : code == "Escape" ? 27 : 0;
            string baseJson = "\"key\":\"" + code + "\",\"code\":\"" + code + "\",\"windowsVirtualKeyCode\":" + vk + ",\"nativeVirtualKeyCode\":" + vk;
            string down = "{\"type\":\"keyDown\"," + baseJson + "}";
            string up = "{\"type\":\"keyUp\"," + baseJson + "}";
            await shad.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchKeyEvent", down);
            await Task.Delay(40);
            await shad.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchKeyEvent", up);
        }

        private static async Task<string> AskAi(JsonElement args)
        {
            string base0 = GetStr(args, "base");
            if (string.IsNullOrEmpty(base0)) throw new Exception("آدرس API تنظیم نشده.");
            string key = LoadKey(base0) ?? throw new Exception("کلید این سرویس ذخیره نشده است.");
            string model = GetStr(args, "model");
            bool anthropic = base0.Contains("anthropic.com");
            if (anthropic)
            {
                var apayload = new
                {
                    model,
                    max_tokens = 700,
                    system = GetStr(args, "system"),
                    messages = new object[] { new { role = "user", content = GetStr(args, "question") } },
                };
                using var areq = new HttpRequestMessage(HttpMethod.Post, base0.TrimEnd('/') + "/messages");
                areq.Headers.TryAddWithoutValidation("x-api-key", key);
                areq.Headers.TryAddWithoutValidation("anthropic-version", "2023-06-01");
                areq.Content = new StringContent(JsonSerializer.Serialize(apayload), Encoding.UTF8, "application/json");
                using var aresp = await Http.SendAsync(areq);
                string atext = await aresp.Content.ReadAsStringAsync();
                if (!aresp.IsSuccessStatusCode) throw new Exception("پاسخ سرویس: HTTP " + (int)aresp.StatusCode);
                using var adoc = JsonDocument.Parse(atext);
                return adoc.RootElement.GetProperty("content")[0].GetProperty("text").GetString();
            }
            var payload = new
            {
                model,
                temperature = 0.2,
                max_tokens = 700,
                messages = new object[]
                {
                    new { role = "system", content = GetStr(args, "system") },
                    new { role = "user", content = GetStr(args, "question") },
                },
            };
            using var http = new HttpRequestMessage(HttpMethod.Post, base0.TrimEnd('/') + "/chat/completions");
            http.Headers.TryAddWithoutValidation("Authorization", "Bearer " + key);
            http.Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");
            using var resp = await Http.SendAsync(http);
            string text = await resp.Content.ReadAsStringAsync();
            if (!resp.IsSuccessStatusCode) throw new Exception("پاسخ سرویس: HTTP " + (int)resp.StatusCode);
            using var doc = JsonDocument.Parse(text);
            var choice = doc.RootElement.GetProperty("choices")[0].GetProperty("message").GetProperty("content");
            return choice.GetString();
        }

        // ---------- ذخیرهٔ کلید (DPAPI) ----------
        private static string KeyFile => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "daftar-kelas", "keys.json");
        private static System.Collections.Concurrent.ConcurrentDictionary<string, string> keys;
        private static void LoadAll()
        {
            keys ??= new System.Collections.Concurrent.ConcurrentDictionary<string, string>();
            if (keys.Count == 0 && File.Exists(KeyFile))
            {
                try { foreach (var kv in JsonSerializer.Deserialize<System.Collections.Generic.Dictionary<string, string>>(File.ReadAllText(KeyFile))) keys[kv.Key] = Unprotect(kv.Value); }
                catch { }
            }
        }
        private static void SaveKey(string baseUrl, string key)
        {
            if (string.IsNullOrEmpty(baseUrl)) return;
            LoadAll();
            if (string.IsNullOrEmpty(key)) keys.TryRemove(baseUrl, out _); else keys[baseUrl] = key;
            var enc = new System.Collections.Generic.Dictionary<string, string>();
            foreach (var kv in keys) enc[kv.Key] = Protect(kv.Value);
            Directory.CreateDirectory(Path.GetDirectoryName(KeyFile));
            File.WriteAllText(KeyFile, JsonSerializer.Serialize(enc));
        }
        private static string LoadKey(string baseUrl) { LoadAll(); return baseUrl != null && keys.TryGetValue(baseUrl, out var v) ? v : null; }
        private static void ForgetKey(string baseUrl) { LoadAll(); if (baseUrl != null) keys.TryRemove(baseUrl, out _); SaveKey("__noop__", null); }
        private static string Protect(string s) => Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(s), null, DataProtectionScope.CurrentUser));
        private static string Unprotect(string s) => Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(s), null, DataProtectionScope.CurrentUser));

        // ---------- بیدار نگه‌داشتن ----------
        [DllImport("kernel32.dll")] private static extern uint SetThreadExecutionState(uint esFlags);
        private const uint ES_CONTINUOUS = 0x80000000, ES_SYSTEM_REQUIRED = 0x00000001;
        private static void SetAwake(bool active) => SetThreadExecutionState(ES_CONTINUOUS | (active ? ES_SYSTEM_REQUIRED : 0u));

        private static string GetStr(JsonElement el, string name) => el.ValueKind == JsonValueKind.Object && el.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : "";
        private static double GetNum(JsonElement el, string name) => el.ValueKind == JsonValueKind.Object && el.TryGetProperty(name, out var v) && v.TryGetDouble(out var d) ? d : 0;

        // ---------- گزارش اکسل (xlsx) ----------
        private static string FaDate(long epoch)
        {
            if (epoch <= 0) return "";
            var dt = DateTimeOffset.FromUnixTimeSeconds(epoch).ToOffset(TimeSpan.FromMinutes(210));
            var pc = new System.Globalization.PersianCalendar();
            return $"{pc.GetYear(dt.DateTime)}/{pc.GetMonth(dt.DateTime):00}/{pc.GetDayOfMonth(dt.DateTime):00} {dt.Hour:00}:{dt.Minute:00}";
        }
        private string BuildReport(JsonElement args)
        {
            var info = args.TryGetProperty("info", out var i) ? i : default;
            var rowsEl = args.TryGetProperty("rows", out var r) && r.ValueKind == JsonValueKind.Array ? r : default;
            long opened = (long)GetNum(info, "opened_at");
            long closed = (long)GetNum(info, "closed_at");
            string closedBy = GetStr(info, "closed_by");
            int present = 0, late = 0, absent = 0, excused = 0;

            var brand = XLColor.FromHtml("#123D32");
            var brandLight = XLColor.FromHtml("#E8F1EC");

            using var wb = new XLWorkbook();
            var sum = wb.Worksheets.Add("خلاصه جلسه");
            sum.RightToLeft = true; sum.SetShowGridLines(false);

            sum.Range("B2:E2").Merge();
            var titleCell = sum.Cell("B2");
            titleCell.Value = "دستیار هوشمند مدیریت کلاس شاد — گزارش جلسه";
            titleCell.Style.Font.SetBold().Font.SetFontSize(16).Font.FontColor = XLColor.White;
            titleCell.Style.Fill.SetBackgroundColor(brand);
            titleCell.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;
            titleCell.Style.Alignment.Vertical = XLAlignmentVerticalValues.Center;
            sum.Row(2).Height = 30;

            string[][] meta = {
                new[]{ "کلاس", GetStr(info, "class_name") }, new[]{ "درس", GetStr(info, "subject") }, new[]{ "پایه", GetStr(info, "grade") },
                new[]{ "جلسه", GetStr(info, "title") }, new[]{ "شروع", FaDate(opened) }, new[]{ "پایان", FaDate(closed) },
                new[]{ "نحوهٔ پایان", closedBy == "timer" ? "پایان خودکار" : (string.IsNullOrEmpty(closedBy) ? "" : "پایان به‌دست دبیر") },
            };
            int mr = 4;
            foreach (var kv in meta)
            {
                var lc = sum.Cell("B" + mr); lc.Value = kv[0];
                lc.Style.Font.SetBold(); lc.Style.Fill.SetBackgroundColor(brandLight);
                lc.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Right;
                var vc = sum.Cell("C" + mr); vc.Value = kv[1];
                mr++;
            }
            var det = wb.Worksheets.Add("فهرست حضور");
            det.RightToLeft = true; det.SetShowGridLines(false);
            string[] headers = { "ردیف", "شناسه", "نام", "وضعیت", "زمان ثبت", "مدت آنلاین", "منبع", "یادداشت" };
            string[] headColors = { "#123D32", "#1A4C3F", "#215B4C", "#296A59", "#317966", "#3A8873", "#439780", "#4CA68D" };
            for (int c = 0; c < headers.Length; c++)
            {
                var cell = det.Cell(1, c + 1);
                cell.Value = headers[c];
                cell.Style.Font.SetBold().Font.SetFontSize(11).Font.FontColor = XLColor.White;
                cell.Style.Fill.SetBackgroundColor(XLColor.FromHtml(headColors[c]));
                cell.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;
                cell.Style.Alignment.Vertical = XLAlignmentVerticalValues.Center;
            }
            det.Row(1).Height = 24;
            det.SheetView.FreezeRows(1);

            string[] colTint = { "#FFFFFF", "#F4F9F6" };
            Func<string, XLColor> statusFill = s =>
                s == "حاضر" ? XLColor.FromHtml("#D6F0E0") :
                s == "با تأخیر" ? XLColor.FromHtml("#FCEFC7") :
                s == "غایب" ? XLColor.FromHtml("#F8D7D0") :
                s == "غیبت موجه" ? XLColor.FromHtml("#DCE9F7") : XLColor.FromHtml(colTint[0]);

            int row = 2;
            if (rowsEl.ValueKind == JsonValueKind.Array)
                foreach (var e in rowsEl.EnumerateArray())
                {
                    string status = GetStr(e, "status");
                    if (status == "حاضر") present++; else if (status == "با تأخیر") late++; else if (status == "غایب") absent++; else if (status == "غیبت موجه") excused++;
                    det.Cell(row, 1).Value = (int)GetNum(e, "n");
                    det.Cell(row, 2).Value = GetStr(e, "identifier");
                    det.Cell(row, 3).Value = GetStr(e, "name");
                    det.Cell(row, 4).Value = status;
                    det.Cell(row, 5).Value = GetStr(e, "checkin");
                    det.Cell(row, 6).Value = GetStr(e, "online");
                    det.Cell(row, 7).Value = GetStr(e, "source");
                    det.Cell(row, 8).Value = GetStr(e, "note");
                    for (int c = 1; c <= 8; c++) det.Cell(row, c).Style.Fill.SetBackgroundColor(XLColor.FromHtml(colTint[(c - 1) % 2]));
                    var sc = det.Cell(row, 4); sc.Style.Fill.SetBackgroundColor(statusFill(status)); sc.Style.Font.SetBold();
                    det.Cell(row, 1).Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;
                    row++;
                }

            det.Columns().AdjustToContents();
            if (det.Column(1).Width > 8) det.Column(1).Width = 8;
            if (det.Column(8).Width < 18) det.Column(8).Width = 18;
            det.Range(1, 1, Math.Max(1, row - 1), 8).SetAutoFilter();

            int total = row - 2;
            sum.Cell("B" + (mr + 1)).Value = "خلاصهٔ وضعیت";
            sum.Range("B" + (mr + 1) + ":C" + (mr + 1)).Merge();
            var chCell = sum.Cell("B" + (mr + 1));
            chCell.Style.Font.SetBold().Font.FontColor = XLColor.White;
            chCell.Style.Fill.SetBackgroundColor(brand);
            chCell.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;
            string[][] counts = { new[]{ "حاضر", present.ToString() }, new[]{ "با تأخیر", late.ToString() }, new[]{ "غایب", absent.ToString() }, new[]{ "غیبت موجه", excused.ToString() }, new[]{ "مجموع", total.ToString() } };
            string[] countColors = { "#D6F0E0", "#FCEFC7", "#F8D7D0", "#DCE9F7", "#E8F1EC" };
            int cr = mr + 2;
            for (int k = 0; k < counts.Length; k++, cr++)
            {
                var lc = sum.Cell("B" + cr); lc.Value = counts[k][0]; lc.Style.Font.SetBold(); lc.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Right;
                var vc = sum.Cell("C" + cr); vc.Value = counts[k][1]; vc.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;
                vc.Style.Fill.SetBackgroundColor(XLColor.FromHtml(countColors[k]));
            }
            sum.Columns("B:C").AdjustToContents();

            var dir = Path.Combine(AppContext.BaseDirectory, "data", "reports");
            Directory.CreateDirectory(dir);
            string path = Path.Combine(dir, "daftar-" + (int)GetNum(args, "id") + "-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".xlsx");
            wb.SaveAs(path);
            try { Process.Start(new ProcessStartInfo(path) { UseShellExecute = true }); } catch { }
            return path;
        }
        private static string UnwrapString(string raw) { if (string.IsNullOrEmpty(raw)) return null; try { return JsonSerializer.Deserialize<string>(raw); } catch { return raw; } }
    }
}
