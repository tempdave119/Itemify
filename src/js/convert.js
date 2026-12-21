/* Itemify · convert
 * XML ⇄ JSON 互转
 * 迁移自 archive/legacy-2026-08-12/Codeify.html 原第 1126-1212 行，逻辑未做改动 */
"use strict";

/* ============ XML⇄JSON 互转（步骤①，零依赖） ============ */
function attrsToObj(el) {
  const o = {};
  for (const a of el.attributes) o[a.name] = a.value;
  return o;
}
function xmlElementToJson(el) {
  const hasAttrs = el.attributes.length > 0;
  const childEls = Array.from(el.childNodes).filter(n => n.nodeType === 1);
  const textNodes = Array.from(el.childNodes).filter(n => n.nodeType === 3 && n.nodeValue.trim() !== "");
  if (childEls.length === 0) {
    const txt = textNodes.map(n => n.nodeValue).join("").trim();
    if (!hasAttrs) return txt === "" ? "" : txt;
    const o = { "@attributes": attrsToObj(el) };
    if (txt !== "") o["#text"] = txt;
    return o;
  }
  const obj = hasAttrs ? { "@attributes": attrsToObj(el) } : {};
  const groups = {};
  for (const c of childEls) {
    const name = c.nodeName;
    (groups[name] = groups[name] || []).push(xmlElementToJson(c));
  }
  for (const name in groups) {
    obj[name] = groups[name].length > 1 ? groups[name] : groups[name][0];
  }
  if (textNodes.length > 0) {
    const txt = textNodes.map(n => n.nodeValue).join("").trim();
    if (txt !== "") obj["#text"] = txt;
  }
  return obj;
}
function doConvertXml2Json() {
  const raw = input.value;
  if (!raw.trim()) { setStatus("idle", "请输入 XML 内容"); return; }
  const pre = xmlUnwrapQuoted(raw);
  const text = pre.text;
  const { doc, error } = parseXML(text);
  if (error) { setStatus("err", "XML 错误：" + cleanError(error)); clearOutput(); return; }
  // 用根元素名作为顶层键，保证 JSON → XML 往返能还原根标签名
  const obj = {};
  obj[doc.documentElement.nodeName] = xmlElementToJson(doc.documentElement);
  const unit = INDENT_MAP[$("indent").value] || "    ";
  const result = JSON.stringify(obj, null, unit);
  renderText(result, highlightJSON(result));
  setStatus("ok", "✓ XML → JSON 转换完成" + (pre.unwrapped ? '（已自动还原外层双引号与 "" 转义）' : ""));
}
// JSON → XML（约定：@attributes 渲染为属性，#text 渲染为文本节点；单键对象以该键为根，多键包裹 <root>）
function doConvertJson2Xml() {
  const text = input.value;
  if (!text.trim()) { setStatus("idle", "请输入 JSON 内容"); return; }
  let obj;
  try { obj = JSON.parse(text); }
  catch (e) { setStatus("err", "JSON 错误：" + jsonErrorToLineCol(text, e.message)); clearOutput(); return; }
  if (obj === null || typeof obj !== "object") {
    setStatus("err", "JSON 顶层必须是对象（用于生成 XML 根元素）"); clearOutput(); return;
  }
  const indentUnit = INDENT_MAP[$("indent").value] || "    ";
  const lines = [];
  function walk(name, value, depth) {
    const pad = indentUnit.repeat(depth);
    if (value === null || value === undefined) { lines.push(pad + "<" + name + "/>"); return; }
    if (typeof value !== "object") { lines.push(pad + "<" + name + ">" + escapeText(String(value)) + "</" + name + ">"); return; }
    if (Array.isArray(value)) { value.forEach(item => walk(name, item, depth)); return; }
    let open = pad + "<" + name;
    const attrs = value["@attributes"];
    if (attrs && typeof attrs === "object") {
      for (const k in attrs) open += " " + k + '="' + escapeAttr(String(attrs[k])) + '"';
    }
    const childKeys = Object.keys(value).filter(k => k !== "@attributes" && k !== "#text");
    const hasText = "#text" in value;
    if (childKeys.length === 0 && !hasText) { lines.push(open + "></" + name + ">"); return; }
    if (childKeys.length === 0 && hasText) { lines.push(open + ">" + escapeText(String(value["#text"])) + "</" + name + ">"); return; }
    lines.push(open + ">");
    if (hasText) lines.push(indentUnit.repeat(depth + 1) + escapeText(String(value["#text"])));
    for (const k of childKeys) walk(k, value[k], depth + 1);
    lines.push(pad + "</" + name + ">");
  }
  const keys = Object.keys(obj);
  if (keys.length === 1) walk(keys[0], obj[keys[0]], 0);
  else walk("root", obj, 0);
  const result = lines.join("\n") + "\n";
  renderText(result, escapeHtmlLight(result));
  setStatus("ok", "✓ JSON → XML 转换完成" + (keys.length === 1 ? "" : "（多根已包裹为 <root>）"));
}
function doConvert() {
  if (convertMode === "xml2json") return doConvertXml2Json();
  return doConvertJson2Xml();
}
