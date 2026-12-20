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
function htmlDocRoots(text) {
  const doc = new DOMParser().parseFromString(text, "text/html");
  return isFullHtmlDoc(text)
    ? [doc.documentElement]
    : Array.from(doc.body.childNodes).filter(n => !(n.nodeType === 3 && n.nodeValue.trim() === ""));
}
function formatHTML(text) {
  const rootNodes = htmlDocRoots(text);
  const indentUnit = INDENT_MAP[$("indent").value] || "    ";
  const out = [];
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
  const roots = htmlDocRoots(text);
  const result = formatHTML(text);
  renderResult(buildHTMLTree(roots), result);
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


/* ============ HTML 折叠树（复用 XML 折叠交互与样式；void 元素无闭合标签） ============ */
function buildHtmlNode(node, depth) {
  const row = document.createElement("div");
  row.className = "xn";
  row.style.paddingLeft = (depth * TREE_PAD) + "px";
  if (node.nodeType === 8) {
    const h = document.createElement("div"); h.className = "xh";
    h.innerHTML = '<span class="c">&lt;!--' + escapeText(node.nodeValue) + '--&gt;</span>';
    row.appendChild(h);
    return row;
  }
  if (node.nodeType === 3) {
    const v = node.nodeValue.trim();
    if (v === "") return null;
    const h = document.createElement("div"); h.className = "xh";
    h.innerHTML = '<span class="s">' + escapeText(v) + '</span>';
    row.appendChild(h);
    return row;
  }
  if (node.nodeType !== 1) return null;
  const name = node.nodeName.toLowerCase();
  let attrHtml = "";
  for (const a of node.attributes) {
    attrHtml += ' <span class="a">' + escapeText(a.name) + '</span>=<span class="s">"' + escapeAttr(a.value) + '"</span>';
  }
  const openTag = '<span class="p">&lt;</span><span class="t">' + name + '</span>' + attrHtml + '<span class="p">&gt;</span>';
  const closeTag = '<span class="p">&lt;/</span><span class="t">' + name + '</span><span class="p">&gt;</span>';
  const children = Array.from(node.childNodes).filter(n => !(n.nodeType === 3 && n.nodeValue.trim() === ""));
  const h = document.createElement("div"); h.className = "xh";
  if (VOID_ELEMENTS.has(name)) {
    h.innerHTML = openTag;
    row.appendChild(h);
    return row;
  }
  const expandable = children.some(n => n.nodeType === 1 || n.nodeType === 8);
  if (!expandable) {
    h.innerHTML = openTag;
    const text = children.filter(n => n.nodeType === 3).map(n => n.nodeValue).join("").trim();
    if (text) { const ts = document.createElement("span"); ts.className = "s"; ts.textContent = text; h.appendChild(ts); }
    const closeSpan = document.createElement("span"); closeSpan.innerHTML = closeTag;
    h.appendChild(closeSpan);
    row.appendChild(h);
    return row;
  }
  const tw = document.createElement("span"); tw.className = "tw"; tw.textContent = "▼";
  h.appendChild(tw);
  const tagSpan = document.createElement("span"); tagSpan.className = "xtag"; tagSpan.innerHTML = openTag;
  h.appendChild(tagSpan);
  const inlineClose = document.createElement("span"); inlineClose.className = "xclose-inline";
  inlineClose.innerHTML = " … " + closeTag;
  h.appendChild(inlineClose);
  h.addEventListener("click", () => toggleNode(row));
  row.appendChild(h);
  const xc = document.createElement("div"); xc.className = "xc";
  for (const c of children) { const cn = buildHtmlNode(c, depth + 1); if (cn) xc.appendChild(cn); }
  row.appendChild(xc);
  const xf = document.createElement("div"); xf.className = "xf";
  xf.style.paddingLeft = (depth * TREE_PAD) + "px";
  xf.innerHTML = closeTag;
  row.appendChild(xf);
  return row;
}
function buildHTMLTree(roots) {
  const container = document.createElement("div");
  for (const n of roots) { const el = buildHtmlNode(n, 0); if (el) container.appendChild(el); }
  return container;
}
