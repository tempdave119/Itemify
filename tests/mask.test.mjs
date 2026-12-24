/* 敏感信息脱敏：分类规则 / 脱敏引擎 / 面板交互回归。
 * 规则是正则 + 校验和，最怕「看起来命中、实际漏脱」或把无关内容误脱；这里直接跑真 Chrome。 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const MASK_API = runInNewContext(
  readFileSync(join(ROOT, "src/js/tool-mask.js"), "utf8") +
  "\n;({ maskUnwrapQuoted, maskApiTokenOk, maskText, maskAllRules, maskDefaultRuleIds })",
  { crypto: globalThis.crypto, TextEncoder: globalThis.TextEncoder }
);
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9358;

let chrome = null;
let ws = null;
let msgId = 0;

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function waitPage() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch("http://127.0.0.1:" + PORT + "/json/list");
      if (r.ok) {
        const page = (await r.json()).filter(function (t) {
          return t.type === "page" && t.webSocketDebuggerUrl;
        })[0];
        if (page) return page;
      }
    } catch (e) { /* Chrome 还没起来 */ }
    await sleep(250);
  }
  throw new Error("Chrome DevTools 未就绪");
}

function cdp(method, params) {
  const id = ++msgId;
  ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
  return new Promise(function (resolve) {
    const onMsg = function (ev) {
      const m = JSON.parse(ev.data);
      if (m.id === id) { ws.removeEventListener("message", onMsg); resolve(m); }
    };
    ws.addEventListener("message", onMsg);
  });
}

