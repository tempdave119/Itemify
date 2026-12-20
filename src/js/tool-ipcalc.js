/* Itemify · tool-ipcalc
 * 工具：IP 网络计算器 —— IPv4 子网计算（含反掩码）、IPv6 计算（展开/压缩/范围/PTR/子网划分）
 * 参考 Ctool packages/ctool-core/src/tools/ipcalc/utilV4.ts 与 utilV6.ts；
 * 上游依赖 netmask / ip6，这里分别用 32 位整数与 BigInt 自己实现，零依赖
 * 文件后半的 ipRow / infoCard 是通用渲染，供 tool-network.js、tool-hash.js、tool-generate.js 共用，
 * 因此本文件必须在它们之前加载（见 index.html 的脚本顺序） */
"use strict";

/* ============ 通用渲染（多工具共用） ============ */
function ipRow(k, v, mono) {
  return "<div class='kv'><div class='k'>" + k + "</div><div class='v" + (mono ? " mono" : "") + "'>" + v + "</div></div>";
}
/* 信息网格卡片：值在上、灰色小字说明在下
 * cells 每项为 [值, 说明, 是否等宽字体, 跨列数?]
 * cols 为列数——对齐 Ctool 原版，各卡片列数并不相同：IP 信息 3 列、掩码信息 4 列、网络信息 3 列、IPv6 的 IP 信息 2 列
 * extra 为标题栏右侧的关键值（原版：IP 信息卡片右侧显示 IP、掩码信息右侧显示位数）
 * 行首格子由累计占用的列数推算，用于去掉该格左侧的竖分隔线 */
function infoCard(title, cells, extra, cols) {
  cols = cols || 3;
  let h = "<div class='info-card'><div class='info-card-title'><span>" + escapeHtmlLight(title) + "</span>";
  if (extra !== undefined && extra !== "") h += "<span class='info-card-extra mono'>" + escapeHtmlLight(String(extra)) + "</span>";
  h += "</div><div class='info-grid' style='--cols:" + cols + "'>";
  let used = 0;
  cells.forEach(function (c) {
    const span = c[3] || 1;
    h += "<div class='info-cell" + (used === 0 ? " row-first" : "") + "'" + (span > 1 ? " style='grid-column: span " + span + "'" : "") + ">";
    h += "<div class='info-v" + (c[2] ? " mono" : "") + "'>" + escapeHtmlLight(String(c[0])) + "</div>";
    h += "<div class='info-l'>" + escapeHtmlLight(String(c[1])) + "</div></div>";
    used = (used + span) % cols;
  });
  return h + "</div></div>";
}

/* ============ 第一层页签：IPv4 / IPv6，默认停在 IPv4 ============ */
let ipDir = "v4";
function ipcalcSetDir(d) {
  ipDir = d;
  $("ipV4Tab").classList.toggle("active", d === "v4");
  $("ipV6Tab").classList.toggle("active", d === "v6");
  $("ipV4Pane").classList.toggle("active", d === "v4");
  $("ipV6Pane").classList.toggle("active", d === "v6");
  // 与原版一致：切到哪个页签就直接算哪个，不需要再点按钮
  if (d === "v4") doIpV4(); else v6Render();
}

/* 脚本加载完即绑定并算出首屏结果（此时 DOM 已就绪） */
ipAutoCalcBind();

