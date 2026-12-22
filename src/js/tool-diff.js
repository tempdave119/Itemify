/* Itemify · tool-diff
 * 对比模式：自动识别 / 纯文本（逐行）/ JSON 结构 / XML 结构 / 所有值（展平为值行，含相同行）
 * 逐行算法借鉴 jsdiff 的 diffLines 模型：先分词，再求最小编辑脚本 */
"use strict";

/* shortcut: 每栏 2000 行 / 4000 条结构差异, 超过时改用 Myers O(ND) 或 Web Worker 分块，避免矩阵与 DOM 占满内存 */
const DIFF_MAX_LINES = 2000;
const DIFF_MAX_ENTRIES = 4000;

const DIFF_SAMPLE_LEFT = [
  '{',
  '  "name": "demo",',
  '  "replicas": 2,',
  '  "env": { "DEBUG": "false" },',
  '  "ports": ["8080:80"]',
  '}'
].join("\n");
const DIFF_SAMPLE_RIGHT = [
  '{',
  '  "name": "demo",',
  '  "replicas": 3,',
  '  "env": { "DEBUG": "true", "TZ": "Asia/Shanghai" },',
  '  "ports": ["8080:80", "443:443"]',
  '}'
].join("\n");

let diffLastRows = [];
let diffLastPlain = "";
let diffLastView = "split";

function diffSplitLines(text) {
  const norm = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  return norm === "" ? [] : norm.split("\n");
}

/* 返回统一的行对模型：same 两栏都有，del 只有左，add 只有右；li / ri 是原序列下标 */
function diffLcsRows(a, b, opt) {
  const norm = function (s) {
    let t = opt && opt.ignoreSpace ? s.trim() : s;
    return opt && opt.ignoreCase ? t.toLowerCase() : t;
  };
  const A = a.map(norm);
  const B = b.map(norm);
  const n = A.length;
  const m = B.length;
  const w = m + 1;
  const dp = new Int32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * w + j] = A[i] === B[j]
        ? dp[(i + 1) * w + j + 1] + 1
        : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
    }
  }
  const rows = [];
  let i = 0, j = 0, la = 1, lb = 1;
  while (i < n && j < m) {
    if (A[i] === B[j]) {
      rows.push({ kind: "same", leftNum: la++, rightNum: lb++, left: a[i], right: b[j], li: i, ri: j });
      i++; j++;
    } else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) {
      rows.push({ kind: "del", leftNum: la++, rightNum: null, left: a[i], right: "", li: i, ri: -1 });
      i++;
    } else {
      rows.push({ kind: "add", leftNum: null, rightNum: lb++, left: "", right: b[j], li: -1, ri: j });
      j++;
    }
  }
  while (i < n) rows.push({ kind: "del", leftNum: la++, rightNum: null, left: a[i++], right: "", li: i - 1, ri: -1 });
  while (j < m) rows.push({ kind: "add", leftNum: null, rightNum: lb++, left: "", right: b[j++], li: -1, ri: j - 1 });
  return rows;
}

/* ============ 所有值模式：JSON / XML 展平为「路径: 值」行 ============ */
/* 数组用 [] 不带索引：中间插入元素时后续值不会因下标变化被误报成全部变更 */
function diffJsonFlatten(v, path, out) {
  const t = diffJsonType(v);
  if (t === "object") {
    const keys = Object.keys(v).sort();
    if (!keys.length) { out.push(path + ": {}"); return; }
    for (const k of keys) diffJsonFlatten(v[k], diffJsonPath(path, k), out);
    return;
  }
  if (t === "array") {
    if (!v.length) { out.push(path + ": []"); return; }
    for (const item of v) diffJsonFlatten(item, path + "[]", out);
    return;
  }
  out.push(path + ": " + diffJsonShow(v));
}
function diffJsonValueLines(text) {
  const out = [];
  diffJsonFlatten(JSON.parse(text || "null"), "$", out);
  return out;
}
function diffXmlFlatten(n, path, out) {
  for (const k of Object.keys(n.attrs).sort()) out.push(path + "/@" + k + ": " + n.attrs[k]);
  if (n.text) out.push(path + "/#text: " + n.text);
  const keys = diffXmlKeys(n.children);
  for (let i = 0; i < n.children.length; i++) diffXmlFlatten(n.children[i], path + "/" + keys[i], out);
  if (!Object.keys(n.attrs).length && !n.text && !n.children.length) out.push(path + ": <" + n.tag + "/>");
}
function diffXmlValueLines(text) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  const err = doc.querySelector("parsererror");
  if (err) throw new Error("XML 解析失败：" + err.textContent.split("\n")[0].trim());
  if (!doc.documentElement) throw new Error("XML 缺少根元素");
  const out = [];
  diffXmlFlatten(diffXmlNorm(doc.documentElement), "/" + doc.documentElement.tagName, out);
  return out;
}

