/* Itemify · tool-sshkey
 * 工具：SSH 密钥 —— 两条路线并存
 *   1. 浏览器内生成：WebCrypto 生成 Ed25519 / ECDSA / RSA，按 openssh-key-v1 封装成
 *      ssh-keygen 能直接读的私钥（无密码短语）
 *   2. 脚本路线：写不了 ~/.ssh 也执行不了 shell，所以参数拼成脚本由用户复制执行
 * 参考 create-ssh-key.sh 的流程与安全取舍（有密码短语时不把口令写进命令行） */
"use strict";

const SSH_SCENES = [
  {
    id: "yunxiao_region",
    name: "云效 Codeup · Region 版",
    /* Region 版（地域组织）：组织专属域名，Host 由「站点用户名-站点区域」拼出；站点用户名不预设，避免把具体站点写进代码；站点区域默认 cn-shenzhen */
    hostTpl: "{user}-{region}.devops.aliyuncs.com",
    region: "cn-shenzhen",
    user: "",
    userLabel: "站点用户名",
    userEditable: true,
    hint: "Region 版（地域组织）：Host 由「站点用户名-站点区域」拼出（组织专属域名）",
    platform: "云效：头像 → 个人设置 → SSH 公钥",
    fp: "云效控制台显示的是 MD5 指纹"
  },
  {
    id: "yunxiao_center",
    name: "云效 Codeup · 中心版",
    /* 中心版（公共云）：统一域名，固定用户名 git */
    host: "codeup.aliyun.com",
    user: "git",
    hint: "中心版（公共云）：统一域名 codeup.aliyun.com、用户名 git",
    platform: "云效：头像 → 个人设置 → SSH 公钥",
    fp: "云效控制台显示的是 MD5 指纹"
  },
  {
    id: "github",
    name: "GitHub",
    host: "github.com",
    user: "git",
    hint: "GitHub 固定用 Host github.com、用户名 git",
    platform: "GitHub：Settings → SSH and GPG keys → New SSH key",
    fp: "GitHub 显示的是 SHA256 指纹"
  }
];
/* 去掉容易看错的 0/O/1/l/I */
const SSH_PW_POOL = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function sshScene() {
  const id = $("sshScene").value;
  return SSH_SCENES.filter(function (s) { return s.id === id; })[0] || SSH_SCENES[0];
}
function sshGenPass() {
  let s = "";
  for (let i = 0; i < 11; i++) s += SSH_PW_POOL[secureRandomInt(SSH_PW_POOL.length)];
  return s;
}
/* shell 双引号内的转义 */
function shq(s) { return '"' + String(s).replace(/([\\"$`])/g, "\\$1") + '"'; }
/* 路径专用：开头的 ~ 必须换成 $HOME。带引号的 "~/x" shell 不会展开 ~，
 * 会老老实实建一个名叫 ~ 的目录；$HOME 在双引号里仍会展开，兼顾安全与正确 */
function shPath(p) {
  const s = String(p);
  if (s === "~" || s.indexOf("~/") === 0) {
    return '"$HOME' + s.slice(1).replace(/(["\\$`])/g, "\\$1") + '"';
  }
  return shq(s);
}

/* 用户手动改过的字段：切场景时不再被该场景的默认值覆盖。
 * 文件名额外还有一层语义：换算法时视为重新取默认名（见 sshSyncType）。
 * 想整体退回场景默认，点「↺ 恢复场景默认」。 */
const sshTouched = { file: false, comment: false, user: false, region: false };
/* 短码字符池：去掉容易看错的 i l o 0 1，4 位约百万种组合 */
const SSH_ID_POOL = "abcdefghjkmnpqrstuvwxyz23456789";
function sshShortId() {
  let s = "";
  for (let i = 0; i < 4; i++) s += SSH_ID_POOL[secureRandomInt(SSH_ID_POOL.length)];
  return s;
}
/* 场景段：Region 版用 yunxiao_<站点用户名>（没填 / 含非法字符时退回 yunxiao_region），中心版 yunxiao_center、GitHub github。
 * 默认文件名 = 算法_场景段_短码；默认备注 = 场景段-YYMMDDHHmmss */
function sshSceneTag() {
  const s = sshScene();
  const userTag = $("sshUser").value.trim().replace(/[^A-Za-z0-9._-]+/g, "_");
  return s.userEditable ? "yunxiao_" + (userTag || "region") : s.id;
}
/* 短码 / 备注时间戳单独存一份、只在切场景（换算法）时重抽 —— 打站点用户名时文件名 / 备注要实时跟着变，短码与时间戳不能跟着抖 */
let sshFileShort = sshShortId();
function sshShortStamp() {
  const d = new Date();
  const p = function (n) { return String(n).padStart(2, "0"); };
  return String(d.getFullYear()).slice(-2) + p(d.getMonth() + 1) + p(d.getDate()) + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}
let sshCommentStamp = sshShortStamp();
function sshDefaultFile() {
  const base = $("sshType").value === "rsa" ? "id_rsa" : "id_ed25519";
  return base + "_" + sshSceneTag() + "_" + sshFileShort;
}
function sshDefaultComment() {
  return sshSceneTag() + "-" + sshCommentStamp;
}
function sshOpts() {
  const type = $("sshType").value;
  const dir = ($("sshDir").value.trim() || "~/.ssh").replace(/\/+$/, "");
  const file = $("sshFile").value.trim() || (type === "rsa" ? "id_rsa" : "id_ed25519");
  const keyPath = dir + "/" + file;
  const sc = sshScene();
  return {
    type: type,
    bits: $("sshBits").value,
    dir: dir,
    file: file,
    keyPath: keyPath,
    pubPath: keyPath + ".pub",
    comment: $("sshComment").value.trim(),
    usePass: $("sshUsePass").checked,
    pass: $("sshPass").value,
    writeConfig: $("sshWriteConfig").checked,
    host: sshHostValue(),
    /* 只有 Region 版可填站点用户名，中心版 / GitHub 固定 git */
    user: sc.userEditable ? $("sshUser").value.trim() : sc.user
  };
}
function sshCmd(o) {
  const parts = ["ssh-keygen", "-t " + o.type];
  if (o.type === "rsa") parts.push("-b " + o.bits);
  if (o.comment) parts.push("-C " + shq(o.comment));
  parts.push("-f " + shPath(o.keyPath));
  // 有密码短语时刻意不写 -N：写进命令行会暴露在 ps 里，交给 ssh-keygen 交互询问
  if (!o.usePass) parts.push("-N " + shq(""));
  return parts.join(" ");
}
/* ~/.ssh/config 片段。每一行都配一句「为什么」——这段配置是要被人读、被人改的，
 * 只有指令没有注释的话，日后根本判断不出哪行能删、删了会怎样 */
function sshConfig(o) {
  const L = [];
  L.push("# " + sshScene().name + " —— 由 Itemify「SSH 密钥」工具生成");
  L.push("# 用途：让 ssh / git 连 " + o.host + " 时自动套用下面的用户名与私钥");
  L.push("# 追加进 " + o.dir + "/config（是追加，不是覆盖 —— 里面通常还有别的平台）");
  L.push("");
  L.push("Host " + o.host);
  L.push("  # ↑ 别名：ssh / git 里写这个值就会套用本段配置");
  L.push("  HostName " + o.host);
  L.push("  # ↑ 真实主机名。与别名相同时可省，写上是为了日后把别名改短时不用再补");
  L.push("  User " + o.user);
  const sid = sshScene().id;
  L.push("  # ↑ 登录用户名。" + (sid === "github"
    ? "GitHub 固定用 git"
    : sid === "yunxiao_center"
      ? "云效中心版（公共云）固定用 git"
      : "云效 Region 版必须填站点用户名（实例标识），填 git 会一直 Permission denied"));
  L.push("  IdentityFile " + o.keyPath);
  L.push("  # ↑ 用哪把私钥 —— 与脚本里生成的那把是同一个路径");
  L.push("  IdentitiesOnly yes");
  L.push("  # ↑ 只用上面这把，不挨个去试 agent 与默认路径里的其它密钥；");
  L.push("  #   本机有多把密钥时，否则会因「认证尝试次数超限」而 Permission denied");
  L.push("  AddKeysToAgent yes");
  L.push("  # ↑ 首次用这把密钥时自动加进 ssh-agent，本次会话内不再重复问口令");
  L.push("  #   （标准 OpenSSH 选项，macOS / Linux 都有）");
  L.push("  UseKeychain yes");
  L.push("  # ↑ macOS 专有选项：Apple 给 OpenSSH 打的补丁，标准 OpenSSH 里没有这一项。");
  L.push("  #   作用是把口令存进系统钥匙串，重开机后自动解锁，不用再输。");
  L.push("  #   注意：本文件若被拷到 Linux / WSL / Linux 容器里用，ssh 会直接报");
  L.push("  #   「Bad configuration option: usekeychain」，且整份 config 解析失败、哪儿都连不上。");
  L.push("  #   处置：删掉本行；或在 config 最开头加一行「IgnoreUnknown UseKeychain」");
  L.push("  #   （该行必须排在 UseKeychain 之前，排后面照样报错）");
  return L.join("\n");
}
function sshScript(o) {
  const L = [];
  L.push("#!/usr/bin/env bash");
  L.push("set -euo pipefail");
  L.push("");
  L.push("# 1. 目录就绪");
  L.push("mkdir -p " + shPath(o.dir));
  L.push("chmod 700 " + shPath(o.dir));
  L.push("#    ↑ 700：~/.ssh 只许本人进入；权限一松，ssh 会直接拒绝使用里面的密钥");
  L.push("");
  L.push("# 2. 生成密钥对");
  L.push(sshCmd(o));
  if (o.usePass) {
    L.push("#    ↑ 运行时会让输入两次密码短语，用上面生成的这个；写进命令行会暴露在 ps 里");
  }
  L.push("");
  L.push("# 3. 修权限（私钥 600 / 公钥 644）");
  L.push("chmod 600 " + shPath(o.keyPath));
  L.push("chmod 644 " + shPath(o.pubPath));
  L.push("");
  L.push("# 4. 自检");
  if (o.usePass) {
    L.push("#    ↑ 私钥带密码短语，反推公钥需要先输口令，脚本里不交互输入，");
    L.push("#      所以这里只校验公钥本身能读、格式合法");
    L.push("ssh-keygen -lf " + shPath(o.pubPath) + " >/dev/null && echo '公钥校验通过（私钥已加密，跳过配对反推）'");
  } else {
    L.push("#    ↑ 用私钥反推公钥、与 .pub 逐字比对，确认两者确实配对 ——");
    L.push("#      否则把不匹配的公钥贴到平台，之后怎么连都不通");
    L.push("diff <(ssh-keygen -y -f " + shPath(o.keyPath) + " | cut -d' ' -f1,2) <(cut -d' ' -f1,2 " + shPath(o.pubPath) + ") \\");
    L.push("  && echo '公私钥配对校验通过'");
  }
  L.push("");
  L.push("# 5. 指纹（GitHub 看 SHA256，云效控制台看 MD5）");
  L.push("ssh-keygen -E sha256 -lf " + shPath(o.pubPath));
  L.push("ssh-keygen -E md5 -lf " + shPath(o.pubPath));
  L.push("");
  L.push("# 6. 公钥内容 —— 整行复制到平台");
  L.push("cat " + shPath(o.pubPath));
  if (o.writeConfig && o.host) {
    const esc = o.host.replace(/\./g, "\\.");
    L.push("");
    L.push("# 7. 写入 ~/.ssh/config");
    L.push("#    先查 config 里是否已有同名 Host；有就跳过，不重复追加");
    L.push("#    （正则里的点号已转义，否则 github.com 会被当成任意字符去匹配）");
    L.push("CONFIG=" + shPath(o.dir + "/config"));
    L.push("touch \"$CONFIG\" && chmod 600 \"$CONFIG\"");
    L.push("#    ↑ 不存在先建好；600 是因为 config 里可能记着内网主机名，不该让同机他人读到");
    L.push("if grep -qE \"^[[:space:]]*Host[[:space:]]+" + esc + "[[:space:]]*$\" \"$CONFIG\"; then");
    L.push("  echo 'config 中已有 Host " + o.host + "，跳过'");
    L.push("else");
    L.push("  # 收尾符写成带引号的 'CFG'：引号会关掉变量展开，配置里的 $ 与反引号原样写入");
    L.push("  cat >> \"$CONFIG\" <<'CFG'");
    L.push(sshConfig(o));
    L.push("CFG");
    L.push("  echo '已写入 ~/.ssh/config：Host " + o.host + "'");
    L.push("fi");
  }
  return L.join("\n");
}

function sshDownload(name, text) {
  const blob = new Blob([text], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 0);
}
function sshBlock(title, code, extra) {
  return "<div class='ssh-block'><div class='ssh-block-title'>" + title + "</div>" +
    "<pre class='codeout'>" + escapeHtmlLight(code) + "</pre>" + (extra || "") + "</div>";
}
/* 脚本文件名：create-ssh-key-<密钥文件名>.sh，如 create-ssh-key-id_ed25519_yunxiao_k7m2.sh
 * 密钥文件名自带的平台与随机短码（id_ed25519_<场景>_<短码>）已经表达了「这是哪把密钥」，
 * 所以不再重复拼一段场景名；又因为短码唯一，同场景给多把密钥下载脚本时
 * 也不会在 ~/Downloads 里同名互相覆盖。
 * 取 sshOpts().file 而不是重写一遍默认值逻辑，保证脚本名与脚本正文里的密钥路径永远是同一个值 */
function sshScriptName() { return "create-ssh-key-" + sshOpts().file + ".sh"; }
/* 带密码短语时的解锁命令。口令交给 ssh-add 交互提示输入，绝不写进命令行 ——
 * 写进去会暴露在 `ps` 与 shell history 里，与 sshCmd 里刻意不写 -N 是同一个取舍 */
function sshUnlockCmds(o) {
  const key = shPath(o.keyPath);
  const L = [];
  L.push("# 解锁 ssh-agent：本次会话内 ssh / git 不再问口令");
  L.push("ssh-add " + key);
  L.push("");
  L.push("# macOS 可选：同时存进钥匙串，之后重开机也能自动解锁");
  L.push("ssh-add --apple-use-keychain " + key);
  L.push("#   ↑ 要真正生效，config 里该 Host 下得有 UseKeychain yes（见上面的 config 片段）");
  L.push("");
  L.push("# 查看 agent 里已解锁的密钥");
  L.push("ssh-add -l");
  if (o.host && o.user) {
    L.push("");
    L.push("# 验证连通（agent 已解锁则不再问口令）");
    L.push("ssh -T " + o.user + "@" + o.host);
  }
  return L.join("\n");
}
/* ===== 浏览器内生成密钥对 =====
 * 为什么能这么做：WebCrypto 生成密钥后导出，按 OpenSSH 的 openssh-key-v1 容器封装，
 * ssh-keygen 可直接读 —— 已用 ssh-keygen -y 反推公钥与本工具算出的串逐字比对验证过。
 * 为什么不给这条路加密码短语：OpenSSH 加密私钥用 bcrypt_pbkdf，WebCrypto 里没有。
 * 硬做的结果只能是「勾了密码短语、下载到的私钥仍是明文」这种伪支持，所以勾选时
 * 直接把用户引到脚本路线 —— 口令由 ssh-keygen 交互输入，不进命令行也不进文件 */
function sshB64(u8) {
  let s = "";
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s);
}
/* JWK 里的 n / e / d 等是 base64url，转成字节才能装进 SSH 的 mpint */
function sshB64UrlToBytes(s) {
  const t = String(s).replace(/-/g, "+").replace(/_/g, "/");
  const pad = t.length % 4 ? "=".repeat(4 - (t.length % 4)) : "";
  const bin = atob(t + pad);
  const o = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i);
  return o;
}
function sshU32(n) {
  return new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
}
/* SSH wire format 的 string：4 字节大端长度 + 内容 */
function sshWireStr(b) {
  const a = new Uint8Array(4 + b.length);
  a.set(sshU32(b.length), 0);
  a.set(b, 4);
  return a;
}
/* mpint：去掉前导 0；最高位为 1 时补一个 0x00，否则会被当成负数 */
function sshWireMpint(b) {
  let i = 0;
  while (i < b.length && b[i] === 0) i++;
  let v = b.slice(i);
  if (v.length && (v[0] & 128)) {
    const w = new Uint8Array(v.length + 1);
    w.set(v, 1);
    v = w;
  }
  return sshWireStr(v);
}
function sshConcat(parts) {
  let n = 0;
  parts.forEach(function (p) { n += p.length; });
  const o = new Uint8Array(n);
  let at = 0;
  parts.forEach(function (p) { o.set(p, at); at += p.length; });
  return o;
}
function sshPem(label, bytes) {
  const lines = sshB64(new Uint8Array(bytes)).match(/.{1,64}/g) || [];
  return "-----BEGIN " + label + "-----\n" + lines.join("\n") + "\n-----END " + label + "-----\n";
}
/* 无加密容器：cipher / kdf 都是 none，私钥段按 8 字节填充。
 * 私钥段首字段是密钥类型名，漏掉它 ssh-keygen 只报一句 invalid format，看不出缺什么 */
function sshOpenSshKey(pubBlob, privFields, comment) {
  const body = sshConcat([sshU32(12345), sshU32(12345), privFields, sshWireStr(new TextEncoder().encode(comment))]);
  const rem = body.length % 8;
  const pad = new Uint8Array(rem ? 8 - rem : 0);
  for (let i = 0; i < pad.length; i++) pad[i] = i + 1;
  const head = sshConcat([
    new TextEncoder().encode("openssh-key-v1\0"),
    sshWireStr(new TextEncoder().encode("none")),
    sshWireStr(new TextEncoder().encode("none")),
    sshWireStr(new Uint8Array(0)),
    sshU32(1),
    sshWireStr(pubBlob)
  ]);
  return sshConcat([head, sshWireStr(sshConcat([body, pad]))]);
}
async function sshGenPair(kind, comment) {
  const te = new TextEncoder();
  const cmt = String(comment || "").trim();
  let alg, typeName, pubBlob, privFields;
  if (kind === "ecdsa-p256") {
    alg = { name: "ECDSA", namedCurve: "P-256" };
    typeName = "ecdsa-sha2-nistp256";
  } else if (kind === "rsa-2048" || kind === "rsa-4096") {
    alg = {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: kind === "rsa-4096" ? 4096 : 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256"
    };
    typeName = "ssh-rsa";
  } else {
    alg = { name: "Ed25519" };
    typeName = "ssh-ed25519";
  }
  const pair = await crypto.subtle.generateKey(alg, true, ["sign", "verify"]);
  if (typeName === "ssh-ed25519") {
    const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
    const pub = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
    /* PKCS#8 里第 16 字节起是 32 字节种子；OpenSSH 存的是「种子 + 公钥」共 64 字节 */
    const priv64 = sshConcat([pkcs8.slice(16, 48), pub]);
    pubBlob = sshConcat([sshWireStr(te.encode(typeName)), sshWireStr(pub)]);
    privFields = sshConcat([sshWireStr(te.encode(typeName)), sshWireStr(pub), sshWireStr(priv64)]);
  } else if (typeName === "ecdsa-sha2-nistp256") {
    const pub = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
    const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
    pubBlob = sshConcat([sshWireStr(te.encode(typeName)), sshWireStr(te.encode("nistp256")), sshWireStr(pub)]);
    privFields = sshConcat([
      sshWireStr(te.encode(typeName)),
      sshWireStr(te.encode("nistp256")),
      sshWireStr(pub),
      sshWireMpint(sshB64UrlToBytes(jwk.d))
    ]);
  } else {
    const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
    const n = sshB64UrlToBytes(jwk.n), e = sshB64UrlToBytes(jwk.e), d = sshB64UrlToBytes(jwk.d);
    const p = sshB64UrlToBytes(jwk.p), q = sshB64UrlToBytes(jwk.q), qi = sshB64UrlToBytes(jwk.qi);
    pubBlob = sshConcat([sshWireStr(te.encode(typeName)), sshWireMpint(e), sshWireMpint(n)]);
    /* OpenSSH 的顺序：n e d iqmp(qi) p q —— 与 JWK 的顺序不同，别照抄 JWK */
    privFields = sshConcat([
      sshWireStr(te.encode(typeName)),
      sshWireMpint(n), sshWireMpint(e), sshWireMpint(d),
      sshWireMpint(qi), sshWireMpint(p), sshWireMpint(q)
    ]);
  }
  return {
    priv: sshPem("OPENSSH PRIVATE KEY", sshOpenSshKey(pubBlob, privFields, cmt)),
    pub: typeName + " " + sshB64(pubBlob) + (cmt ? " " + cmt : "")
  };
}
/* 最近一次生成的密钥：下载 / 复制按钮从这里取，不放进 sshRender 重绘的区域 */
let sshLastKey = null;
function sshRenderGen() {
  const box = $("sshGenOut");
  if (!box) return;
  const k = sshLastKey;
  if (!k) { box.innerHTML = ""; return; }
  const file = sshOpts().file;
  box.innerHTML =
    "<div class='ssh-block'><div class='ssh-block-title'>私钥（OpenSSH 格式，未加密）</div>" +
    "<pre class='codeout'>" + escapeHtmlLight(k.priv) + "</pre>" +
    "<div class='hint'>未加密 —— 拿到这个文件就等于拿到你的身份。下载后立刻 " +
    "<code class='mono'>chmod 600</code> 并移进 <code class='mono'>~/.ssh</code>，" +
    "别留在 <code class='mono'>~/Downloads</code>；要密码短语请用下面的脚本路线</div>" +
    "<div class='toolbar'><button id='sshDlKey'>下载私钥 " + escapeHtmlLight(file) + "</button>" +
    "<button id='sshCopyKey'>复制私钥</button></div></div>" +
    "<div class='ssh-block'><div class='ssh-block-title'>公钥（整行复制到平台）</div>" +
    "<pre class='codeout'>" + escapeHtmlLight(k.pub) + "</pre>" +
    "<div class='toolbar'><button id='sshDlPub'>下载公钥 " + escapeHtmlLight(file) + ".pub</button>" +
    "<button id='sshCopyPubKey'>复制公钥</button></div></div>";
  $("sshDlKey").onclick = function () {
    sshDownload(file, k.priv);
    setStatus("ok", "✓ 已下载 " + file + " —— 记得 chmod 600 后移进 ~/.ssh");
  };
  $("sshCopyKey").onclick = function () { copyText(k.priv, "✓ 已复制私钥（未加密，别贴到公开地方）"); };
  $("sshDlPub").onclick = function () { sshDownload(file + ".pub", k.pub + "\n"); setStatus("ok", "✓ 已下载 " + file + ".pub"); };
  $("sshCopyPubKey").onclick = function () { copyText(k.pub, "✓ 已复制公钥"); };
}
async function sshDoGen() {
  const btn = $("sshGen");
  btn.disabled = true;
  btn.textContent = "生成中…";
  try {
    sshLastKey = await sshGenPair($("sshGenType").value, sshOpts().comment);
    sshRenderGen();
    setStatus("ok", "✓ 已生成 —— 私钥未加密，下载后 chmod 600");
  } catch (e) {
    sshLastKey = null;
    sshRenderGen();
    setStatus("err", "生成失败：" + ((e && e.message) || e));
  } finally {
    btn.disabled = $("sshUsePass").checked;
    btn.textContent = "生成密钥对";
  }
}
/* 勾选密码短语 = 需要加密私钥 = 浏览器做不到，把按钮锁掉并说明去哪条路 */
function sshSyncGen() {
  const on = $("sshUsePass").checked;
  $("sshGen").disabled = on;
  $("sshGenType").disabled = on;
  $("sshGenHint").textContent = on
    ? "已勾密码短语：浏览器内无法加密私钥（OpenSSH 用 bcrypt_pbkdf，WebCrypto 没有），请用下面的脚本路线"
    : "私钥不加密，下载后立刻 chmod 600";
}

function sshRender() {
  const o = sshOpts();
  const s = sshScene();
  const script = sshScript(o);
  /* 编号由计数器生成：config 块是条件渲染，写死编号会让「下一步」的号随勾选框错位 */
  const circles = ["①", "②", "③", "④", "⑤"];
  let n = 0;
  const no = function () { return circles[n++]; };
  let h = "";
  /* 口令与解锁合进同一块：两者是同一件事（拿到口令 → 用它解锁）。拆成两块时解锁块
   * 会隔着整段脚本，而它的文案又要引用上面的口令，读起来是断的 */
  if (o.usePass) {
    h += "<div class='ssh-block'><div class='ssh-block-title'>密码短语与解锁（先抄下来，脚本里不会写）</div>" +
      "<pre class='codeout'>" + escapeHtmlLight(o.pass || "（请填写或点「重新生成」）") + "</pre>" +
      "<div class='hint'>执行脚本时 ssh-keygen 会交互询问密码短语，把上面这串输进去即可</div>" +
      "<div class='hint' style='margin-top:12px'><b>解锁</b>（生成密钥后再执行，提示口令时填上面这串）：</div>" +
      "<pre class='codeout'>" + escapeHtmlLight(sshUnlockCmds(o)) + "</pre>" +
      "<div class='hint'>口令不会写进命令行 —— 写进去会暴露在 <code class='mono'>ps</code> 与 shell history 里。" +
      "若重开机后仍被问口令，在 config 该 Host 下补一行 <code class='mono'>UseKeychain yes</code>（macOS）</div></div>";
  }
  h += sshBlock(no() + " 完整脚本（含权限、自检、指纹、config）", script);
  if (o.writeConfig && o.host) h += sshBlock(no() + " ~/.ssh/config 片段", sshConfig(o));
  const verifyHtml = o.user && o.host
    ? "3. 核对指纹（" + escapeHtmlLight(s.fp) + "），再验证连通性：<br>" +
      "&nbsp;&nbsp;&nbsp;<code class='mono'>ssh -T " + escapeHtmlLight(o.user) + "@" + escapeHtmlLight(o.host) + "</code>"
    : "3. 核对指纹（" + escapeHtmlLight(s.fp) + "）；填好站点用户名与站点区域后，这里会给出 <code class='mono'>ssh -T</code> 验证命令";
  h += "<div class='ssh-block'><div class='ssh-block-title'>" + no() + " 下一步</div>" +
    "<div class='hint'>1. 点上方按钮行的「下载脚本」存成 " + escapeHtmlLight(sshScriptName()) +
    "，再点「复制执行命令」把命令粘进终端 —— 浏览器下载的文件没有可执行位，" +
    "直接 <code class='mono'>./" + escapeHtmlLight(sshScriptName()) + "</code> 会报 Permission denied，" +
    "所以用 <code class='mono'>bash ~/Downloads/" + escapeHtmlLight(sshScriptName()) + "</code> 跑（或先 <code class='mono'>chmod +x</code>）<br>" +
    "2. " + escapeHtmlLight(s.platform) + "，把脚本打印出来的公钥整行粘进去<br>" +
    verifyHtml + "</div></div>";
  $("sshOut").innerHTML = h;
  $("sshHint").textContent = s.hint;
  // 「下载脚本 / 复制执行命令」放在顶部按钮行，文案随场景变化
  const dlBtn = $("sshDlScript");
  if (dlBtn) {
    dlBtn.textContent = "下载脚本 " + sshScriptName();
    dlBtn.onclick = function () {
      // 末尾补一个换行，符合 shell 脚本习惯
      sshDownload(sshScriptName(), script.charAt(script.length - 1) === "\n" ? script : script + "\n");
      setStatus("ok", "✓ 已下载 " + sshScriptName() +
        " —— 执行：bash ~/Downloads/" + sshScriptName() + "（下载的文件没有可执行位）");
    };
  }
  const runCmd = $("sshCopyRun");
  if (runCmd) runCmd.onclick = function () {
    copyText("bash ~/Downloads/" + sshScriptName(), "✓ 已复制：bash ~/Downloads/" + sshScriptName());
  };
}

/* Host 以纯文本展示（可选中复制）：dataset.value 存真实 Host，空时文本区显示占位样式 */
function sshHostValue() {
  return ($("sshHost").dataset.value || "").trim();
}
function sshRenderHost() {
  const el = $("sshHost");
  const v = sshHostValue();
  el.textContent = v || el.dataset.ph || "";
  el.classList.toggle("placeholder", !v);
}
function sshSetHost(v) {
  $("sshHost").dataset.value = v || "";
  sshRenderHost();
}
/* 云效专属版的 Host = 站点用户名-站点区域.devops.aliyuncs.com（两段都是变量，任一为空就不拼）；其他场景用固定 host */
const SSH_REGION_CUSTOM = "__custom__";
/* 站点区域是下拉（华东1 / 华东2 / 华北2 / 华南1 + 手工填写）；选「手工填写」时取旁边输入框的值 */
function sshRegionValue() {
  const sel = $("sshRegion");
  if (!sel) return "";
  return sel.value === SSH_REGION_CUSTOM ? $("sshRegionCustom").value.trim() : sel.value.trim();
}
function sshSyncRegionCustom() {
  /* 站点区域列始终保留（宽度固定不跳动）：Region 版显示下拉（选「手工填写」时带输入框），其余场景显示固定文本「—」 */
  const regionMode = !!sshScene().hostTpl;
  const custom = regionMode && $("sshRegion").value === SSH_REGION_CUSTOM;
  $("sshRegion").style.display = regionMode ? "" : "none";
  $("sshRegionCustom").style.display = custom ? "" : "none";
  $("sshRegionFixed").style.display = regionMode ? "none" : "";
}
function sshSceneHost(s) {
  if (!s.hostTpl) return s.host;
  const user = $("sshUser").value.trim();
  const region = sshRegionValue();
  return user && region ? s.hostTpl.replace("{user}", user).replace("{region}", region) : "";
}
/* Host 未拼出时的占位提示：站点区域已知就显示拼出样式（如 <站点用户名>-cn-shenzhen.devops.aliyuncs.com） */
function sshSyncHostPlaceholder(s) {
  const el = $("sshHost");
  if (!el) return;
  let ph = "";
  if (s.hostTpl) {
    const region = sshRegionValue();
    ph = region ? "<站点用户名>-" + region + ".devops.aliyuncs.com" : "填好站点用户名与站点区域后自动拼出";
  }
  el.dataset.ph = ph;
  sshRenderHost();
}
function sshFillScene() {
  const s = sshScene();
  const editableUser = !!s.userEditable;
  if (editableUser && !sshTouched.user) $("sshUser").value = s.user;
  if (!sshTouched.comment) { sshCommentStamp = sshShortStamp(); $("sshComment").value = sshDefaultComment(); }
  /* 只有 Region 版可填站点用户名；中心版 / GitHub 的用户名固定 git，显示为纯文本 */
  $("sshUser").style.display = editableUser ? "" : "none";
  $("sshUserFixed").style.display = editableUser ? "none" : "";
  $("sshUserFixed").textContent = editableUser ? "" : s.user;
  $("sshUserLabel").textContent = s.userLabel || "用户名";
  if (s.hostTpl && !sshTouched.region) {
    $("sshRegion").value = s.region;
    $("sshRegionCustom").value = "";
  }
  sshSyncRegionCustom();
  sshSyncHostPlaceholder(s);
  sshSetHost(sshSceneHost(s));
  if (!sshTouched.file) { sshFileShort = sshShortId(); $("sshFile").value = sshDefaultFile(); }
  sshRender();
}
/* 把四个字段整体退回当前场景的默认值（用过「恢复场景默认」才需要这个出口） */
function sshResetScene() {
  sshTouched.file = sshTouched.comment = sshTouched.user = sshTouched.region = false;
  sshFillScene();
  setStatus("ok", "✓ 已恢复「" + sshScene().name + "」的默认值");
}
function sshSyncType() {
  const isRsa = $("sshType").value === "rsa";
  $("sshBitsWrap").style.display = isRsa ? "" : "none";
  sshTouched.file = false;         // 换算法视为重新取默认名
  sshFileShort = sshShortId();
  $("sshFile").value = sshDefaultFile();
  sshRender();
}
function sshSyncPass() {
  const on = $("sshUsePass").checked;
  $("sshPass").disabled = !on;
  $("sshRegen").disabled = !on;
  if (on && !$("sshPass").value) $("sshPass").value = sshGenPass();
  sshSyncGen();
  sshRender();
}
function sshBind() {
  const sel = $("sshScene");
  sel.innerHTML = "";
  SSH_SCENES.forEach(function (s) {
    const o = document.createElement("option");
    o.value = s.id;
    o.textContent = s.name;
    sel.appendChild(o);
  });
  sel.onchange = sshFillScene;
  $("sshType").onchange = sshSyncType;
  $("sshUsePass").onchange = sshSyncPass;
  $("sshRegen").onclick = function () { $("sshPass").value = sshGenPass(); sshRender(); };
  /* 手改过就记账：切场景不再覆盖这几项（文件名另有换算法重置的规则） */
  [["sshFile", "file"], ["sshComment", "comment"], ["sshUser", "user"]]
    .forEach(function (pair) {
      $(pair[0]).addEventListener("input", function () { sshTouched[pair[1]] = true; });
    });
  /* 站点用户名变动时，Host 跟着重拼（须排在 sshRender 之前）；没手改过文件名的话文件名里的用户名段也跟着变 */
  $("sshUser").addEventListener("input", function () {
    const s = sshScene();
    sshSyncHostPlaceholder(s);
    if (s.hostTpl) sshSetHost(sshSceneHost(s));
    if (!sshTouched.file) $("sshFile").value = sshDefaultFile();
    if (!sshTouched.comment) $("sshComment").value = sshDefaultComment();
  });
  /* 站点区域下拉 / 手工填写框变动：视为手改区域，Host 跟随重拼 */
  const onRegionChange = function () {
    sshTouched.region = true;
    const s = sshScene();
    sshSyncRegionCustom();
    sshSyncHostPlaceholder(s);
    if (s.hostTpl) sshSetHost(sshSceneHost(s));
    sshRender();
  };
  $("sshRegion").addEventListener("change", onRegionChange);
  $("sshRegionCustom").addEventListener("input", onRegionChange);
  ["sshDir", "sshFile", "sshComment", "sshUser", "sshPass"].forEach(function (id) {
    $(id).addEventListener("input", sshRender);
  });
  $("sshBits").addEventListener("change", sshRender);
  $("sshWriteConfig").addEventListener("change", function () {
    $("sshCfgRow").style.display = $("sshWriteConfig").checked ? "" : "none";
    sshRender();
  });
  $("sshReset").onclick = sshResetScene;
  $("sshCopyAll").onclick = function () { copyText(sshScript(sshOpts()), "✓ 已复制完整脚本"); };
  $("sshCopyPub").onclick = function () {
    const o = sshOpts();
    if (!o.host) { setStatus("err", "请先填写站点用户名与站点区域（Host 由它们自动拼出）"); return; }
    copyText(sshConfig(o), "✓ 已复制 config 片段");
  };
  $("sshGen").onclick = sshDoGen;
  sshSyncGen();
  sshFillScene();
}
sshBind();
/* 浏览器回退 / 刷新时可能还原输入框的值但不触发 input 事件：页面对齐一次 —— Host 为空而用户名已有值时补拼 */
window.addEventListener("pageshow", function () {
  const s = sshScene();
  if (s.hostTpl && !sshHostValue() && $("sshUser").value.trim()) {
    const v = sshSceneHost(s);
    if (v) {
      sshSetHost(v);
      sshRender();
    }
  }
});
