/* Itemify · tool-datetime
 * 工具：时间日期 —— 第一层三个页签：时间戳 / 时区 / 计算器
 * 参考 Ctool 的同名工具；时区换算走运行时自带的 Intl.DateTimeFormat，零依赖 */
"use strict";

const TS_WEEK = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
/* 常用时区：[IANA 名, 城市]；偏移量运行时算，夏令时也能跟上 */
const TS_ZONES = [
  ["Asia/Shanghai", "上海"],
  ["UTC", "UTC"],
  ["Asia/Tokyo", "东京"],
  ["Asia/Seoul", "首尔"],
  ["Asia/Singapore", "新加坡"],
  ["Asia/Bangkok", "曼谷"],
  ["Asia/Kolkata", "加尔各答"],
  ["Asia/Dubai", "迪拜"],
  ["Europe/London", "伦敦"],
  ["Europe/Paris", "巴黎"],
  ["Europe/Moscow", "莫斯科"],
  ["America/New_York", "纽约"],
  ["America/Chicago", "芝加哥"],
  ["America/Denver", "丹佛"],
  ["America/Los_Angeles", "洛杉矶"],
  ["America/Sao_Paulo", "圣保罗"],
  ["Australia/Sydney", "悉尼"],
  ["Pacific/Auckland", "奥克兰"]
];

function tsPad(n, w) { return String(n).padStart(w || 2, "0"); }
function tsNum(id) { const v = parseInt($(id).value, 10); return isNaN(v) ? 0 : v; }

/* ============ 时区工具 ============ */
function tzParts(tz, d) {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hour12: false,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit"
  });
  const o = {};
  dtf.formatToParts(d).forEach(function (p) { if (p.type !== "literal") o[p.type] = p.value; });
  return o;
}
/* 该时区相对 UTC 的偏移（分钟，东为正）；按传入时刻算，夏令时自动正确 */
function tzOffsetMin(tz, d) {
  const p = tzParts(tz, d);
  const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return Math.round((asUTC - Math.floor(d.getTime() / 1000) * 1000) / 60000);
}
function tzOffsetLabel(tz, d) {
  const off = tzOffsetMin(tz, d);
  const a = Math.abs(off);
  return "UTC" + (off >= 0 ? "+" : "-") + tsPad(Math.floor(a / 60)) + ":" + tsPad(a % 60);
}
function tzCityOf(tz) {
  const hit = TS_ZONES.filter(function (z) { return z[0] === tz; })[0];
  return hit ? hit[1] : tz.split("/").pop().replace(/_/g, " ");
}
/* 按指定时区格式化；withMs 决定是否带毫秒 */
function tzTimeStr(tz, ms, withMs) {
  const p = tzParts(tz, new Date(ms));
  let s = p.year + "-" + p.month + "-" + p.day + " " +
    tsPad(+p.hour % 24) + ":" + p.minute + ":" + p.second;
  if (withMs) s += "." + tsPad(((ms % 1000) + 1000) % 1000, 3);
  return s;
}
function tsFillZones() {
  const sel = $("tsZone");
  const now = new Date();
  sel.innerHTML = "";
  TS_ZONES.forEach(function (z) {
    const o = document.createElement("option");
    o.value = z[0];
    o.textContent = tzOffsetLabel(z[0], now) + " " + z[0] + " - " + z[1];
    sel.appendChild(o);
  });
  sel.value = "Asia/Shanghai";
}

/* ============ 时间戳解析 ============ */
/* 纯数字：≤10 位按秒、否则按毫秒；其余按日期字符串（含 ISO 8601） */
function tsParseAuto(raw) {
  const s = raw.trim();
  if (!s) return null;
  if (/^-?\d+$/.test(s)) {
    const n = Number(s);
    if (!isFinite(n)) return null;
    const asSec = s.replace("-", "").length <= 10;
    return { ms: asSec ? n * 1000 : n, kind: asSec ? "Unix 时间戳（秒）" : "Unix 时间戳（毫秒）" };
  }
  let d = new Date(s);
  if (isNaN(d.getTime())) d = new Date(s.replace(/-/g, "/"));
  if (isNaN(d.getTime())) return null;
  return { ms: d.getTime(), kind: "标准时间" };
}
function tsParseByKind(raw, kind) {
  if (kind === "auto") return tsParseAuto(raw);
  const s = raw.trim();
  if (kind === "date") {
    let d = new Date(s);
    if (isNaN(d.getTime())) d = new Date(s.replace(/-/g, "/"));
    if (isNaN(d.getTime())) return null;
    return { ms: d.getTime(), kind: "标准时间" };
  }
  if (!/^-?\d+$/.test(s)) return null;
  const n = Number(s);
  if (!isFinite(n)) return null;
  return kind === "sec"
    ? { ms: n * 1000, kind: "Unix 时间戳（秒）" }
    : { ms: n, kind: "Unix 时间戳（毫秒）" };
}

