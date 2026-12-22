/* Itemify · dispatch
 * 格式化/压缩/校验分发、格式切换与文件读写
 * 迁移自 archive/legacy-2026-08-12/Codeify.html 原第 1214-1248、1253-1338 行，逻辑未做改动 */
"use strict";

/* ============ 分发 ============ */
function doFormat() {
  switch (currentFormat) {
    case "xml": return doFormatXML();
    case "json": return doFormatJSON();
    case "css": return doFormatCSS();
    case "html": return doFormatHTML();
    case "convert": return doConvert();
  }
}
function doMinify() {
  switch (currentFormat) {
    case "xml": return doMinifyXML();
    case "json": return doMinifyJSON();
    case "css": return doMinifyCSS();
    case "html": return doMinifyHTML();
  }
}
function doValidate() {
  switch (currentFormat) {
    case "xml": return doValidateXML();
    case "json": return doValidateJSON();
    case "css": return doValidateCSS();
    case "html": return doValidateHTML();
  }
}

/* ============ 格式切换 / 文件 ============ */
const LABELS = {
  xml: "输入（原始 XML）", json: "输入（原始 JSON）", css: "输入（原始 CSS）",
  html: "输入（原始 HTML）", convert: "输入（XML 或 JSON）"
};
const FMT_META = {
  xml: ["XML", "美化 · 压缩 · 校验 · 可折叠树视图"],
  json: ["JSON", "美化 · 压缩 · 校验 · 高亮"],
  css: ["CSS", "美化 · 压缩 · 基础校验"],
  html: ["HTML", "美化 · 压缩（DOMParser，零依赖）"],
  convert: ["XML⇄JSON", "XML 与 JSON 互转（零依赖）"]
};
const TOOL_FORMATS = new Set(["pw", "b64", "wm", "ipq", "dk", "yaml", "urlenc", "uuid", "rnd", "hash", "rsa", "sign", "qr", "bcrypt", "ipcalc", "ts", "ssh", "mask", "diff"]);
function isTool(fmt) { return TOOL_FORMATS.has(fmt); }
const TOOL_META = {
  pw: ["密码生成", "使用浏览器安全随机数生成高强度随机密码"],
  b64: ["Base64 编解码", "UTF-8 安全的 Base64 编码/解码（零依赖）"],
  md5: ["MD5 编码", "纯 JS 实现的 MD5 摘要（32 位十六进制，零依赖）"],
  ipcalc: ["IP 网络计算器", "IPv4 子网 / 反掩码计算，IPv6 展开压缩、地址范围、PTR 与子网划分（本地，零依赖）"],
  ssh: ["SSH 密钥", "按场景（云效 Codeup · Region 版 / 中心版、GitHub）配置算法、路径、备注、密码短语与 ssh config，生成可直接执行的脚本（本地，零依赖）"],
  ts: ["时间日期", "时间戳 / 时区 / 计算器三个页签：时间戳双向转换（秒 · 毫秒 · 纳秒，可选时区）、常用时区对照、日期加减与相差（本地，零依赖）"],
  wm: ["图片水印", "本地 Canvas 为图片批量加水印，支持多水印叠加，零网络请求"],
  ipq: ["IP 地址查询", "查询 IP 的地理位置与归属（在线请求 get.geojs.io，无需密钥）"],
  dk: ["Docker ↔ Compose", "docker run 命令与 docker-compose.yml 双向转换（本地；run→compose 用引擎，compose→run 零依赖解析）"],
  yaml: ["YAML 格式化", "YAML 格式化 / 压缩 / 校验（按相对层级重排缩进，本地零依赖）"],
  urlenc: ["URL 编解码", "标准 / 全字符两种百分号编码与解码（本地，零依赖）"],
  uuid: ["UUID / ULID", "生成 UUID v4 / v1 / NIL 与 ULID，并可解析出版本、变体、生成时间"],
  rnd: ["随机字符串", "按字符池生成随机串（crypto.getRandomValues + 拒绝采样，无取模偏差）"],
  hash: ["Hash 摘要", "一次算出 MD5 / SHA-1 / SHA-256 / SHA-384 / SHA-512（原生 crypto.subtle + 纯 JS MD5）"],
  rsa: ["RSA 加解密", "生成 RSA 密钥对（PEM），用公钥加密、私钥解密（RSA-OAEP + SHA-256，本地完成）"],
  sign: ["签名 / 验签", "HMAC-SHA256/512、RSA 签名与 RSA-PSS、ECDSA P-256/384/521（原生 crypto.subtle）"],
  qr: ["二维码", "生成二维码并下载 PNG，或上传图片本地解码（引擎 vendor/qrcode.iife.js，无需联网）"],
  bcrypt: ["Bcrypt 哈希", "生成 bcrypt 哈希与校验密码（引擎 vendor/bcrypt.iife.js，本地计算）"],
  mask: ["敏感信息脱敏", "按分类脱敏敏感信息：个人信息 / 网络与基础设施 / 网络设备配置 / 凭证与密钥 / 财务信息（本地正则 + 校验和，零依赖）"],
  diff: ["Diff 对比", "支持自动识别 / 纯文本逐行 / JSON 结构 / XML 结构 / 所有值（含相同行），并排 / 统一视图（本地，零依赖）"]
};
function updateForFormat() {
  $("inLabel").textContent = LABELS[currentFormat] || "输入";
  const meta = FMT_META[currentFormat] || [currentFormat.toUpperCase(), ""];
  $("fmtTitle").textContent = meta[0];
  $("fmtHint").textContent = meta[1];
  input.placeholder = "在此粘贴 " + (currentFormat === "convert" ? "XML 或 JSON" : currentFormat.toUpperCase()) + " 内容…";
  const hasTree = ["xml", "json", "html", "css"].includes(currentFormat);
  $("btnExpandAll").style.display = hasTree ? "" : "none";
  $("btnCollapseAll").style.display = hasTree ? "" : "none";
  const isConvert = currentFormat === "convert";
  $("fmtToolbar").style.display = isConvert ? "none" : "";
  $("convertToolbar").style.display = isConvert ? "" : "none";
  clearOutput();
  setStatus("idle", "等待输入…");
}
function setTab(fmt) {
  document.querySelectorAll(".nav-item").forEach(b => b.classList.toggle("active", b.dataset.fmt === fmt));
  // 导航是「左侧归类 + 右侧功能清单」两级，切到某个功能时让左侧也高亮到它所属的归类
  currentFormat = fmt;
  navHighlight(fmt);
  if (isTool(fmt)) {
    $("formatPanel").style.display = "none";
    $("toolPanel").style.display = "";
    showToolPanel(fmt);
    const m = TOOL_META[fmt] || [fmt.toUpperCase(), ""];
    $("fmtTitle").textContent = m[0];
    $("fmtHint").textContent = m[1];
    setStatus("idle", "等待操作…");
  } else {
    $("toolPanel").style.display = "none";
    $("formatPanel").style.display = "";
    updateForFormat();
  }
}
function showToolPanel(fmt) {
  document.querySelectorAll(".tool-section").forEach(s => s.classList.toggle("active", s.id === "tool-" + fmt));
}
function setDir(d) {
  convertMode = d;
  $("dirXml2Json").classList.toggle("active", d === "xml2json");
  $("dirJson2Xml").classList.toggle("active", d === "json2xml");
  input.placeholder = "在此粘贴 " + (d === "xml2json" ? "XML" : "JSON") + " 内容…";
  $("inLabel").textContent = "输入（" + (d === "xml2json" ? "XML" : "JSON") + "）";
  setStatus("idle", "等待输入…");
}
function saveExt() {
  if (currentFormat === "convert") return convertMode === "xml2json" ? "json" : "xml";
  return ({ json: "json", css: "css", html: "html" })[currentFormat] || "xml";
}
function saveMime() {
  if (currentFormat === "convert") return convertMode === "xml2json" ? "application/json" : "application/xml";
  return ({
    json: "application/json", css: "text/css", html: "text/html"
  })[currentFormat] || "application/xml";
}
function loadFile(f) {
  const ext = (f.name.split(".").pop() || "").toLowerCase();
  if (["json", "css", "xml", "html"].includes(ext)) setTab(ext);
  const reader = new FileReader();
  reader.onload = () => { input.value = reader.result; updateCounts(); doFormat(); };
  reader.readAsText(f);
}