async function ev(expr) {
  const r = await cdp("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  const res = r.result || {};
  if (res.exceptionDetails) {
    throw new Error((res.exceptionDetails.exception && res.exceptionDetails.exception.description) || res.exceptionDetails.text);
  }
  return res.result && res.result.value;
}

async function ensureBrowser(t) {
  if (!existsSync(CHROME)) { t.skip("本机没有 Chrome，跳过真浏览器验证"); return false; }
  if (!ws) {
    chrome = spawn(CHROME, [
      "--headless=new",
      "--remote-debugging-port=" + PORT,
      // 沙箱 / 无 GPU 环境下 Chrome 会拒绝启动，测试用浏览器不需要这两项隔离
      "--no-sandbox",
      "--disable-gpu",
      "--no-first-run",
      "--user-data-dir=" + mkdtempSync(join(tmpdir(), "itemify-mask-test-")),
      "file://" + join(ROOT, "src/index.html")
    ], { stdio: ["ignore", "ignore", "ignore"] });
    const page = await waitPage();
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise(function (res, rej) { ws.onopen = res; ws.onerror = rej; });
    for (let i = 0; i < 40; i++) {
      if (await ev("typeof maskText === 'function' && typeof navSetBase === 'function'")) break;
      await sleep(250);
    }
  }
  await ev(`(function () {
    window.confirm = function () { return true; };
    localStorage.clear();
    navEditMode = false; navEditSnapshot = null; navEditUi();
    navLoad(); navRender();
    return "ok";
  })()`);
  return true;
}

/* 在页面里跑 maskText，返回结果对象（JSON 往返便于跨 CDP 断言） */
async function maskInPage(text, opts) {
  const raw = await ev("(async function () { const r = await maskText(" + JSON.stringify(text) + ", " + JSON.stringify(opts || null) + "); return JSON.stringify(r); })()");
  return JSON.parse(raw);
}

after(function () {
  if (ws) { try { ws.close(); } catch (e) { /* 已关闭 */ } }
  if (chrome) chrome.kill();
});

/* 无 Chrome 环境下仍对接口报文脱敏的核心引擎做真断言 */
test("Node 自检：接口引号还原、高熵令牌脱敏与业务单号不误报", async function () {
  const all = MASK_API.maskAllRules();
  const def = MASK_API.maskDefaultRuleIds();
  assert.equal(all.length, 43);
  assert.equal(def.length, 32);
  assert.equal(all.filter(function (r) { return r.conf === "低" && r.on !== false; }).length, 0);
  assert.ok(def.includes("api_token"));

  const raw = [
    '"{',
    '  ""ServiceCode"": ""PURCHASE_ORDER_INBOUND_PUSH_SERVICE"",',
    '  ""Body"": {',
    '    ""TransactionId"": ""555204711085294041756688385"",',
    '    ""CompanyCode"": ""W7550021940"",',
    '    ""apiKey"": ""aB3dE5fG7hI9jK1lM3nO5pQ7"",',
    '    ""ReceiptId"": ""P011782443754582"",',
    '    ""WarehouseCode"": ""769DCBA"",',
    '    ""ErpOrder"": ""012612180081"",',
    '    ""mystery"": ""zX9qW8vU7tS6rQ5pO4nM3lK2""',
    '  }',
    '}"'
  ].join("\n");
  const pre = MASK_API.maskUnwrapQuoted(raw);
  assert.equal(pre.unwrapped, true);
  assert.equal(JSON.parse(pre.text).Body.apiKey, "aB3dE5fG7hI9jK1lM3nO5pQ7");

  const r = await MASK_API.maskText(pre.text, { mode: "mask", rules: def });
  assert.ok(r.hits.some(function (h) { return h.ruleId === "generic_kv" && h.original === "aB3dE5fG7hI9jK1lM3nO5pQ7"; }));
  assert.ok(r.hits.some(function (h) { return h.ruleId === "api_token" && h.original === "zX9qW8vU7tS6rQ5pO4nM3lK2"; }));
  assert.ok(!r.hits.some(function (h) { return h.ruleId === "bankcard" || h.ruleId === "landline"; }), "业务单号不应误判为银行卡 / 座机号：" + JSON.stringify(r.hits));
  assert.ok(r.text.includes('"TransactionId": "555204711085294041756688385"'));
  assert.ok(r.text.includes('"ReceiptId": "P011782443754582"'));
  assert.ok(r.text.includes('"ErpOrder": "012612180081"'));
  assert.ok(r.text.includes('"apiKey": "******"'));
  assert.ok(r.text.includes('"mystery": "zX9q******"'));

  const normal = await MASK_API.maskText("联系电话 010-12345678\n银行卡 4111111111111111", { mode: "mask", rules: def });
  assert.ok(normal.hits.some(function (h) { return h.ruleId === "landline"; }));
  assert.ok(normal.hits.some(function (h) { return h.ruleId === "bankcard"; }));
  assert.equal(MASK_API.maskApiTokenOk("PURCHASE_ORDER_INBOUND_PUSH_SERVICE"), false);
  assert.equal(MASK_API.maskApiTokenOk("555204711085294041756688385"), false);

  const validCard = await MASK_API.maskText('"valid": "4111111111111111"', { mode: "full", rules: def });
  assert.ok(validCard.hits.some(function (h) { return h.ruleId === "bankcard"; }), "valid 不应被当成 id 业务键而漏脱银行卡");

  const keys = await MASK_API.maskText(
    '{"apiToken":"ab12Cd34","AppKey":"ak_123456","AppSecret":"sec_9876","ServiceCode":"PURCHASE_ORDER_INBOUND_PUSH_SERVICE","CompanyCode":"W7550021940"}',
    { mode: "mask", rules: def }
  );
  assert.equal(keys.hits.filter(function (h) { return h.ruleId === "generic_kv"; }).length, 3);
  const parsed = JSON.parse(keys.text);
  assert.equal(parsed.apiToken, "******");
  assert.equal(parsed.AppKey, "******");
  assert.equal(parsed.AppSecret, "******");
  assert.equal(parsed.ServiceCode, "PURCHASE_ORDER_INBOUND_PUSH_SERVICE");
  assert.equal(parsed.CompanyCode, "W7550021940");

  const xmlKeys = await MASK_API.maskText(
    '<req><AppKey>ak_123456</AppKey><apiToken>ab12Cd34</apiToken><auth appKey="ak_123456" secret="sec_9876"/><ServiceCode>PURCHASE_ORDER_INBOUND_PUSH_SERVICE</ServiceCode></req>',
    { mode: "mask", rules: def }
  );
  assert.equal(xmlKeys.hits.filter(function (h) { return h.ruleId === "generic_kv"; }).length, 4);
  assert.ok(xmlKeys.text.includes("<AppKey>******</AppKey>") && xmlKeys.text.includes("<apiToken>******</apiToken>"));
  assert.ok(xmlKeys.text.includes('appKey="******"') && xmlKeys.text.includes('secret="******"'));
  assert.ok(xmlKeys.text.includes("<ServiceCode>PURCHASE_ORDER_INBOUND_PUSH_SERVICE</ServiceCode>"));

  const extraKeys = await MASK_API.maskText(
    '{"api":"v-api","AppID":"v-appid","APP_ID":"v-appid","applicationId":"v-appid","rapid":"keep","ServiceCode":"PURCHASE_ORDER_INBOUND_PUSH_SERVICE"}',
    { mode: "full", rules: def }
  );
  const extra = JSON.parse(extraKeys.text);
  assert.equal(extra.api, "******");
  assert.equal(extra.AppID, "******");
  assert.equal(extra.APP_ID, "******");
  assert.equal(extra.applicationId, "******");
  assert.equal(extra.rapid, "keep", "api 子串不应误伤 rapid");
  assert.equal(extra.ServiceCode, "PURCHASE_ORDER_INBOUND_PUSH_SERVICE");

  const xmlExtra = await MASK_API.maskText(
    "<req><API>v-api</api><AppID>v-appid</appid><appId>v-appid</appid><rapid>keep</rapid><auth appId=\"v-appid\" API=\"v-api\"/></req>",
    { mode: "full", rules: def }
  );
  assert.ok(xmlExtra.text.includes("<API>******</api>") && xmlExtra.text.includes("<AppID>******</appid>"));
  assert.ok(xmlExtra.text.includes('appId="******"') && xmlExtra.text.includes('API="******"'));
  assert.ok(xmlExtra.text.includes("<rapid>keep</rapid>"));
});

test("Node 自检：详细地址按市 + 区识别，省 / 市 / 区 / address 字段按字段名脱敏且常规地址不回归", async function () {
  const rules = new Set(["address"]);
  const park = await MASK_API.maskText('//   "address": "广州市黄浦区TCL文化产业园创意中心A栋",', { mode: "mask", rules: rules });
  assert.equal(park.hits.length, 1, "市 + 区地址应命中 1 处：" + JSON.stringify(park.hits));
  assert.ok(park.text.includes('"广州市黄浦区****"'), park.text);
  assert.ok(!park.text.includes("TCL文化产业园"), park.text);

  const fields = await MASK_API.maskText(
    '// {\n//   "status": "0",\n//   "province": "广东省",\n//   "city": "广州市",\n//   "region": "黄浦区",\n//   "shop_name": "092201"\n// }',
    { mode: "mask", rules: rules }
  );
  assert.ok(fields.text.includes('"province": "广东****"'), fields.text);
  assert.ok(fields.text.includes('"city": "广州****"'), fields.text);
  assert.ok(fields.text.includes('"region": "黄浦****"'), fields.text);
  assert.ok(fields.text.includes('"status": "0"') && fields.text.includes('"shop_name": "092201"'), fields.text);
  assert.equal(fields.hits.length, 3, JSON.stringify(fields.hits));

  const xml = await MASK_API.maskText(
    '<req><province>广东省</province><city>广州市</city><address>广州市海珠区某大厦 3 楼</address><capacity>100</capacity></req>',
    { mode: "mask", rules: rules }
  );
  assert.ok(xml.text.includes("<province>广东****</province>"), xml.text);
  assert.ok(xml.text.includes("<city>广州****</city>"), xml.text);
  assert.ok(xml.text.includes("<address>广州市海珠区****</address>"), xml.text);
  assert.ok(xml.text.includes("<capacity>100</capacity>"), "capacity 里的 city 不应误伤：" + xml.text);

  const road = await MASK_API.maskText("北京市朝阳区测试路 1 号", { mode: "mask", rules: rules });
  assert.equal(road.hits.length, 1, JSON.stringify(road.hits));
  assert.ok(road.text.includes("北京市朝阳区****"), road.text);
});

test("五类规则就位，低置信默认关闭，面板勾选与默认规则一致", async function (t) {
  if (!await ensureBrowser(t)) return;
  const info = JSON.parse(await ev(`JSON.stringify({
    cats: MASK_CATS.map(function (c) { return c.name; }),
    total: maskAllRules().length,
    enabled: maskDefaultRuleIds().length,
    lowOn: maskAllRules().filter(function (r) { return r.conf === "低" && r.on !== false; }).length,
    domChecked: document.querySelectorAll("#maskCats input[data-rule]:checked").length,
    catBoxes: document.querySelectorAll("#maskCats .mask-cat-head input[data-cat]").length
  })`));
  assert.deepEqual(info.cats, ["个人身份信息", "网络与基础设施", "网络设备配置", "凭证与密钥", "财务与支付"]);
  assert.equal(info.catBoxes, 5);
  assert.ok(info.total >= 40, "规则总数偏少：" + info.total);
  assert.equal(info.lowOn, 0, "低置信规则不应默认开启");
  assert.equal(info.domChecked, info.enabled, "面板默认勾选数应等于默认启用规则数");
});

test("入口独立：单独归类「信息脱敏」且能打开脱敏面板", async function (t) {
  if (!await ensureBrowser(t)) return;
  const got = JSON.parse(await ev(`(function () {
    setTab("mask");
    var cat = navCfg.filter(function (c) { return c.items.indexOf("mask") >= 0; })[0];
    return JSON.stringify({
      catName: cat && cat.name,
      items: cat && cat.items,
      active: document.getElementById("tool-mask").classList.contains("active"),
      toolShown: document.getElementById("toolPanel").style.display === "" && document.getElementById("formatPanel").style.display === "none",
      title: document.getElementById("fmtTitle").textContent,
      totalCats: navCfg.length
    });
  })()`));
  assert.equal(got.catName, "信息脱敏");
  assert.deepEqual(got.items, ["mask"]);
  assert.equal(got.active, true);
  assert.equal(got.toolShown, true);
  assert.equal(got.title, "敏感信息脱敏");
  assert.equal(got.totalCats, 7);
});

test("个人信息：手机号 / 邮箱 / 身份证 / 护照 / 座机 / 车牌按掩码脱敏", async function (t) {
  if (!await ensureBrowser(t)) return;
  const text = "联系 13800138000 或 +86 139-1234-5678，邮箱 zhangsan@example.com，身份证 11010519491231002X，护照 E12345678，座机 010-87654321，车牌 京A12345";
  const r = await maskInPage(text);
  assert.ok(r.text.includes("138****8000") && !r.text.includes("13800138000"), r.text);
  assert.ok(r.text.includes("139****5678") && !r.text.includes("139-1234"), r.text);
  assert.ok(r.text.includes("zh***@example.com"), r.text);
  assert.ok(r.text.includes("1101**********002X") && !r.text.includes("11010519491231002X"), r.text);
  assert.ok(r.text.includes("E******78"), r.text);
  assert.ok(r.text.includes("010-****4321"), r.text);
  assert.ok(r.text.includes("京A******"), r.text);
  assert.ok(r.hits.length >= 7, "命中数：" + r.hits.length);
});

test("网络与基础设施：IP / IPv6 / MAC / 内网域名 / URL；版本号与时间不误伤", async function (t) {
  if (!await ensureBrowser(t)) return;
  const r = await maskInPage("ip 192.168.1.10/24 v6 2001:db8::1 mac 00:1A:2B:3C:4D:5E host db01.corp.internal url https://ops.example.com/panel?token=abc123");
  assert.ok(r.text.includes("192.168.*.*") && !r.text.includes("192.168.1.10"), r.text);
  assert.ok(r.text.includes("2001:db8::****"), r.text);
  assert.ok(r.text.includes("00:1A:2B:**:**:**") && !r.text.includes("3C:4D:5E"), r.text);
  assert.ok(r.text.includes("****.corp.internal"), r.text);
  assert.ok(r.text.includes("https://op****.com/****") && !r.text.includes("panel?token"), r.text);
  const keep = await maskInPage("版本 v1.2.3.4 时间 12:34:56 掩码 255.255.255.0");
  assert.ok(keep.text.includes("v1.2.3.4"), "版本号被误脱：" + keep.text);
  assert.ok(keep.text.includes("12:34:56"), "时间被误脱：" + keep.text);
  assert.ok(keep.text.includes("255.255.255.0"), "子网掩码被误脱：" + keep.text);
  assert.equal(keep.hits.length, 0, "不应有命中：" + JSON.stringify(keep.hits));
});

test("日志中的 IP.端口 与 IP:端口 脱敏 IP 部分；版本号与更长的点分数字串不误脱", async function (t) {
  if (!await ensureBrowser(t)) return;
  const r = await maskInPage("2026-12-21 vlan10 — 172.18.10.43.5353 —> 224.0.0.251.5353: udp\nssh 10.0.0.1:22 -> 172.18.10.44:443\nversion 1.2.3.4 ok\nbuild 10.2.3.4.5 done");
  assert.ok(r.text.includes("172.18.*.*.5353"), "IP.端口未脱敏：" + r.text);
  assert.ok(r.text.includes("224.0.*.*.5353"), "组播 IP.端口未脱敏：" + r.text);
  assert.ok(r.text.includes("10.0.*.*:22"), "IP:端口未脱敏：" + r.text);
  assert.ok(r.text.includes("172.18.*.*:443"), "IP:端口未脱敏：" + r.text);
  assert.ok(r.text.includes("version 1.2.3.4"), "版本号被误脱：" + r.text);
  assert.ok(r.text.includes("build 10.2.3.4.5"), "更长的点分数字串被误脱：" + r.text);
});

test("网络设备配置：多厂商口令 / SNMP / AAA / 路由 / VPN / 无线密钥都脱敏且保留命令结构", async function (t) {
  if (!await ensureBrowser(t)) return;
  const cfg = [
    "sysname SW-Core-01",
    "username admin privilege 15 secret 9 $9$fakehashfakehashfakehash",
    "enable secret 5 $1$mERr$hx5rVt7rPNoS4wqbXKX7m0",
    "local-user admin password irreversible-cipher $1c$fakecipher",
    "line vty 0 4",
    " password 7 0822455D0A16",
    "snmp-server community public RO",
    "snmp-agent community read cipher %^%#abcDEF123%^%#",
    "snmp-server user u g v3 auth sha authkey123 priv aes 128 privkey456",
    "radius-server host 10.10.1.10 key 7 121A0C041104",
    "hwtacacs-server shared-key cipher TacKey123",
    "neighbor 10.0.0.1 password 7 0822455D0A16",
    "peer 10.0.0.2 password cipher BgpKey123",
    "message-digest-key 1 md5 OspfKey123",
    "standby 1 authentication md5 key-string HsrpKey123",
    "crypto isakmp key IsakmpKey123 address 203.0.113.9",
    "ike peer v1 pre-shared-key cipher IkeKey123",
    "set psksecret ENC FortiPskEnc123",
    "set password ENC FortiPassEnc123",
    "wlan 1 security wpa psk ascii 0 WlcPsk123",
    "security wpa2 psk pass-phrase cipher WifiPass123 aes",
    "encrypted-password \"$6$junisalt$hash\"",
    "<phash>panhash123</phash>"
  ].join("\n");
  const r = await maskInPage(cfg);
  ["$9$fakehash", "$1$mERr", "$1c$fakecipher", "0822455D0A16", "abcDEF123", "authkey123", "privkey456",
    "121A0C041104", "TacKey123", "BgpKey123", "OspfKey123", "HsrpKey123", "IsakmpKey123", "IkeKey123",
    "FortiPskEnc123", "FortiPassEnc123", "WlcPsk123", "WifiPass123", "$6$junisalt", "panhash123"]
    .forEach(function (s) { assert.ok(!r.text.includes(s), "仍泄露 " + s + "：\n" + r.text); });
  assert.ok(r.text.includes("username admin privilege 15 secret 9 ******"), r.text);
  assert.ok(r.text.includes("snmp-server community ****** RO"), r.text);
  assert.ok(r.text.includes("snmp-server user u g v3 auth sha ****** priv aes 128 ******"), r.text);
  assert.ok(r.text.includes("radius-server host 10.10.*.* key 7 ******"), r.text);
  assert.ok(r.text.includes("crypto isakmp key ****** address 203.0.*.*"), r.text);
  assert.ok(r.text.includes("security wpa2 psk pass-phrase cipher ****** aes"), r.text);
  assert.ok(r.text.includes("encrypted-password \"******\""), r.text);
  assert.ok(r.text.includes("<phash>******</phash>"), r.text);
  assert.ok(r.text.includes("sysname SW-Core-01"), "低置信的设备名规则默认不应生效");
});

test("低置信规则（设备名 / 描述 / 位置）开启后整体脱敏", async function (t) {
  if (!await ensureBrowser(t)) return;
  const cfg = "sysname SW-Core-01\ndescription 上联 应急联系 13800138000\nsnmp-server location 北京市朝阳区测试路 1 号";
  const off = await maskInPage(cfg);
  assert.ok(off.text.includes("sysname SW-Core-01"), off.text);
  assert.ok(off.text.includes("北京市朝阳区测试路 1 号".slice(0, 3)), off.text);
  assert.ok(off.text.includes("138****8000"), "默认应只脱描述里的手机号：" + off.text);
  const on = await maskInPage(cfg, { rules: ["dev_ident", "dev_text", "phone"] });
  assert.ok(on.text.includes("sysname S******"), on.text);
  assert.ok(on.text.includes("description 上******") && !on.text.includes("13800138000"), on.text);
  assert.ok(on.text.includes("snmp-server location 北******") && !on.text.includes("测试路"), on.text);
});

test("凭证与密钥：PEM / 连接串 / JWT / 云 AccessKey / 平台 Token / 键值 / Cookie", async function (t) {
  if (!await ensureBrowser(t)) return;
  const text = [
    "-----BEGIN RSA PRIVATE KEY-----",
    "MIIEowIBAAKCAQEA1234567890fakefakefake",
    "-----END RSA PRIVATE KEY-----",
    "mysql://root:S3cretPass@10.0.0.5:3306/app",
    "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop",
    "AWS_ACCESS_KEY_ID=AKIAABCDEFGHIJKLMNOP",
    "key ghp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "PASSWORD=mySecretPass123",
    "{\"api_key\": \"kv-secret-123\"}",
    "Cookie: PHPSESSID=abcdef123456; sid=xyz",
    "otpauth://totp/Demo:alice?secret=JBSWY3DPEHPK3PXP&issuer=Demo",
    "token=abc123&sig=deadbeef&user=bob"
  ].join("\n");
  const r = await maskInPage(text);
  assert.ok(r.text.includes("-----BEGIN PRIVATE KEY-----\n******\n-----END PRIVATE KEY-----") && !r.text.includes("MIIEowIBAA"), r.text);
  assert.ok(r.text.includes("mysql://root:******@10.0.0.5:3306/app") && !r.text.includes("S3cretPass"), r.text);
  assert.ok(r.text.includes("Authorization: Bearer eyJhbG****") && !r.text.includes("eyJzdWIi"), r.text);
  assert.ok(r.text.includes("AWS_ACCESS_KEY_ID=AKIA******") && !r.text.includes("AKIAABCDEFGHIJKLMNOP"), r.text);
  assert.ok(r.text.includes("ghp_******") && !r.text.includes("aaaaaaaaaaaaaaaa"), r.text);
  assert.ok(r.text.includes("PASSWORD=******") && !r.text.includes("mySecretPass123"), r.text);
  assert.ok(r.text.includes("\"api_key\": \"******\"") && !r.text.includes("kv-secret-123"), r.text);
  assert.ok(r.text.includes("Cookie: ******") && !r.text.includes("PHPSESSID"), r.text);
  assert.ok(r.text.includes("otpauth://****") && !r.text.includes("JBSWY3DPEHPK3PXP"), r.text);
  assert.ok(r.text.includes("token=******") && r.text.includes("sig=******") && r.text.includes("user=bob"), r.text);
});

test("凭证边界：空用户名连接串与含空格的引号值不漏脱", async function (t) {
  if (!await ensureBrowser(t)) return;
  const redis = await maskInPage("redis://:MyRedisPw2026@10.0.0.5:6379/0");
  assert.ok(redis.text.includes("redis://:******@"), "空用户名连接串未按连接串脱敏：" + redis.text);
  assert.ok(!redis.text.includes("My***@"), "空用户名连接串被邮箱规则误接，泄露密码前缀：" + redis.text);
  assert.equal(redis.hits.length, 1);
  assert.equal(redis.hits[0].ruleId, "conn_string", JSON.stringify(redis.hits));
  const quoted = await maskInPage('{"password": "my secret phrase", "note": "keep me"}');
  assert.ok(quoted.text.includes('"password": "******"'), "含空格的引号密码漏脱：" + quoted.text);
  assert.ok(!quoted.text.includes("secret phrase"), quoted.text);
  assert.ok(quoted.text.includes('"note": "keep me"'), "无关键值被误脱：" + quoted.text);
  const plain = await maskInPage("redis://host:6379 password=abc123");
  assert.ok(plain.text.includes("redis://host:6379"), "无凭证的地址被误脱：" + plain.text);
  assert.ok(plain.text.includes("password=******"), plain.text);
});

test("财务信息：银行卡 / CVV / IBAN / 统一社会信用代码，按校验和过滤误报", async function (t) {
  if (!await ensureBrowser(t)) return;
  const r = await maskInPage("卡号 6222 0212 3456 7894 CVV 123，IBAN GB82WEST12345698765432，USCC 91350100M000100Y43");
  assert.ok(r.text.includes("6222********7894") && !r.text.includes("3456 7894"), r.text);
  assert.ok(r.text.includes("CVV ****") && !r.text.includes("CVV 123"), r.text);
  assert.ok(r.text.includes("GB82******************") && !r.text.includes("WEST123456"), r.text);
  assert.ok(r.text.includes("9135**********0Y43") && !r.text.includes("91350100M000100Y43"), r.text);
  const keep = await maskInPage("Luhn 不合法 6222021234567890，身份证校验位错 110105194912310021");
  assert.ok(keep.text.includes("6222021234567890"), "未过 Luhn 的卡号不应脱敏：" + keep.text);
  assert.ok(keep.text.includes("110105194912310021"), "校验位错误的身份证号不应脱敏：" + keep.text);
});

test("四种脱敏方式：占位符编号去重 / 全遮蔽 / 哈希一致且不可逆", async function (t) {
  if (!await ensureBrowser(t)) return;
  const ph = await maskInPage("甲 13800138000 乙 13900139000 丙 13800138000", { mode: "placeholder" });
  assert.ok(ph.text.includes("甲 [手机号_1] 乙 [手机号_2] 丙 [手机号_1]"), ph.text);
  const full = await maskInPage("13800138000", { mode: "full" });
  assert.equal(full.text, "******");
  const hash1 = await maskInPage("13800138000", { mode: "hash" });
  assert.match(hash1.text, /^[0-9a-f]{12}$/);
  const hash2 = await maskInPage("13800138000 13800138000", { mode: "hash" });
  assert.equal(hash2.text, hash1.text + " " + hash1.text, "同值哈希应一致");
  assert.ok(!hash1.text.includes("138"));
});

test("面板端到端：预设勾选、脱敏、命中统计、占位符切换、空输入提示与示例", async function (t) {
  if (!await ensureBrowser(t)) return;
  const got = JSON.parse(await ev(`(async function () {
    setTab("mask");
    maskClearPresets();
    maskTogglePreset("personal");
    var pCount = maskEnabledRuleIds().length;
    var pCats = Array.from(new Set(Array.from(document.querySelectorAll("#maskCats input[data-rule]:checked")).map(function (c) { return c.dataset.cat; })));
    maskTogglePreset("personal");
    var cancelCats = Array.from(new Set(Array.from(document.querySelectorAll("#maskCats input[data-rule]:checked")).map(function (c) { return c.dataset.cat; }))).sort();
    var cancelCount = maskEnabledRuleIds().length;
    var defaultCount = maskAllRules().filter(function (r) { return r.on !== false; }).length;
    maskTogglePreset("ops");
    var oCats = Array.from(new Set(Array.from(document.querySelectorAll("#maskCats input[data-rule]:checked")).map(function (c) { return c.dataset.cat; }))).sort();
    maskTogglePreset("ops");
    maskTogglePreset("all");
    var aCount = maskEnabledRuleIds().length;
    maskTogglePreset("all");
    maskTogglePreset("ops");
    $("maskInput").value = "联系 13800138000 ip 10.0.0.8\\nusername admin secret 9 $9$fakehashfake";
    $("maskInput").dispatchEvent(new Event("input"));
    $("maskMode").value = "mask";
    await doMaskRun();
    var out1 = $("maskOut").textContent;
    var stats1 = $("maskStats").textContent;
    var st1 = { cls: $("status").className, text: $("status").textContent };
    $("maskMode").value = "placeholder";
    await doMaskRun();
    var out2 = $("maskOut").textContent;
    $("maskMode").value = "mask";
    maskFillSample();
    await doMaskRun();
    var sampleOut = $("maskOut").textContent;
    maskClearAll();
    $("maskInput").value = "";
    await doMaskRun();
    var emptySt = { cls: $("status").className, text: $("status").textContent };
    return JSON.stringify({
      pCount: pCount, pCats: pCats, cancelCats: cancelCats, cancelCount: cancelCount, defaultCount: defaultCount,
      oCats: oCats, aCount: aCount,
      out1: out1, stats1: stats1, st1: st1, out2: out2,
      sampleOut: sampleOut, sampleVal: MASK_SAMPLE, emptySt: emptySt,
      lastOut: maskLastOut, outEmpty: $("maskOut").textContent
    });
  })()`));
  assert.ok(got.pCount > 0 && got.pCats.length === 1 && got.pCats[0] === "personal", "个人信息预设勾选不对：" + JSON.stringify(got.pCats));
  assert.deepEqual(got.cancelCats, ["finance", "netconfig", "network", "personal", "secret"], "取消全部预设后应恢复默认规则");
  assert.equal(got.cancelCount, got.defaultCount, "取消全部预设后规则数应回到默认规则数");
  assert.deepEqual(got.oCats, ["netconfig", "network", "personal"]);
  assert.equal(got.aCount, 42, "全部预设应勾选全部规则");
  assert.ok(got.out1.includes("138****8000") && got.out1.includes("10.0.*.*") && got.out1.includes("secret 9 ******"), got.out1);
  assert.ok(got.out1.includes("$9$fakehash") === false, "secret 未脱敏：" + got.out1);
  assert.ok(got.stats1.includes("手机号") && got.stats1.includes("IPv4"), got.stats1);
  assert.equal(got.st1.cls, "status ok");
  assert.ok(got.out2.includes("[手机号]") && got.out2.includes("[IPv4 地址]"), got.out2);
  assert.ok(got.sampleOut.includes("secret 9 ******") && !got.sampleOut.includes("FakePsk2026"), got.sampleOut);
  assert.ok(got.sampleOut.includes("10.10.*.*"), got.sampleOut);
  assert.equal(got.emptySt.cls, "status err");
  assert.ok(got.emptySt.text.includes("请先输入"), got.emptySt.text);
  assert.equal(got.lastOut, "");
  assert.equal(got.outEmpty, "");
});

test("面板布局与场景预设：文本框可见、规则范围默认展开、预设多选取并集、选中态与手动改动清除", async function (t) {
  if (!await ensureBrowser(t)) return;
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  const got = JSON.parse(await ev(`(function () {
    setTab("mask");
    var presets = Array.from(document.querySelectorAll("#tool-mask .mask-preset"));
    var box = document.getElementById("maskRulesBox");
    var input = document.getElementById("maskInput");
    var cats = document.getElementById("maskCats");
    var rect = input.getBoundingClientRect();
    function enabledCats() {
      return Array.from(new Set(maskEnabledRuleIds().map(function (id) { return maskFindRule(id).catId; }))).sort();
    }
    function activePresets() {
      return Array.from(document.querySelectorAll("#tool-mask .mask-preset.active")).map(function (b) { return b.dataset.preset; });
    }
    maskClearPresets();
    maskTogglePreset("device");
    var devCats = enabledCats(); var activeDevice = activePresets();
    maskTogglePreset("debug");
    var devDbgCats = enabledCats(); var activeDevDbg = activePresets();
    maskTogglePreset("device");
    var dbgCats = enabledCats(); var activeDebug = activePresets();
    maskTogglePreset("debug");
    var activeNone = activePresets().length; var defaultCats = enabledCats();
    maskTogglePreset("finance");
    maskTogglePreset("ops");
    var finOpsCats = enabledCats(); var activeFinOps = activePresets();
    var summary = document.getElementById("maskRuleSummary").textContent;
    document.querySelector("#maskCats input[data-rule]").click();
    var activeAfterManual = activePresets().length;
    document.getElementById("maskPresetPersonal").click();
    var activeAfterClick = activePresets();
    var ariaPersonal = document.getElementById("maskPresetPersonal").getAttribute("aria-pressed");
    return JSON.stringify({
      labels: presets.map(function (b) { return b.textContent; }),
      rulesOpenByDefault: box.open,
      inputBeforeCats: !!(input.compareDocumentPosition(cats) & Node.DOCUMENT_POSITION_FOLLOWING),
      inputVisible: rect.height > 0 && rect.top >= 0 && rect.bottom <= window.innerHeight,
      rectTop: Math.round(rect.top), rectBottom: Math.round(rect.bottom), vh: window.innerHeight,
      devCats: devCats, activeDevice: activeDevice, devDbgCats: devDbgCats, activeDevDbg: activeDevDbg,
      dbgCats: dbgCats, activeDebug: activeDebug, activeNone: activeNone, defaultCats: defaultCats,
      finOpsCats: finOpsCats, activeFinOps: activeFinOps,
      summary: summary, activeAfterManual: activeAfterManual,
      activeAfterClick: activeAfterClick, ariaPersonal: ariaPersonal,
      summaryPersonal: document.getElementById("maskRuleSummary").textContent
    });
  })()`));
  await cdp("Emulation.clearDeviceMetricsOverride", {});
  assert.deepEqual(got.labels, ["个人信息", "运维排障配置", "设备配置", "开发调试", "财务结算", "全部"]);
  assert.equal(got.rulesOpenByDefault, true, "规则范围默认应展开");
  assert.equal(got.inputBeforeCats, true, "文本框应排在规则区之前");
  assert.equal(got.inputVisible, true, "1280×900 首屏应完整看到文本框：top=" + got.rectTop + " bottom=" + got.rectBottom + " vh=" + got.vh);
  assert.deepEqual(got.devCats, ["netconfig"]);
  assert.deepEqual(got.activeDevice, ["device"], "预设按钮应有选中态");
  assert.deepEqual(got.activeDevDbg, ["device", "debug"], "场景预设应支持多选");
  assert.deepEqual(got.devDbgCats, ["netconfig", "network", "secret"], "多选预设应按并集勾选大类");
  assert.deepEqual(got.activeDebug, ["debug"]);
  assert.deepEqual(got.dbgCats, ["network", "secret"]);
  assert.equal(got.activeNone, 0);
  assert.deepEqual(got.defaultCats, ["finance", "netconfig", "network", "personal", "secret"], "取消全部预设应回到默认规则");
  assert.deepEqual(got.activeFinOps, ["ops", "finance"], "财务结算 + 运维排障配置可同时选中");
  assert.deepEqual(got.finOpsCats, ["finance", "netconfig", "network", "personal"], "多选预设大类的并集不对");
  assert.ok(got.summary.includes("已选 4 / 5 大类"), got.summary);
  assert.equal(got.activeAfterManual, 0, "手动改勾选后应清除全部预设选中态");
  assert.deepEqual(got.activeAfterClick, ["personal"], "点预设按钮应恢复选中态");
  assert.equal(got.ariaPersonal, "true", "选中态应同步 aria-pressed");
  assert.ok(got.summaryPersonal.includes("已选 1 / 5 大类"), got.summaryPersonal);
});

test("自定义场景：按规则原样保存、命名、多选叠加、双击重命名、× 删除与 localStorage 持久化", async function (t) {
  if (!await ensureBrowser(t)) return;
  const got = JSON.parse(await ev(`(function () {
    setTab("mask");
    maskClearPresets();
    maskCustomPresets.slice().forEach(function (p) { maskDeleteCustomPreset(p.id); });
    localStorage.removeItem("itemify.mask.presets.v1");
    maskRuleChecks().forEach(function (c) { c.checked = false; });
    maskSyncCatBoxes();
    document.getElementById("maskPresetAdd").click();
    var editOpen = !document.getElementById("maskPresetEdit").hidden;
    document.getElementById("maskPresetName").value = "空场景";
    document.getElementById("maskPresetNameOk").click();
    var emptyErr = { cls: document.getElementById("status").className, text: document.getElementById("status").textContent };
    document.getElementById("maskPresetName").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    var closedByEsc = document.getElementById("maskPresetEdit").hidden;
    ["phone", "address", "ipv4", "mac"].forEach(function (id) { document.querySelector('#maskCats input[data-rule="' + id + '"]').checked = true; });
    maskSyncCatBoxes();
    document.getElementById("maskPresetAdd").click();
    document.getElementById("maskPresetName").value = "我的常用";
    document.getElementById("maskPresetName").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    var btn = document.querySelector('#tool-mask .mask-preset-custom[data-preset]');
    var saved = { name: btn ? btn.textContent : "", active: btn ? btn.classList.contains("active") : null };
    var stored = JSON.parse(localStorage.getItem("itemify.mask.presets.v1") || "[]");
    maskRuleChecks().forEach(function (c) { c.checked = false; });
    maskSyncCatBoxes();
    btn.click();
    var restored = maskEnabledRuleIds().slice().sort();
    maskTogglePreset("device");
    var union = maskEnabledRuleIds().slice().sort();
    var devIds = maskAllRules().filter(function (r) { return r.catId === "netconfig" && r.on !== false; }).map(function (r) { return r.id; });
    var expectedUnion = Array.from(new Set(restored.concat(devIds))).sort();
    document.getElementById("maskPresetAdd").click();
    document.getElementById("maskPresetName").value = "我的常用";
    document.getElementById("maskPresetNameOk").click();
    var dupErr = { cls: document.getElementById("status").className, text: document.getElementById("status").textContent };
    document.getElementById("maskPresetNameCancel").click();
    btn.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    var renamePrefill = document.getElementById("maskPresetName").value;
    document.getElementById("maskPresetName").value = "运维常用";
    document.getElementById("maskPresetNameOk").click();
    var btn2 = document.querySelector('#tool-mask .mask-preset-custom[data-preset]');
    var renamed = { name: btn2.textContent, active: btn2.classList.contains("active") };
    maskCustomPresets = [];
    maskLoadCustomPresets();
    maskRenderCustomPresets();
    var reloaded = { names: maskCustomPresets.map(function (p) { return p.name; }), rules: (maskCustomPresets[0] ? maskCustomPresets[0].rules.slice().sort() : []), btnActive: document.querySelector('#tool-mask .mask-preset-custom.active') !== null };
    document.querySelector("#tool-mask .mask-preset-del").click();
    var afterDel = { count: maskCustomPresets.length, btn: document.querySelector("#tool-mask .mask-preset-custom[data-preset]") !== null, stored: localStorage.getItem("itemify.mask.presets.v1") };
    localStorage.removeItem("itemify.mask.presets.v1");
    maskCustomPresets = [];
    maskRenderCustomPresets();
    maskClearPresets();
    maskSyncPresetRules([]);
    return JSON.stringify({ editOpen: editOpen, emptyErr: emptyErr, closedByEsc: closedByEsc, saved: saved, stored: stored, restored: restored, union: union, expectedUnion: expectedUnion, dupErr: dupErr, renamePrefill: renamePrefill, renamed: renamed, reloaded: reloaded, afterDel: afterDel });
  })()`));
  assert.equal(got.editOpen, true, "点「存为场景」应出现行内命名输入框");
  assert.equal(got.emptyErr.cls, "status err");
  assert.ok(got.emptyErr.text.includes("请先勾选至少一条规则"), got.emptyErr.text);
  assert.equal(got.closedByEsc, true, "Esc 应关闭命名输入框");
  assert.equal(got.saved.name, "我的常用");
  assert.equal(got.saved.active, false, "保存后自定义场景不应自动选中");
  assert.equal(got.stored.length, 1);
  assert.equal(got.stored[0].name, "我的常用");
  assert.deepEqual(got.stored[0].rules.slice().sort(), ["address", "ipv4", "mac", "phone"]);
  assert.deepEqual(got.restored, ["address", "ipv4", "mac", "phone"], "自定义场景应原样恢复勾选的规则（含低置信 address）");
  assert.deepEqual(got.union, got.expectedUnion, "自定义场景与内置预设应可多选叠加取并集");
  assert.equal(got.dupErr.cls, "status err");
  assert.ok(got.dupErr.text.includes("已有同名场景"), got.dupErr.text);
  assert.equal(got.renamePrefill, "我的常用", "双击应回填当前场景名");
  assert.deepEqual(got.renamed, { name: "运维常用", active: true }, "重命名后保留选中态");
  assert.deepEqual(got.reloaded.names, ["运维常用"], "刷新后应从 localStorage 恢复自定义场景");
  assert.deepEqual(got.reloaded.rules, ["address", "ipv4", "mac", "phone"]);
  assert.equal(got.reloaded.btnActive, true);
  assert.deepEqual(got.afterDel, { count: 0, btn: false, stored: "[]" }, "× 删除应移除按钮并写回 localStorage");
});

test("大文本性能：1 万行设备配置在可接受时间内完成且无漏脱", async function (t) {
  if (!await ensureBrowser(t)) return;
  const r = JSON.parse(await ev(`(async function () {
    var lines = [];
    for (var i = 0; i < 1250; i++) {
      lines.push("interface GigabitEthernet0/0/" + (i % 48));
      lines.push(" description 上联 应急联系 13800138000 ops" + i + "@example.com");
      lines.push(" ip address 10.10." + (i % 256) + "." + ((i * 7) % 256) + " 255.255.255.0");
      lines.push(" username user" + i + " privilege 15 secret 9 $9$fakehashfakehashfakehash");
      lines.push("!");
      lines.push("radius-server host 10.10.1.10 key 7 121A0C041104");
      lines.push("snmp-server community public" + i + " RO");
      lines.push("!");
    }
    var text = lines.join("\\n");
    var t0 = performance.now();
    var r = await maskText(text, { mode: "mask" });
    return JSON.stringify({
      lines: lines.length, hits: r.hits.length, ms: Math.round(performance.now() - t0),
      leaked: /13800138000|121A0C041104|fakehash/.test(r.text)
    });
  })()`));
  assert.equal(r.lines, 10000);
  assert.ok(r.hits >= 7000, "命中数偏少：" + r.hits);
  assert.equal(r.leaked, false, "大文本下有漏脱");
  assert.ok(r.ms < 3000, "1 万行脱敏耗时 " + r.ms + "ms，超出 3000ms 上限");
});

test("接口报文端到端：引号包裹自动还原、高熵令牌脱敏、业务单号不误报", async function (t) {
  if (!await ensureBrowser(t)) return;
  const raw = [
    '"{',
    '  ""ServiceCode"": ""PURCHASE_ORDER_INBOUND_PUSH_SERVICE"",',
    '  ""Body"": {',
    '    ""TransactionId"": ""555204711085294041756688385"",',
    '    ""apiKey"": ""aB3dE5fG7hI9jK1lM3nO5pQ7"",',
    '    ""ReceiptId"": ""P011782443754582"",',
    '    ""ErpOrder"": ""012612180081"",',
    '    ""mystery"": ""zX9qW8vU7tS6rQ5pO4nM3lK2""',
    '  }',
    '}"'
  ].join("\n");
  const got = JSON.parse(await ev(`(async function () {
    setTab("mask");
    $("maskInput").value = ${JSON.stringify(raw)};
    maskUpdateCount();
    await doMaskRun();
    return JSON.stringify({
      status: $("status").textContent,
      stats: $("maskStats").textContent,
      out: $("maskOut").textContent
    });
  })()`));
  assert.ok(got.status.includes("已自动还原"), got.status);
  assert.ok(got.stats.includes("接口高熵令牌") && got.stats.includes("键值凭证"), got.stats);
  assert.ok(!got.stats.includes("银行卡") && !got.stats.includes("座机号"), got.stats);
  assert.ok(got.out.includes('"TransactionId": "555204711085294041756688385"'));
  assert.ok(got.out.includes('"ReceiptId": "P011782443754582"'));
  assert.ok(got.out.includes('"ErpOrder": "012612180081"'));
  assert.ok(got.out.includes('"apiKey": "******"'));
  assert.ok(got.out.includes('"mystery": "zX9q******"'));
});

test("XML / JSON 字段名端到端：AppKey 等凭证按字段名脱敏，code / ID 保留", async function (t) {
  if (!await ensureBrowser(t)) return;
  const got = JSON.parse(await ev(`(async function () {
    setTab("mask");
    $("maskInput").value = '<req><AppKey>ak_123456</AppKey><apiToken>ab12Cd34</apiToken><API>v-api</api><AppID>v-appid</appid><auth appKey="ak_123456" appId="v-appid" secret="sec_9876"/><ServiceCode>PURCHASE_ORDER_INBOUND_PUSH_SERVICE</ServiceCode><TransactionId>555204711085294041756688385</TransactionId></req>';
    maskUpdateCount();
    await doMaskRun();
    return JSON.stringify({ stats: $("maskStats").textContent, out: $("maskOut").textContent });
  })()`));
  assert.ok(got.stats.includes("键值凭证"), got.stats);
  assert.ok(!got.stats.includes("银行卡") && !got.stats.includes("座机号"), got.stats);
  assert.ok(got.out.includes("<AppKey>******</AppKey>") && got.out.includes("<apiToken>******</apiToken>"));
  assert.ok(got.out.includes('appKey="******"') && got.out.includes('appId="******"') && got.out.includes('secret="******"'));
  assert.ok(got.out.includes("<API>******</api>") && got.out.includes("<AppID>******</appid>"));
  assert.ok(got.out.includes("<ServiceCode>PURCHASE_ORDER_INBOUND_PUSH_SERVICE</ServiceCode>"));
  assert.ok(got.out.includes("<TransactionId>555204711085294041756688385</TransactionId>"));
});
