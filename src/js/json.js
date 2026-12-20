/* Itemify · json
 * JSON 格式化 / 压缩 / 校验 / 语法高亮
 * 迁移自 archive/legacy-2026-08-12/Codeify.html 原第 712-790 行，逻辑未做改动 */
"use strict";

/* ============ JSON ============ */
function jsonErrorToLineCol(text, msg) {
  const m = msg.match(/position (\d+)/i);
  if (m) {
    const pos = parseInt(m[1], 10);
    const before = text.slice(0, pos);
    const lines = before.split("\n");
    const line = lines.length;
    const col = lines[lines.length - 1].length + 1;
    const reason = msg.replace(/\s+in JSON at position \d+/i, "").trim() || msg;
    return `第 ${line} 行第 ${col} 列：${reason}`;
  }
  const m2 = msg.match(/line (\d+)(?: column (\d+))?/i);
  if (m2) return `第 ${m2[1]} 行${m2[2] ? "第 " + m2[2] + " 列" : ""}：${msg}`;
  return msg;
}
function highlightJSON(json) {
  let out = "";
  const n = json.length;
  let i = 0;
  while (i < n) {
    const ch = json[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < n && json[j] !== '"') { if (json[j] === "\\") j++; j++; }
      const str = json.slice(i, j + 1);
      let k = j + 1;
      while (k < n && /\s/.test(json[k])) k++;
      const isKey = json[k] === ":";
      out += '<span class="' + (isKey ? "t" : "s") + '">' + escapeHtmlLight(str) + '</span>';
      i = j + 1; continue;
    }
    if (ch === "-" && /[0-9]/.test(json[i + 1] || "")) {
      let j = i + 1; while (j < n && /[0-9.eE+\-]/.test(json[j])) j++;
      out += '<span class="n">' + escapeHtmlLight(json.slice(i, j)) + '</span>';
      i = j; continue;
    }
    if (/[0-9]/.test(ch)) {
      let j = i; while (j < n && /[0-9.eE+\-]/.test(json[j])) j++;
      out += '<span class="n">' + escapeHtmlLight(json.slice(i, j)) + '</span>';
      i = j; continue;
    }
    if (json.startsWith("true", i) || json.startsWith("false", i) || json.startsWith("null", i)) {
      const m = json.startsWith("true", i) ? "true" : json.startsWith("false", i) ? "false" : "null";
      out += '<span class="k">' + m + '</span>';
      i += m.length; continue;
    }
    out += escapeHtmlLight(ch);
    i++;
  }
  return out;
}
function doFormatJSON() {
  const text = input.value;
  if (!text.trim()) { setStatus("idle", "请输入 JSON 内容"); return; }
  let obj;
  try { obj = JSON.parse(text); }
  catch (e) { setStatus("err", "JSON 错误：" + jsonErrorToLineCol(text, e.message)); clearOutput(); return; }
  const unit = INDENT_MAP[$("indent").value] || "    ";
  const result = JSON.stringify(obj, null, unit);
  renderText(result, highlightJSON(result));
  setStatus("ok", "✓ 已格式化");
}
function doMinifyJSON() {
  const text = input.value;
  if (!text.trim()) { setStatus("idle", "请输入 JSON 内容"); return; }
  let obj;
  try { obj = JSON.parse(text); }
  catch (e) { setStatus("err", "JSON 错误：" + jsonErrorToLineCol(text, e.message)); clearOutput(); return; }
  const result = JSON.stringify(obj);
  renderText(result, highlightJSON(result));
  setStatus("ok", "✓ 已压缩");
}
function doValidateJSON() {
  const text = input.value;
  if (!text.trim()) { setStatus("idle", "请输入 JSON 内容"); return; }
  try { JSON.parse(text); setStatus("ok", "✓ JSON 合法"); }
  catch (e) { setStatus("err", "JSON 错误：" + jsonErrorToLineCol(text, e.message)); }
}
