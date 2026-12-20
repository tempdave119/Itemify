/* Itemify · css
 * CSS 格式化 / 压缩 / 括号校验 / 高亮
 * 迁移自 archive/legacy-2026-08-12/Codeify.html 原第 792-943 行，逻辑未做改动 */
"use strict";

/* ============ CSS ============ */
function formatCSS(text) {
  const unit = INDENT_MAP[$("indent").value] || "    ";
  let depth = 0;
  let out = "";
  const n = text.length;
  let i = 0;
  while (i < n) {
    const ch = text[i];
    if (ch === "/" && text[i + 1] === "*") {
      let j = text.indexOf("*/", i + 2);
      if (j === -1) j = n - 2;
      out += "/*" + text.slice(i + 2, j) + "*/";
      i = j + 2; continue;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < n && text[j] !== ch) { if (text[j] === "\\") j++; j++; }
      out += text.slice(i, j + 1);
      i = j + 1; continue;
    }
    if (ch === "{") {
      out = out.replace(/\s+$/, "");
      out += " {\n" + unit.repeat(depth + 1);
      depth++; i++; continue;
    }
    if (ch === "}") {
      depth = Math.max(0, depth - 1);
      out = out.replace(/\s+$/, "");
      if (!out.endsWith("\n")) out += "\n";
      out += unit.repeat(depth) + "}\n" + unit.repeat(depth);
      i++; continue;
    }
    if (ch === ";") {
      out = out.replace(/\s+$/, "");
      out += ";\n" + unit.repeat(depth);
      i++; continue;
    }
    if (ch === ">") {
      out = out.replace(/\s+$/,"");
      out += " > ";
      i++; continue;
    }
    if (ch === "\n" || ch === "\r" || ch === "\t" || ch === " ") {
      const prev = out.slice(-1);
      if (prev === "" || /\s/.test(prev) || "{};:,".includes(prev)) { i++; continue; }
      out += " "; i++; continue;
    }
    out += ch;
    i++;
  }
  return out.replace(/\s+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
function minifyCSS(text) {
  let out = "";
  const n = text.length;
  let i = 0;
  while (i < n) {
    const ch = text[i];
    if (ch === "/" && text[i + 1] === "*") {
      let j = text.indexOf("*/", i + 2);
      if (j === -1) j = n - 2;
      i = j + 2; continue;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < n && text[j] !== ch) { if (text[j] === "\\") j++; j++; }
      out += text.slice(i, j + 1);
      i = j + 1; continue;
    }
    if (ch === "\n" || ch === "\r" || ch === "\t" || ch === " ") {
      const prev = out.slice(-1);
      if (prev === "" || /\s/.test(prev) || "{};:,>".includes(prev)) { i++; continue; }
      out += " "; i++; continue;
    }
    if ("{};:,>".includes(ch)) {
      out = out.replace(/\s+$/, "") + ch;
      i++; continue;
    }
    out += ch;
    i++;
  }
  return out.trim();
}
function highlightCSS(css) {
  let out = "";
  const n = css.length;
  let i = 0;
  while (i < n) {
    const ch = css[i];
    if (ch === "/" && css[i + 1] === "*") {
      let j = css.indexOf("*/", i + 2);
      if (j === -1) j = n - 2;
      out += '<span class="c">' + escapeHtmlLight(css.slice(i, j + 2)) + '</span>';
      i = j + 2; continue;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < n && css[j] !== ch) { if (css[j] === "\\") j++; j++; }
      out += '<span class="s">' + escapeHtmlLight(css.slice(i, j + 1)) + '</span>';
      i = j + 1; continue;
    }
    out += escapeHtmlLight(ch);
    i++;
  }
  return out;
}
function validateCSS(text) {
  let depth = 0;
  const n = text.length;
  let i = 0;
  while (i < n) {
    const ch = text[i];
    if (ch === "/" && text[i + 1] === "*") {
      let j = text.indexOf("*/", i + 2);
      if (j === -1) return "注释未闭合（/* 缺少 */）";
      i = j + 2; continue;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < n && text[j] !== ch) { if (text[j] === "\\") j++; j++; }
      i = j + 1; continue;
    }
    if (ch === "{") depth++;
    if (ch === "}") { depth--; if (depth < 0) return "花括号不匹配：多了一个 }"; }
    i++;
  }
  if (depth > 0) return `花括号不匹配：缺少 ${depth} 个 }`;
  if (depth < 0) return "花括号不匹配";
  return null;
}
function doFormatCSS() {
  const text = input.value;
  if (!text.trim()) { setStatus("idle", "请输入 CSS 内容"); return; }
  const result = formatCSS(text);
  renderText(result, highlightCSS(result));
  setStatus("ok", "✓ 已格式化");
}
function doMinifyCSS() {
  const text = input.value;
  if (!text.trim()) { setStatus("idle", "请输入 CSS 内容"); return; }
  const result = minifyCSS(text);
  renderText(result, highlightCSS(result));
  setStatus("ok", "✓ 已压缩");
}
function doValidateCSS() {
  const text = input.value;
  if (!text.trim()) { setStatus("idle", "请输入 CSS 内容"); return; }
  const err = validateCSS(text);
  if (err) setStatus("err", "CSS 错误：" + err);
  else setStatus("ok", "✓ CSS 括号匹配（基础校验通过）");
}