/* ============ IPv4：解析与转换 ============ */
// 与 Ctool 一致：一段支持 0x 十六进制、0b 二进制、纯 8 位二进制、无前缀十六进制、前导 0 八进制
function v4ParseSeg(seg, what) {
  const p = String(seg).trim();
  const low = p.toLowerCase();
  let n;
  if (low.startsWith("0x")) n = parseInt(p.slice(2), 16);
  else if (low.startsWith("0b")) n = parseInt(p.slice(2), 2);
  else if (/^[01]{8}$/.test(p)) n = parseInt(p, 2);
  else if (/^[0-9a-f]+$/i.test(p) && /[a-f]/i.test(p)) n = parseInt(p, 16);
  else if (p.length > 1 && p.charAt(0) === "0" && p.indexOf("8") < 0 && p.indexOf("9") < 0) n = parseInt(p, 8);
  else n = parseInt(p, 10);
  if (isNaN(n) || n < 0 || n > 255) throw new Error(what + " 每段需为 0-255，当前是「" + p + "」");
  return n;
}
function v4ToLong(str, what) {
  const s = String(str).trim();
  if (!s) throw new Error("请输入" + what);
  if (s.indexOf(".") > -1) {
    const parts = s.split(".");
    if (parts.length !== 4) throw new Error(what + " 需要 4 段点分格式，如 192.168.1.1");
    let r = 0;
    parts.forEach(function (p) { r = (r << 8) | v4ParseSeg(p, what); });
    return r >>> 0;
  }
  const n = parseInt(s, 10);
  if (isNaN(n) || n < 0 || n > 0xFFFFFFFF) throw new Error(what + " 无效：「" + s + "」");
  return n >>> 0;
}
function v4LongToIp(n) {
  n = n >>> 0;
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
}
// 把十进制点分地址的每一段转成指定进制，二进制补足 8 位、八进制 4 位、十六进制 2 位
function v4Radix(dotted, radix) {
  const pad = radix === 2 ? 8 : (radix === 8 ? 4 : 2);
  return dotted.split(".").map(function (seg) {
    return parseInt(seg, 10).toString(radix).padStart(pad, "0").toUpperCase();
  }).join(".");
}
// 合法子网掩码的二进制必须是 1...10...0
function v4MaskBitOf(maskLong) {
  if (maskLong !== 0) {
    const inv = (~maskLong) >>> 0;
    if ((inv & (inv + 1)) !== 0) throw new Error("子网掩码不连续：合法掩码的二进制需形如 1…10…0");
  }
  let bit = 0;
  for (let i = 0; i < 32; i++) if ((maskLong >>> i) & 1) bit++;
  return bit;
}
function v4ParseMask(str) {
  const s = String(str).trim();
  if (!s) throw new Error("请输入掩码");
  if (s.indexOf(".") < 0) {
    const n = parseInt(s, 10);
    if (isNaN(n)) throw new Error("掩码无效：「" + s + "」");
    if (n <= 32) return { bit: n, maskLong: n === 0 ? 0 : ((0xFFFFFFFF << (32 - n)) >>> 0) };
    if (n <= 0xFFFFFFFF) { const m = n >>> 0; return { bit: v4MaskBitOf(m), maskLong: m }; }
    throw new Error("掩码无效：「" + s + "」");
  }
  const m = v4ToLong(s, "掩码");
  return { bit: v4MaskBitOf(m), maskLong: m };
}

/* 与原版一致：输入即算，不依赖「计算」按钮；按钮保留为手动重算
 * 触发时机只有三种：点开「IP 网络计算器」、切换 IPv4/IPv6 页签、改动输入 —— 页面加载时不预先算 */
function ipAutoCalcBind() {
  ["ipV4Input", "ipV4Mask"].forEach(function (id) {
    $(id).addEventListener("input", doIpV4);
  });
  $("ipV4Mode").addEventListener("change", doIpV4);
  ["ipV6Input", "ipV6Prefix", "ipV6Child", "ipV6Limit"].forEach(function (id) {
    $(id).addEventListener("input", v6Render);
  });
  $("ipV6Split").addEventListener("change", v6Render);
  // 从侧栏进入时重算一次，免得状态条还停在「等待操作…」而结果其实已经算出
  // 只有点开「IP 网络计算器」时才默认算一次：页面加载、看别的页签都不会擅自把状态条改成「已计算」
  // 导航按钮由 nav.js 动态渲染，用事件委托，免得绑定时机早于渲染而拿不到元素
  document.addEventListener("click", function (e) {
    if (!e.target || !e.target.closest) return;
    if (!e.target.closest('.nav-item[data-fmt="ipcalc"]')) return;
    // 侧栏切换由 dispatch 统一处理且会重置状态条，延后一拍再算，免得状态条被覆盖成「等待操作…」
    setTimeout(function () { if (ipDir === "v4") doIpV4(); else v6Render(); }, 0);
  });
}

function doIpV4() {
  const ip = $("ipV4Input").value.trim();
  const mask = $("ipV4Mask").value.trim();
  if (!ip) { $("ipV4Out").innerHTML = ""; setStatus("idle", "请输入 IP 地址"); return; }
  try {
    if ($("ipV4Mode").value === "wildcard") v4RenderWildcard(ip, mask);
    else v4RenderSubnet(ip, mask);
  } catch (e) {
    $("ipV4Out").innerHTML = "";
    setStatus("err", "计算失败：" + (e && e.message ? e.message : e));
  }
}

