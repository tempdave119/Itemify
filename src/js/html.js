/* Itemify · html
 * HTML 格式化 / 压缩 / 解析校验（DOMParser）
 * 迁移自 archive/legacy-2026-08-12/Codeify.html 原第 945-1012 行，逻辑未做改动 */
"use strict";

/* ============ HTML（步骤②，零依赖，DOMParser text/html） ============ */
const VOID_ELEMENTS = new Set(["area","base","br","col","embed","hr","img","input","link","meta","param","source","track","wbr"]);
function isFullHtmlDoc(text) {
  const t = text.trim().toLowerCase();
  return t.startsWith("<!doctype") || t.startsWith("<html");
}
function serializeHTMLNode(node, depth, indentUnit, out) {
  if (node.nodeType === 8) { out.push(indentUnit.repeat(depth) + "<!--" + node.nodeValue + "-->"); return; }
  if (node.nodeType === 3) {
    const v = node.nodeValue.trim();
    if (v === "") return;
    out.push(indentUnit.repeat(depth) + escapeText(v));
    return;
  }
  if (node.nodeType !== 1) return;
  const name = node.nodeName.toLowerCase();
  let open = indentUnit.repeat(depth) + "<" + name;
  for (const a of node.attributes) open += " " + a.name + '="' + escapeAttr(a.value) + '"';
  const children = Array.from(node.childNodes).filter(n => !(n.nodeType === 3 && n.nodeValue.trim() === ""));
  if (VOID_ELEMENTS.has(name)) { out.push(open + ">"); return; }
  if (children.length === 0) { out.push(open + "></" + name + ">"); return; }
  const allText = children.every(n => n.nodeType === 3);
  if (allText) { out.push(open + ">" + escapeText(children.map(n => n.nodeValue).join("").trim()) + "</" + name + ">"); return; }
  out.push(open + ">");
  for (const c of children) serializeHTMLNode(c, depth + 1, indentUnit, out);
  out.push(indentUnit.repeat(depth) + "</" + name + ">");
}
function formatHTML(text) {
  const doc = new DOMParser().parseFromString(text, "text/html");
  const indentUnit = INDENT_MAP[$("indent").value] || "    ";
  const out = [];
  let rootNodes;
  if (isFullHtmlDoc(text)) {
    rootNodes = [doc.documentElement];
  } else {
    rootNodes = Array.from(doc.body.childNodes).filter(n => !(n.nodeType === 3 && n.nodeValue.trim() === ""));
  }
  for (const n of rootNodes) serializeHTMLNode(n, 0, indentUnit, out);
  return out.join("\n") + (out.length ? "\n" : "");
}
function minifyHTML(text) {
  let s = text.replace(/<!--[\s\S]*?-->/g, "");
  s = s.replace(/>\s+</g, "><").replace(/\s+/g, " ").trim();
  return s;
}
function doFormatHTML() {
  const text = input.value;
  if (!text.trim()) { setStatus("idle", "请输入 HTML 内容"); return; }
  const result = formatHTML(text);
  renderText(result, escapeHtmlLight(result));
  setStatus("ok", "✓ 已格式化");
}
function doMinifyHTML() {
  const text = input.value;
  if (!text.trim()) { setStatus("idle", "请输入 HTML 内容"); return; }
  const result = minifyHTML(text);
  renderText(result, escapeHtmlLight(result));
  setStatus("ok", "✓ 已压缩（基础：去注释+压缩空白，可能破坏 <pre> 等）");
}
function doValidateHTML() {
  const text = input.value;
  if (!text.trim()) { setStatus("idle", "请输入 HTML 内容"); return; }
  try {
    const doc = new DOMParser().parseFromString(text, "text/html");
    const elems = doc.getElementsByTagName("*").length;
    setStatus("ok", `✓ HTML 可解析（含 ${elems} 个元素）`);
  } catch (e) { setStatus("err", "HTML 错误：" + e.message); }
}
