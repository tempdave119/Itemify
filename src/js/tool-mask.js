/* Itemify · tool-mask
 * 敏感信息脱敏：按「大类 → 类型」二级分类检测并脱敏文本中的敏感信息
 * 纯本地正则 + 校验和 + 上下文规则，零依赖、零联网，输入不落盘 */
"use strict";

/* ============ 校验函数（避免把格式相近的非敏感数字误脱） ============ */
function maskLuhnOk(digits) {
  let sum = 0, alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (alt) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}
function maskIdCardOk(v) {
  if (!/^\d{17}[\dXx]$/.test(v)) return false;
  const w = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
  const map = "10X98765432";
  let s = 0;
  for (let i = 0; i < 17; i++) s += (v.charCodeAt(i) - 48) * w[i];
  return map[s % 11] === v[17].toUpperCase();
}
function maskUsccOk(v) {
  const cs = "0123456789ABCDEFGHJKLMNPQRTUWXY";
  const w = [1, 3, 9, 27, 19, 26, 16, 17, 20, 29, 25, 13, 8, 24, 10, 30, 28];
  let s = 0;
  for (let i = 0; i < 17; i++) {
    const k = cs.indexOf(v[i]);
    if (k < 0) return false;
    s += k * w[i];
  }
  return cs[(31 - (s % 31)) % 31] === v[17];
}
function maskIbanOk(v) {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(v)) return false;
  const r = v.slice(4) + v.slice(0, 4);
  let rem = 0;
  for (let i = 0; i < r.length; i++) {
    const c = r.charCodeAt(i);
    const val = c >= 65 ? c - 55 : c - 48;
    rem = val >= 10 ? (rem * 100 + val) % 97 : (rem * 10 + val) % 97;
  }
  return rem === 1;
}
function maskIsMaskAddr(v) {
  const p = v.split(".").map(Number);
  const n = ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0;
  const inv = (~n) >>> 0;
  /* 子网掩码（前 1 后 0）与反掩码 / 通配符（前 0 后 1）不是主机地址，保留原样便于排障 */
  return (n & (n + 1)) === 0 || (inv & (inv + 1)) === 0;
}
function maskHighEntropyOk(v) {
  if (v.length < 24) return false;
  const freq = {};
  for (let i = 0; i < v.length; i++) { const ch = v[i]; freq[ch] = (freq[ch] || 0) + 1; }
  let h = 0;
  for (const k in freq) { const p = freq[k] / v.length; h -= p * Math.log2(p); }
  if (h < 4.2) return false;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(function (r) { return r.test(v); }).length;
  return classes >= 2;
}

/* ============ 掩码样式（「掩码」模式逐类型保留可辨认的首尾） ============ */
function maskIdLike(v) {
  if (v.length <= 8) return "******";
  return v.slice(0, 4) + "*".repeat(v.length - 8) + v.slice(-4);
}
function maskKeep(v, head, tail) {
  if (v.length <= head + tail + 1) return "******";
  return v.slice(0, head) + "****" + (tail ? v.slice(-tail) : "");
}