/* ============ JSON 结构化对比 ============ */
function diffJsonType(v) {
  return Array.isArray(v) ? "array" : v !== null && typeof v === "object" ? "object" : "primitive";
}
/* 数组元素按规范化 JSON 比对：对象键顺序不同时不能把同一元素判成删除 + 新增 */
function diffJsonCanon(v) {
  const t = diffJsonType(v);
  if (t === "object") {
    return "{" + Object.keys(v).sort().map(function (k) {
      return JSON.stringify(k) + ":" + diffJsonCanon(v[k]);
    }).join(",") + "}";
  }
  if (t === "array") return "[" + v.map(diffJsonCanon).join(",") + "]";
  return JSON.stringify(v);
}
function diffJsonShow(v) {
  return v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v);
}
function diffJsonPath(path, key) {
  return /^[A-Za-z0-9_\u4e00-\u9fff-]+$/.test(key)
    ? path + "." + key
    : path + "[" + JSON.stringify(key) + "]";
}
function diffJsonStruct(a, b) {
  const out = [];
  function push(path, type, old, now) {
    if (out.length < DIFF_MAX_ENTRIES) out.push({ path: path, type: type, old: old, now: now });
  }
  function walk(x, y, path) {
    if (out.length >= DIFF_MAX_ENTRIES || x === y) return;
    const tx = diffJsonType(x);
    const ty = diffJsonType(y);
    if (tx === "object" && ty === "object") {
      const keys = Array.from(new Set(Object.keys(x).concat(Object.keys(y)))).sort();
      for (const k of keys) {
        const p = diffJsonPath(path, k);
        if (!(k in x)) push(p, "added", undefined, y[k]);
        else if (!(k in y)) push(p, "removed", x[k], undefined);
        else walk(x[k], y[k], p);
      }
      return;
    }
    if (tx === "array" && ty === "array") {
      /* 数组有序，复用 LCS 求插入 / 删除位置，避免中间插入导致后续元素全报变更 */
      const rows = diffLcsRows(x.map(diffJsonCanon), y.map(diffJsonCanon));
      for (const r of rows) {
        const p = path + "[" + (r.li >= 0 ? r.li : r.ri) + "]";
        if (r.kind === "same") walk(x[r.li], y[r.ri], p);
        else if (r.kind === "del") push(p, "removed", x[r.li], undefined);
        else push(p, "added", undefined, y[r.ri]);
      }
      return;
    }
    push(path, "changed", x, y);
  }
  walk(a, b, "$");
  return out;
}

