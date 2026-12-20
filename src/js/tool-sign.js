/* Itemify · tool-sign
 * 工具：签名与验签（HMAC-SHA256/512、RSASSA-PKCS1-v1_5、RSA-PSS、ECDSA P-256/384/521）
 * 参考 Ctool packages/ctool-core/src/tools/sign；改用原生 crypto.subtle，零依赖 */
"use strict";

/* ============ 工具：签名 / 验签 ============ */
let signDir = "sign";

function signIsHmac(kind) { return kind.indexOf("HMAC") === 0; }
function signCurve(kind) { return kind.split(":")[1]; }
// ECDSA 的摘要强度跟随曲线，P-256→SHA-256 是通行搭配
function signEcHash(curve) {
  if (curve === "P-384") return "SHA-384";
  if (curve === "P-521") return "SHA-512";
  return "SHA-256";
}
function signAlgoParam(kind) {
  if (signIsHmac(kind)) return { name: "HMAC" };
  if (kind.indexOf("ECDSA") === 0) return { name: "ECDSA", hash: { name: signEcHash(signCurve(kind)) } };
  if (kind === "RSA-PSS") return { name: "RSA-PSS", saltLength: 32 };
  return { name: "RSASSA-PKCS1-v1_5" };
}
async function signImportKey(kind, secret, isPrivate) {
  if (signIsHmac(kind)) {
    const hash = kind === "HMAC-SHA512" ? "SHA-512" : "SHA-256";
    return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: hash }, false, ["sign", "verify"]);
  }
  if (kind.indexOf("ECDSA") === 0) {
    const algo = { name: "ECDSA", namedCurve: signCurve(kind) };
    const k = pemToBytes(secret);
    return isPrivate
      ? crypto.subtle.importKey("pkcs8", k.bytes, algo, true, ["sign"])
      : crypto.subtle.importKey("spki", k.bytes, algo, true, ["verify"]);
  }
  return isPrivate ? rsaImportPrivate(secret, kind) : rsaImportPublic(secret, kind);
}
function signKeyHint(kind) {
  return signIsHmac(kind) ? "共享密钥（任意文本）" : "私钥 PEM";
}
function signUpdateHint() {
  const kind = $("signAlgo").value;
  $("signKeyLabel").textContent = signKeyHint(kind);
  $("signKey").placeholder = signIsHmac(kind) ? "输入双方约定的共享密钥…" : "-----BEGIN PRIVATE KEY-----";
  $("verifyKeyLabel").textContent = signIsHmac(kind) ? "共享密钥（任意文本）" : "公钥 PEM";
  $("verifyKey").placeholder = signIsHmac(kind) ? "输入与签名方一致的密钥…" : "-----BEGIN PUBLIC KEY-----";
}
async function doSign() {
  const kind = $("signAlgo").value;
  const secret = $("signKey").value.trim();
  const data = $("signInput").value;
  if (!secret) { setStatus("err", "请输入" + signKeyHint(kind)); return; }
  if (!data) { setStatus("idle", "请输入待签内容"); return; }
  setStatus("idle", "签名中…");
  try {
    const key = await signImportKey(kind, secret, true);
    const sig = await crypto.subtle.sign(signAlgoParam(kind), key, new TextEncoder().encode(data));
    $("signOut").textContent = bytesToB64(sig);
    setStatus("ok", "✓ 已签名（" + sig.byteLength + " 字节，Base64）");
  } catch (e) {
    $("signOut").textContent = "";
    setStatus("err", cryptoErr("签名失败", e));
  }
}
async function doVerify() {
  const kind = $("signAlgo").value;
  const secret = $("verifyKey").value.trim();
  const data = $("verifyInput").value;
  const sigB64 = $("verifySig").value.trim();
  if (!secret) { setStatus("err", "请输入" + (signIsHmac(kind) ? "共享密钥" : "公钥 PEM")); return; }
  if (!sigB64) { setStatus("idle", "请输入签名（Base64）"); return; }
  setStatus("idle", "验签中…");
  try {
    const key = await signImportKey(kind, secret, false);
    const pass = await crypto.subtle.verify(signAlgoParam(kind), key, b64ToBytes(sigB64), new TextEncoder().encode(data));
    $("verifyOut").textContent = pass ? "✓ 验签通过：签名有效" : "✗ 验签不通过：签名与内容或密钥不匹配";
    setStatus(pass ? "ok" : "err", pass ? "✓ 验签通过" : "✗ 验签不通过");
  } catch (e) {
    $("verifyOut").textContent = "";
    setStatus("err", cryptoErr("验签失败", e));
  }
}
function signSetDir(d) {
  signDir = d;
  $("signSignTab").classList.toggle("active", d === "sign");
  $("signVerifyTab").classList.toggle("active", d === "verify");
  $("signSignPane").classList.toggle("active", d === "sign");
  $("signVerifyPane").classList.toggle("active", d === "verify");
  setStatus("idle", "等待操作…");
}
