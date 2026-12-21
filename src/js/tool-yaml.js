/* Itemify · tool-yaml
 * YAML 格式化 / 压缩 / 校验（纯本地、零依赖）：
 *   格式化 = 按原相对层级重排缩进（注释、块文本 | / >、跨行流式集合保持内容）
 *   压缩   = 基础：去注释 + 去空行 + 去行尾空白（块文本内容保持原样）
 *   校验   = 基础结构：Tab 缩进 / 引号闭合 / [] {} 括号平衡 */
"use strict";

const YAML_SAMPLE = [
  "# 示例：部署配置",
  "app:",
  "    name: demo",
  "    replicas: 3",
  "    env:",
  "        DEBUG: true",
  "        TIMEZONE: Asia/Shanghai",
  "    ports:",
  "        - \"8080:80\"",
  "        - \"443:443\"",
  "    note: |",
  "        hello",
  "            indented line stays",
  "    script: [step1, step2]"
].join("\n");

function yamlIndentUnit() { return $("yamlIndent").value === "4" ? "    " : "  "; }

/* 去掉行尾注释：返回 { code, comment }；引号内的 # 不算注释 */
function yamlSplitComment(line) {
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (q === '"' && ch === "\\") { i++; continue; }
      if (ch === q) q = null;
      continue;
    }
    if (ch === '"' || ch === "'") { q = ch; continue; }
    if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]))) {
      return { code: line.slice(0, i).replace(/\s+$/, ""), comment: line.slice(i) };
    }
  }
  return { code: line.replace(/\s+$/, ""), comment: "" };
}
/* 行末是块标量引导符（| 或 >，可带 + - 与缩进数字）；被引号包住的不算 */
function yamlIsBlockStart(codeTrim) {
  return /[|>][+-]?\d*$/.test(codeTrim) && !/["']$/.test(codeTrim);
}

/* 基础校验：返回 null 或错误描述 */
function yamlValidateText(text) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let flowDepth = 0;
  let quote = null;
  let blockIndent = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const ln = i + 1;
    if (blockIndent >= 0) {
      if (line.trim() === "") continue;
      const ind = line.match(/^ */)[0].length;
      if (ind > blockIndent) continue;
      blockIndent = -1;
    }
    if (/^ *\t/.test(line)) return "第 " + ln + " 行：缩进里不能用 Tab（YAML 规定缩进只能用空格）";
    const code = yamlSplitComment(line).code;
    if (!code.trim()) continue;
    for (let j = 0; j < code.length; j++) {
      const ch = code[j];
      if (quote) {
        if (quote === '"' && ch === "\\") { j++; continue; }
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === "[" || ch === "{") flowDepth++;
      else if (ch === "]" || ch === "}") {
        flowDepth--;
        if (flowDepth < 0) return "第 " + ln + " 行：括号 '" + ch + "' 多了一个";
      }
    }
    if (flowDepth === 0 && yamlIsBlockStart(code.trim())) blockIndent = code.match(/^ */)[0].length;
  }
  if (quote) return "引号未闭合：" + quote;
  if (flowDepth > 0) return "流式括号未闭合：还差 " + flowDepth + " 个 ] / }";
  return null;
}