/* ============ XML 结构化对比 ============ */
function diffXmlNorm(node) {
  /* CDATA 节点与文本节点同样承载内容，不能丢 */
  if (node.nodeType === 3 || node.nodeType === 4) return { text: node.nodeValue };
  if (node.nodeType !== 1) return null;
  const attrs = {};
  for (let i = 0; i < node.attributes.length; i++) attrs[node.attributes[i].name] = node.attributes[i].value;
  const raw = [];
  for (let i = 0; i < node.childNodes.length; i++) {
    const n = diffXmlNorm(node.childNodes[i]);
    if (n) raw.push(n);
  }
  const hasElem = raw.some(function (k) { return !!k.tag; });
  const kids = hasElem ? raw.filter(function (k) { return !!k.tag; }) : raw;
  return {
    tag: node.tagName,
    attrs: attrs,
    /* 缩进空白不算内容；纯文本按空白折叠比较，避免格式化差异被当成内容变化 */
    text: kids.filter(function (k) { return !k.tag; }).map(function (k) { return k.text; }).join("").replace(/\s+/g, " ").trim(),
    children: kids.filter(function (k) { return !!k.tag; })
  };
}
/* shortcut: 混合内容（文本与元素交错）只保留元素子节点并合并文本, 需按 DOM 顺序逐节点比对时升级 */
function diffXmlSummary(n) {
  const attrs = Object.keys(n.attrs).sort().map(function (k) {
    return " " + k + "=\"" + n.attrs[k] + "\"";
  }).join("");
  if (n.children.length) return "<" + n.tag + attrs + ">";
  return n.text ? "<" + n.tag + attrs + ">" + n.text + "</" + n.tag + ">" : "<" + n.tag + attrs + "/>";
}
function diffXmlKeys(nodes) {
  const count = {};
  return nodes.map(function (n) {
    count[n.tag] = (count[n.tag] || 0) + 1;
    return n.tag + "[" + count[n.tag] + "]";
  });
}
function diffXmlStruct(aText, bText) {
  const docA = new DOMParser().parseFromString(aText, "application/xml");
  const docB = new DOMParser().parseFromString(bText, "application/xml");
  const errA = docA.querySelector("parsererror");
  const errB = docB.querySelector("parsererror");
  if (errA) throw new Error("左侧 XML 解析失败：" + errA.textContent.split("\n")[0].trim());
  if (errB) throw new Error("右侧 XML 解析失败：" + errB.textContent.split("\n")[0].trim());
  if (!docA.documentElement || !docB.documentElement) throw new Error("XML 缺少根元素");
  const out = [];
  function push(path, type, old, now) {
    if (out.length < DIFF_MAX_ENTRIES) out.push({ path: path, type: type, old: old, now: now });
  }
  function walk(x, y, path) {
    if (out.length >= DIFF_MAX_ENTRIES) return;
    if (x.tag !== y.tag) { push(path, "changed", diffXmlSummary(x), diffXmlSummary(y)); return; }
    const keys = Array.from(new Set(Object.keys(x.attrs).concat(Object.keys(y.attrs)))).sort();
    for (const k of keys) {
      const p = path + "/@" + k;
      if (!(k in x.attrs)) push(p, "added", "", y.attrs[k]);
      else if (!(k in y.attrs)) push(p, "removed", x.attrs[k], "");
      else if (x.attrs[k] !== y.attrs[k]) push(p, "changed", x.attrs[k], y.attrs[k]);
    }
    if (x.text !== y.text) push(path + "/#text", "changed", x.text, y.text);
    const ka = diffXmlKeys(x.children);
    const kb = diffXmlKeys(y.children);
    const rows = diffLcsRows(ka, kb);
    for (const r of rows) {
      const p = path + "/" + (r.li >= 0 ? ka[r.li] : kb[r.ri]);
      if (r.kind === "same") walk(x.children[r.li], y.children[r.ri], p);
      else if (r.kind === "del") push(p, "removed", diffXmlSummary(x.children[r.li]), "");
      else push(p, "added", "", diffXmlSummary(y.children[r.ri]));
    }
  }
  walk(diffXmlNorm(docA.documentElement), diffXmlNorm(docB.documentElement), "/" + docA.documentElement.tagName);
  return out;
}

function diffEntriesToRows(entries) {
  const rows = [];
  for (const e of entries) {
    if (e.type !== "added") rows.push({ kind: "del", leftNum: null, rightNum: null, left: e.path + ": " + diffJsonShow(e.old), right: "" });
    if (e.type !== "removed") rows.push({ kind: "add", leftNum: null, rightNum: null, left: "", right: e.path + ": " + diffJsonShow(e.now) });
  }
  return rows;
}
function diffRowsToPlain(rows) {
  return rows.map(function (r) {
    const txt = r.kind === "del" ? r.left : r.kind === "add" ? r.right : r.left;
    return (r.kind === "del" ? "- " : r.kind === "add" ? "+ " : "  ") + txt;
  }).join("\n");
}

