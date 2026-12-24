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
/* IPv4 后面的点分数字既可能是日志里的 IP.端口，也可能是版本号中间的段；
 * 靠上下文与端口范围区分，避免「为了排障保留 IP」变成漏脱 */
function maskIpv4Ok(v, m) {
  if (maskIsMaskAddr(v)) return false;
  if (!m) return true;
  const s = m.input, st = m.index, en = st + v.length;
  const before = s.slice(Math.max(0, st - 24), st);
  if (/\b(?:version|ver|rev|build|版本)\s*[=:：]?\s*$/i.test(before)) return false;
  const after = s.slice(en);
  if (!/^\./.test(after)) return true;
  const dot = /^\.(\d{1,5})(?![\d.])/.exec(after);
  if (!dot || +dot[1] > 65535) return false;
  /* 短端口与版本号末段同形：只有地址里出现三位段时才当端口 */
  if (dot[1].length < 4 && !v.split(".").some(function (o) { return o.length === 3; })) return false;
  return true;
}
function maskShannonEntropy(v) {
  const freq = {};
  for (let i = 0; i < v.length; i++) { const ch = v[i]; freq[ch] = (freq[ch] || 0) + 1; }
  let h = 0;
  for (const k in freq) { const p = freq[k] / v.length; h -= p * Math.log2(p); }
  return h;
}
function maskHighEntropyOk(v) {
  if (v.length < 24) return false;
  if (maskShannonEntropy(v) < 4.2) return false;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(function (r) { return r.test(v); }).length;
  return classes >= 2;
}
/* 无厂商前缀的接口 token / api key / 签名：纯数字单号与大写常量枚举不算凭证 */
function maskApiTokenOk(v) {
  if (v.length < 20 || v.length > 128) return false;
  const classes = [/[a-z]/, /[A-Z]/, /\d/].filter(function (r) { return r.test(v); }).length;
  if (classes < 2 || /^[A-Z0-9_]+$/.test(v)) return false;
  return maskShannonEntropy(v) >= 4.0;
}
/* 接口报文中业务单号键名后的数字，形态像座机号或银行卡时也不是个人联系方式 */
function maskBizCodeContext(m) {
  if (!m || !m.input) return false;
  const before = m.input.slice(Math.max(0, m.index - 40), m.index);
  const km = /([A-Za-z_][A-Za-z0-9_.-]*)["']?\s*[:=]\s*["']?$/.exec(before);
  if (!km) return false;
  const key = km[1];
  /* 整键名 / 下划线与驼峰后缀；不能直接子串匹配，否则 valid 这类以 id 结尾的词会被当成业务键 */
  return /(?:^|[_-])(?:receipt|order|transaction|trans|serial|tracking|trade|flow|request|msg|message|seq|biz|erp|warehouse|company|code|id)s?$/i.test(key) ||
    /[a-z0-9](?:Receipt|Order|Transaction|Trans|Serial|Tracking|Trade|Flow|Request|Msg|Message|Seq|Biz|Erp|Warehouse|Company|Code|Id)s?$/.test(key);
}
/* 接口日志里整段 JSON / XML 常被双引号包住、内部引号写成 ""；不还原会让字段名与值的匹配失效 */
function maskUnwrapQuoted(text) {
  const m = /^(\s*)"([\s\S]+)"(\s*)$/.exec(text);
  if (m && m[2].indexOf('""') >= 0 && /^\s*[{\[<]/.test(m[2])) {
    return { text: m[1] + m[2].replace(/""/g, '"') + m[3], unwrapped: true };
  }
  return { text: text, unwrapped: false };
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
        check: function (v, m) { return !maskBizCodeContext(m); },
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
        desc: "省 / 市 + 区 / 县 + 后续地址，或省 / 市 + 路 / 街 / 园区 + 号 / 栋，以及 province / city / region / address 等字段值；误报较高，默认关闭，建议配合人工复核",
        patterns: [
          /* 只要出现「市 + 区 / 县」，后续整段即按地址脱敏，不要求道路 / 门牌关键词 */
          { re: /(?:[\u4e00-\u9fa5]{2,6}(?:省|自治区|市)){1,3}[\u4e00-\u9fa5]{1,6}?(?:区|县|旗)[^\r\n"'<>，,。；;、\[\]{}()（）]+/gd },
          { re: /(?:[\u4e00-\u9fa5]{2,6}(?:省|自治区|市)){1,3}[\u4e00-\u9fa5A-Za-z0-9\-\s]{0,24}?(?:路|街|大道|巷|弄|村|镇|小区|花园|大厦|广场|园区|产业园|工业园|科技园|软件园|创意园|物流园)[\u4e00-\u9fa5A-Za-z0-9\-\s]{0,16}?(?:号|栋|幢|座|单元|室|楼|层)[\u4e00-\u9fa5A-Za-z0-9\-#]{0,10}/gd },
          /* 地址类字段按字段名脱敏：键名精确匹配并允许 shop_ / _name 等前后缀，避免 capacity 里的 city 误伤 */
          { re: /(^|[\s,;{(&?"'])(["']?)((?:[A-Za-z0-9]+[_.-])?(?:province|city|region|district|county|address|addr|street)(?:[_.-][A-Za-z0-9]+)?)\2\s*[:=]\s*(["']?)([^\s"'&;,}]+|(?<=["'])[^\n]*?(?=\4))\4/dgi, g: 5 },
          { re: /<((?:[A-Za-z0-9]+[_.-])?(?:province|city|region|district|county|address|addr|street)(?:[_.-][A-Za-z0-9]+)?)(?:\s[^>]*)?>\s*([^<\n]*?)\s*<\/\1>/dgi, g: 2 }
        ],
        mask: function (v) { return (v.length > 6 ? v.slice(0, 6) : v.slice(0, 2)) + "****"; }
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
        desc: "IPv4 地址（每段 0–255 校验，支持日志里的 IP.端口，排除版本号误报），保留前两段",
        patterns: [{ re: /(?<![\w.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?![\w])/gd }],
        check: maskIpv4Ok,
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
        desc: ".env / properties / YAML / JSON / 查询参数与 XML 元素 / 属性里的凭证键值（含 AppKey / AppSecret / apiToken 等），不限长度；引号值可含空格",
        patterns: [
          {
            re: /(^|[\s,;{(&?"'])(["']?)(?:[A-Za-z0-9_.-]*(?:password|passwd|pwd|secret[_-]?access[_-]?key|secret[_-]?key|secretkey|secret|token|api[_-]?key|apikey|app[_-]?key|app[_-]?secret|api[_-]?token|access[_-]?key|accesskey|private[_-]?key|privatekey|credential|auth[_-]?token|refresh[_-]?token|id[_-]?token|session[_-]?id|sessid|api[_-]?secret|client[_-]?secret|client[_-]?key|passphrase|encrypt[_-]?key|signature|sig|x-amz-signature|x-amz-credential|access_token|refresh_token|session_token|aws_secret_access_key|aws_access_key_id|accountkey|shared[_-]?key|authorization))\2\s*[:=]\s*(["']?)([^\s"'&;,}]+|(?<=["'])[^\n]*?(?=\3))\3/dgi, g: 4
          },
          /* XML 元素与 key=value 的捕获组位置不同，单独一条而不是合并进上面的正则 */
          { re: /<([A-Za-z0-9_.-]*(?:password|passwd|pwd|secret[_-]?access[_-]?key|secret[_-]?key|secretkey|secret|token|api[_-]?key|apikey|app[_-]?key|app[_-]?secret|api[_-]?token|access[_-]?key|accesskey|private[_-]?key|privatekey|credential|auth[_-]?token|refresh[_-]?token|id[_-]?token|session[_-]?id|sessid|api[_-]?secret|client[_-]?secret|client[_-]?key|passphrase|encrypt[_-]?key|signature|sig|x-amz-signature|x-amz-credential|access_token|refresh_token|session_token|aws_secret_access_key|aws_access_key_id|accountkey|shared[_-]?key|authorization))>\s*([^<\n]*?)\s*<\/\1>/dgi, g: 2 },
          /* api / appId 按整体键名匹配：api 若为子串会把 rapid 之类字段名也脱掉 */
          { re: /(^|[\s,;{(&?"'])(["']?)(?:api|app[_-]?id|application[_-]?id)\2\s*[:=]\s*(["']?)([^\s"'&;,}]+|(?<=["'])[^\n]*?(?=\3))\3/dgi, g: 4 },
          { re: /<(api|app[_-]?id|application[_-]?id)>\s*([^<\n]*?)\s*<\/\1>/dgi, g: 2 }
        ],
        mask: function () { return "******"; }
      },
      {
        id: "api_token", name: "接口高熵令牌 / API Key", conf: "中", on: true, prio: 76,
        desc: "接口 XML / JSON 中无厂商前缀的 token / api key / 签名（长度 20–128、混合字符且香农熵 ≥ 4.0）；业务单号与大写常量枚举不误伤",
        patterns: [{ re: /[A-Za-z0-9+\/_=-]{20,}/gd }],
        check: function (v) { return maskApiTokenOk(v); },
        mask: function (v) { return v.slice(0, 4) + "******"; }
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
        check: function (v, m) {
          const d = v.replace(/\D/g, "");
          if (d.length < 13 || d.length > 19 || !maskLuhnOk(d)) return false;
          /* 接口报文里的业务单号（ReceiptId / TransactionId 等）碰巧过 Luhn 也不是银行卡 */
          return !maskBizCodeContext(m);
        },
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

/* 场景预设：可多选，按选中的预设取并集勾选相应大类的默认规则（低置信项不勾）；all 勾选全部（含低置信） */
const MASK_PRESETS = {
  personal: { label: "个人信息", cats: ["personal"] },
  ops: { label: "运维排障配置", cats: ["netconfig", "network", "personal"] },
  device: { label: "设备配置", cats: ["netconfig"] },
  debug: { label: "开发调试", cats: ["secret", "network"] },
  finance: { label: "财务结算", cats: ["finance", "personal"] },
  all: { label: "全部", cats: null }
};
/* 自定义场景：用户把当前勾选的规则集原样存成命名场景，存 localStorage；与内置预设一样可多选叠加 */
const MASK_PRESET_STORE = "itemify.mask.presets.v1";
const MASK_PRESET_NAME_MAX = 20;
let maskCustomPresets = [];
let maskPresetEditMode = null;
let maskPresetSeq = 0;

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
          if (rule.check && !rule.check(value, m, start, end)) continue;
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
      maskClearPresets();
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
      chk.onchange = function () { maskClearPresets(); maskSyncCatBoxes(); };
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
function maskActivePresetNames() {
  return Array.prototype.slice.call(document.querySelectorAll("#tool-mask .mask-preset.active")).map(function (b) { return b.dataset.preset; });
}
function maskClearPresets() {
  document.querySelectorAll("#tool-mask .mask-preset[data-preset]").forEach(function (b) {
    b.classList.remove("active");
    b.setAttribute("aria-pressed", "false");
  });
}
function maskCustomPresetById(id) {
  for (let i = 0; i < maskCustomPresets.length; i++) if (maskCustomPresets[i].id === id) return maskCustomPresets[i];
  return null;
}
function maskPresetLabel(id) {
  if (MASK_PRESETS[id]) return MASK_PRESETS[id].label;
  const c = maskCustomPresetById(id);
  return c ? c.name : id;
}
function maskNewPresetId() {
  maskPresetSeq++;
  return "c" + Date.now().toString(36) + maskPresetSeq.toString(36) + Math.random().toString(36).slice(2, 5);
}
function maskLoadCustomPresets() {
  maskCustomPresets = [];
  let raw = null;
  try { raw = localStorage.getItem(MASK_PRESET_STORE); } catch (e) { return; }
  if (!raw) return;
  let arr;
  try { arr = JSON.parse(raw); } catch (e) { return; }
  if (!Array.isArray(arr)) return;
  const valid = new Set(maskAllRules().map(function (r) { return r.id; }));
  const seenName = new Set();
  arr.forEach(function (p) {
    if (!p || typeof p.name !== "string") return;
    const name = p.name.trim().slice(0, MASK_PRESET_NAME_MAX);
    if (!name || seenName.has(name)) return;
    const rules = Array.isArray(p.rules) ? p.rules.filter(function (r) { return typeof r === "string" && valid.has(r); }).filter(function (r, i, list) { return list.indexOf(r) === i; }) : [];
    if (!rules.length) return;
    const id = typeof p.id === "string" && p.id && !MASK_PRESETS[p.id] && !maskCustomPresetById(p.id) ? p.id : maskNewPresetId();
    seenName.add(name);
    maskCustomPresets.push({ id: id, name: name, rules: rules });
  });
}
function maskStoreCustomPresets() {
  try { localStorage.setItem(MASK_PRESET_STORE, JSON.stringify(maskCustomPresets)); } catch (e) {}
}
function maskRenderCustomPresets() {
  const box = $("maskCustomPresets");
  if (!box) return;
  const active = maskActivePresetNames();
  box.innerHTML = "";
  maskCustomPresets.forEach(function (p) {
    const item = document.createElement("span");
    item.className = "mask-custom-item";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mask-preset mask-preset-custom";
    btn.dataset.preset = p.id;
    const on = active.indexOf(p.id) >= 0;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.title = p.rules.length + " 条规则 · 双击重命名";
    btn.textContent = p.name;
    btn.onclick = function () { maskTogglePreset(p.id); };
    btn.ondblclick = function () { maskOpenPresetEdit({ mode: "rename", id: p.id }); };
    const del = document.createElement("button");
    del.type = "button";
    del.className = "mask-preset-del";
    del.title = "删除场景「" + p.name + "」";
    del.setAttribute("aria-label", "删除场景 " + p.name);
    del.textContent = "×";
    del.onclick = function (e) { e.stopPropagation(); maskDeleteCustomPreset(p.id); };
    item.appendChild(btn);
    item.appendChild(del);
    box.appendChild(item);
  });
}
/* 多选预设按并集勾选：内置按大类（「全部」含低置信 43 条）、自定义按保存的规则集原样；一个都没选时回到默认规则 */
function maskSyncPresetRules(names) {
  const active = names || maskActivePresetNames();
  let all = false;
  let any = false;
  const cats = [];
  const rulesOn = new Set();
  active.forEach(function (n) {
    const b = MASK_PRESETS[n];
    if (b) {
      any = true;
      if (!b.cats) { all = true; return; }
      b.cats.forEach(function (c) { if (cats.indexOf(c) < 0) cats.push(c); });
      return;
    }
    const c = maskCustomPresetById(n);
    if (c) { any = true; c.rules.forEach(function (r) { rulesOn.add(r); }); }
  });
  maskRuleChecks().forEach(function (c) {
    const rule = maskFindRule(c.dataset.rule);
    if (!any) { c.checked = !!(rule && rule.on !== false); return; }
    c.checked = all || rulesOn.has(c.dataset.rule) || (cats.indexOf(c.dataset.cat) >= 0 && !!rule && rule.on !== false);
  });
  maskSyncCatBoxes();
}
function maskTogglePreset(name) {
  if (!MASK_PRESETS[name] && !maskCustomPresetById(name)) return;
  const btn = document.querySelector('#tool-mask .mask-preset[data-preset="' + name + '"]');
  if (!btn) return;
  const on = !btn.classList.contains("active");
  btn.classList.toggle("active", on);
  btn.setAttribute("aria-pressed", on ? "true" : "false");
  const active = maskActivePresetNames();
  maskSyncPresetRules(active);
  if (!active.length) setStatus("idle", "已取消全部场景预设，恢复默认规则勾选");
  else setStatus("idle", "已选预设「" + active.map(maskPresetLabel).join(" + ") + "」，点击「脱敏」执行");
}
function maskOpenPresetEdit(target) {
  const wrap = $("maskPresetEdit");
  const input = $("maskPresetName");
  if (!wrap || !input || !target) return;
  if (target.mode === "rename") {
    const c = maskCustomPresetById(target.id);
    if (!c) return;
    input.value = c.name;
    $("maskPresetNameOk").textContent = "保存";
  } else {
    input.value = "";
    $("maskPresetNameOk").textContent = "确定";
  }
  maskPresetEditMode = target;
  wrap.hidden = false;
  input.focus();
  input.select();
}
function maskClosePresetEdit() {
  maskPresetEditMode = null;
  const wrap = $("maskPresetEdit");
  if (wrap) wrap.hidden = true;
}
function maskSavePresetEdit() {
  const edit = maskPresetEditMode;
  if (!edit) return;
  const input = $("maskPresetName");
  const name = input.value.trim().slice(0, MASK_PRESET_NAME_MAX);
  if (!name) { setStatus("err", "请输入场景名称"); input.focus(); return; }
  const dup = maskCustomPresets.some(function (p) { return p.name === name && !(edit.mode === "rename" && p.id === edit.id); });
  if (dup) { setStatus("err", "已有同名场景「" + name + "」"); input.focus(); return; }
  if (edit.mode === "rename") {
    const c = maskCustomPresetById(edit.id);
    if (!c) { maskClosePresetEdit(); return; }
    c.name = name;
    maskStoreCustomPresets();
    maskRenderCustomPresets();
    maskClosePresetEdit();
    setStatus("ok", "✓ 场景已重命名为「" + name + "」");
    return;
  }
  const rules = maskEnabledRuleIds();
  if (!rules.length) { setStatus("err", "请先勾选至少一条规则，再存为场景"); input.focus(); return; }
  maskCustomPresets.push({ id: maskNewPresetId(), name: name, rules: rules });
  maskStoreCustomPresets();
  maskRenderCustomPresets();
  maskClosePresetEdit();
  setStatus("ok", "✓ 已保存场景「" + name + "」（" + rules.length + " 条规则），点击场景按钮即可套用");
}
function maskDeleteCustomPreset(id) {
  const idx = maskCustomPresets.findIndex(function (p) { return p.id === id; });
  if (idx < 0) return;
  const name = maskCustomPresets[idx].name;
  maskCustomPresets.splice(idx, 1);
  maskStoreCustomPresets();
  if (maskPresetEditMode && maskPresetEditMode.mode === "rename" && maskPresetEditMode.id === id) maskClosePresetEdit();
  maskRenderCustomPresets();
  maskSyncPresetRules(maskActivePresetNames());
  setStatus("idle", "已删除场景「" + name + "」");
}
function maskFindRule(id) {
  const all = maskAllRules();
  for (let i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
  return null;
}
async function doMaskRun() {
  if (maskBusy) return;
  const pre = maskUnwrapQuoted($("maskInput").value);
  const text = pre.text;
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
    const note = pre.unwrapped ? '（已自动还原外层双引号与 "" 转义）' : "";
    if (!res.hits.length) setStatus("idle", "未命中任何已勾选的敏感信息类型（可检查分类勾选或尝试「全部」）" + note);
    else setStatus("ok", "✓ 已脱敏 " + res.hits.length + " 处敏感信息" + note);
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
  maskLoadCustomPresets();
  maskRenderCustomPresets();
  maskUpdateCount();
}
