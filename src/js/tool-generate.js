/* Itemify · tool-generate
 * 工具：UUID / ULID 生成与解析、随机字符串
 * 参考 Ctool packages/ctool-core/src/tools/uuid 与 randomString；随机数一律用 crypto.getRandomValues，零依赖 */
"use strict";

/* ============ 工具：UUID / ULID ============ */
// 1582-10-15 到 1970-01-01 的毫秒差，UUID v1 时间戳的纪元
const UUID_EPOCH_OFFSET = 12219292800000n;
const ULID_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/* 生成一律先拿到 16 字节，再由 bytesToUuid / bytesToUlid 按当前选项格式化，
 * 这样「大写 / 连接符 / Uint8 Array」三个开关都作用在同一份字节上 */
function bytesToUuid(bytes, upper, hyphen) {
  let h = Array.from(bytes).map(function (x) { return x.toString(16).padStart(2, "0"); }).join("");
  if (upper) h = h.toUpperCase();
  if (!hyphen) return h;
  return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
}
function bytesToArray(bytes) {
  return "[" + Array.from(bytes).join(", ") + "]";
}
function uuidV4Bytes() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;  // 版本号 4
  b[8] = (b[8] & 0x3f) | 0x80;  // 变体 RFC 4122
  return b;
}
let uuidV1Seq = 0;
function uuidV1Bytes() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  // v1 时间戳是 60 位、100 纳秒为单位，超出 Number 安全范围，必须用 BigInt
  const t = (BigInt(Date.now()) + UUID_EPOCH_OFFSET) * 10000n + BigInt(uuidV1Seq++ % 10000);
  const timeLow = Number(t & 0xFFFFFFFFn);
  const timeMid = Number((t >> 32n) & 0xFFFFn);
  const timeHi = Number((t >> 48n) & 0x0FFFn) | 0x1000;
  b[0] = (timeLow >>> 24) & 0xFF; b[1] = (timeLow >>> 16) & 0xFF;
  b[2] = (timeLow >>> 8) & 0xFF; b[3] = timeLow & 0xFF;
  b[4] = (timeMid >>> 8) & 0xFF; b[5] = timeMid & 0xFF;
  b[6] = (timeHi >>> 8) & 0xFF; b[7] = timeHi & 0xFF;
  b[8] = (b[8] & 0x3f) | 0x80;
  b[10] = b[10] | 0x01;  // 节点非真实 MAC，按规范置 multicast 位
  return b;
}
/* ULID：前 6 字节是 48 位毫秒时间戳，后 10 字节随机，再整体按 Crockford Base32 编成 26 字符 */
function ulidBytes() {
  const b = new Uint8Array(16);
  const t = BigInt(Date.now());
  for (let i = 0; i < 6; i++) b[i] = Number((t >> BigInt((5 - i) * 8)) & 0xFFn);
  const rnd = new Uint8Array(10);
  crypto.getRandomValues(rnd);
  b.set(rnd, 6);
  return b;
}
function bytesToUlid(b) {
  let bits = 0n;
  for (let i = 0; i < 16; i++) bits = (bits << 8n) | BigInt(b[i]);
  let s = "";
  for (let i = 25; i >= 0; i--) s += ULID_ALPHABET[Number((bits >> BigInt(i * 5)) & 31n)];
  return s;
}
/* 输出格式：同一批 id 换一种外壳，不重新生成 */
function renderStructured(list, format) {
  if (format === "json") return JSON.stringify(list, null, 2);
  if (format === "xml") {
    return '<?xml version="1.0" encoding="UTF-8"?>\n<items>\n' +
      list.map(function (x) { return "  <item>" + x + "</item>"; }).join("\n") + "\n</items>";
  }
  if (format === "yaml") return list.map(function (x) { return "- " + x; }).join("\n");
  if (format === "toml") return "items = [" + list.map(function (x) { return '"' + x + '"'; }).join(", ") + "]";
  return list.join("\n");
}
let uuidLastList = [];
let uuidLastKind = "";
function uuidRenderOut() {
  if (!uuidLastList.length) { $("uuidOut").textContent = ""; return; }
  const fmt = $("uuidFormat").value;
  $("uuidOut").textContent = renderStructured(uuidLastList, fmt);
  // 状态栏跟着格式走，切换输出格式时也刷新
  setStatus("ok", "✓ 已生成 " + uuidLastList.length + " 个 " + uuidLastKind + "（" + fmt.toUpperCase() + " 格式）");
}
function doUuidGen() {
  const kind = $("uuidKind").value;
  let count = parseInt($("uuidCount").value, 10);
  if (!(count >= 1 && count <= 500)) { setStatus("err", "数量需在 1-500 之间"); return; }
  if (kind === "nil") count = 1;  // NIL 全 0，只有一个值
  const upper = $("uuidUpper").checked;
  const hyphen = $("uuidHyphen").checked;
  const asBytes = $("uuidBytes").checked;
  const list = [];
  for (let i = 0; i < count; i++) {
    const b = kind === "v1" ? uuidV1Bytes()
      : kind === "nil" ? new Uint8Array(16)
      : kind === "ulid" ? ulidBytes()
      : uuidV4Bytes();
    if (asBytes) list.push(bytesToArray(b));
    else if (kind === "ulid") { const s = bytesToUlid(b); list.push(upper ? s : s.toLowerCase()); }
    else list.push(bytesToUuid(b, upper, hyphen));
  }
  uuidLastList = list;
  uuidLastKind = kind.toUpperCase();
  uuidRenderOut();
}
function uuidVariantName(v) {
  if ((v & 0xC0) === 0x80) return "RFC 4122（标准）";
  if ((v & 0xE0) === 0xC0) return "Microsoft 兼容";
  if ((v & 0xE0) === 0xE0) return "保留（未来定义）";
  return "NCS 向后兼容";
}
function doUuidParse() {
  const raw = $("uuidParseInput").value.trim();
  if (!raw) { setStatus("idle", "请输入要解析的 UUID / ULID"); return; }
  const out = $("uuidParseOut");
  const m = raw.match(/^([0-9a-f]{8})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{12})$/i);
  if (m) {
    const hex = m.slice(1).join("");
    const bytes = [];
    for (let i = 0; i < 16; i++) bytes.push(parseInt(hex.substr(i * 2, 2), 16));
    const version = bytes[6] >> 4;
    const variantByte = bytes[8];
    let html = ipRow("输入", raw, true) + ipRow("版本", "v" + version, false);
    html += ipRow("变体", uuidVariantName(variantByte), false);
    html += ipRow("字节（16 进制）", hex.toUpperCase(), true);
    if (version === 1) {
      const t = (BigInt(bytes[6] & 0x0f) << 56n) | (BigInt(bytes[7]) << 48n)
        | (BigInt(bytes[4]) << 40n) | (BigInt(bytes[5]) << 32n)
        | (BigInt(bytes[0]) << 24n) | (BigInt(bytes[1]) << 16n)
        | (BigInt(bytes[2]) << 8n) | BigInt(bytes[3]);
      const ms = t / 10000n - UUID_EPOCH_OFFSET;
      html += ipRow("生成时间", new Date(Number(ms)).toLocaleString(), false);
    }
    const node = hex.substr(12).toUpperCase().replace(/(.{2})(?=.)/g, "$1:");
    html += ipRow("节点（后 6 字节）", node, true);
    out.innerHTML = html;
    setStatus("ok", "✓ 已解析 UUID v" + version);
    return;
  }
  const u = raw.toUpperCase();
  if (/^[0-9A-HJKMNP-TV-Z]{26}$/.test(u)) {
    let t = 0n;
    for (let i = 0; i < 10; i++) t = (t << 5n) | BigInt(ULID_ALPHABET.indexOf(u.charAt(i)));
    let html = ipRow("输入", raw, true) + ipRow("类型", "ULID（26 字符 Crockford Base32）", false);
    html += ipRow("生成时间", new Date(Number(t)).toLocaleString(), false);
    html += ipRow("时间戳部分", u.slice(0, 10), true);
    html += ipRow("随机部分", u.slice(10), true);
    out.innerHTML = html;
    setStatus("ok", "✓ 已解析 ULID");
    return;
  }
  out.innerHTML = "";
  setStatus("err", "不是合法的 UUID（36 位）或 ULID（26 位）");
}

