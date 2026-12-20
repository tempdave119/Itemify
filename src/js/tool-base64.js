/* Itemify · tool-base64
 * 工具：Base64 编解码
 * 迁移自 archive/legacy-2026-08-12/Codeify.html 原第 1476-1517 行，逻辑未做改动 */
"use strict";

/* ============ 工具：Base64 ============ */
let b64Dir = "enc";
function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  const std = btoa(bin);
  return $("b64UrlSafe").checked ? b64ToUrlSafe(std) : std;
}
function b64ToUrlSafe(s) {
  return s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64FromUrlSafe(s) {
  let t = s.replace(/-/g, "+").replace(/_/g, "/");
  while (t.length % 4 !== 0) t += "=";
  return t;
}
function base64ToUtf8(b64) {
  let clean = b64.replace(/\s+/g, "");
  // Base64 字符集不含 %，出现 %XX 说明是从 URL 参数里复制出来的，先还原
  if (clean.indexOf("%") > -1) {
    try { clean = decodeURIComponent(clean); } catch (e) { /* 还原不了就按原样继续 */ }
  }
  // 还原后可能带出 %0A 之类的换行，atob 不接受空白，需再清一次
  clean = clean.replace(/\s+/g, "");
  const bin = atob(b64FromUrlSafe(clean));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
function doB64() {
  const txt = $("b64Input").value;
  if (!txt.trim()) { setStatus("idle", "请输入内容"); return; }
  try {
    if (b64Dir === "enc") {
      $("b64Out").textContent = utf8ToBase64(txt);
      setStatus("ok", "✓ 已编码（UTF-8 安全" + ($("b64UrlSafe").checked ? " · URL-safe" : "") + "）");
    } else {
      $("b64Out").textContent = base64ToUtf8(txt);
      setStatus("ok", "✓ 已解码");
    }
  } catch (e) {
    setStatus("err", b64Dir === "enc" ? ("编码失败：" + e.message) : "Base64 解码失败：不是合法的 Base64 字符串");
    $("b64Out").textContent = "";
  }
}
function b64SetDir(d) {
  b64Dir = d;
  $("b64Enc").classList.toggle("active", d === "enc");
  $("b64Dec").classList.toggle("active", d === "dec");
  $("b64InLabel").textContent = d === "enc" ? "输入（待编码文本）" : "输入（Base64 文本）";
  $("b64Input").placeholder = d === "enc" ? "在此粘贴要编码的文本…" : "在此粘贴 Base64 文本…";
  setStatus("idle", "等待操作…");
}