function yamlFormatText(text, unit) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  const stack = []; // 原缩进值 → 归一化层级：遇到更深的原缩进 = 新的一层
  let flowDepth = 0;
  let flowDelta = 0;
  let block = null; // { orig, base, min, rows }
  const pad = function (level) { return unit.repeat(Math.max(0, level)); };
  function flushBlock() {
    if (!block) return;
    const shift = (block.base + 1) * unit.length - block.min;
    for (const r of block.rows) {
      if (r.trim() === "") { out.push(""); continue; }
      const ind = r.match(/^ */)[0].length + shift;
      out.push(" ".repeat(Math.max(0, ind)) + r.trim());
    }
    block = null;
  }
  function normLevel(orig) {
    while (stack.length && orig < stack[stack.length - 1].orig) stack.pop();
    if (!stack.length) { stack.push({ orig: orig, norm: 0 }); return 0; }
    const top = stack[stack.length - 1];
    if (orig === top.orig) return top.norm;
    stack.push({ orig: orig, norm: top.norm + 1 });
    return top.norm + 1;
  }
  function scanFlow(code) {
    let q = null;
    for (let i = 0; i < code.length; i++) {
      const ch = code[i];
      if (q) { if (q === '"' && ch === "\\") { i++; continue; } if (ch === q) q = null; continue; }
      if (ch === '"' || ch === "'") { q = ch; continue; }
      if (ch === "[" || ch === "{") flowDepth++;
      else if (ch === "]" || ch === "}") flowDepth = Math.max(0, flowDepth - 1);
    }
  }
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (block) {
      const ind = raw.match(/^ */)[0].length;
      if (trimmed === "" || ind > block.orig) {
        block.rows.push(raw);
        if (trimmed !== "" && (block.min === null || ind < block.min)) block.min = ind;
        continue;
      }
      flushBlock();
    }
    if (trimmed === "") { out.push(""); continue; }
    if (flowDepth > 0) {
      /* 跨行流式集合：内容保持原样，只按首行的缩进差整体平移 */
      const ind = raw.match(/^ */)[0].length + flowDelta;
      out.push(" ".repeat(Math.max(0, ind)) + trimmed);
      scanFlow(raw);
      continue;
    }
    if (/^(---|\.\.\.)(\s|$)/.test(trimmed) || /^%/.test(trimmed)) {
      out.push(trimmed);
      stack.length = 0;
      continue;
    }
    const origIndent = raw.match(/^ */)[0].length;
    const lvl = normLevel(origIndent);
    out.push(pad(lvl) + trimmed);
    const codeTrim = yamlSplitComment(raw).code.trim();
    if (yamlIsBlockStart(codeTrim)) {
      block = { orig: origIndent, base: lvl, min: null, rows: [] };
      continue;
    }
    scanFlow(raw);
    if (flowDepth > 0) flowDelta = pad(lvl).length - origIndent;
  }
  flushBlock();
  while (out.length && out[out.length - 1] === "") out.pop();
  return out.join("\n") + "\n";
}

function yamlMinifyText(text) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let blockOrig = -1;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (blockOrig >= 0) {
      const ind = raw.match(/^ */)[0].length;
      if (trimmed === "") continue;
      if (ind > blockOrig) { out.push(raw.replace(/\s+$/, "")); continue; }
      blockOrig = -1;
    }
    if (trimmed === "") continue;
    if (/^\s*#/.test(raw)) continue;
    const code = yamlSplitComment(raw).code;
    if (!code.trim()) continue;
    out.push(code.replace(/\s+$/, ""));
    if (yamlIsBlockStart(code.trim())) blockOrig = raw.match(/^ */)[0].length;
  }
  return out.join("\n") + "\n";
}

/* ============ 面板 ============ */
let yamlLastOut = "";
function yamlClearOut() { yamlLastOut = ""; $("yamlOut").textContent = ""; }
function yamlUpdateCount() {
  const el = $("yamlInCount");
  if (!el) return;
  const v = $("yamlInput").value;
  el.textContent = v ? v.length + " 字符" : "";
}
function yamlRun(mode) {
  const text = $("yamlInput").value;
  if (!text.trim()) { setStatus("idle", "请输入 YAML 内容"); return; }
  const err = yamlValidateText(text);
  if (err) { yamlClearOut(); setStatus("err", "YAML 错误：" + err); return; }
  if (mode === "validate") { setStatus("ok", "✓ YAML 基础校验通过（Tab 缩进 / 引号 / 括号）"); return; }
  const res = mode === "minify" ? yamlMinifyText(text) : yamlFormatText(text, yamlIndentUnit());
  yamlLastOut = res;
  $("yamlOut").textContent = res;
  setStatus("ok", mode === "minify" ? "✓ 已压缩（基础：去注释+去空行）" : "✓ 已格式化");
}
function doYamlFormat() { yamlRun("format"); }
function doYamlMinify() { yamlRun("minify"); }
function doYamlValidate() { yamlRun("validate"); }
function yamlCopyResult() {
  if (!yamlLastOut) { setStatus("idle", "没有可复制的结果"); return; }
  copyText(yamlLastOut, "✓ 已复制结果");
}
function yamlSaveResult() {
  if (!yamlLastOut) { setStatus("idle", "没有可下载的结果"); return; }
  const blob = new Blob([yamlLastOut], { type: "text/yaml" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "formatted.yaml";
  a.click();
  URL.revokeObjectURL(a.href);
  setStatus("ok", "✓ 已下载 YAML 结果");
}
function yamlFillSample() {
  $("yamlInput").value = YAML_SAMPLE;
  yamlUpdateCount();
  yamlClearOut();
  setStatus("idle", "已填入示例，点「格式化」查看效果");
}
function yamlClearAll() {
  $("yamlInput").value = "";
  yamlUpdateCount();
  yamlClearOut();
  setStatus("idle", "已清空");
}
