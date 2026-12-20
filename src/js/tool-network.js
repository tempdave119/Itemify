/* Itemify · tool-network
 * 工具：IP 地址查询（在线，get.geojs.io）、docker run → docker-compose（本地，composerize-ts vendor）
 * 参考 Ctool packages/ctool-core/src/tools/ip 与 dockerCompose 的实现 */
"use strict";

/* ============ 工具：IP 地址查询（在线） ============ */
// 公开接口、无需密钥，均返回 Access-Control-Allow-Origin: *
// 主源与 Ctool 一致；备用源在主源超时或不可用时自动接替
const IPQ_TIMEOUT_MS = 8000;
const IPQ_SOURCES = [
  {
    name: "get.geojs.io",
    url: function (ip) {
      return ip ? "https://get.geojs.io/v1/ip/geo.json?ip=" + encodeURIComponent(ip)
        : "https://get.geojs.io/v1/ip/geo.json";
    },
    pick: function (d) {
      const o = Array.isArray(d) ? (d.length ? d[0] : {}) : (d || {});
      if (!o || o.error || !o.ip) throw new Error("接口未返回 IP 信息");
      return o;
    }
  },
  {
    name: "ipwho.is",
    url: function (ip) { return "https://ipwho.is/" + (ip ? encodeURIComponent(ip) : ""); },
    pick: function (d) {
      if (!d || !d.success || !d.ip) throw new Error("接口未返回 IP 信息");
      const conn = d.connection || {};
      const tz = d.timezone || {};
      return {
        ip: d.ip, country: d.country, country_code: d.country_code,
        continent_code: d.continent_code, region: d.region, city: d.city,
        latitude: d.latitude, longitude: d.longitude, timezone: tz.id || "",
        asn: conn.asn || "", organization_name: conn.org || conn.isp || ""
      };
    }
  }
];
const IPQ_FIELDS = [
  ["ip", "IP"],
  ["country", "国家 / 地区"],
  ["country_code", "国家代码"],
  ["country_code3", "国家代码（3 位）"],
  ["continent_code", "大洲"],
  ["region", "州 / 省"],
  ["city", "城市"],
  ["latitude", "纬度"],
  ["longitude", "经度"],
  ["timezone", "时区"],
  ["asn", "ASN"],
  ["organization_name", "归属组织"],
  ["accuracy", "定位精度（km）"]
];
let ipqRawJson = "";
let ipqErrLog = [];

function ipqIsValid(v) {
  const s = String(v == null ? "" : v).trim();
  if (s === "" || s === "localhost") return true;
  const v4 = s.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) return v4.slice(1).every(function (x) { return parseInt(x, 10) <= 255; });
  // IPv6：只做宽松校验，避免把合法压缩写法误判为非法
  if (s.indexOf(":") < 0) return false;
  return /^[0-9a-f:.]+$/i.test(s);
}