/* ============ IPv4：子网计算 ============ */
function v4Calc(ipStr, maskStr) {
  const ipLong = v4ToLong(ipStr, "IP");
  const m = v4ParseMask(maskStr);
  const base = (ipLong & m.maskLong) >>> 0;
  const hostmask = (~m.maskLong) >>> 0;
  const broadcast = (base | hostmask) >>> 0;
  const size = Math.pow(2, 32 - m.bit);
  const point = m.bit >= 31;  // /31 点对点、/32 单地址都没有传统意义的广播地址
  return {
    ip: v4LongToIp(ipLong), ipLong: ipLong,
    maskLong: m.maskLong, bit: m.bit, hostmask: hostmask,
    base: base, broadcast: broadcast, size: size,
    first: point ? base : base + 1,
    last: point ? (base + size - 1) >>> 0 : (broadcast - 1) >>> 0,
    hosts: Math.max(size - 2, 0)
  };
}
function v4RenderSubnet(ipStr, maskStr) {
  const r = v4Calc(ipStr, maskStr);
  const maskIp = v4LongToIp(r.maskLong);
  const wild = v4LongToIp(r.hostmask);
  // 列数、字段名、排列顺序都对齐 Ctool 原版：IP 信息 3 列（末项跨 2 列）、掩码信息 4 列、网络信息 3 列
  const single = r.bit >= 32;
  let h = infoCard("IP 信息", [
    [r.ip, "点分十进制IP", true],
    [String(r.ipLong), "整型IP", true],
    [v4Radix(r.ip, 8), "点分八进制IP", true],
    [v4Radix(r.ip, 16), "点分十六进制IP", true],
    [v4Radix(r.ip, 2), "点分二进制IP", true, 2]
  ], r.ip, 3);
  h += infoCard("掩码信息", [
    [String(r.bit), "掩码", true],
    [maskIp, "子网掩码", true],
    [String(r.maskLong), "整型掩码", true],
    [wild, "反掩码", true],
    [v4Radix(maskIp, 8), "点分八进制掩码", true],
    [v4Radix(maskIp, 16), "点分十六进制掩码", true],
    [v4Radix(maskIp, 2), "点分二进制掩码", true]
  ], String(r.bit), 4);
  h += infoCard("网络信息", [
    [r.hosts.toLocaleString(), "可用数量" + (r.bit >= 31 ? "（/31 点对点、/32 单地址）" : ""), true],
    [r.size.toLocaleString(), "全部数量", true],
    [v4LongToIp(r.base), "网络", true],
    [single ? "—" : v4LongToIp(r.first), "第一个IP", true],
    [single ? "—" : v4LongToIp(r.last), "最后一个IP", true],
    [single ? "—" : v4LongToIp(r.broadcast), "广播地址", true]
  ], v4LongToIp(r.base) + "/" + r.bit, 3);
  $("ipV4Out").innerHTML = h;
  setStatus("ok", "✓ 已计算：" + v4LongToIp(r.base) + "/" + r.bit);
}