/* ============ 工具：随机字符串 ============ */
const RND_SETS = {
  digit: "0123456789",
  lower: "abcdefghijklmnopqrstuvwxyz",
  upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  symbol: "!@#$%^&*()-_=+[]{};:,.<>?/~",
  hex: "0123456789abcdef"
};
// 取模会产生分布偏差，用拒绝采样丢弃超出对齐区间的字节
function rndPick(pool, len) {
  const limit = 256 - (256 % pool.length);
  const buf = new Uint8Array(len);
  let s = "";
  while (s.length < len) {
    crypto.getRandomValues(buf);
    for (let i = 0; i < buf.length && s.length < len; i++) {
      if (buf[i] < limit) s += pool.charAt(buf[i] % pool.length);
    }
  }
  return s;
}
function doRndGen() {
  let pool = "";
  if ($("rndDigit").checked) pool += RND_SETS.digit;
  if ($("rndLower").checked) pool += RND_SETS.lower;
  if ($("rndUpper").checked) pool += RND_SETS.upper;
  if ($("rndSymbol").checked) pool += RND_SETS.symbol;
  if ($("rndHex").checked) pool += RND_SETS.hex;
  pool += $("rndCustom").value;
  pool = Array.from(new Set(Array.from(pool))).join("");
  if (!pool) { setStatus("err", "字符池为空：至少勾选一项字符池或填写附加字符"); return; }
  const len = parseInt($("rndLen").value, 10);
  const count = parseInt($("rndCount").value, 10);
  if (!(len >= 1 && len <= 1024)) { setStatus("err", "长度需在 1-1024 之间"); return; }
  if (!(count >= 1 && count <= 200)) { setStatus("err", "份数需在 1-200 之间"); return; }
  const out = [];
  for (let i = 0; i < count; i++) out.push(rndPick(pool, len));
  $("rndOut").textContent = out.join("\n");
  setStatus("ok", "✓ 已生成 " + count + " 条（字符池 " + pool.length + " 个字符）");
}
