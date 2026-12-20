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

/* ============ 工具：docker run → docker-compose（本地） ============ */
const DK_SAMPLE = "docker run -d -p 80:80 -v /var/run/docker.sock:/tmp/docker.sock:ro -e TZ=Asia/Shanghai --restart always --log-opt max-size=1g --name web nginx";

function doDockerCompose() {
  const cmd = $("dkInput").value.trim();
  if (!cmd) { setStatus("idle", "请输入 docker run 命令"); return; }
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

function dkClear() {
  $("dkInput").value = "";
  $("dkOut").textContent = "";
  setStatus("idle", "已清空");
}