/* ============ IPv4：反掩码（通配符）计算 ============ */
function v4IsContiguousWildcard(wildLong) {
  const maskLong = (~wildLong) >>> 0;
  if (maskLong === 0) return true;
  const inv = (~maskLong) >>> 0;
  return (inv & (inv + 1)) === 0;
}
function v4RenderWildcard(ipStr, wildStr) {
  const ipLong = v4ToLong(ipStr, "IP");
  const wildLong = v4ToLong(wildStr, "反掩码");
  let bits = 0;
  for (let n = wildLong; n; n >>>= 1) bits += n & 1;
  const fixed = (ipLong & (~wildLong >>> 0)) >>> 0;
  const firstM = fixed;
  const lastM = (fixed | wildLong) >>> 0;
  const cont = v4IsContiguousWildcard(wildLong);
  const maskLong = (~wildLong) >>> 0;
  const pattern = [];
  for (let i = 3; i >= 0; i--) {
    const ipByte = (ipLong >>> (i * 8)) & 0xFF;
    const wcByte = (wildLong >>> (i * 8)) & 0xFF;
    if (wcByte === 0) pattern.push(String(ipByte));
    else if (wcByte === 255) pattern.push("0-255");
    else pattern.push((ipByte & (~wcByte & 0xFF)) + "-" + ((ipByte & (~wcByte & 0xFF)) | wcByte));
  }
  const wildIp = v4LongToIp(wildLong);
  const ipIp = v4LongToIp(ipLong);
  let h = infoCard("IP 信息", [
    [ipIp, "点分十进制IP", true],
    [String(ipLong), "整型IP", true],
    [v4Radix(ipIp, 8), "点分八进制IP", true],
    [v4Radix(ipIp, 16), "点分十六进制IP", true],
    [v4Radix(ipIp, 2), "点分二进制IP", true, 2]
  ], ipIp, 3);
  h += infoCard("反掩码信息", [
    [wildIp, "反掩码", true],
    [v4Radix(wildIp, 8), "点分八进制", true],
    [v4Radix(wildIp, 16), "点分十六进制", true],
    [v4Radix(wildIp, 2), "点分二进制", true],
    [bits + " 位", "通配位数", true],
    [Math.pow(2, bits).toLocaleString(), "匹配数量", true],
    [cont ? "连续" : "不连续（非标准掩码）", "是否连续", false],
    [cont ? v4LongToIp(maskLong) : "—", "等价子网掩码", true]
  ], wildIp, 4);
  h += infoCard("匹配信息", [
    [pattern.join("."), "匹配模式", true],
    [v4LongToIp(firstM), "第一个匹配地址", true],
    [v4LongToIp(lastM), "最后一个匹配地址", true]
  ], "", 3);
  $("ipV4Out").innerHTML = h;
  setStatus("ok", "✓ 已按反掩码计算（通配 " + bits + " 位）");
}

