/* 「设为默认 / 恢复默认 / 恢复出厂」整条链路。
 * 这三者是一组状态机：自定义默认（nav.base）与当前配置（nav.v1）是两个键，
 * 少写一个出口就会把用户锁在自定义默认里出不来。所以这里逐条真跑，而不是只断言函数存在。 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9356;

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
      "--user-data-dir=" + mkdtempSync(join(tmpdir(), "itemify-nav-test-")),
      "file://" + join(ROOT, "src/index.html")
    ], { stdio: ["ignore", "ignore", "ignore"] });
    const page = await waitPage();
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise(function (res, rej) { ws.onopen = res; ws.onerror = rej; });
    for (let i = 0; i < 40; i++) {
      if (await ev("typeof navSetBase") === "function") break;
      await sleep(250);
    }
  }
  /* 每个用例都从干净状态起跑：清掉两个键、退出编辑模式，用例之间不互相依赖 */
  await ev(`(function () {
    window.confirm = function () { return true; };
    localStorage.clear();
    navEditMode = false; navEditSnapshot = null; navEditUi();
    navLoad(); navRender();
    return "ok";
  })()`);
  return true;
}

after(function () {
  if (ws) { try { ws.close(); } catch (e) { /* 已关闭 */ } }
  if (chrome) chrome.kill();
});

test("没有自定义默认时，恢复默认用的是出厂布局", async function (t) {
  if (!await ensureBrowser(t)) return;
  const got = JSON.parse(await ev(`(function () {
    navResetCats();
    return JSON.stringify({
      hasBase: navHasBase(), names: navCfg.map(function (c) { return c.name; }),
      emptyCats: navCfg.filter(function (c) { return !c.items.length; }).length,
      fac: $('catFactory').style.display
    });
  })()`));
  assert.equal(got.hasBase, false);
  assert.deepEqual(got.names, ["格式化", "编码生成", "加密/安全", "网络运维", "隐私安全", "密钥生成", "信息脱敏"]);
  assert.equal(got.emptyCats, 0, "出厂布局不应有空的归类");
  assert.equal(got.fac, "none", "没有自定义默认时不该显示「恢复出厂」");
});

test("设为默认会把当前布局记为默认，并顺带保存当前配置", async function (t) {
  if (!await ensureBrowser(t)) return;
  const got = JSON.parse(await ev(`(function () {
    navToggleEdit();
    navCfg[2].name = '我的工具';
    navRender();
    navSetBase();
    return JSON.stringify({
      hasBase: navHasBase(),
      baseName2: JSON.parse(localStorage.getItem('itemify.nav.base.v1')).cats[2].name,
      curSaved: localStorage.getItem('itemify.nav.v1') !== null,
      editMode: navEditMode,
      fac: $('catFactory').style.display
    });
  })()`));
  assert.equal(got.hasBase, true);
  assert.equal(got.baseName2, "我的工具");
  assert.equal(got.curSaved, true, "设为默认必须同时保存当前配置，否则「放弃修改」会与之矛盾");
  assert.equal(got.editMode, false, "设为默认后应退出自定义模式");
  assert.notEqual(got.fac, "none", "设过自定义默认后应给出「恢复出厂」出口");
});

test("恢复默认回到自定义默认，而不是出厂布局", async function (t) {
  if (!await ensureBrowser(t)) return;
  const got = JSON.parse(await ev(`(function () {
    navToggleEdit();
    navCfg[2].name = '我的工具';
    navSave(); navSetBase();
    navCfg[0].name = '乱改'; navCfg[2].name = '乱改2'; navSave(); navRender();
    navResetCats();
    return JSON.stringify({ n0: navCfg[0].name, n2: navCfg[2].name, cats: navCfg.length });
  })()`));
  assert.equal(got.n2, "我的工具", "恢复默认应回到自己设的那套");
  assert.equal(got.n0, "格式化");
  assert.equal(got.cats, 7);
});

test("恢复出厂会清掉自定义默认并回到出厂归类", async function (t) {
  if (!await ensureBrowser(t)) return;
  const got = JSON.parse(await ev(`(function () {
    navToggleEdit(); navCfg[2].name = '我的工具'; navSetBase();
    navResetBase();
    return JSON.stringify({
      hasBase: navHasBase(),
      n2: navCfg[2].name,
      fac: $('catFactory').style.display
    });
  })()`));
  assert.equal(got.hasBase, false, "恢复出厂必须真的清掉自定义默认");
  assert.equal(got.n2, "加密/安全");
  assert.equal(got.fac, "none");
});

test("自定义默认在刷新后仍然有效（落在 localStorage）", async function (t) {
  if (!await ensureBrowser(t)) return;
  await ev(`(function () { navToggleEdit(); navCfg[2].name = '我的工具'; navSetBase(); return "ok"; })()`);
  await cdp("Page.enable");
  await cdp("Page.reload");
  await sleep(1200);
  for (let i = 0; i < 40; i++) {
    if (await ev("typeof navSetBase") === "function") break;
    await sleep(250);
  }
  const got = JSON.parse(await ev(`(function () {
    return JSON.stringify({ name2: navCfg[2].name, hasBase: navHasBase() });
  })()`));
  assert.equal(got.name2, "我的工具");
  assert.equal(got.hasBase, true);
});

