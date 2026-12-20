/* Itemify · tool-encoding
 * 工具：URL 编解码
 * 参考 Ctool packages/ctool-core/src/tools/url 的两种编码模式；编码规则用原生 API 复刻，未引 strict-uri-encode */
"use strict";

/* ============ 工具：URL 编解码 ============ */
let ueDir = "enc";
let ueMode = "standard";

// 原生 encodeURIComponent 会放过 !'()*，与 strict-uri-encode 的差别就在这些字符
function ueEncodeStandard(s) {
  return encodeURIComponent(s).replace(/[!'()*]/g, function (c) {
    return "%" + c.charCodeAt(0).toString(16).toUpperCase();
  });
}
// 全字符编码：连字母数字也转成 %XX；多字节字符由 encodeURIComponent 自然产生多个 %XX
function ueEncodeAll(s) {
  return Array.from(s).map(function (ch) {
    const enc = encodeURIComponent(ch);
    if (enc.charAt(0) === "%") return enc;
    return "%" + ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0");
  }).join("");
}
function ueDecode(s) {
  try { return decodeURIComponent(s); }
  catch (e) { throw new Error("不是合法的 URL 编码串（存在非法 % 转义）"); }
}
function doUrlEnc() {
  const txt = $("ueInput").value;
  if (!txt) { setStatus("idle", "请输入内容"); return; }
  try {
    if (ueDir === "enc") {
      $("ueOut").textContent = ueMode === "all" ? ueEncodeAll(txt) : ueEncodeStandard(txt);
      setStatus("ok", "✓ 已编码（" + (ueMode === "all" ? "全字符" : "标准") + "）");
    } else {
      $("ueOut").textContent = ueDecode(txt.replace(/\s+/g, ""));
      setStatus("ok", "✓ 已解码");
    }
  } catch (e) {
    $("ueOut").textContent = "";
    setStatus("err", (ueDir === "enc" ? "编码失败：" : "") + e.message);
  }
}
function ueSetDir(d) {
  ueDir = d;
  $("ueEnc").classList.toggle("active", d === "enc");
  $("ueDec").classList.toggle("active", d === "dec");
  $("ueModeField").style.display = d === "enc" ? "" : "none";
  $("ueInLabel").textContent = d === "enc" ? "输入（待编码文本）" : "输入（URL 编码串）";
  $("ueInput").placeholder = d === "enc" ? "在此粘贴要编码的文本…" : "在此粘贴 URL 编码串…";
  setStatus("idle", "等待操作…");
}
function ueSetMode(m) {
  ueMode = m;
  setStatus("idle", "等待操作…");
}
