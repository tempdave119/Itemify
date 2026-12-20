/* Itemify · js-sql-java
 * Java 基础花括号缩进（JS / SQL 在线格式化已于 2026-12-20 按 K先生 决定移除）
 * 迁移自 archive/legacy-2026-08-12/Codeify.html 原第 1014-1124 行，Java 部分逻辑未做改动 */
"use strict";

/* ============ Java（无可靠浏览器引擎，仅做基础花括号缩进） ============ */
function formatJava(text) {
  const unit = INDENT_MAP[$("indent").value] || "    ";
  const lines = text.split("\n");
  let depth = 0;
  const out = [];
  for (const raw of lines) {
    let line = raw.trim();
    if (line === "") { out.push(""); continue; }
    if (/^[})]/.test(line)) depth = Math.max(0, depth - 1);
    out.push(unit.repeat(depth) + line);
    const open = (line.match(/{/g) || []).length;
    const close = (line.match(/}/g) || []).length;
    depth = Math.max(0, depth + open - close);
  }
  return out.join("\n") + (out.length ? "\n" : "");
}
function doFormatJava() {
  const text = input.value;
  if (!text.trim()) { setStatus("idle", "请输入 Java 内容"); return; }
  const result = formatJava(text);
  renderText(result, escapeHtmlLight(result));
  setStatus("ok", "✓ 已基础缩进（非完整语义格式化，仅匹配花括号）");
}
function doMinifyJava() {
  const text = input.value;
  if (!text.trim()) { setStatus("idle", "请输入 Java 内容"); return; }
  let s = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  s = s.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  renderText(s, escapeHtmlLight(s));
  setStatus("ok", "✓ 已压缩（基础：去注释+压缩空白）");
}
function doValidateJava() {
  const text = input.value;
  if (!text.trim()) { setStatus("idle", "请输入 Java 内容"); return; }
  let depth = 0, paren = 0;
  for (const ch of text) {
    if (ch === "{") depth++; if (ch === "}") depth--;
    if (ch === "(") paren++; if (ch === ")") paren--;
  }
  if (depth !== 0) setStatus("err", `Java 花括号不匹配（差 ${Math.abs(depth)} 个 ${depth > 0 ? "}" : "{"})`);
  else if (paren !== 0) setStatus("err", `Java 圆括号不匹配（差 ${Math.abs(paren)} 个 ${paren > 0 ? ")" : "("}）`);
  else setStatus("ok", "✓ 括号匹配（基础校验通过）");
}