/* ============ 页签一：时间戳 ============ */
let tsLast = null;
function tsRender() {
  const tz = $("tsZone").value || "Asia/Shanghai";
  const raw = $("tsInput").value.trim();
  const clearOut = function (msg, isErr) {
    tsLast = null;
    ["tsSec", "tsMs", "tsNs"].forEach(function (id) { $(id).textContent = "—"; });
    $("tsTable").innerHTML = "";
    setStatus(isErr ? "err" : "idle", msg);
  };
  if (!raw) {
    $("tsKindHint").textContent = "当前识别：等待输入";
    clearOut("输入时间戳或日期时间即可转换", false);
    return;
  }
  const p = tsParseByKind(raw, $("tsKind").value);
  if (!p) {
    $("tsKindHint").textContent = "当前识别：无法识别";
    clearOut("无法识别：请输入 10 位（秒）或 13 位（毫秒）时间戳，或 2026-10-15 07:56:40 这样的时间", true);
    return;
  }
  tsLast = p;
  const sec = Math.floor(p.ms / 1000);
  $("tsKindHint").textContent = "当前识别：" + p.kind;
  $("tsSec").textContent = tzTimeStr(tz, sec * 1000, false);
  $("tsMs").textContent = tzTimeStr(tz, p.ms, true);
  $("tsNs").textContent = tzTimeStr(tz, p.ms, true) + "000000";  // JS 只有毫秒精度，纳秒补 6 位

  // 与原版一致的四行格式表，「加载」把该行的值填回输入框
  const rows = [
    ["标准时间（秒）", tzTimeStr(tz, sec * 1000, false)],
    ["Unix 时间戳（秒）", String(sec)],
    ["标准时间（毫秒）", tzTimeStr(tz, p.ms, true)],
    ["Unix 时间戳（毫秒）", String(p.ms)]
  ];
  let h = "<div class='ts-tr ts-th'><div class='ts-td'>格式</div><div class='ts-td'>值</div><div class='ts-td act'>操作</div></div>";
  rows.forEach(function (r) {
    h += "<div class='ts-tr'><div class='ts-td'>" + r[0] + "</div>" +
      "<div class='ts-td mono'>" + escapeHtmlLight(r[1]) + "</div>" +
      "<div class='ts-td act'><button class='ts-load' data-val=\"" + escapeHtmlLight(r[1]) + "\">加载</button></div></div>";
  });
  $("tsTable").innerHTML = h;
  setStatus("ok", "✓ 已转换（" + tzCityOf(tz) + " " + tzOffsetLabel(tz, new Date(p.ms)) + "）");
}

/* ============ 页签二：时区 ============ */
function tzRender() {
  const raw = $("tzBase").value.trim();
  let ms = Date.now();
  if (raw) {
    const p = tsParseAuto(raw);
    if (!p) {
      $("tzTable").innerHTML = "";
      setStatus("err", "基准时间无法识别（可填 10/13 位时间戳或 2026-10-15 07:56:40）");
      return;
    }
    ms = p.ms;
  }
  const d = new Date(ms);
  const localOff = -new Date(ms).getTimezoneOffset();
  let h = "<div class='ts-tr ts-th'><div class='ts-td'>时区</div><div class='ts-td'>时间</div><div class='ts-td act'>与本地相差</div></div>";
  TS_ZONES.forEach(function (z) {
    const off = tzOffsetMin(z[0], d);
    const diff = off - localOff;
    const diffStr = diff === 0 ? "相同"
      : (diff > 0 ? "快 " : "慢 ") + Math.floor(Math.abs(diff) / 60) + " 时 " + (Math.abs(diff) % 60) + " 分";
    h += "<div class='ts-tr'><div class='ts-td'>" + tzOffsetLabel(z[0], d) + " " + z[1] + "</div>" +
      "<div class='ts-td mono'>" + tzTimeStr(z[0], ms, false) + "</div>" +
      "<div class='ts-td act'>" + diffStr + "</div></div>";
  });
  $("tzTable").innerHTML = h;
  setStatus("ok", raw ? "✓ 已按基准时间换算各时区" : "✓ 显示各时区当前时间");
}

