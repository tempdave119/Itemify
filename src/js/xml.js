/* Itemify · xml
 * XML 解析 / 格式化 / 压缩 / 校验 / 可折叠树视图
 * 迁移自 archive/legacy-2026-08-12/Codeify.html 原第 484-710 行，逻辑未做改动 */
"use strict";

/* ============ XML（复用原有解析/树逻辑） ============ */
function parseXML(text) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(text, "application/xml");
  const errNode = doc.querySelector("parsererror");
  if (errNode) return { doc: null, error: errNode.textContent.trim() };
  return { doc, error: null };
}
function serializeNode(node, indentUnit, depth, out) {
  if (node.nodeType === 8) { out.push(indentUnit.repeat(depth) + "<!--" + node.nodeValue + "-->"); return; }
  if (node.nodeType === 7) { out.push(indentUnit.repeat(depth) + "<?" + node.nodeName + " " + node.nodeValue + "?>"); return; }
  if (node.nodeType === 3) { const v = node.nodeValue; if (v.trim() !== "") out.push(indentUnit.repeat(depth) + escapeText(v.trim())); return; }
  if (node.nodeType !== 1) return;
  let open = indentUnit.repeat(depth) + "<" + node.nodeName;
  for (const attr of node.attributes) open += " " + attr.name + '="' + escapeAttr(attr.value) + '"';
  const children = Array.from(node.childNodes).filter(n => !(n.nodeType === 3 && n.nodeValue.trim() === ""));
  if (children.length === 0) { open += "></" + node.nodeName + ">"; out.push(open); return; }
  const allText = children.every(n => n.nodeType === 3);
  if (allText) { let txt = children.map(n => n.nodeValue).join("").trim(); open += ">" + escapeText(txt) + "</" + node.nodeName + ">"; out.push(open); return; }
  open += ">";
  out.push(open);
  for (const child of children) serializeNode(child, indentUnit, depth + 1, out);
  out.push(indentUnit.repeat(depth) + "</" + node.nodeName + ">");
}
function minifyWalk(node, sb) {
  if (node.nodeType === 8) { sb.push("<!--" + node.nodeValue + "-->"); return; }
  if (node.nodeType === 7) { sb.push("<?" + node.nodeName + " " + node.nodeValue + "?>"); return; }
  if (node.nodeType === 3) { const v = node.nodeValue.trim(); if (v) sb.push(escapeText(v)); return; }
  if (node.nodeType !== 1) return;
  let open = "<" + node.nodeName;
  for (const attr of node.attributes) open += " " + attr.name + '="' + escapeAttr(attr.value) + '"';
  const children = Array.from(node.childNodes).filter(n => !(n.nodeType === 3 && n.nodeValue.trim() === ""));
  if (children.length === 0) { sb.push(open + "></" + node.nodeName + ">"); return; }
  open += ">";
  sb.push(open);
  children.forEach(c => minifyWalk(c, sb));
  sb.push("</" + node.nodeName + ">");
}
function escapeText(s) { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function escapeAttr(s) { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
function extractParts(text) {
  const declMatch = text.match(/<\?xml[^>]*\?>/i);
  const decl = declMatch ? declMatch[0] : "";
  const doctypeMatch = text.match(/<!DOCTYPE[^>]*>/i);
  const doctype = doctypeMatch ? doctypeMatch[0] : "";
  let body = text;
  if (decl) body = body.replace(decl, "");
  if (doctype) body = body.replace(doctype, "");
  return { decl, doctype, body };
}
function getParsedTopNodes(text) {
  const strict = parseXML(text);
  if (strict.error === null) {
    return {
      nodes: [strict.doc.documentElement],
      lenient: false,
      decl: (text.match(/<\?xml[^>]*\?>/i) || [])[0] || "",
      doctype: (text.match(/<!DOCTYPE[^>]*>/i) || [])[0] || ""
    };
  }
  const { decl, doctype, body } = extractParts(text);
  const w = parseXML("<__root__>" + body + "</__root__>");
  if (w.error) return { error: w.error };
  const nodes = Array.from(w.doc.documentElement.childNodes)
    .filter(n => !(n.nodeType === 3 && n.nodeValue.trim() === ""));
  return { nodes, lenient: true, decl, doctype };
}
const TREE_PAD = 15;
const TREE_MAX_DEPTH = 5;
/* 行是嵌套 DOM，父行缩进会累加到子行：这里只返回「相对父行」的一级缩进，6 层后封顶；
 * 再按 depth*PAD 叠加会让深层内容只剩一字宽 */
function treeIndent(depth) { return depth > 0 && depth <= TREE_MAX_DEPTH ? TREE_PAD : 0; }
function buildNode(node, depth) {
  const row = document.createElement("div");
  row.className = "xn";
  row.style.paddingLeft = treeIndent(depth) + "px";
  if (node.nodeType === 8) {
    const h = document.createElement("div"); h.className = "xh";
    h.innerHTML = '<span class="c">&lt;!--' + escapeText(node.nodeValue) + '--&gt;</span>';
    row.appendChild(h); return row;
  }
  if (node.nodeType === 7) {
    const h = document.createElement("div"); h.className = "xh";
    h.innerHTML = '<span class="p">&lt;?' + escapeText(node.nodeName) + ' ' + escapeText(node.nodeValue) + '?&gt;</span>';
    row.appendChild(h); return row;
  }
  if (node.nodeType === 3) {
    const v = node.nodeValue.trim();
    if (v === "") return null;
    const h = document.createElement("div"); h.className = "xh";
    h.innerHTML = '<span class="s">' + escapeText(v) + '</span>';
    row.appendChild(h); return row;
  }
  if (node.nodeType !== 1) return null;
  let attrHtml = "";
  for (const a of node.attributes) {
    attrHtml += ' <span class="a">' + escapeText(a.name) + '</span>=<span class="s">"' + escapeAttr(a.value) + '"</span>';
  }
  const openTag = '<span class="p">&lt;</span><span class="t">' + node.nodeName + '</span>' + attrHtml + '<span class="p">&gt;</span>';
  const closeTag = '<span class="p">&lt;/</span><span class="t">' + node.nodeName + '</span><span class="p">&gt;</span>';
  const children = Array.from(node.childNodes).filter(n => !(n.nodeType === 3 && n.nodeValue.trim() === ""));
  const expandable = children.some(n => n.nodeType === 1 || n.nodeType === 7 || n.nodeType === 8);
  const h = document.createElement("div"); h.className = "xh";
  if (expandable) {
    const tw = document.createElement("span"); tw.className = "tw"; tw.textContent = "▼";
    h.appendChild(tw);
  }
  const tagSpan = document.createElement("span"); tagSpan.className = "xtag"; tagSpan.innerHTML = openTag;
  h.appendChild(tagSpan);
  if (expandable) {
    const inlineClose = document.createElement("span"); inlineClose.className = "xclose-inline";
    inlineClose.innerHTML = " … " + closeTag;
    h.appendChild(inlineClose);
    h.addEventListener("click", () => toggleNode(row));
  }
  row.appendChild(h);
  if (expandable) {
    const xc = document.createElement("div"); xc.className = "xc";
    for (const c of children) { const cn = buildNode(c, depth + 1); if (cn) xc.appendChild(cn); }
    row.appendChild(xc);
    const xf = document.createElement("div"); xf.className = "xf";
    xf.style.paddingLeft = "0px";
    xf.innerHTML = closeTag;
    row.appendChild(xf);
  } else {
    const textChild = children.find(n => n.nodeType === 3);
    if (textChild) { const ts = document.createElement("span"); ts.className = "s"; ts.textContent = textChild.nodeValue.trim(); h.appendChild(ts); }
    const closeSpan = document.createElement("span"); closeSpan.innerHTML = closeTag;
    h.appendChild(closeSpan);
  }
  return row;
}
function buildTree(nodes) {
  const container = document.createElement("div");
  for (const n of nodes) { const el = buildNode(n, 0); if (el) container.appendChild(el); }
  return container;
}
function toggleNode(row) {
  const collapsed = row.classList.toggle("collapsed");
  const tw = row.querySelector(":scope > .xh > .tw");
  if (tw) tw.textContent = collapsed ? "▶" : "▼";
}
function setAllCollapsed(collapsed) {
  output.querySelectorAll(".xn").forEach(r => {
    const hasChildren = r.querySelector(":scope > .xc");
    if (!hasChildren) return;
    if (collapsed) r.classList.add("collapsed"); else r.classList.remove("collapsed");
    const tw = r.querySelector(":scope > .xh > .tw");
    if (tw) tw.textContent = collapsed ? "▶" : "▼";
  });
}
/* 从 JSON 字符串 / 日志字段拷出的 XML 常被整段包在双引号里，内部引号成对写成 ""；识别到就还原后再解析 */
function xmlUnwrapQuoted(text) {
  const t = text.trim();
  if (t.length > 2 && t[0] === '"' && t[t.length - 1] === '"') {
    const inner = t.slice(1, -1);
    if (/^<\??[A-Za-z]/.test(inner.trim()) && inner.indexOf('""') >= 0) {
      return { text: inner.replace(/""/g, '"'), unwrapped: true };
    }
  }
  return { text: text, unwrapped: false };
}
function xmlErrReason(r) {
  const t = r.trim();
  if (/^attributes construct error/i.test(t)) return '属性写法有误（常见：属性值引号不匹配，或引号成对写成了 ""）';
  if (/^Start tag expected/i.test(t)) return "找不到起始标签（内容需以 < 开头；若是被双引号包住的 XML，请去掉外层引号）";
  if (/^Extra content at the end of the document/i.test(t)) return "根元素结束后还有多余内容";
  if (/^Opening and ending tag mismatch/i.test(t)) return "开始标签与结束标签不匹配";
  if (/^Premature end of data in tag/i.test(t)) return "标签未闭合";
  if (/^Couldn't find end of Start Tag/i.test(t)) return "开始标签缺少结尾 >";
  return t;
}
function cleanError(msg) {
  const cleaned = msg.replace(/This page contains the following errors:?/ig, "").replace(/Below is a rendering[\s\S]*$/i, "");
  const lines = cleaned.split("\n").map(s => s.trim()).filter(Boolean);
  for (const line of lines) {
    const m = line.match(/error on line\s+(\d+)\s+at column\s+(\d+)\s*:\s*(.+)/i);
    if (m) return `第 ${m[1]} 行第 ${m[2]} 列：${xmlErrReason(m[3])}`;
  }
  for (const line of lines) {
    const m = line.match(/line\s+(\d+)\s*(?:column\s+(\d+))?\s*:\s*(.+)/i);
    if (m) return `第 ${m[1]} 行${m[2] ? "第 " + m[2] + " 列" : ""}：${xmlErrReason(m[3])}`;
  }
  const meaningful = lines.filter(l => !/This page contains the following errors/i.test(l) && !/Below is a rendering/i.test(l));
  return meaningful[0] || msg;
}
function lenientFormat(text) {
  const strict = parseXML(text);
  if (strict.error === null) {
    const r = doFormatXMLInner(text);
    return { ok: true, result: r, lenient: false };
  }
  const { decl, doctype, body } = extractParts(text);
  const w = parseXML("<__root__>" + body + "</__root__>");
  if (w.error) return { ok: false, error: w.error, lenient: true };
  const indentUnit = INDENT_MAP[$("indent").value] || "    ";
  const out = [];
  if (decl) out.push(decl);
  if (doctype) out.push(doctype);
  const children = Array.from(w.doc.documentElement.childNodes)
    .filter(n => !(n.nodeType === 3 && n.nodeValue.trim() === ""));
  for (const child of children) serializeNode(child, indentUnit, 0, out);
  return { ok: true, result: out.join("\n") + (out.length ? "\n" : ""), lenient: true };
}
function doFormatXMLInner(text) {
  const p = getParsedTopNodes(text);
  if (p.error) return null;
  const indentUnit = INDENT_MAP[$("indent").value] || "    ";
  const out = [];
  if (p.decl) out.push(p.decl);
  if (p.doctype) out.push(p.doctype);
  for (const n of p.nodes) serializeNode(n, indentUnit, 0, out);
  return out.join("\n") + (out.length ? "\n" : "");
}
function doFormatXML() {
  const raw = input.value;
  if (!raw.trim()) { setStatus("idle", "请输入 XML 内容"); return; }
  const pre = xmlUnwrapQuoted(raw);
  const text = pre.text;
  const p = getParsedTopNodes(text);
  if (p.error) { setStatus("err", "格式错误：" + cleanError(p.error)); clearOutput(); return; }
  const indentUnit = INDENT_MAP[$("indent").value] || "    ";
  const out = [];
  if (p.decl) out.push(p.decl);
  if (p.doctype) out.push(p.doctype);
  for (const n of p.nodes) serializeNode(n, indentUnit, 0, out);
  const result = out.join("\n") + (out.length ? "\n" : "");
  renderResult(buildTree(p.nodes), result);
  const note = pre.unwrapped ? '（已自动还原外层双引号与 "" 转义）' : "";
  setStatus("ok", (p.lenient ? "✓ 已格式化（宽松模式：自动处理了多个根元素/尾部内容）" : "✓ 格式化成功") + note);
}
function doMinifyXML() {
  const raw = input.value;
  if (!raw.trim()) { setStatus("idle", "请输入 XML 内容"); return; }
  const pre = xmlUnwrapQuoted(raw);
  const text = pre.text;
  const p = getParsedTopNodes(text);
  if (p.error) { setStatus("err", "格式错误：" + cleanError(p.error)); clearOutput(); return; }
  const sb = [];
  if (p.decl) sb.push(p.decl);
  if (p.doctype) sb.push(p.doctype);
  for (const n of p.nodes) minifyWalk(n, sb);
  const result = sb.join("");
  renderResult(buildTree(p.nodes), result);
  const note = pre.unwrapped ? '（已自动还原外层双引号与 "" 转义）' : "";
  setStatus("ok", (p.lenient ? "✓ 已压缩（宽松模式：自动处理了多个根元素/尾部内容）" : "✓ 已压缩") + note);
}
function doValidateXML() {
  const raw = input.value;
  if (!raw.trim()) { setStatus("idle", "请输入 XML 内容"); return; }
  const pre = xmlUnwrapQuoted(raw);
  const text = pre.text;
  const note = pre.unwrapped ? '（已自动还原外层双引号与 "" 转义）' : "";
  const { error } = parseXML(text);
  if (error) {
    const r = lenientFormat(text);
    if (r.ok) setStatus("err", "非标准 XML（可用宽松模式处理）：" + cleanError(error));
    else setStatus("err", "格式错误：" + cleanError(error));
  } else {
    setStatus("ok", "✓ XML 合法" + note);
  }
}