/* ============ 分类与规则 ============ */
/* prio 越大越优先：重叠时高置信 / 更具体的规则先占区间，其余候选丢弃 */
const MASK_CATS = [
  {
    id: "personal", name: "个人身份信息", rules: [
      {
        id: "phone", name: "手机号", conf: "中", on: true, prio: 89,
        desc: "中国大陆手机号，兼容 +86 前缀与空格 / 连字符分隔",
        patterns: [{ re: /(?<![\d.])(?:\+?86[-\s]?)?1[3-9]\d[-\s]?\d{4}[-\s]?\d{4}(?!\d)/gd }],
        mask: function (v) { const d = v.replace(/\D/g, "").replace(/^86/, ""); return d.slice(0, 3) + "****" + d.slice(-4); }
      },
      {
        id: "email", name: "邮箱", conf: "高", on: true, prio: 84,
        desc: "电子邮箱地址（保留域名，用户名只留前 2 位）",
        patterns: [{ re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/gd }],
        mask: function (v) { const at = v.lastIndexOf("@"); return v.slice(0, Math.min(2, at)) + "***@" + v.slice(at + 1); }
      },
      {
        id: "landline", name: "座机号", conf: "中", on: true, prio: 75,
        desc: "带区号的固定电话（如 010-12345678）",
        patterns: [{ re: /(?<![\d.])\(?0\d{2,3}\)?[-\s]?\d{7,8}(?!\d)/gd }],
        mask: function (v) {
          const m = v.match(/^(\(?0\d{2,3}\)?[-\s]?)(\d{7,8})$/);
          return m ? m[1] + "****" + m[2].slice(-4) : "******";
        }
      },
      {
        id: "idcard", name: "身份证号", conf: "高", on: true, prio: 90,
        desc: "中国大陆 18 位居民身份证号（含 GB 11643 校验码验证）",
        patterns: [{ re: /(?<![0-9A-Za-z])([1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx])(?![0-9A-Za-z])/gd, g: 1 }],
        check: function (v) { return maskIdCardOk(v); },
        mask: maskIdLike
      },
      {
        id: "passport", name: "护照号", conf: "中", on: true, prio: 67,
        desc: "中国普通护照号（E / G 开头 + 8 位）",
        patterns: [{ re: /(?<![A-Za-z0-9])[EG][A-Za-z0-9]\d{7}(?![A-Za-z0-9])/gd }],
        mask: function (v) { return v.slice(0, 1) + "******" + v.slice(-2); }
      },
      {
        id: "hkmo", name: "港澳台证件", conf: "中", on: true, prio: 66,
        desc: "港澳居民来往内地通行证（H / M 开头）与港澳台居民居住证（810000 / 820000 / 830000 开头）",
        patterns: [{ re: /(?<![A-Za-z0-9])(?:[HM]\d{8}(?:\d{2})?|(?:810000|820000|830000)\d{11}[\dXx])(?![A-Za-z0-9])/gd }],
        check: function (v) { return v.length === 18 ? maskIdCardOk(v) : true; },
        mask: maskIdLike
      },
      {
        id: "plate", name: "车牌号", conf: "中", on: true, prio: 64,
        desc: "中国大陆车牌（含新能源 8 位）",
        patterns: [{ re: /(?<![A-Za-z0-9])[京津冀晋蒙辽吉黑沪苏浙皖闽赣鲁豫鄂湘粤桂琼渝川贵云藏陕甘青宁新][A-HJ-NP-Z][A-HJ-NP-Z0-9]{4,5}[A-HJ-NP-Z0-9挂学警港澳]?(?![A-Za-z0-9])/gd }],
        mask: function (v) { return v.slice(0, 2) + "******"; }
      },
      {
        id: "address", name: "详细地址", conf: "低", on: false, prio: 30,
        desc: "省 / 市 + 路 / 街 + 号 / 栋等组成的通信地址；误报较高，默认关闭，建议配合人工复核",
        patterns: [{ re: /(?:[\u4e00-\u9fa5]{2,6}(?:省|自治区|市)){1,3}[\u4e00-\u9fa5A-Za-z0-9\-\s]{0,24}?(?:路|街|大道|巷|弄|村|镇|小区|花园|大厦|广场|园区)[\u4e00-\u9fa5A-Za-z0-9\-\s]{0,16}?(?:号|栋|幢|座|单元|室|楼|层)[\u4e00-\u9fa5A-Za-z0-9\-#]{0,10}/gd }],
        mask: function (v) { return v.slice(0, 6) + "****"; }
      },
      {
        id: "name", name: "中文姓名", conf: "低", on: false, prio: 30,
        desc: "仅在「姓名：」「联系人：」等关键词后识别 2–6 个汉字；默认关闭",
        patterns: [{ re: /(?:姓名|联系人|收件人|收货人|户名|持卡人|法定代表人|法人代表|客户名称)\s*[:：]\s*([\u4e00-\u9fa5·]{2,6})/gd, g: 1 }],
        mask: function (v) { return v.charAt(0) + "**"; }
      },
      {
        id: "birthdate", name: "出生日期", conf: "低", on: false, prio: 52,
        desc: "仅识别「出生日期：」「生日：」后跟的日期；默认关闭",
        patterns: [{ re: /(?:出生(?:日期|年月)?|生日)\s*[:：]?\s*(\d{4}\s*[年\/\-.]\s*\d{1,2}\s*[月\/\-.]\s*\d{1,2}\s*日?)/gd, g: 1 }],
        mask: function (v) { return v.replace(/\d/g, "*"); }
      },
      {
        id: "wechat_qq", name: "微信号 / QQ 号", conf: "低", on: false, prio: 50,
        desc: "仅识别「微信号：」「QQ：」等关键词后的账号；默认关闭",
        patterns: [
          { re: /(?:微信号?|wechat|wxid)\s*[:：=]?\s*([A-Za-z][A-Za-z0-9_-]{5,19})/gdi, g: 1 },
          { re: /(?:QQ号?|qq)\s*[:：=]?\s*(\d{5,12})/gd, g: 1 }
        ],
        mask: function () { return "******"; }
      },
      {
        id: "social_id", name: "社保 / 公积金账号", conf: "低", on: false, prio: 50,
        desc: "仅识别「社保号：」「公积金账号：」等关键词后的数字账号；默认关闭",
        patterns: [{ re: /(?:社保(?:卡)?号?|医保(?:卡)?号?|公积金(?:账号|号)?)\s*[:：=]?\s*(\d{6,20})/gd, g: 1 }],
        mask: function (v) { return maskKeep(v, 2, 2); }
      },
      {
        id: "gps", name: "经纬度坐标", conf: "低", on: false, prio: 55,
        desc: "成对经纬度或带 lat / lng 标签的坐标；默认关闭",
        patterns: [
          { re: /(?<![\d.])-?\d{1,3}\.\d{4,}\s*,\s*-?\d{1,3}\.\d{4,}(?![\d.])/gd },
          { re: /(?:纬度|经度|lat|latitude|lng|lon|longitude)\s*[:：=]\s*(-?\d{1,3}\.\d{3,})/gdi, g: 1 }
        ],
        mask: function () { return "******"; }
      }
    ]
  },
  {
    id: "network", name: "网络与基础设施", rules: [
      {
        id: "ipv4", name: "IPv4 地址", conf: "高", on: true, prio: 80,
        desc: "IPv4 地址（每段 0–255 校验，排除版本号误报），保留前两段",
        patterns: [{ re: /(?<![\w.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?![\w.])/gd }],
        check: function (v) { return !maskIsMaskAddr(v); },
        mask: function (v) { const p = v.split("."); return p[0] + "." + p[1] + ".*.*"; }
      },
      {
        id: "ipv6", name: "IPv6 地址", conf: "高", on: true, prio: 83,
        desc: "IPv6 地址（完整或 :: 压缩写法），保留前两段",
        patterns: [{
          re: /(?<![0-9A-Za-z:])(?:(?:[0-9A-Fa-f]{1,4}:){7}[0-9A-Fa-f]{1,4}|(?:[0-9A-Fa-f]{1,4}:){1,7}:|(?:[0-9A-Fa-f]{1,4}:){1,6}:[0-9A-Fa-f]{1,4}|(?:[0-9A-Fa-f]{1,4}:){1,5}(?::[0-9A-Fa-f]{1,4}){1,2}|(?:[0-9A-Fa-f]{1,4}:){1,4}(?::[0-9A-Fa-f]{1,4}){1,3}|(?:[0-9A-Fa-f]{1,4}:){1,3}(?::[0-9A-Fa-f]{1,4}){1,4}|(?:[0-9A-Fa-f]{1,4}:){1,2}(?::[0-9A-Fa-f]{1,4}){1,5}|[0-9A-Fa-f]{1,4}:(?:(?::[0-9A-Fa-f]{1,4}){1,6})|:(?:(?::[0-9A-Fa-f]{1,4}){1,7}|:))(?![0-9A-Za-z:])/gd
        }],
        mask: function (v) {
          const i = v.indexOf("::");
          if (i >= 0) {
            const head = v.slice(0, i).split(":").filter(Boolean);
            return (head.length ? head.slice(0, 2).join(":") : "") + "::****";
          }
          return v.split(":").slice(0, 2).join(":") + ":**:**:****";
        }
      },
      {
        id: "mac", name: "MAC 地址", conf: "高", on: true, prio: 80,
        desc: "冒号 / 连字符分隔或 Cisco 点分格式的 MAC 地址，保留前 3 段",
        patterns: [{ re: /(?<![0-9A-Fa-f:-])(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}(?![0-9A-Fa-f:-])|(?<![0-9A-Fa-f.])(?:[0-9A-Fa-f]{4}\.){2}[0-9A-Fa-f]{4}(?![0-9A-Fa-f.])/gd }],
        mask: function (v) {
          if (v.indexOf(".") >= 0) return v.split(".")[0] + ".****.****";
          return v.split(/[:-]/).slice(0, 3).join(":") + ":**:**:**";
        }
      },
      {
        id: "internal_host", name: "内网域名 / 主机名", conf: "中", on: true, prio: 78,
        desc: "以 .internal / .corp / .local / .lan / .intranet 结尾的内网域名",
        patterns: [{ re: /(?<![A-Za-z0-9.-])(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+(?:internal|corp|local|lan|intranet)(?![A-Za-z0-9-])/gdi }],
        mask: function (v) { return "****" + v.slice(v.indexOf(".")); }
      },
      {
        id: "url", name: "URL", conf: "中", on: true, prio: 85,
        desc: "http / https / ftp / ws 链接；保留协议与部分主机，路径与参数整体遮蔽",
        patterns: [{ re: /\b(?:https?|ftp|wss?):\/\/[^\s"'<>]+/gdi }],
        mask: function (v) {
          const m = v.match(/^([a-z][a-z0-9+.-]*:\/\/)([^\/?#]+)([\s\S]*)$/i);
          if (!m) return "****";
          const host = m[2];
          const tail = m[3] ? "/****" : "";
          if (host.length <= 4) return m[1] + "****" + tail;
          const cut = host.lastIndexOf(".");
          const masked = host.slice(0, 2) + "****" + (cut > 0 ? host.slice(cut) : "");
          return m[1] + masked + tail;
        }
      }
    ]
  },
  {
    id: "netconfig", name: "网络设备配置", rules: [
      {
        id: "dev_password", name: "设备口令与账号", conf: "高", on: true, prio: 93,
        desc: "交换机 / 路由器 / 防火墙 / AC 配置中的本地账号口令、enable 口令、vty 口令（保留命令与加密类型标记）",
        patterns: [
          { re: /\b(?:username\s+\S+[^\n]*?\b(?:secret|password)|enable\s+(?:secret|password))\b(?:\s+(?:simple|cipher|irreversible-cipher|hash|ENC|encrypted))?(?:\s+\d+)?\s+(?!(?:control|policy|complexity|history|expire|min|max|length|reuse|prompt|required|encryption|age)\b)(\S+)/gid, g: 1 },
          { re: /\blocal-user\s+\S+\s+password\s+(?:simple\s+|cipher\s+|irreversible-cipher\s+|hash\s+)?(?:\d+\s+)?(\S+)/gid, g: 1 },
          { re: /^[ \t]*(?:password|passwd)\b(?:\s+(?:simple|cipher|irreversible-cipher|hash|ENC|encrypted))?(?:\s+\d+)?\s+(?!(?:control|policy|complexity|history|expire|min|max|length|reuse|prompt|required|encryption|age)\b)(\S+)/dgim, g: 1 },
          { re: /\bset\s+authentication\s+password\s+(?:simple\s+|cipher\s+)?(\S+)/gid, g: 1 },
          { re: /\bset\s+pass(?:word|wd)\s+(?:ENC\s+)?(\S+)/gid, g: 1 },
          { re: /\bencrypted-password\s+"([^"]+)"/gd, g: 1 },
          { re: /<(?:phash|password|secret)>\s*([^<]+?)\s*<\//dgi, g: 1 }
        ],
        mask: function () { return "******"; }
      },
      {
        id: "dev_aaa", name: "AAA 与认证服务器密钥", conf: "高", on: true, prio: 92,
        desc: "RADIUS / TACACS+ / HWTACACS 共享密钥、Portal 与 Web 认证密钥",
        patterns: [
          { re: /\b(?:radius-server|tacacs-server|hwtacacs-server)\b[^\n]*?\b(?:shared-key|key|secret)\s+(?:(?:cipher|simple)\s+)?(?:\d+\s+)?(\S+)/gid, g: 1 },
          { re: /\b(?:radius|tacacs)\s+server\b[^\n]*?\bshared-key\s+(?:cipher\s+)?(\S+)/gid, g: 1 },
          { re: /\bportal\s+server\b[^\n]*?\bkey\s+(?:cipher\s+)?(\S+)/gid, g: 1 },
          { re: /\bweb-auth-server\b[^\n]*?\b(?:key|shared-key)\s+(?:cipher\s+)?(\S+)/gid, g: 1 },
          { re: /\bset\s+(?:secret|authpasswd|auth-password)\s+(?:ENC\s+)?(\S+)/gid, g: 1 }
        ],
        mask: function () { return "******"; }
      },
      {
        id: "dev_snmp", name: "SNMP 凭据", conf: "高", on: true, prio: 92,
        desc: "SNMP community 字符串与 SNMPv3 的 auth / priv 密钥（保留 RO / RW 等权限字）",
        patterns: [
          { re: /\bsnmp-server\s+community\s+(\S+)/gd, g: 1 },
          { re: /\bsnmp-agent\s+community\s+(?:read|write)\s+(?:(?:cipher|simple)\s+)?(\S+)/gid, g: 1 },
          { re: /\bsnmp-server\s+user\b[^\n]*?\bauth\s+(?:md5|sha\d*)\s+(\S+)/gid, g: 1 },
          { re: /\bsnmp-server\s+user\b[^\n]*?\bpriv\s+(?:aes(?:\s+\d+)?|des|3des)\s+(\S+)/gid, g: 1 },
          { re: /\bauthentication-mode\s+(?:sha|md5|sha2-256|sha2-512)\s+(?:cipher\s+)?(\S+)/gid, g: 1 },
          { re: /\bprivacy-mode\s+(?:aes-?(?:128|192|256)|des56|3des)\s+(?:cipher\s+)?(\S+)/gid, g: 1 }
        ],
        mask: function () { return "******"; }
      },
      {
        id: "dev_routing", name: "路由协议认证", conf: "高", on: true, prio: 91,
        desc: "BGP 邻居密码、OSPF message-digest-key / authentication-key、VRRP / HSRP 认证",
        patterns: [
          { re: /\bneighbor\s+\S+\s+password\s+(?:\d+\s+)?(\S+)/gid, g: 1 },
          { re: /\bpeer\s+\S+\s+password\s+(?:cipher\s+)?(\S+)/gid, g: 1 },
          { re: /\bmessage-digest-key\s+\d+\s+md5\s+(?:cipher\s+)?(\S+)/gid, g: 1 },
          { re: /\b(?:ip|ipv6)\s+ospf\s+authentication-key\s+(?:\d+\s+)?(\S+)/gid, g: 1 },
          { re: /\bstandby\s+\d+\s+authentication\s+(?:(?:md5|text)\s+)?(?:key-string\s+)?(?:\d+\s+)?(\S+)/gid, g: 1 },
          { re: /\bvrrp\s+\d+\s+authentication\s+(?:(?:md5|text)\s+)?(?:key-string\s+)?(?:\d+\s+)?(\S+)/gid, g: 1 },
          { re: /\bvrrp\s+vrid\s+\d+\s+authentication-mode\s+(?:md5|simple|hmac-sha256)\s+(?:key\s+)?(?:cipher\s+)?(\S+)/gid, g: 1 }
        ],
        mask: function () { return "******"; }
      },
      {
        id: "dev_vpn", name: "VPN / IPsec 预共享密钥", conf: "高", on: true, prio: 93,
        desc: "IPsec / IKEv1 / IKEv2 预共享密钥、FortiGate psksecret / psk、PPP CHAP / PAP 与 VPDN 口令",
        patterns: [
          { re: /\bcrypto\s+isakmp\s+key\s+(?:\d+\s+)?(\S+)/gid, g: 1 },
          { re: /\bpre-shared-key\s+(?:cipher\s+|simple\s+)?(?:ascii-text\s+|key\s+)?(?:address\s+\S+\s+key\s+)?(\S+)/gid, g: 1 },
          { re: /\bset\s+psksecret\s+(?:ENC\s+)?(\S+)/gid, g: 1 },
          { re: /\bset\s+psk\s+(?:ENC\s+)?(\S+)/gid, g: 1 },
          { re: /\bppp\s+chap\s+password\s+(?:\d+\s+)?(\S+)/gid, g: 1 },
          { re: /\bppp\s+pap\s+sent-username\s+\S+\s+password\s+(?:\d+\s+)?(\S+)/gid, g: 1 },
          { re: /\bvpdn\s+username\s+\S+\s+password\s+(?:\d+\s+)?(\S+)/gid, g: 1 }
        ],
        mask: function () { return "******"; }
      },
      {
        id: "dev_wireless", name: "无线与 AC 控制器", conf: "高", on: true, prio: 92,
        desc: "WPA / WPA2 / WPA3 的 PSK、pass-phrase、Cisco WLC 的 wlan security psk 等无线密钥",
        patterns: [
          { re: /\bpass-phrase\s+(?:cipher\s+)?(\S+)/gid, g: 1 },
          { re: /\bpsk\s+(?:set-key\s+)?(?:ascii|cipher)\s+(?:\d+\s+)?(\S+)/gid, g: 1 },
          { re: /\bwlan\s+\S+\s+security\b[^\n]*?\bpsk\b[^\n]*?\bascii\s+(?:\d+\s+)?(\S+)/gid, g: 1 },
          { re: /\b(?:wpa2?-?psk|wpa3|wpa2)[^\n]*?\b(?:key-string|shared-key|password)\s+(?:cipher\s+)?(\S+)/gid, g: 1 }
        ],
        mask: function () { return "******"; }
      },
      {
        id: "dev_cipher", name: "密文形态兜底", conf: "中", on: true, prio: 90,
        desc: "未单独列出的厂商：ENC 前缀密文、$1$ / $6$ / $9$ / $y$ 等哈希串、华为 %^%# 包裹密文",
        patterns: [
          { re: /\bENC\s+(\S+)/dg, g: 1 },
          { re: /(?<![A-Za-z0-9$])\$(?:1c|[0-9a-zA-Z]{1,2})\$[A-Za-z0-9./$+=]{8,}/dg },
          { re: /%\^%#[^\s]+?%\^%#/dg }
        ],
        mask: function (v) { return v.charAt(0) === "$" ? v.slice(0, 3) + "******" : "******"; }
      },
      {
        id: "dev_ident", name: "设备名 / SSID / 序列号", conf: "低", on: false, prio: 95,
        desc: "hostname / sysname、domain-name、ssid、serial-number / license 关键字后的值；默认关闭",
        patterns: [
          { re: /(?<![-\w])(?:sysname|hostname|host-name|switchname)\s+["']?([^\s"';]+)/dg, g: 1 },
          { re: /\b(?:ip\s+domain-name|ip\s+domain\s+name|domain-name)\s+["']?([^\s"';]+)/dg, g: 1 },
          { re: /\bssid\s+["']?([^\s"';]+)/dg, g: 1 },
          { re: /\b(?:serial-number|chassis-id|device-serial|license\s+key|license\s+file)\s+["']?([^\s"';]+)/dg, g: 1 }
        ],
        mask: function (v) { return v.charAt(0) + "******"; }
      },
      {
        id: "dev_text", name: "描述、位置与横幅", conf: "低", on: false, prio: 95,
        desc: "description / remark 备注、snmp location / contact、banner 内容；可能含客户信息，默认关闭",
        patterns: [
          { re: /^[ \t]*(?:description|remark)\s+(.+?)\s*$/dgim, g: 1 },
          { re: /\b(?:snmp-server|snmp-agent\s+sys-info)\s+(?:location|contact)\s+(.+?)\s*$/dgim, g: 1 },
          { re: /\bbanner\s+\S+\s+([^\n]+)/dgi, g: 1 }
        ],
        mask: function (v) { return v.charAt(0) + "******"; }
      }
    ]
  },
  {
    id: "secret", name: "凭证与密钥", rules: [
      {
        id: "private_key", name: "私钥块（PEM / PGP）", conf: "高", on: true, prio: 100,
        desc: "-----BEGIN … PRIVATE KEY----- 整块私钥（RSA / EC / OPENSSH / ENCRYPTED / PGP）",
        patterns: [
          { re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/gd },
          { re: /-----BEGIN PGP PRIVATE KEY BLOCK-----[\s\S]*?-----END PGP PRIVATE KEY BLOCK-----/gd }
        ],
        mask: function () { return "-----BEGIN PRIVATE KEY-----\n******\n-----END PRIVATE KEY-----"; }
      },
      {
        id: "cert", name: "证书（PEM）", conf: "低", on: false, prio: 99,
        desc: "-----BEGIN CERTIFICATE----- 公钥证书块；默认关闭",
        patterns: [{ re: /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/gd }],
        mask: function () { return "-----BEGIN CERTIFICATE-----\n******\n-----END CERTIFICATE-----"; }
      },
      {
        id: "conn_string", name: "数据库 / 中间件连接串", conf: "高", on: true, prio: 98,
        desc: "mysql / postgres / mongodb / redis / amqp / mssql 等带 user:password@ 的连接串（用户名可为空，如 redis://:密码@主机），只脱密码部分",
        patterns: [{ re: /\b(?:mysql|mariadb|postgres(?:ql)?|mongodb(?:\+srv)?|redis|rediss|amqp|amqps|mssql|sqlserver|oracle|jdbc:[a-z]+):\/\/[^\s:@\/]*:[^\s@\/]+@[^\s"']+/gdi }],
        mask: function (v) { return v.replace(/(\/\/[^\/:]*:)([^@]+)(@)/, "$1******$3"); }
      },
      {
        id: "jwt", name: "JWT", conf: "高", on: true, prio: 94,
        desc: "三段式 JSON Web Token（eyJ…）",
        patterns: [{ re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/gd }],
        mask: function (v) { return v.slice(0, 6) + "****"; }
      },
      {
        id: "cloud_ak", name: "云厂商 AccessKey", conf: "高", on: true, prio: 93,
        desc: "AWS AKIA / ASIA、阿里云 LTAI、腾讯云 AKID、Azure AccountKey",
        patterns: [
          { re: /\b(?:AKIA|ASIA|AIDA|AROA)[A-Z0-9]{16}\b/gd },
          { re: /\bLTAI[A-Za-z0-9]{12,20}\b/gd },
          { re: /\bAKID[A-Za-z0-9]{13,40}\b/gd },
          { re: /\bAccountKey=([A-Za-z0-9+/=]{20,})/gd, g: 1 }
        ],
        mask: function (v) { return v.slice(0, 4) + "******"; }
      },
      {
        id: "platform_token", name: "平台 Token / API Key", conf: "高", on: true, prio: 93,
        desc: "GitHub / GitLab / Slack / Stripe / OpenAI·Anthropic / Google / HuggingFace / npm / PyPI / SendGrid / Twilio / Telegram 等带固定前缀的令牌",
        patterns: [
          { re: /\bgh[pousr]_[A-Za-z0-9]{36}\b/gd },
          { re: /\bgithub_pat_[A-Za-z0-9_]{22,}\b/gd },
          { re: /\bglpat-[A-Za-z0-9_-]{20,}\b/gd },
          { re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/gd },
          { re: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/gd },
          { re: /\bwhsec_[A-Za-z0-9]{16,}\b/gd },
          { re: /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}\b/gd },
          { re: /\bAIza[0-9A-Za-z_-]{35}\b/gd },
          { re: /\bhf_[A-Za-z0-9]{20,}\b/gd },
          { re: /\bnpm_[A-Za-z0-9]{36}\b/gd },
          { re: /\bpypi-[A-Za-z0-9_-]{20,}\b/gd },
          { re: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/gd },
          { re: /\bSK[0-9a-fA-F]{32}\b/gd },
          { re: /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/gd }
        ],
        mask: function (v) { return v.slice(0, 4) + "******"; }
      },
      {
        id: "totp", name: "TOTP 密钥（otpauth）", conf: "高", on: true, prio: 96,
        desc: "otpauth:// 双因素认证配置链接（含 secret）",
        patterns: [{ re: /\botpauth:\/\/[^\s"']+/gd }],
        mask: function () { return "otpauth://****"; }
      },
      {
        id: "auth_header", name: "认证头与 Cookie", conf: "高", on: true, prio: 91,
        desc: "Authorization / Bearer / Basic、Cookie / Set-Cookie 与常见会话 ID 参数",
        patterns: [
          { re: /\b(?:Proxy-)?Authorization\s*:\s*(?:Bearer|Basic|Token|Digest)\s+([^\s"';,]+)/dgi, g: 1 },
          { re: /\bBearer\s+([A-Za-z0-9._~+\/=-]{16,})/dg, g: 1 },
          { re: /\b(?:Cookie|Set-Cookie)\s*:\s*([^\n]+)/dgi, g: 1 },
          { re: /\b(PHPSESSID|JSESSIONID|ASP\.NET_SessionId|SESSIONID|sessionid|csrftoken|_session_id)=([^;\s&"']+)/dg, g: 2 }
        ],
        mask: function () { return "******"; }
      },
      {
        id: "generic_kv", name: "键值凭证（password / secret / token 等）", conf: "中", on: true, prio: 77,
        desc: ".env / properties / YAML / JSON / 查询参数里的 password、secret、token、api_key、access_key、session 等键值；引号值可含空格",
        patterns: [{
          re: /(^|[\s,;{(&?"'])(["']?)(?:[A-Za-z0-9_.-]*(?:password|passwd|pwd|secret[_-]?access[_-]?key|secret[_-]?key|secretkey|secret|token|api[_-]?key|apikey|access[_-]?key|accesskey|private[_-]?key|privatekey|credential|auth[_-]?token|refresh[_-]?token|id[_-]?token|session[_-]?id|sessid|api[_-]?secret|client[_-]?secret|passphrase|encrypt[_-]?key|signature|sig|x-amz-signature|x-amz-credential|access_token|refresh_token|session_token|aws_secret_access_key|aws_access_key_id|accountkey|shared[_-]?key))\2\s*[:=]\s*(["']?)([^\s"'&;,}]+|(?<=["'])[^\n]*?(?=\3))\3/dgi, g: 4
        }],
        mask: function () { return "******"; }
      },
      {
        id: "high_entropy", name: "高熵未知密钥", conf: "低", on: false, prio: 40,
        desc: "长度 ≥ 24 且香农熵 ≥ 4.2 的随机串（未知厂商密钥兜底）；误报较高，默认关闭",
        patterns: [{ re: /[A-Za-z0-9+\/_=-]{24,}/gd }],
        check: function (v) { return maskHighEntropyOk(v); },
        mask: function (v) { return v.slice(0, 4) + "******"; }
      }
    ]
  },
  {
    id: "finance", name: "财务与支付", rules: [
      {
        id: "bankcard", name: "银行卡 / 信用卡号", conf: "高", on: true, prio: 88,
        desc: "13–19 位数字且通过 Luhn 校验（兼容空格 / 连字符分组）",
        patterns: [{ re: /(?<![\d.])(?:\d[ -]?){12,18}\d(?![\d.])/gd }],
        check: function (v) { const d = v.replace(/\D/g, ""); return d.length >= 13 && d.length <= 19 && maskLuhnOk(d); },
        mask: function (v) {
          const d = v.replace(/\D/g, "");
          return d.slice(0, 4) + "*".repeat(Math.max(d.length - 8, 4)) + d.slice(-4);
        }
      },
      {
        id: "uscc", name: "统一社会信用代码", conf: "中", on: true, prio: 87,
        desc: "18 位统一社会信用代码（含 GB 32100 校验码验证）",
        patterns: [{ re: /\b[0-9A-HJ-NPQRTUWXY]{2}\d{6}[0-9A-HJ-NPQRTUWXY]{10}\b/gd }],
        check: function (v) { return maskUsccOk(v); },
        mask: maskIdLike
      },
      {
        id: "cvv", name: "CVV / 安全码", conf: "中", on: true, prio: 70,
        desc: "CVV / CVC / CSC / security code 关键词后的 3–4 位数字",
        patterns: [{ re: /\b(?:cvv2?|cvc2?|csc|security\s*code)\s*[:：=]?\s*(\d{3,4})\b/gid, g: 1 }],
        mask: function () { return "****"; }
      },
      {
        id: "iban", name: "IBAN", conf: "中", on: true, prio: 80,
        desc: "国际银行账号（两位国家码 + 两位校验位 + 最多 30 位，mod 97 校验）",
        patterns: [{ re: /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/gd }],
        check: function (v) { return maskIbanOk(v); },
        mask: function (v) { return v.slice(0, 4) + "*".repeat(Math.max(v.length - 4, 4)); }
      },
      {
        id: "swift", name: "SWIFT / BIC", conf: "低", on: false, prio: 50,
        desc: "SWIFT / BIC 关键词后的 8 或 11 位代码；默认关闭",
        patterns: [{ re: /(?:SWIFT(?:\s*code)?|BIC)\s*[:：=]?\s*([A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?)\b/gd, g: 1 }],
        mask: function (v) { return v.slice(0, 4) + "******"; }
      }
    ]
  }
];

/* 场景预设：按用途勾选相应大类的默认规则（低置信项不勾）；all 勾选全部（含低置信） */
const MASK_PRESETS = {
  personal: { label: "个人信息", cats: ["personal"] },
  ops: { label: "运维排障配置", cats: ["netconfig", "network", "personal"] },
  device: { label: "设备配置", cats: ["netconfig"] },
  debug: { label: "开发调试", cats: ["secret", "network"] },
  finance: { label: "财务结算", cats: ["finance", "personal"] },
  all: { label: "全部", cats: null }
};

const MASK_SAMPLE = [
  "sysname SW-Core-01",
  "!",
  "username admin privilege 15 secret 9 $9$fakehashfakehashfakehash",
  "!",
  "snmp-server community public RO",
  "snmp-server location 北京市朝阳区测试路 1 号",
  "!",
  "radius-server host 10.10.1.10 key 7 121A0C041104",
  "!",
  "interface GigabitEthernet0/0/1",
  " description 上联 应急联系 13800138000 ops@example.com",
  " ip address 10.10.1.1 255.255.255.0",
  "!",
  "crypto isakmp key FakePsk2026 address 203.0.113.9",
  "!",
  "line vty 0 4",
  " password 7 0822455D0A16"
].join("\n");

/* ============ 引擎 ============ */
function maskAllRules() {
  const list = [];
  MASK_CATS.forEach(function (cat) {
    cat.rules.forEach(function (rule) {
      rule.catId = cat.id;
      rule.catName = cat.name;
      list.push(rule);
    });
  });
  return list;
}
function maskDefaultRuleIds() {
  return maskAllRules().filter(function (r) { return r.on !== false; }).map(function (r) { return r.id; });
}

/* 收集全部命中区间，按优先级 / 长度取舍，保证同一区间只脱一次 */
function maskCollectHits(text, enabled) {
  const raw = [];
  MASK_CATS.forEach(function (cat) {
    cat.rules.forEach(function (rule) {
      if (!enabled.has(rule.id)) return;
      rule.patterns.forEach(function (p) {
        const re = new RegExp(p.re.source, p.re.flags);
        const g = p.g == null ? 0 : p.g;
        for (const m of text.matchAll(re)) {
          const idx = m.indices && m.indices[g];
          if (!idx) continue;
          const start = idx[0], end = idx[1];
          if (end <= start) continue;
          const value = m[g];
          if (rule.check && !rule.check(value)) continue;
          raw.push({ rule: rule, catId: cat.id, catName: cat.name, start: start, end: end, value: value });
        }
      });
    });
  });
  raw.sort(function (a, b) {
    return (b.rule.prio || 0) - (a.rule.prio || 0) ||
      (b.end - b.start) - (a.end - a.start) ||
      a.start - b.start;
  });
  const chosen = [];
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    let clash = false;
    for (let j = 0; j < chosen.length; j++) {
      if (c.start < chosen[j].end && c.end > chosen[j].start) { clash = true; break; }
    }
    if (!clash) chosen.push(c);
  }
  chosen.sort(function (a, b) { return a.start - b.start; });
  return chosen;
}

async function maskHashValue(v) {
  if (typeof crypto === "undefined" || !crypto.subtle) throw new Error("当前环境不支持 WebCrypto，哈希脱敏不可用");
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v));
  return Array.from(new Uint8Array(buf)).slice(0, 6).map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
}

/* 核心入口：text 原文，opts.rules 启用的规则 id 数组，opts.mode 为 mask / placeholder / full / hash */
async function maskText(text, opts) {
  opts = opts || {};
  const mode = opts.mode || "mask";
  const enabled = opts.rules instanceof Set ? opts.rules : new Set(opts.rules || maskDefaultRuleIds());
  const chosen = maskCollectHits(text, enabled);

  const placeholderIdx = new Map();   // ruleId → Map(原值 → 序号)
  const ruleUnique = new Map();       // ruleId → 去重后的命中数（决定占位符是否带编号）
  chosen.forEach(function (c) {
    let m = placeholderIdx.get(c.rule.id);
    if (!m) { m = new Map(); placeholderIdx.set(c.rule.id, m); }
    if (!m.has(c.value)) m.set(c.value, m.size + 1);
  });
  placeholderIdx.forEach(function (m, id) { ruleUnique.set(id, m.size); });

  const hashCache = new Map();
  const out = [];
  const hits = [];
  let last = 0;
  for (let i = 0; i < chosen.length; i++) {
    const c = chosen[i];
    const rule = c.rule;
    let rep;
    if (mode === "full") {
      rep = "******";
    } else if (mode === "placeholder") {
      const total = ruleUnique.get(rule.id) || 1;
      const n = placeholderIdx.get(rule.id).get(c.value);
      rep = "[" + rule.name + (total > 1 ? "_" + n : "") + "]";
    } else if (mode === "hash") {
      if (!hashCache.has(c.value)) hashCache.set(c.value, await maskHashValue(c.value));
      rep = hashCache.get(c.value);
    } else {
      rep = rule.mask ? rule.mask(c.value) : "******";
    }
    out.push(text.slice(last, c.start), rep);
    last = c.end;
    hits.push({
      ruleId: rule.id, ruleName: rule.name, catId: c.catId, catName: c.catName,
      start: c.start, end: c.end, original: c.value, replaced: rep
    });
  }
  out.push(text.slice(last));
  return { text: out.join(""), hits: hits };
}

/* ============ 面板 ============ */
let maskLastOut = "";
let maskLastHits = [];
let maskBusy = false;
let maskSourceName = "masked";

function maskRuleChecks() {
  return Array.prototype.slice.call(document.querySelectorAll("#maskCats input[data-rule]"));
}
function maskEnabledRuleIds() {
  return maskRuleChecks().filter(function (c) { return c.checked; }).map(function (c) { return c.dataset.rule; });
}
function maskSyncCatBoxes() {
  const all = maskRuleChecks();
  let onTotal = 0;
  const catNames = [];
  MASK_CATS.forEach(function (cat) {
    const list = all.filter(function (c) { return c.dataset.cat === cat.id; });
    const on = list.filter(function (c) { return c.checked; }).length;
    onTotal += on;
    if (on > 0) catNames.push(cat.name);
    const box = document.querySelector('#maskCats .mask-cat-head input[data-cat="' + cat.id + '"]');
    if (!box) return;
    box.checked = on === list.length && list.length > 0;
    box.indeterminate = on > 0 && on < list.length;
  });
  const sum = $("maskRuleSummary");
  if (sum) {
    sum.textContent = "已选 " + catNames.length + " / " + MASK_CATS.length + " 大类 · " + onTotal + " / " + all.length + " 条规则" +
      (catNames.length ? "（" + catNames.join("、") + "）" : "");
  }
}
function maskBuildCats() {
  const box = $("maskCats");
  box.innerHTML = "";
  MASK_CATS.forEach(function (cat) {
    const wrap = document.createElement("div");
    wrap.className = "mask-cat";
    const head = document.createElement("label");
    head.className = "mask-cat-head";
    const catChk = document.createElement("input");
    catChk.type = "checkbox";
    catChk.id = "maskCat_" + cat.id;
    catChk.dataset.cat = cat.id;
    const catName = document.createElement("span");
    catName.className = "mask-cat-name";
    catName.textContent = cat.name;
    const cnt = document.createElement("span");
    cnt.className = "hint";
    cnt.textContent = cat.rules.length + " 项";
    head.appendChild(catChk);
    head.appendChild(catName);
    head.appendChild(cnt);
    catChk.onchange = function () {
      maskRuleChecks().forEach(function (c) {
        if (c.dataset.cat === cat.id) c.checked = catChk.checked;
      });
      maskSetPresetActive(null);
      maskSyncCatBoxes();
    };
    const rulesBox = document.createElement("div");
    rulesBox.className = "mask-rules";
    cat.rules.forEach(function (rule) {
      const lbl = document.createElement("label");
      lbl.className = "mask-rule";
      lbl.title = rule.desc || "";
      const chk = document.createElement("input");
      chk.type = "checkbox";
      chk.dataset.rule = rule.id;
      chk.dataset.cat = cat.id;
      chk.checked = rule.on !== false;
      chk.onchange = function () { maskSetPresetActive(null); maskSyncCatBoxes(); };
      const txt = document.createElement("span");
      txt.textContent = rule.name;
      lbl.appendChild(chk);
      lbl.appendChild(txt);
      if (rule.conf === "低") {
        const tag = document.createElement("span");
        tag.className = "mask-conf";
        tag.textContent = "低";
        lbl.appendChild(tag);
      }
      rulesBox.appendChild(lbl);
    });
    wrap.appendChild(head);
    wrap.appendChild(rulesBox);
    box.appendChild(wrap);
  });
  maskSyncCatBoxes();
}
function maskUpdateCount() {
  const el = $("maskInCount");
  if (!el) return;
  const v = $("maskInput").value;
  el.textContent = v ? v.length + " 字符" : "";
}
function maskClearOutput() {
  maskLastOut = "";
  maskLastHits = [];
  $("maskOut").textContent = "";
  $("maskOutCount").textContent = "";
  $("maskStats").innerHTML = "";
}
function maskRenderStats(hits) {
  const el = $("maskStats");
  el.innerHTML = "";
  if (!hits.length) return;
  const byRule = new Map();
  hits.forEach(function (h) { byRule.set(h.ruleName, (byRule.get(h.ruleName) || 0) + 1); });
  el.appendChild(document.createTextNode("命中 " + hits.length + " 处："));
  byRule.forEach(function (n, name) {
    const pill = document.createElement("span");
    pill.className = "mask-hit";
    pill.textContent = name + " ×" + n;
    el.appendChild(pill);
  });
}
function maskApplyPreset(name) {
  const preset = MASK_PRESETS[name];
  if (!preset) return;
  const cats = preset.cats;
  maskRuleChecks().forEach(function (c) {
    const rule = maskFindRule(c.dataset.rule);
    c.checked = !cats || (cats.indexOf(c.dataset.cat) >= 0 && rule && rule.on !== false);
  });
  maskSyncCatBoxes();
  maskSetPresetActive(name);
  setStatus("idle", "已按「" + preset.label + "」预设勾选，点击「脱敏」执行");
}
function maskSetPresetActive(name) {
  document.querySelectorAll("#tool-mask .mask-preset").forEach(function (b) {
    b.classList.toggle("active", b.dataset.preset === name);
  });
}
function maskFindRule(id) {
  const all = maskAllRules();
  for (let i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
  return null;
}
async function doMaskRun() {
  if (maskBusy) return;
  const text = $("maskInput").value;
  if (!text) {
    setStatus("err", "请先输入或载入要脱敏的文本");
    maskClearOutput();
    return;
  }
  const enabled = maskEnabledRuleIds();
  if (!enabled.length) {
    setStatus("err", "请至少勾选一个敏感信息类型");
    return;
  }
  maskBusy = true;
  const btn = $("maskRun");
  btn.disabled = true;
  setStatus("idle", "正在脱敏…");
  try {
    const res = await maskText(text, { mode: $("maskMode").value, rules: enabled });
    maskLastOut = res.text;
    maskLastHits = res.hits;
    $("maskOut").textContent = res.text;
    $("maskOutCount").textContent = res.text.length + " 字符";
    maskRenderStats(res.hits);
    if (!res.hits.length) setStatus("idle", "未命中任何已勾选的敏感信息类型（可检查分类勾选或尝试「全部」）");
    else setStatus("ok", "✓ 已脱敏 " + res.hits.length + " 处敏感信息");
  } catch (e) {
    maskClearOutput();
    setStatus("err", (e && e.message) || String(e));
  } finally {
    maskBusy = false;
    btn.disabled = false;
  }
}
function maskFillSample() {
  $("maskInput").value = MASK_SAMPLE;
  maskUpdateCount();
  maskClearOutput();
  setStatus("idle", "已填入示例，点击「脱敏」查看效果");
}
function maskClearAll() {
  $("maskInput").value = "";
  maskUpdateCount();
  maskClearOutput();
  maskSourceName = "masked";
  setStatus("idle", "已清空");
}
function maskLoadFile(f) {
  const reader = new FileReader();
  reader.onload = function () {
    $("maskInput").value = String(reader.result);
    maskUpdateCount();
    maskClearOutput();
    maskSourceName = (f.name || "masked").replace(/\.[^.]+$/, "");
    setStatus("ok", "已载入 " + f.name + "，点击「脱敏」执行");
  };
  reader.onerror = function () { setStatus("err", "读取文件失败：" + f.name); };
  reader.readAsText(f);
}
function maskSaveResult() {
  if (!maskLastOut) { setStatus("idle", "没有可保存的结果"); return; }
  const blob = new Blob([maskLastOut], { type: "text/plain" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = maskSourceName + ".masked.txt";
  a.click();
  URL.revokeObjectURL(a.href);
  setStatus("ok", "✓ 已保存脱敏结果");
}

if (typeof document !== "undefined" && document.getElementById("maskCats")) {
  maskBuildCats();
  maskUpdateCount();
}