function ipqBusy(on) {
  $("ipqRun").disabled = on;
  $("ipqMine").disabled = on;
  $("ipqRun").textContent = on ? "查询中…" : "查询";
}
// fetch 默认无超时，网络不可达时请求会一直挂着，界面看起来像点了没反应
function ipqFetch(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(function () { ctrl.abort(); }, IPQ_TIMEOUT_MS);
  return fetch(url, { signal: ctrl.signal, cache: "no-store" }).then(
    function (r) { clearTimeout(timer); return r; },
    function (e) { clearTimeout(timer); throw e; }
  );
}
function ipqRender(obj, srcName) {
  ipqRawJson = JSON.stringify(obj, null, 2);
  let html = "";
  IPQ_FIELDS.forEach(function (f) {
    const v = obj[f[0]];
    if (v !== undefined && v !== null && v !== "") html += ipRow(f[1], escapeHtmlLight(String(v)), true);
  });
  html += "<div class='kv-title'>原始响应（JSON，数据源 " + escapeHtmlLight(srcName) + "）</div>";
  html += "<div class='tool-out net-raw'>" + escapeHtmlLight(ipqRawJson) + "</div>";
  $("ipqOut").innerHTML = html;
}
function ipqTry(index, ip) {
  if (index >= IPQ_SOURCES.length) {
    ipqBusy(false);
    const msg = "查询失败：" + ipqErrLog.join("；");
    // 失败原因同时写进输出区：状态条在页面底部，容易被忽略
    $("ipqOut").textContent = msg + "\n\n该工具需要联网；若浏览器访问不了外网，请检查代理或防火墙设置。";
    setStatus("err", msg + "（IP 查询需要联网）");
    return;
  }
  const src = IPQ_SOURCES[index];
  setStatus("idle", "查询中…（" + src.name + "，最多 " + (IPQ_TIMEOUT_MS / 1000) + " 秒）");
  ipqFetch(src.url(ip)).then(function (r) {
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }).then(function (data) {
    const obj = src.pick(data);
    ipqRender(obj, src.name);
    ipqBusy(false);
    setStatus("ok", "✓ 查询完成：" + obj.ip + "（数据源 " + src.name + "）");
  }).catch(function (e) {
    const why = e && e.name === "AbortError" ? "超时无响应" : (e && e.message ? e.message : String(e));
    ipqErrLog.push(src.name + " " + why);
    ipqTry(index + 1, ip);
  });
}
function doIpQuery(raw) {
  const q = String(raw == null ? "" : raw).trim();
  if (!ipqIsValid(q)) { setStatus("err", "IP 格式无效（支持 IPv4 / IPv6，留空或 localhost 查本机）"); return; }
  ipqErrLog = [];
  ipqRawJson = "";
  $("ipqOut").textContent = "查询中…";
  ipqBusy(true);
  ipqTry(0, q !== "" && q !== "localhost" ? q : "");
}

function ipqClear() {
  $("ipqInput").value = "";
  $("ipqOut").innerHTML = "";
  ipqRawJson = "";
  setStatus("idle", "已清空");
}

/* ============ 工具：docker run ⇄ docker-compose.yml（本地） ============ */
const DK_SAMPLE_RUN = "docker run -d -p 80:80 -v /var/run/docker.sock:/tmp/docker.sock:ro -e TZ=Asia/Shanghai --restart always --log-opt max-size=1g --name web nginx";
const DK_SAMPLE_YML = [
  "services:",
  "  web:",
  "    image: nginx",
  "    container_name: web",
  "    ports:",
  "      - \"80:80\"",
  "    volumes:",
  "      - /var/run/docker.sock:/tmp/docker.sock:ro",
  "    environment:",
  "      - TZ=Asia/Shanghai",
  "    restart: always"
].join("\n");

