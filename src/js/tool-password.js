/* Itemify · tool-password
 * 工具：密码生成
 * 迁移自 archive/legacy-2026-08-12/Codeify.html 原第 1380-1474 行，逻辑未做改动 */
"use strict";

/* ============ 工具：密码生成 ============ */
const PW_SETS = {
  upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  lower: "abcdefghijklmnopqrstuvwxyz",
  digit: "0123456789",
  symbol: "!@#$%^&*()-_=+[]{};:,.<>?/"
};
const CONFUSING = new Set("Il1O0o".split(""));
function secureRandomInt(max) {
  const arr = new Uint32Array(1);
  const limit = Math.floor(0xFFFFFFFF / max) * max;
  let x;
  do { crypto.getRandomValues(arr); x = arr[0]; } while (x >= limit);
  return x % max;
}
function genPassword(len) {
  const conf = $("pwNoConf").checked;
  const globalMin = Math.max(0, parseInt($("pwMin").value, 10) || 0);
  const defs = [
    { chk: "pwUpper", set: PW_SETS.upper },
    { chk: "pwLower", set: PW_SETS.lower },
    { chk: "pwDigit", set: PW_SETS.digit },
    { chk: "pwSymbol", set: PW_SETS.symbol }
  ];
  const chosen = [];
  let totalMin = 0;
  for (const d of defs) {
    if (!$(d.chk).checked) continue;
    let s = d.set;
    if (conf) s = s.split("").filter(c => !CONFUSING.has(c)).join("");
    if (s.length === 0) { setStatus("err", "「排除易混淆字符」后该类别已无可字符，请调整选项"); return null; }
    totalMin += globalMin;
    chosen.push({ set: s, min: globalMin });
  }
  if (chosen.length === 0) { setStatus("err", "请至少选择一种字符类型"); return null; }
  if (totalMin > len) {
    setStatus("err", "「至少包含」合计 " + totalMin + "（每类 " + globalMin + " × " + chosen.length + " 类）已超过长度 " + len + "，请调大长度或减小数值");
    return null;
  }
  const all = chosen.map(c => c.set).join("");
  const chars = [];
  for (const c of chosen) {
    for (let i = 0; i < c.min; i++) chars.push(c.set[secureRandomInt(c.set.length)]);
  }
  while (chars.length < len) chars.push(all[secureRandomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = secureRandomInt(i + 1);
    const t = chars[i]; chars[i] = chars[j]; chars[j] = t;
  }
  return chars.join("");
}
function pwStrength(s) {
  let cats = 0;
  if (/[A-Z]/.test(s)) cats++;
  if (/[a-z]/.test(s)) cats++;
  if (/[0-9]/.test(s)) cats++;
  if (/[^A-Za-z0-9]/.test(s)) cats++;
  let score = 0;
  if (s.length >= 8) score++;
  if (s.length >= 12) score++;
  if (cats >= 3) score++;
  if (cats >= 4 && s.length >= 14) score++;
  return Math.min(4, score);
}
function renderStrength(s) {
  const score = s ? pwStrength(s) : 0;
  const bars = $("pwStrength").children;
  const cls = ["", "on1", "on2", "on3", "on4"][score] || "";
  for (let i = 0; i < bars.length; i++) bars[i].className = i < score ? ("bar " + cls) : "bar";
  const labels = ["", "弱", "弱", "中", "强", "很强"];
  $("pwStrengthLabel").textContent = s ? ("强度：" + labels[score]) : "";
}
function doPwGen() {
  let len = parseInt($("pwLen").value, 10);
  if (!(len >= 4 && len <= 64)) { setStatus("err", "长度需在 4-64 之间"); return; }
  const globalMin = Math.max(0, parseInt($("pwMin").value, 10) || 0);
  const enabledCount = ["pwUpper", "pwLower", "pwDigit", "pwSymbol"].filter(id => $(id).checked).length;
  const required = globalMin * enabledCount;
  if (required > 64) {
    setStatus("err", "各「至少包含」合计需 " + required + " 位，超过上限 64（" + globalMin + " × " + enabledCount + " 类），请减小数值");
    return;
  }
  let bumped = false;
  if (required > len) { len = required; $("pwLen").value = len; $("pwLenVal").textContent = len; bumped = true; }
  const count = Math.max(1, Math.min(200, parseInt($("pwCount").value, 10) || 1));
  const list = [];
  for (let k = 0; k < count; k++) {
    const pw = genPassword(len);
    if (pw === null) return;
    list.push(pw);
  }
  $("pwOut").value = list.join("\n");
  renderStrength(list[0]);
  setStatus("ok", "✓ 已生成 " + count + " 个密码（" + len + " 位" + (bumped ? "，已按「至少包含」自动加长" : "") + "）");
}