test("旧配置升级：缺失的新功能回到出厂归类，用户自定义保留", async function (t) {
  if (!await ensureBrowser(t)) return;
  const got = JSON.parse(await ev(`(function () {
    localStorage.clear();
    var old = JSON.parse(JSON.stringify(NAV_DEFAULT)).filter(function (c) { return c.id !== "c3"; });
    old[0].name = "我的格式化";
    old.push({ id: "cx_custom", name: "自定义", items: [] });
    localStorage.setItem("itemify.nav.v1", JSON.stringify({ v: NAV_VERSION, cats: old }));
    navLoad(); navRender();
    var cur = navCfg.map(function (c) { return { id: c.id, name: c.name, items: c.items.slice() }; });
    localStorage.clear();
    localStorage.setItem("itemify.nav.base.v1", JSON.stringify({ v: NAV_VERSION, cats: old }));
    navLoad();
    var fromBase = navCfg.map(function (c) { return { id: c.id, name: c.name, items: c.items.slice() }; });
    localStorage.clear();
    navLoad(); navRender();
    return JSON.stringify({ cur: cur, fromBase: fromBase });
  })()`));
  [got.cur, got.fromBase].forEach(function (cats) {
    const c1 = cats.filter(function (c) { return c.id === "c1"; })[0];
    const c3 = cats.filter(function (c) { return c.id === "c3"; })[0];
    assert.ok(c1 && c1.items.indexOf("b64") < 0, "b64 不应出现在格式化：" + JSON.stringify(c1));
    assert.ok(c3, "应新建出厂归类「编码生成」：" + JSON.stringify(cats.map(function (c) { return c.name; })));
    assert.equal(c3.name, "编码生成");
    assert.deepEqual(c3.items.slice().sort(), ["b64", "qr", "ts", "urlenc", "uuid"]);
    assert.ok(c1.items.indexOf("convert") >= 0, "已有归类内容被破坏");
  });
  assert.equal(got.cur[0].name, "我的格式化", "用户自定义归类名不应被覆盖");
  assert.ok(got.cur.some(function (c) { return c.id === "cx_custom"; }), "用户自建归类不应丢失");
});

test("旧方案配置（无版本号）一次性重置为新 7 类出厂布局，旧自定义默认失效", async function (t) {
  if (!await ensureBrowser(t)) return;
  const got = JSON.parse(await ev(`(function () {
    localStorage.clear();
    var legacy = [
      { id: "c1", name: "本地格式化", items: ["xml", "json", "css", "html", "java", "convert"] },
      { id: "c3", name: "工具", items: ["wm", "ts"] },
      { id: "c4", name: "编码", items: ["b64", "urlenc"] },
      { id: "c5", name: "生成器", items: ["uuid", "rnd", "qr", "ipcalc"] },
      { id: "c6", name: "加密/安全", items: ["hash", "rsa", "sign", "bcrypt", "pw", "ssh"] },
      { id: "c7", name: "网络/Web", items: ["ipq", "dk"] },
      { id: "c8", name: "隐私/脱敏", items: ["mask"] }
    ];
    localStorage.setItem("itemify.nav.v1", JSON.stringify({ cats: legacy }));
    localStorage.setItem("itemify.nav.base.v1", JSON.stringify({ cats: legacy }));
    var hasBaseLegacy = navHasBase();
    navLoad(); navRender();
    return JSON.stringify({
      hasBaseLegacy: hasBaseLegacy,
      names: navCfg.map(function (c) { return c.name; }),
      total: navCfg.reduce(function (n, c) { return n + c.items.length; }, 0),
      navButtons: document.querySelectorAll("#navSub .nav-item").length
    });
  })()`));
  assert.equal(got.hasBaseLegacy, false, "旧方案的自定义默认应失效");
  assert.deepEqual(got.names, ["格式化", "编码生成", "加密/安全", "网络运维", "隐私安全", "密钥生成", "信息脱敏"]);
  assert.equal(got.total, 24, "新出厂布局应覆盖全部 24 个功能（Java 已移除，新增 YAML 格式化与 Diff 对比）");
  assert.equal(got.navButtons, 24);
});

test("当前版本配置含未知功能：丢弃未知项与空掉的归类，用户空归类保留", async function (t) {
  if (!await ensureBrowser(t)) return;
  const got = JSON.parse(await ev(`(function () {
    localStorage.clear();
    var cfg = JSON.parse(JSON.stringify(NAV_DEFAULT));
    cfg.push({ id: "c9", name: "在线格式化", items: ["js", "sql"] });
    cfg.push({ id: "cx_empty", name: "我的空归类", items: [] });
    localStorage.setItem("itemify.nav.v1", JSON.stringify({ v: NAV_VERSION, cats: cfg }));
    navLoad(); navRender();
    return JSON.stringify({
      names: navCfg.map(function (c) { return c.name; }),
      items: navCfg.reduce(function (n, c) { return n + c.items.length; }, 0),
      jsLeft: document.querySelector('.nav-item[data-fmt="js"]') !== null
    });
  })()`));
  assert.deepEqual(got.names, ["格式化", "编码生成", "加密/安全", "网络运维", "隐私安全", "密钥生成", "信息脱敏", "我的空归类"]);
  assert.equal(got.items, 24);
  assert.equal(got.jsLeft, false);
});
