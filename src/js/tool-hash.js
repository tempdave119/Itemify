/* Itemify · tool-hash
 * 工具：哈希摘要（MD5 / SHA-1 / SHA-256 / SHA-384 / SHA-512）
 * 参考 Ctool packages/ctool-core/src/tools/hash；SHA 系列用原生 crypto.subtle，MD5 复用 tool-md5.js 的纯 JS 实现，零依赖 */
"use strict";

/* ============ 工具：Hash ============ */
let hashLastResult = "";
const HASH_ALGOS = ["MD5", "SHA-1", "SHA-256", "SHA-384", "SHA-512"];
const HASH_SUBTLE = { "SHA-1": "SHA-1", "SHA-256": "SHA-256", "SHA-384": "SHA-384", "SHA-512": "SHA-512" };

function bufToHex(buf) {
  return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
}
async function hashOne(algo, text) {
  if (algo === "MD5") return md5(text);
  const buf = await crypto.subtle.digest(HASH_SUBTLE[algo], new TextEncoder().encode(text));
  return bufToHex(buf);
}
async function doHash() {
  const txt = $("hashInput").value;
  if (!txt) { setStatus("idle", "请输入内容"); return; }
  const out = $("hashOut");
  out.innerHTML = "";
  setStatus("idle", "计算中…");
  try {
    const rows = [];
    for (const algo of HASH_ALGOS) rows.push([algo, await hashOne(algo, txt)]);
    hashLastResult = rows.map(function (r) { return r[0] + ": " + r[1]; }).join("\n");
    out.innerHTML = rows.map(function (r) { return ipRow(r[0], r[1], true); }).join("");
    setStatus("ok", "✓ 已完成 " + rows.length + " 种摘要");
  } catch (e) {
    out.innerHTML = "";
    setStatus("err", "计算失败：" + (e && e.message ? e.message : e));
  }
}