/* ============ 面板 ============ */
function diffDetectMode(left, right) {
  try { JSON.parse(left); JSON.parse(right); return "json"; } catch (e) { /* 不是成对 JSON，继续试 XML */ }
  const docA = new DOMParser().parseFromString(left, "application/xml");
  const docB = new DOMParser().parseFromString(right, "application/xml");
  if (!docA.querySelector("parsererror") && !docB.querySelector("parsererror") &&
      docA.documentElement && docB.documentElement) return "xml";
  return "text";
}
function diffRender(rows, view) {
  const box = $("diffOut");
  box.textContent = "";
  if (!rows.length) return;
  const frag = document.createDocumentFragment();
  for (const r of rows) {
    const row = document.createElement("div");
    row.className = "diff-row diff-" + r.kind;
    if (view === "split") {
      const left = document.createElement("div");
      left.className = "diff-cell";
      const ln = document.createElement("span");
      ln.className = "diff-ln";
      ln.textContent = r.leftNum == null ? "" : r.leftNum;
      const lt = document.createElement("span");
      lt.className = "diff-tx";
      lt.textContent = r.left;
      left.append(ln, lt);
      const right = document.createElement("div");
      right.className = "diff-cell";
      const rn = document.createElement("span");
      rn.className = "diff-ln";
      rn.textContent = r.rightNum == null ? "" : r.rightNum;
      const rt = document.createElement("span");
      rt.className = "diff-tx";
      rt.textContent = r.right;
      right.append(rn, rt);
      row.append(left, right);
    } else {
      const mk = document.createElement("span");
      mk.className = "diff-mk";
      mk.textContent = r.kind === "del" ? "-" : r.kind === "add" ? "+" : " ";
      const ln = document.createElement("span");
      ln.className = "diff-ln";
      ln.textContent = r.leftNum == null ? (r.rightNum == null ? "" : r.rightNum) : r.leftNum;
      const tx = document.createElement("span");
      tx.className = "diff-tx";
      tx.textContent = r.kind === "del" ? r.left : r.kind === "add" ? r.right : r.left;
      row.append(mk, ln, tx);
    }
    frag.appendChild(row);
  }
  box.appendChild(frag);
}
function diffSetView(view) {
  diffLastView = view;
  $("diffViewSplit").classList.toggle("active", view === "split");
  $("diffViewSplit").setAttribute("aria-pressed", view === "split" ? "true" : "false");
  $("diffViewUnified").classList.toggle("active", view === "unified");
  $("diffViewUnified").setAttribute("aria-pressed", view === "unified" ? "true" : "false");
  $("diffOut").classList.toggle("unified", view === "unified");
  if (diffLastRows.length) diffRender(diffLastRows, view);
}
function diffClearOut() {
  diffLastRows = [];
  diffLastPlain = "";
  $("diffOut").textContent = "";
  $("diffStats").textContent = "";
}
function diffUpdateCount() {
  const l = $("diffLeft").value;
  const r = $("diffRight").value;
  $("diffLeftCount").textContent = l ? l.length + " 字符" : "";
  $("diffRightCount").textContent = r ? r.length + " 字符" : "";
  const mode = $("diffMode").value;
  const structured = mode === "json" || mode === "xml";
  $("diffIgnoreSpace").disabled = structured;
  $("diffIgnoreCase").disabled = structured;
}
function doDiffRun() {
  const leftText = $("diffLeft").value;
  const rightText = $("diffRight").value;
  if (!leftText && !rightText) { setStatus("idle", "请在左右两栏填入要对比的内容"); return; }
  const selected = $("diffMode").value;
  const kind = diffDetectMode(leftText, rightText);
  const mode = selected === "auto" ? (kind === "text" ? "text" : kind) : selected;
  let rows = [];
  try {
    if (mode === "json") {
      rows = diffEntriesToRows(diffJsonStruct(JSON.parse(leftText || "null"), JSON.parse(rightText || "null")));
    } else if (mode === "xml") {
      rows = diffEntriesToRows(diffXmlStruct(leftText, rightText));
    } else if (mode === "value") {
      let a, b;
      if (kind === "json") {
        a = diffJsonValueLines(leftText);
        b = diffJsonValueLines(rightText);
      } else if (kind === "xml") {
        a = diffXmlValueLines(leftText);
        b = diffXmlValueLines(rightText);
      } else {
        a = diffSplitLines(leftText);
        b = diffSplitLines(rightText);
      }
      if (a.length > DIFF_MAX_LINES || b.length > DIFF_MAX_LINES) {
        throw new Error("单侧超过 " + DIFF_MAX_LINES + " 个值 / 行，请缩小对比范围或拆分文件");
      }
      rows = diffLcsRows(a, b, {
        ignoreSpace: $("diffIgnoreSpace").checked,
        ignoreCase: $("diffIgnoreCase").checked
      });
    } else {
      const a = diffSplitLines(leftText);
      const b = diffSplitLines(rightText);
      if (a.length > DIFF_MAX_LINES || b.length > DIFF_MAX_LINES) {
        throw new Error("单侧超过 " + DIFF_MAX_LINES + " 行，请缩小对比范围或拆分文件");
      }
      rows = diffLcsRows(a, b, {
        ignoreSpace: $("diffIgnoreSpace").checked,
        ignoreCase: $("diffIgnoreCase").checked
      });
    }
  } catch (e) {
    diffClearOut();
    setStatus("err", "对比失败：" + e.message + (mode === "json" || mode === "xml" ? "；可改选「纯文本」或「所有值」" : ""));
    return;
  }
  let added = 0, removed = 0, same = 0;
  for (const r of rows) {
    if (r.kind === "add") added++;
    else if (r.kind === "del") removed++;
    else same++;
  }
  diffLastRows = rows;
  diffLastPlain = diffRowsToPlain(rows);
  diffRender(rows, diffLastView);
  $("diffStats").textContent = "+" + added + " 新增 · -" + removed + " 删除 · = " + same + " 相同";
  const label = mode === "json" ? "JSON 结构"
    : mode === "xml" ? "XML 结构"
    : mode === "value" ? (kind === "json" ? "JSON 所有值" : kind === "xml" ? "XML 所有值" : "逐行所有值")
    : "逐行";
  setStatus("ok",
    added || removed
      ? "✓ 对比完成（" + label + "）：+" + added + " 新增 · -" + removed + " 删除"
      : "✓ 两份内容一致（" + label + "）");
}
function diffCopyResult() {
  if (!diffLastPlain) { setStatus("idle", "没有可复制的结果"); return; }
  copyText(diffLastPlain, "✓ 已复制差异结果");
}
function diffSaveResult() {
  if (!diffLastPlain) { setStatus("idle", "没有可下载的结果"); return; }
  const blob = new Blob([diffLastPlain + "\n"], { type: "text/plain;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "diff.txt";
  a.click();
  URL.revokeObjectURL(a.href);
  setStatus("ok", "✓ 已下载差异结果");
}
function diffLoadFile(side, f) {
  if (!f) return;
  const reader = new FileReader();
  reader.onload = function () {
    $(side === "left" ? "diffLeft" : "diffRight").value = reader.result;
    diffUpdateCount();
    diffClearOut();
    setStatus("ok", "✓ 已载入" + (side === "left" ? "左侧" : "右侧") + "文件「" + f.name + "」");
  };
  reader.onerror = function () { setStatus("err", "读取文件「" + f.name + "」失败"); };
  reader.readAsText(f);
}
function diffFillSample() {
  $("diffLeft").value = DIFF_SAMPLE_LEFT;
  $("diffRight").value = DIFF_SAMPLE_RIGHT;
  diffUpdateCount();
  diffClearOut();
  setStatus("idle", "已填入示例，点「对比」查看差异；切「JSON 结构 / XML 结构」可看路径差异");
}
function diffClearAll() {
  $("diffLeft").value = "";
  $("diffRight").value = "";
  diffUpdateCount();
  diffClearOut();
  setStatus("idle", "已清空");
}