/* ============ 页签三：计算器 ============ */
function tsDiffParts(ms) {
  const sign = ms < 0 ? "-" : "";
  let s = Math.floor(Math.abs(ms) / 1000);
  const days = Math.floor(s / 86400); s -= days * 86400;
  const hours = Math.floor(s / 3600); s -= hours * 3600;
  const mins = Math.floor(s / 60); s -= mins * 60;
  return sign + days + " 天 " + hours + " 时 " + mins + " 分 " + s + " 秒";
}
function calcTableHtml(rows) {
  let h = "<div class='ts-tr ts-th'><div class='ts-td'>项</div><div class='ts-td'>值</div></div>";
  rows.forEach(function (r) {
    h += "<div class='ts-tr'><div class='ts-td'>" + r[0] + "</div><div class='ts-td mono'>" +
      escapeHtmlLight(r[1]) + "</div></div>";
  });
  return h;
}
function calcRender() {
  const baseRaw = $("calcBase").value.trim();
  let baseMs = Date.now();
  if (baseRaw) {
    const p = tsParseAuto(baseRaw);
    if (!p) {
      $("calcTable").innerHTML = "";
      $("calcDiffTable").innerHTML = "";
      setStatus("err", "起始时间无法识别（可填 10/13 位时间戳或 2026-10-15 07:56:40）");
      return;
    }
    baseMs = p.ms;
  }
  const tz = $("tsZone").value || "Asia/Shanghai";
  const r = new Date(baseMs);
  r.setFullYear(r.getFullYear() + tsNum("calcY"));
  r.setMonth(r.getMonth() + tsNum("calcM"));
  r.setDate(r.getDate() + tsNum("calcD"));
  r.setHours(r.getHours() + tsNum("calcH"));
  r.setMinutes(r.getMinutes() + tsNum("calcMin"));
  r.setSeconds(r.getSeconds() + tsNum("calcS"));
  const rMs = r.getTime();
  $("calcTable").innerHTML = calcTableHtml([
    ["起始时间", tzTimeStr(tz, baseMs, true)],
    ["结果时间", tzTimeStr(tz, rMs, true)],
    ["结果时间戳（秒）", String(Math.floor(rMs / 1000))],
    ["结果时间戳（毫秒）", String(rMs)],
    ["星期", TS_WEEK[r.getDay()]],
    ["与起始相差", tsDiffParts(rMs - baseMs)]
  ]);

  const endRaw = $("calcEnd").value.trim();
  if (!endRaw) {
    $("calcDiffTable").innerHTML = "";
    setStatus("ok", "✓ 已按加减算出结果时间");
    return;
  }
  const pe = tsParseAuto(endRaw);
  if (!pe) {
    $("calcDiffTable").innerHTML = "";
    setStatus("err", "「相差」里的时间无法识别");
    return;
  }
  $("calcDiffTable").innerHTML = calcTableHtml([
    ["起始 → 结束", tzTimeStr(tz, baseMs, false) + "  →  " + tzTimeStr(tz, pe.ms, false)],
    ["相差（天时分秒）", tsDiffParts(pe.ms - baseMs)],
    ["相差天数（含小数）", (Math.abs(pe.ms - baseMs) / 86400000).toFixed(4) + " 天"],
    ["相差总秒数", String(Math.round((pe.ms - baseMs) / 1000))]
  ]);
  setStatus("ok", "✓ 已算出结果时间与相差");
}

/* ============ 页签切换与事件绑定 ============ */
function tsSetDir(dir) {
  [["stamp", "Stamp"], ["zone", "Zone"], ["calc", "Calc"]].forEach(function (m) {
    $("tsTab" + m[1]).classList.toggle("active", m[0] === dir);
    $("tsPane" + m[1]).classList.toggle("active", m[0] === dir);
  });
  if (dir === "zone") tzRender();
  else if (dir === "calc") calcRender();
  else tsRender();
}
function tsBindAuto() {
  tsFillZones();
  $("tsTabStamp").onclick = function () { tsSetDir("stamp"); };
  $("tsTabZone").onclick = function () { tsSetDir("zone"); };
  $("tsTabCalc").onclick = function () { tsSetDir("calc"); };

  $("tsInput").addEventListener("input", tsRender);
  $("tsKind").addEventListener("change", tsRender);
  $("tsZone").addEventListener("change", tsRender);
  $("tsNow").onclick = function () {
    $("tsInput").value = String(Date.now());
    $("tsKind").value = "auto";
    tsRender();
  };
  $("tsClear").onclick = function () {
    $("tsInput").value = "";
    tsRender();
  };
  $("tsTable").addEventListener("click", function (e) {
    const btn = e.target && e.target.closest ? e.target.closest(".ts-load") : null;
    if (!btn) return;
    $("tsInput").value = btn.dataset.val;
    $("tsKind").value = "auto";
    tsRender();
  });
  document.querySelectorAll(".ts-copy").forEach(function (b) {
    b.onclick = function () {
      const v = $(b.dataset.copy).textContent;
      if (v && v !== "—") copyText(v, "✓ 已复制：" + v);
    };
  });

  $("tzBase").addEventListener("input", tzRender);
  $("tzNow").onclick = function () { $("tzBase").value = ""; tzRender(); };

  ["calcBase", "calcEnd", "calcY", "calcM", "calcD", "calcH", "calcMin", "calcS"].forEach(function (id) {
    $(id).addEventListener("input", calcRender);
  });
  $("calcNow").onclick = function () { $("calcBase").value = ""; calcRender(); };

  // 时区页显示的是「当前时间」：仅在该页、且未填基准时间时按秒刷新
  setInterval(function () {
    if (!$("tsPaneZone").classList.contains("active")) return;
    if ($("tzBase").value.trim()) return;
    tzRender();
  }, 1000);

  tsSetDir("stamp");
}
tsBindAuto();
