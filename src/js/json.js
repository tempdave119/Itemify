/* Itemify · json
 * JSON 格式化 / 压缩 / 校验 / 语法高亮
 * 迁移自 archive/legacy-2026-08-12/Codeify.html 原第 712-790 行，逻辑未做改动 */
"use strict";

/* ============ JSON ============ */
/* JSON.parse 的报错是浏览器原始英文：取行列号并译成中文原因；内容像 XML / HTML 时提示去哪切 */
function jsonErrorToLineCol(text, msg) {
  let line = 0, col = 0;
  const pm = msg.match(/position (\d+)/i);
  if (pm) {
    const lines = text.slice(0, parseInt(pm[1], 10)).split("\n");
    line = lines.length;
    col = lines[lines.length - 1].length + 1;
  } else {
    const lc = msg.match(/line (\d+) column (\d+)/i);
    if (lc) { line = parseInt(lc[1], 10); col = parseInt(lc[2], 10); }
  }
  const tk = msg.match(/Unexpected token '([^']*)'/i) || msg.match(/Unexpected token (\S)/i);
  let reason;
  if (/Unexpected end of JSON input/i.test(msg)) reason = "JSON 内容不完整（可能缺少 }、] 或双引号）";
  else if (/Unexpected non-whitespace character after JSON/i.test(msg)) reason = "一个 JSON 值结束后还有多余内容";
  else if (/Expected double-quoted property name/i.test(msg)) reason = "此处应为用双引号包裹的属性名（常见原因：末尾多了逗号）";
  else if (/Expected property name or '\}'/i.test(msg)) reason = "此处应为用双引号包裹的属性名或 }";
  else if (/Expected ',' or '\}' after property value/i.test(msg)) reason = "属性后面缺少逗号，或对象缺少 }";
  else if (/Expected ',' or '\]' after array element/i.test(msg)) reason = "数组元素后面缺少逗号，或数组缺少 ]";
  else if (/Unterminated string/i.test(msg)) reason = "字符串未闭合（缺少结尾双引号）";
  else if (/Bad control character in string literal/i.test(msg)) reason = "字符串里有未转义的控制字符（如直接换行）";
  else if (tk) reason = "出现意外字符 '" + tk[1] + "'";
  else reason = msg.replace(/\s+in JSON at position \d+/i, "").replace(/\s*\(line \d+ column \d+\)\s*$/i, "").trim() || msg;
  let out = (line > 0 ? "第 " + line + " 行第 " + col + " 列：" : "") + reason;
  const t = text.trim();
  if (/^</.test(t)) out += "；当前内容看起来像 XML / HTML，请切到「XML」格式化或「XML⇄JSON」";
  else if (/^"/.test(t) && /<\/?[A-Za-z]/.test(t)) out += "；当前内容看起来像被双引号包住的 XML（内部引号成对写成 \"\"），可整段粘到「XML」格式化或「XML⇄JSON」，会自动还原";
  else if (/<\/?[A-Za-z][\w.:-]*[^>]*>/.test(t) && !/^[[{]/.test(t)) out += "；当前内容看起来像 XML / HTML，请切到「XML」格式化或「XML⇄JSON」";
  return out;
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
  renderResult(buildJSONTree(obj), result);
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


/* ============ JSON 折叠树（复用 XML 的折叠交互与样式：.xn/.xh/.xc/.xf/.tw + toggleNode） ============ */
function jsonSpan(cls, text) {
  const s = document.createElement("span");
  if (cls) s.className = cls;
  s.textContent = text;
  return s;
}
function jsonPrimitiveSpan(v) {
  if (v === null) return jsonSpan("k", "null");
  if (typeof v === "string") return jsonSpan("s", JSON.stringify(v));
  if (typeof v === "number") return jsonSpan("n", String(v));
  if (typeof v === "boolean") return jsonSpan("k", String(v));
  return jsonSpan("s", JSON.stringify(v));
}
function buildJsonNode(value, key, depth, comma) {
  const row = document.createElement("div");
  row.className = "xn";
  row.style.paddingLeft = treeIndent(depth) + "px";
  const isArr = Array.isArray(value);
  const isObj = value !== null && typeof value === "object";
  const h = document.createElement("div");
  h.className = "xh";
  if (key !== null) { h.appendChild(jsonSpan("t", JSON.stringify(key))); h.appendChild(jsonSpan("p", ": ")); }
  if (!isArr && !isObj) {
    h.appendChild(jsonPrimitiveSpan(value));
    if (comma) h.appendChild(jsonSpan("p", ","));
    row.appendChild(h);
    return row;
  }
  const open = isArr ? "[" : "{";
  const close = isArr ? "]" : "}";
  const count = isArr ? value.length : Object.keys(value).length;
  if (count === 0) {
    h.appendChild(jsonSpan("p", open + close));
    if (comma) h.appendChild(jsonSpan("p", ","));
    row.appendChild(h);
    return row;
  }
  const tw = document.createElement("span"); tw.className = "tw"; tw.textContent = "▼";
  h.appendChild(tw);
  h.appendChild(jsonSpan("p", open));
  const inlineClose = document.createElement("span"); inlineClose.className = "xclose-inline"; inlineClose.textContent = " … " + close;
  h.appendChild(inlineClose);
  h.addEventListener("click", () => toggleNode(row));
  row.appendChild(h);
  const xc = document.createElement("div"); xc.className = "xc";
  if (isArr) {
    value.forEach(function (v, i) { xc.appendChild(buildJsonNode(v, null, depth + 1, i < value.length - 1)); });
  } else {
    const keys = Object.keys(value);
    keys.forEach(function (k, i) { xc.appendChild(buildJsonNode(value[k], k, depth + 1, i < keys.length - 1)); });
  }
  row.appendChild(xc);
  const xf = document.createElement("div"); xf.className = "xf";
  xf.style.paddingLeft = "0px";
  xf.textContent = close + (comma ? "," : "");
  row.appendChild(xf);
  return row;
}
function buildJSONTree(obj) {
  const container = document.createElement("div");
  container.appendChild(buildJsonNode(obj, null, 0, false));
  return container;
}