/* ============ IPv6：解析与格式化 ============ */
const V6_FULL = (1n << 128n) - 1n;
function v6Parse(raw) {
  let s = String(raw).trim();
  if (!s) throw new Error("请输入 IPv6 地址");
  const slash = s.indexOf("/");
  if (slash > -1) s = s.slice(0, slash);
  if (s.indexOf("%") > -1) s = s.slice(0, s.indexOf("%"));  // 去掉 zone id
  if (s.indexOf(".") > -1) {
    // 内嵌 IPv4（如 ::ffff:192.168.1.1）先折成两个 16 位组
    const idx = s.lastIndexOf(":");
    const v4 = s.slice(idx + 1);
    const m = v4.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) throw new Error("内嵌的 IPv4 部分无效：「" + v4 + "」");
    for (let i = 1; i <= 4; i++) if (+m[i] > 255) throw new Error("内嵌的 IPv4 部分无效：「" + v4 + "」");
    s = s.slice(0, idx + 1) + (((+m[1] << 8) | +m[2]).toString(16)) + ":" + (((+m[3] << 8) | +m[4]).toString(16));
  }
  let groups;
  const dc = s.indexOf("::");
  if (dc > -1) {
    const head = s.slice(0, dc) ? s.slice(0, dc).split(":") : [];
    const tail = s.slice(dc + 2) ? s.slice(dc + 2).split(":") : [];
    const fill = 8 - head.length - tail.length;
    if (fill < 0) throw new Error("IPv6 地址段数超过 8 段");
    groups = head.concat(new Array(fill).fill("0"), tail);
  } else {
    groups = s.split(":");
    if (groups.length !== 8) throw new Error("IPv6 地址需要 8 组，或用 :: 压缩");
  }
  let big = 0n;
  groups.forEach(function (g) {
    if (!/^[0-9a-f]{1,4}$/i.test(g)) throw new Error("IPv6 地址段无效：「" + g + "」（每组 1-4 位十六进制）");
    big = (big << 16n) | BigInt(parseInt(g, 16));
  });
  return big;
}
function v6Groups(big) {
  const out = [];
  for (let i = 7; i >= 0; i--) out.push(Number((big >> BigInt(i * 16)) & 0xFFFFn));
  return out;
}
function v6Normalize(big) {
  return v6Groups(big).map(function (g) { return g.toString(16).padStart(4, "0"); }).join(":");
}
function v6Abbreviate(big) {
  const g = v6Groups(big);
  let bestStart = -1, bestLen = 0, curStart = -1, curLen = 0;
  for (let i = 0; i < 8; i++) {
    if (g[i] === 0) {
      if (curStart < 0) { curStart = i; curLen = 1; } else curLen++;
      if (curLen > bestLen) { bestLen = curLen; bestStart = curStart; }
    } else { curStart = -1; curLen = 0; }
  }
  if (bestLen < 2) return g.map(function (x) { return x.toString(16); }).join(":");
  const before = g.slice(0, bestStart).map(function (x) { return x.toString(16); }).join(":");
  const after = g.slice(bestStart + bestLen).map(function (x) { return x.toString(16); }).join(":");
  return before + "::" + after;
}
function v6MaskBig(prefix) {
  if (prefix === 0) return 0n;
  return ((1n << BigInt(prefix)) - 1n) << BigInt(128 - prefix);
}
function v6Ptr(big, prefix) {
  const hex = big.toString(16).padStart(32, "0");
  const nibbles = prefix === undefined || prefix >= 128 ? 32 : Math.floor(prefix / 4);
  const parts = [];
  for (let i = nibbles - 1; i >= 0; i--) parts.push(hex.charAt(i));
  return parts.join(".") + ".ip6.arpa";
}
function v6Render() {
  const raw = $("ipV6Input").value.trim();
  const prefix = parseInt($("ipV6Prefix").value, 10);
  if (!raw) { setStatus("idle", "请输入 IPv6 地址"); return; }
  if (!(prefix >= 0 && prefix <= 128)) { setStatus("err", "前缀长度需在 0-128 之间"); return; }
  try {
    const big = v6Parse(raw);
    const mask = v6MaskBig(prefix);
    const net = big & mask;
    const last = net | (V6_FULL & ~mask & V6_FULL);
    const size = 1n << BigInt(128 - prefix);
    // 列数与字段名对齐 Ctool 原版：IP 信息 2 列、网络信息 3 列、PTR 单列一张卡
    let h = infoCard("IP 信息", [
      [v6Normalize(big), "完整形式", true],
      [v6Abbreviate(big), "压缩形式", true],
      [v6TypeOf(big), "地址类型", false, 2]
    ], raw, 2);
    h += infoCard("网络信息", [
      [size.toString() + "（2^" + (128 - prefix) + "）", "数量", true],
      [v6Abbreviate(net), "第一个", true],
      [v6Abbreviate(last), "最后一个", true]
    ], v6Abbreviate(net) + "/" + prefix, 3);
    h += infoCard("反向解析 PTR", [[v6Ptr(net, prefix), "PTR", true]], "", 1);

    const child = parseInt($("ipV6Child").value, 10);
    const limit = parseInt($("ipV6Limit").value, 10);
    if ($("ipV6Split").checked) {
      if (!(child > prefix && child <= 128)) {
        h += infoCard("子网划分", [["—", "子前缀需大于当前前缀且不超过 128", false]]);
      } else {
        const total = 1n << BigInt(child - prefix);
        const step = 1n << BigInt(128 - child);
        const n = total < BigInt(limit) ? total : BigInt(limit);
        const list = [];
        for (let i = 0n; i < n; i++) list.push(v6Abbreviate(net + i * step) + "/" + child);
        h += "<div class='info-card'><div class='info-card-title'>子网划分（共 " + total.toString() + " 个 /" + child + "，列出前 " + n.toString() + " 个）</div>";
        h += "<div class='info-subnet mono'>" + escapeHtmlLight(list.join("\n")) + "</div></div>";
      }
    }
    $("ipV6Out").innerHTML = h;
    setStatus("ok", "✓ 已计算：" + v6Abbreviate(net) + "/" + prefix);
  } catch (e) {
    $("ipV6Out").innerHTML = "";
    setStatus("err", "IPv6 解析失败：" + (e && e.message ? e.message : e));
  }
}
function v6TypeOf(big) {
  const g0 = Number((big >> 112n) & 0xFFFFn);
  if (big === 0n) return "未指定地址（::）";
  if (big === 1n) return "环回地址（::1）";
  if ((g0 & 0xFFC0) === 0xFE80) return "链路本地（fe80::/10）";
  if ((g0 & 0xFE00) === 0xFC00) return "唯一本地（fc00::/7）";
  if ((g0 & 0xFF00) === 0xFF00) return "组播（ff00::/8）";
  if (g0 === 0x2001 && Number((big >> 96n) & 0xFFFFn) === 0x0DB8) return "文档示例（2001:db8::/32）";
  if ((g0 & 0xE000) === 0x2000) return "全球单播（2000::/3）";
  return "其他";
}