function dkDir() { return $("dkDir").value; }
function dkSyncDir() {
  const toRun = dkDir() === "toRun";
  $("dkInLabel").textContent = toRun ? "docker-compose.yml" : "docker run 命令";
  $("dkOutLabel").textContent = toRun ? "docker run 命令" : "docker-compose.yml";
  $("dkInput").placeholder = toRun ? "粘贴 docker-compose.yml，或点「载入 .yml 文件」…" : "docker run -p 80:80 nginx";
  $("dkSave").textContent = toRun ? "保存为 .sh" : "保存为 .yml";
}
function doDockerCompose() {
  const cmd = $("dkInput").value.trim();
  if (!cmd) { setStatus("idle", dkDir() === "toRun" ? "请输入 docker-compose.yml 内容" : "请输入 docker run 命令"); return; }
  if (dkDir() === "toRun") {
    try {
      $("dkOut").textContent = dkComposeToRun(cmd);
      setStatus("ok", "✓ 已生成 docker run 命令");
    } catch (e) {
      $("dkOut").textContent = "";
      setStatus("err", "转换失败：" + (e && e.message ? e.message : e));
    }
    return;
  }
  if (!window.Composerize || typeof window.Composerize.composerize !== "function") {
    setStatus("err", "转换引擎未加载：vendor/composerize.iife.js 缺失");
    return;
  }
  try {
    const res = window.Composerize.composerize(cmd);
    $("dkOut").textContent = res.yaml;
    setStatus("ok", "✓ 已生成 docker-compose.yml");
  } catch (e) {
    setStatus("err", "转换失败：" + (e && e.message ? e.message : e));
  }
}
function dkFillSample() {
  $("dkInput").value = dkDir() === "toRun" ? DK_SAMPLE_YML : DK_SAMPLE_RUN;
  doDockerCompose();
}
function dkClear() {
  $("dkInput").value = "";
  $("dkOut").textContent = "";
  setStatus("idle", "已清空");
}
function dkSaveResult() {
  const out = $("dkOut").textContent;
  if (!out) { setStatus("idle", "没有可保存的结果"); return; }
  const name = dkDir() === "toRun" ? "docker-run.sh" : "docker-compose.yml";
  const blob = new Blob([out], { type: "text/plain" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
  setStatus("ok", "✓ 已保存 " + name);
}
function dkLoadFile(f) {
  const reader = new FileReader();
  reader.onload = function () {
    const text = String(reader.result);
    $("dkInput").value = text;
    /* 按内容自动判断方向：含 services: 视为 compose YAML → docker run，否则按 docker run 命令处理 */
    $("dkDir").value = /(^|\n)\s*services\s*:/.test(text) ? "toRun" : "toCompose";
    dkSyncDir();
    doDockerCompose();
  };
  reader.onerror = function () { setStatus("err", "读取文件失败：" + f.name); };
  reader.readAsText(f);
}

/* ---------- compose YAML → docker run（零依赖子集解析；覆盖 compose 常用字段） ---------- */
function dkStripComment(line) {
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (q === '"' && ch === "\\") { i++; continue; } if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; continue; }
    if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i).replace(/\s+$/, "");
  }
  return line.replace(/\s+$/, "");
}
function dkUnquotePlain(s) {
  s = s.trim();
  if (s.length >= 2 && s[0] === '"' && s[s.length - 1] === '"') {
    try { return JSON.parse(s); } catch (e) { return s.slice(1, -1); }
  }
  if (s.length >= 2 && s[0] === "'" && s[s.length - 1] === "'") return s.slice(1, -1).replace(/''/g, "'");
  return s;
}
function dkSplitFlow(inner) {
  const parts = [];
  let buf = "";
  let q = null;
  let depth = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (q) { buf += ch; if (q === '"' && ch === "\\" && i + 1 < inner.length) { buf += inner[++i]; continue; } if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; buf += ch; continue; }
    if (ch === "[" || ch === "{") depth++;
    if (ch === "]" || ch === "}") depth--;
    if (ch === "," && depth === 0) { parts.push(buf); buf = ""; continue; }
    buf += ch;
  }
  if (buf.trim() !== "") parts.push(buf);
  return parts;
}
function dkParseScalar(raw) {
  const s = raw.trim();
  if (s === "") return "";
  if (s[0] === "[" && s[s.length - 1] === "]") return dkSplitFlow(s.slice(1, -1)).map(dkParseScalar);
  if (s[0] === "{" && s[s.length - 1] === "}") {
    const o = {};
    dkSplitFlow(s.slice(1, -1)).forEach(function (p) {
      const m = p.match(/^([^:]+):\s*([\s\S]*)$/);
      if (m) o[dkUnquotePlain(m[1])] = dkParseScalar(m[2]);
    });
    return o;
  }
  const u = dkUnquotePlain(s);
  if (u === "true") return true;
  if (u === "false") return false;
  if (u === "null" || u === "~") return null;
  return u;
}
function dkParseYaml(src) {
  const rows = [];
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^ *\t/.test(line)) throw new Error("第 " + (i + 1) + " 行：缩进里不能用 Tab");
    const code = dkStripComment(line);
    const t = code.trim();
    if (t === "" || t === "---" || t === "...") continue;
    rows.push({ indent: code.match(/^ */)[0].length, text: t, ln: i + 1 });
  }
  let idx = 0;
  function isSeq(t) { return /^-(?:\s|$)/.test(t); }
  function isMapLine(t) {
    return /^(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^:'"\-][^:]*?)\s*:(?:\s|$)/.test(t);
  }
  function parseNode(indent) { return isSeq(rows[idx].text) ? parseSeq(indent) : parseMap(indent); }
  function parseMap(indent) {
    const obj = {};
    while (idx < rows.length && rows[idx].indent === indent && !isSeq(rows[idx].text)) {
      const r = rows[idx];
      idx++;
      assign(obj, r.text, r.ln, indent);
    }
    return obj;
  }
  function parseSeq(indent) {
    const arr = [];
    while (idx < rows.length && rows[idx].indent === indent && isSeq(rows[idx].text)) {
      const r = rows[idx];
      idx++;
      const rest = r.text.replace(/^-\s?/, "").trim();
      if (rest === "") {
        if (idx < rows.length && rows[idx].indent > indent) arr.push(parseNode(rows[idx].indent));
        else arr.push(null);
      } else if (isMapLine(rest)) {
        const obj = {};
        const vIndent = indent + 2;
        assign(obj, rest, r.ln, vIndent);
        while (idx < rows.length && rows[idx].indent === vIndent && !isSeq(rows[idx].text)) {
          const r2 = rows[idx];
          idx++;
          assign(obj, r2.text, r2.ln, vIndent);
        }
        arr.push(obj);
      } else {
        arr.push(dkParseScalar(rest));
      }
    }
    return arr;
  }
  function assign(obj, text, ln, base) {
    const m = text.match(/^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^:]+?)\s*:(?:\s+([\s\S]*))?$/);
    if (!m) throw new Error("第 " + ln + " 行：无法解析（需要 key: value 形式）");
    const key = dkUnquotePlain(m[1]);
    const val = (m[2] === undefined ? "" : m[2]).trim();
    if (val === "") {
      if (idx < rows.length && rows[idx].indent > base) obj[key] = parseNode(rows[idx].indent);
      else if (idx < rows.length && rows[idx].indent === base && isSeq(rows[idx].text)) obj[key] = parseSeq(base);
      else obj[key] = null;
    } else if (/^[|>][+-]?\d*$/.test(val)) {
      const blockRows = [];
      while (idx < rows.length && rows[idx].indent > base) { blockRows.push(rows[idx].text); idx++; }
      obj[key] = blockRows.join(val[0] === ">" ? " " : "\n");
    } else {
      obj[key] = dkParseScalar(val);
    }
  }
  if (!rows.length) return null;
  const top = parseNode(rows[0].indent);
  if (idx < rows.length) throw new Error("第 " + rows[idx].ln + " 行：缩进结构无法识别");
  return top;
}
function dkShellQuote(s) {
  s = String(s);
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(s)) return s;
  return "'" + s.replace(/'/g, "'\\''") + "'";
}
function dkSplitWords(s) {
  const out = [];
  let buf = "";
  let q = null;
  let has = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === q) q = null;
      else if (q === '"' && ch === "\\" && i + 1 < s.length) buf += s[++i];
      else buf += ch;
      has = true;
      continue;
    }
    if (ch === '"' || ch === "'") { q = ch; has = true; continue; }
    if (/\s/.test(ch)) { if (has) { out.push(buf); buf = ""; has = false; } continue; }
    buf += ch;
    has = true;
  }
  if (has) out.push(buf);
  return out;
}
function dkAsArray(v) { if (v == null) return []; return Array.isArray(v) ? v : [v]; }
function dkServiceToRun(name, svc) {
  if (!svc || typeof svc !== "object" || Array.isArray(svc)) throw new Error("服务「" + name + "」内容不是映射");
  if (!svc.image) throw new Error("服务「" + name + "」缺少 image 字段");
  const a = ["docker", "run", "-d"];
  a.push("--name", dkShellQuote(svc.container_name || name));
  dkAsArray(svc.ports).forEach(function (p) {
    if (p && typeof p === "object") {
      if (p.published != null && p.target != null) a.push("-p", dkShellQuote(p.published + ":" + p.target));
      else if (p.target != null) a.push("-p", dkShellQuote(p.target));
      return;
    }
    a.push("-p", dkShellQuote(p));
  });
  dkAsArray(svc.volumes).forEach(function (v) {
    if (v && typeof v === "object") {
      let spec = (v.source != null && v.source !== "" ? String(v.source) + ":" : "") + (v.target != null ? v.target : "");
      if (v.read_only) spec += ":ro";
      a.push("-v", dkShellQuote(spec));
      return;
    }
    a.push("-v", dkShellQuote(v));
  });
  if (svc.environment && typeof svc.environment === "object" && !Array.isArray(svc.environment)) {
    Object.keys(svc.environment).forEach(function (k) {
      const val = svc.environment[k];
      a.push("-e", dkShellQuote(val == null ? k : k + "=" + val));
    });
  } else {
    dkAsArray(svc.environment).forEach(function (e) { a.push("-e", dkShellQuote(e)); });
  }
  dkAsArray(svc.env_file).forEach(function (f) { a.push("--env-file", dkShellQuote(f)); });
  if (svc.restart && svc.restart !== "no") a.push("--restart", dkShellQuote(svc.restart));
  if (svc.network_mode) a.push("--network", dkShellQuote(svc.network_mode));
  if (svc.hostname) a.push("--hostname", dkShellQuote(svc.hostname));
  if (svc.user) a.push("-u", dkShellQuote(svc.user));
  if (svc.working_dir) a.push("-w", dkShellQuote(svc.working_dir));
  if (svc.privileged === true) a.push("--privileged");
  if (svc.stdin_open === true) a.push("-i");
  if (svc.tty === true) a.push("-t");
  dkAsArray(svc.cap_add).forEach(function (c) { a.push("--cap-add", dkShellQuote(c)); });
  dkAsArray(svc.cap_drop).forEach(function (c) { a.push("--cap-drop", dkShellQuote(c)); });
  dkAsArray(svc.devices).forEach(function (d) { a.push("--device", dkShellQuote(d)); });
  if (svc.labels && typeof svc.labels === "object" && !Array.isArray(svc.labels)) {
    Object.keys(svc.labels).forEach(function (k) { a.push("-l", dkShellQuote(k + "=" + svc.labels[k])); });
  } else {
    dkAsArray(svc.labels).forEach(function (l) { a.push("-l", dkShellQuote(l)); });
  }
  if (svc.entrypoint != null) {
    const ep = Array.isArray(svc.entrypoint) ? svc.entrypoint[0] : svc.entrypoint;
    if (ep) a.push("--entrypoint", dkShellQuote(ep));
  }
  a.push(dkShellQuote(svc.image));
  if (svc.command != null) {
    if (Array.isArray(svc.command)) svc.command.forEach(function (c) { a.push(dkShellQuote(c)); });
    else dkSplitWords(String(svc.command)).forEach(function (w) { a.push(dkShellQuote(w)); });
  }
  return a.join(" ");
}
function dkComposeToRun(text) {
  const doc = dkParseYaml(text);
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw new Error("无法解析 YAML 顶层结构（需要 key: value 映射）");
  const services = doc.services;
  if (!services || typeof services !== "object" || Array.isArray(services)) throw new Error("未找到 services 段：需要 docker-compose.yml 风格（顶层 services:）");
  const names = Object.keys(services);
  if (!names.length) throw new Error("services 里没有服务");
  return names.map(function (n) { return "# " + n + "\n" + dkServiceToRun(n, services[n]); }).join("\n\n") + "\n";
}
