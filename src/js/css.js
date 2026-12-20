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
  renderResult(buildCSSTree(result), result);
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


/* ============ CSS 折叠树：按规则块（selector { … } / @media { … }）折叠，复用 .xn/.xh/.xc/.xf/.tw 样式 ============ */
function parseCssItems(src) {
  let i = 0;
  const n = src.length;
  function parseList(stopAtClose) {
    const items = [];
    let buf = "";
    let paren = 0;
    function flush() {
      const t = buf.trim();
      if (t) items.push({ kind: "text", text: t });
      buf = "";
    }
    while (i < n) {
      const ch = src[i];
      if (ch === "/" && src[i + 1] === "*") {
        let j = src.indexOf("*/", i + 2);
        if (j < 0) j = n - 2;
        const cmt = src.slice(i, j + 2);
        /* 缓冲区为空时注释单独成行，避免顶部注释被并进下一个选择器的头部 */
        if (buf.trim() === "") { buf = ""; items.push({ kind: "text", text: cmt }); }
        else buf += cmt;
        i = j + 2; continue;
      }
      if (ch === '"' || ch === "'") {
        let j = i + 1;
        while (j < n && src[j] !== ch) { if (src[j] === "\\") j++; j++; }
        buf += src.slice(i, j + 1); i = j + 1; continue;
      }
      if (ch === "(") paren++;
      else if (ch === ")" && paren > 0) paren--;
      if (paren === 0 && ch === "{") {
        const head = buf.trim(); buf = ""; i++;
        const body = parseList(true);
        items.push({ kind: "block", head: head, body: body });
        continue;
      }
      if (paren === 0 && ch === "}") {
        if (stopAtClose) { flush(); i++; return items; }
        buf += ch; i++; continue;
      }
      if (ch === ";") { buf += ch; i++; flush(); continue; }
      buf += ch; i++;
    }
    flush();
    return items;
  }
  return parseList(false);
}
function buildCssItems(items, depth, container) {
  for (const it of items) {
    const row = document.createElement("div");
    row.className = "xn";
    row.style.paddingLeft = (depth * TREE_PAD) + "px";
    const h = document.createElement("div");
    h.className = "xh";
    if (it.kind === "text") {
      h.innerHTML = highlightCSS(it.text);
      row.appendChild(h);
      container.appendChild(row);
      continue;
    }
    if (!it.body.length) {
      h.innerHTML = highlightCSS(it.head) + '<span class="p"> {}</span>';
      row.appendChild(h);
      container.appendChild(row);
      continue;
    }
    const tw = document.createElement("span"); tw.className = "tw"; tw.textContent = "▼";
    h.appendChild(tw);
    const pre = document.createElement("span"); pre.className = "xtag"; pre.innerHTML = highlightCSS(it.head);
    h.appendChild(pre);
    const ob = document.createElement("span"); ob.className = "p"; ob.textContent = " {";
    h.appendChild(ob);
    const inlineClose = document.createElement("span"); inlineClose.className = "xclose-inline";
    inlineClose.textContent = " … }";
    h.appendChild(inlineClose);
    h.addEventListener("click", () => toggleNode(row));
    row.appendChild(h);
    const xc = document.createElement("div"); xc.className = "xc";
    buildCssItems(it.body, depth + 1, xc);
    row.appendChild(xc);
    const xf = document.createElement("div"); xf.className = "xf";
    xf.style.paddingLeft = (depth * TREE_PAD) + "px";
    xf.textContent = "}";
    row.appendChild(xf);
    container.appendChild(row);
  }
}
function buildCSSTree(css) {
  const container = document.createElement("div");
  buildCssItems(parseCssItems(css), 0, container);
  return container;
}
