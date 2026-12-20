/* Itemify · tool-rsa
 * 工具：RSA 密钥对生成与加解密（RSA-OAEP / SHA-256）
 * 参考 Ctool packages/ctool-core/src/tools/encrypt 下的 rsa；改用原生 crypto.subtle，零依赖
 * 附带的 PEM / DER 工具函数供 tool-sign.js 复用 */
"use strict";

/* ============ PEM 与 DER 工具 ============ */
function bytesToB64(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64ToBytes(b64) {
  const bin = atob(String(b64).replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToPem(buf, label) {
  const lines = bytesToB64(buf).match(/.{1,64}/g) || [];
  return "-----BEGIN " + label + "-----\n" + lines.join("\n") + "\n-----END " + label + "-----";
}
function pemToBytes(pem) {
  const m = String(pem).match(/-----BEGIN ([A-Z0-9 ]+)-----\s*([\s\S]*?)\s*-----END \1-----/);
  if (!m) throw new Error("不是合法的 PEM 格式（缺少 BEGIN/END 行）");
  return { label: m[1].trim(), bytes: b64ToBytes(m[2]) };
}
function concatBytes(arrays) {
  let len = 0;
  arrays.forEach(function (a) { len += a.length; });
  const out = new Uint8Array(len);
  let off = 0;
  arrays.forEach(function (a) { out.set(a, off); off += a.length; });
  return out;
}
function derLen(n) {
  if (n < 0x80) return new Uint8Array([n]);
  const b = [];
  let v = n;
  while (v > 0) { b.unshift(v & 0xFF); v >>>= 8; }
  return new Uint8Array([0x80 | b.length].concat(b));
}
function derWrap(tag, content) {
  return concatBytes([new Uint8Array([tag]), derLen(content.length), content]);
}
// rsaEncryption 的对象标识符 + NULL 参数，PKCS#1 转 PKCS#8/SPKI 时复用
const DER_RSA_ALG_ID = new Uint8Array([
  0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00
]);
// Web Crypto 只认 PKCS#8 / SPKI，openssl 老版本导出的 PKCS#1 需要现包一层
function pkcs1ToPkcs8(pkcs1) {
  return derWrap(0x30, concatBytes([new Uint8Array([0x02, 0x01, 0x00]), DER_RSA_ALG_ID, derWrap(0x04, pkcs1)]));
}
function pkcs1PubToSpki(pkcs1Pub) {
  // BIT STRING 的首字节表示未使用位数，这里是 0
  return derWrap(0x30, concatBytes([DER_RSA_ALG_ID, derWrap(0x03, concatBytes([new Uint8Array([0x00]), pkcs1Pub]))]));
}

/* ============ 密钥导入 ============ */
function rsaAlgoSpec(algo) {
  if (algo === "RSA-OAEP") return { name: "RSA-OAEP", hash: "SHA-256" };
  if (algo === "RSA-PSS") return { name: "RSA-PSS", hash: "SHA-256" };
  return { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
}
async function rsaImportPrivate(pem, algo) {
  const k = pemToBytes(pem);
  let bytes = k.bytes;
  if (k.label === "RSA PRIVATE KEY") bytes = pkcs1ToPkcs8(bytes);
  else if (k.label !== "PRIVATE KEY") throw new Error("私钥标签应为 PRIVATE KEY 或 RSA PRIVATE KEY，实际是 " + k.label);
  const usages = algo === "RSA-OAEP" ? ["decrypt"] : ["sign"];
  return crypto.subtle.importKey("pkcs8", bytes, rsaAlgoSpec(algo), true, usages);
}
async function rsaImportPublic(pem, algo) {
  const k = pemToBytes(pem);
  let bytes = k.bytes;
  if (k.label === "RSA PUBLIC KEY") bytes = pkcs1PubToSpki(bytes);
  else if (k.label !== "PUBLIC KEY") throw new Error("公钥标签应为 PUBLIC KEY 或 RSA PUBLIC KEY，实际是 " + k.label);
  const usages = algo === "RSA-OAEP" ? ["encrypt"] : ["verify"];
  return crypto.subtle.importKey("spki", bytes, rsaAlgoSpec(algo), true, usages);
}
function cryptoErr(prefix, e) {
  return prefix + "：" + (e && e.message ? e.message : String(e));
}

/* ============ 工具：RSA ============ */
let rsaDir = "gen";
async function doRsaGen() {
  const bits = parseInt($("rsaBits").value, 10);
  setStatus("idle", "生成中…（" + bits + " 位，位数越大越慢）");
  try {
    const pair = await crypto.subtle.generateKey(
      { name: "RSA-OAEP", modulusLength: bits, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true, ["encrypt", "decrypt"]
    );
    const pk8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
    const spki = await crypto.subtle.exportKey("spki", pair.publicKey);
    $("rsaPrivOut").value = bytesToPem(pk8, "PRIVATE KEY");
    $("rsaPubOut").value = bytesToPem(spki, "PUBLIC KEY");
    setStatus("ok", "✓ 已生成 " + bits + " 位密钥对（私钥 PKCS#8 / 公钥 SPKI，Base64 内为 DER）");
  } catch (e) {
    setStatus("err", cryptoErr("生成失败", e));
  }
}
async function doRsaEncrypt() {
  const pem = $("rsaEncKey").value.trim();
  const txt = $("rsaEncInput").value;
  if (!pem) { setStatus("err", "请粘贴公钥 PEM"); return; }
  if (!txt) { setStatus("idle", "请输入要加密的明文"); return; }
  try {
    const key = await rsaImportPublic(pem, "RSA-OAEP");
    const ct = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, key, new TextEncoder().encode(txt));
    $("rsaEncOut").textContent = bytesToB64(ct);
    setStatus("ok", "✓ 已加密（密文 " + ct.byteLength + " 字节，Base64）");
  } catch (e) {
    $("rsaEncOut").textContent = "";
    setStatus("err", cryptoErr("加密失败", e) + "（RSA-OAEP 单次可加密的明文长度受密钥位数限制，2048 位约 190 字节）");
  }
}
async function doRsaDecrypt() {
  const pem = $("rsaDecKey").value.trim();
  const b64 = $("rsaDecInput").value.trim();
  if (!pem) { setStatus("err", "请粘贴私钥 PEM"); return; }
  if (!b64) { setStatus("idle", "请输入 Base64 密文"); return; }
  try {
    const key = await rsaImportPrivate(pem, "RSA-OAEP");
    const pt = await crypto.subtle.decrypt({ name: "RSA-OAEP" }, key, b64ToBytes(b64));
    $("rsaDecOut").textContent = new TextDecoder().decode(pt);
    setStatus("ok", "✓ 已解密");
  } catch (e) {
    $("rsaDecOut").textContent = "";
    setStatus("err", cryptoErr("解密失败", e) + "（密文或私钥不匹配，密文须是本工具加密出的 Base64）");
  }
}
function rsaSetDir(d) {
  rsaDir = d;
  ["gen", "enc", "dec"].forEach(function (k) {
    $("rsa" + k.charAt(0).toUpperCase() + k.slice(1) + "Tab").classList.toggle("active", k === d);
    $("rsa" + k.charAt(0).toUpperCase() + k.slice(1) + "Pane").classList.toggle("active", k === d);
  });
  setStatus("idle", "等待操作…");
}
