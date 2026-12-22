/* Diff 对比：真 Chrome + CDP 跑五个对比模式、两种视图与面板交互。 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIFF_SRC = readFileSync(join(ROOT, "src/js/tool-diff.js"), "utf8");
const DIFF_API = runInNewContext(DIFF_SRC + "\n;({ diffSplitLines, diffLcsRows, diffJsonStruct, diffEntriesToRows, diffRowsToPlain, diffJsonShow, diffJsonFlatten, diffXmlFlatten })");

/* 无 Chrome 环境下仍对核心算法与 DOM 接线做真断言，跳过的仅是真浏览器渲染用例 */
test("Node 自检：逐行 LCS、JSON 结构化路径与 DOM 接线完整", function () {
  const rows = DIFF_API.diffLcsRows(
    DIFF_API.diffSplitLines("a\nb\nc"),
    DIFF_API.diffSplitLines("a\nx\nc\nd"),
    { ignoreSpace: false, ignoreCase: false }
  );
  assert.equal(DIFF_API.diffRowsToPlain(rows), "  a\n- b\n+ x\n  c\n+ d");

  const trimmed = DIFF_API.diffLcsRows(
    DIFF_API.diffSplitLines("  Foo \nbar"),
    DIFF_API.diffSplitLines("foo\n  bar  "),
    { ignoreSpace: true, ignoreCase: true }
  );
  assert.ok(trimmed.every(function (r) { return r.kind === "same"; }));

  const entries = DIFF_API.diffJsonStruct(
    JSON.parse('{"a":1,"b":{"c":2},"arr":[1,2,3]}'),
    JSON.parse('{"b":{"c":3,"d":4},"a":1,"arr":[1,3]}')
  );
  const plain = DIFF_API.diffRowsToPlain(DIFF_API.diffEntriesToRows(entries));
  assert.ok(plain.includes("$.b.c: 2") && plain.includes("$.b.c: 3"), plain);
  assert.ok(plain.includes("$.b.d: 4") && plain.includes("$.arr[1]: 2"), plain);
  assert.ok(!plain.includes("$.a:"), plain);

  /* 数组里的对象键顺序不同，结构模式不应误报删除 + 新增 */
  assert.equal(DIFF_API.diffJsonStruct([{ a: 1, b: 2 }], [{ b: 2, a: 1 }]).length, 0);

  /* 所有值模式：JSON 展平后包含全部值（含相同），数组用 [] 不受插入影响 */
  const vals = [];
  DIFF_API.diffJsonFlatten(JSON.parse('{"a":1,"b":{"c":2},"arr":[1,2,3]}'), "$", vals);
  assert.deepEqual(vals, ["$.a: 1", "$.arr[]: 1", "$.arr[]: 2", "$.arr[]: 3", "$.b.c: 2"]);
  const valueRows = DIFF_API.diffLcsRows(vals, ["$.a: 1", "$.b.c: 9", "$.arr[]: 1", "$.arr[]: 2", "$.arr[]: 3"], {});
  assert.equal(valueRows.filter(function (r) { return r.kind === "same"; }).length, 4, "未变化的值也应列出");
  assert.ok(DIFF_API.diffRowsToPlain(valueRows).includes("$.b.c: 2") && DIFF_API.diffRowsToPlain(valueRows).includes("$.b.c: 9"));

  const html = readFileSync(join(ROOT, "src/index.html"), "utf8");
  const main = readFileSync(join(ROOT, "src/js/main.js"), "utf8");
  const nav = readFileSync(join(ROOT, "src/js/nav.js"), "utf8");
  const dispatch = readFileSync(join(ROOT, "src/js/dispatch.js"), "utf8");
  const ids = Array.from(new Set(Array.from(DIFF_SRC.matchAll(/\$\("([^"]+)"\)/g), function (m) { return m[1]; })));
  for (const id of ids) assert.ok(html.includes('id="' + id + '"'), "index.html 缺少 #" + id);
  for (const opt of ["auto", "text", "json", "xml", "value"]) {
    assert.ok(html.includes('<option value="' + opt + '">'), "index.html 缺少对比模式选项 " + opt);
  }
  assert.ok(html.includes('<script src="js/tool-diff.js"></script>'));
  assert.ok(nav.includes('diff: ["Diff 对比", 0]') && nav.includes('"yaml", "diff"'));
  assert.ok(dispatch.includes('"mask", "diff"') && dispatch.includes('diff: ["Diff 对比"'));
  assert.ok(main.includes('$("diffRun").onclick = doDiffRun'));
});

/* Node 无 DOMParser，用手写节点树替换解析入口，验证 diffXmlNorm + diffXmlStruct 的真实递归逻辑 */
test("Node 自检：XML 结构化路径（属性 / 文本 / 子节点增删）", function () {
  function el(tag, attrs, children) {
    return {
      nodeType: 1, tagName: tag,
      attributes: Object.keys(attrs).map(function (k) { return { name: k, value: attrs[k] }; }),
      childNodes: children
    };
  }
  function txt(s) { return { nodeType: 3, nodeValue: s }; }
  const treeA = el("root", { id: "1" }, [el("item", { a: "x" }, [txt("hello")])]);
  const treeB = el("root", { id: "2" }, [el("item", { a: "x" }, [txt("world")]), el("item", { a: "y" }, [])]);
  const api = runInNewContext(DIFF_SRC + "\n;({ diffXmlStruct })", {
    DOMParser: function () {
      this.parseFromString = function (s) {
        return { documentElement: s === "A" ? treeA : treeB, querySelector: function () { return null; } };
      };
    }
  });
  const entries = api.diffXmlStruct("A", "B");
  const lines = entries.map(function (e) {
    if (e.type === "changed") return e.path + ": " + e.old + " -> " + e.now;
    return e.path + ": " + (e.type === "removed" ? e.old : e.now);
  }).join("\n");
  assert.ok(lines.includes("/root/@id: 1 -> 2"), lines);
  assert.ok(lines.includes("/root/item[1]/#text: hello -> world"), lines);
  assert.ok(lines.includes("/root/item[2]: <item a=\"y\"/>"), lines);

  /* XML 所有值模式：展平后属性 / 文本 / 子节点全部列出（用已规范化的树） */
  const flatApi = runInNewContext(DIFF_SRC + "\n;({ diffXmlFlatten })");
  const norm = {
    tag: "root", attrs: { id: "1" }, text: "",
    children: [{ tag: "item", attrs: { a: "x" }, text: "hello", children: [] }]
  };
  const flat = [];
  flatApi.diffXmlFlatten(norm, "/root", flat);
  assert.deepEqual(flat, ["/root/@id: 1", "/root/item[1]/@a: x", "/root/item[1]/#text: hello"]);

  /* CDATA 节点应作为文本内容参与比较 */
  const normApi = runInNewContext(DIFF_SRC + "\n;({ diffXmlNorm })");
  const cdataEl = { nodeType: 1, tagName: "root", attributes: [], childNodes: [{ nodeType: 4, nodeValue: "hello" }] };
  assert.equal(normApi.diffXmlNorm(cdataEl).text, "hello");
});
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9360;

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
      "--no-sandbox",
      "--disable-gpu",
      "--no-first-run",
      "--user-data-dir=" + mkdtempSync(join(tmpdir(), "itemify-diff-test-")),
      "file://" + join(ROOT, "src/index.html")
    ], { stdio: ["ignore", "ignore", "ignore"] });
    const page = await waitPage();
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise(function (res, rej) { ws.onopen = res; ws.onerror = rej; });
    for (let i = 0; i < 40; i++) {
      if (await ev("typeof doDiffRun") === "function") break;
      await sleep(250);
    }
  }
  await ev(`(function () {
    setTab("diff");
    $("diffMode").value = "auto";
    diffUpdateCount();
    $("diffIgnoreSpace").checked = false;
    $("diffIgnoreCase").checked = false;
    diffSetView("split");
    diffClearAll();
    return "ok";
  })()`);
  return true;
}

after(function () {
  if (ws) { try { ws.close(); } catch (e) { /* 已关闭 */ } }
  if (chrome) chrome.kill();
});

test("逐行对比：新增 / 删除 / 相同行、行号与统一文本正确", async function (t) {
  if (!await ensureBrowser(t)) return;
  const got = JSON.parse(await ev(`(function () {
    $("diffMode").value = "text";
    diffUpdateCount();
    $("diffLeft").value = "a\\nb\\nc";
    $("diffRight").value = "a\\nx\\nc\\nd";
    doDiffRun();
    return JSON.stringify({
      stats: $("diffStats").textContent,
      status: $("status").textContent,
      add: document.querySelectorAll("#diffOut .diff-add").length,
      del: document.querySelectorAll("#diffOut .diff-del").length,
      same: document.querySelectorAll("#diffOut .diff-same").length,
      plain: diffLastPlain,
      firstNums: Array.prototype.slice.call(document.querySelectorAll("#diffOut .diff-ln")).slice(0, 4).map(function (n) { return n.textContent; })
    });
  })()`));
  assert.equal(got.stats, "+2 新增 · -1 删除 · = 2 相同");
  assert.equal(got.add, 2);
  assert.equal(got.del, 1);
  assert.equal(got.same, 2);
  assert.ok(got.plain.includes("- b") && got.plain.includes("+ x") && got.plain.includes("+ d"), got.plain);
  assert.deepEqual(got.firstNums, ["1", "1", "2", ""]);
  assert.ok(got.status.includes("逐行"));
});

test("忽略首尾空白与忽略大小写：选项生效，结构化模式禁用这两项", async function (t) {
  if (!await ensureBrowser(t)) return;
  const got = JSON.parse(await ev(`(function () {
    $("diffMode").value = "text";
    diffUpdateCount();
    $("diffLeft").value = "  Foo \\nbar";
    $("diffRight").value = "foo\\n  bar  ";
    doDiffRun();
    var before = $("diffStats").textContent;
    $("diffIgnoreSpace").checked = true;
    $("diffIgnoreCase").checked = true;
    doDiffRun();
    var after = $("diffStats").textContent;
    $("diffMode").value = "json";
    diffUpdateCount();
    return JSON.stringify({ before: before, after: after, disabled: $("diffIgnoreSpace").disabled && $("diffIgnoreCase").disabled });
  })()`));
  assert.equal(got.before, "+2 新增 · -2 删除 · = 0 相同");
  assert.equal(got.after, "+0 新增 · -0 删除 · = 2 相同");
  assert.equal(got.disabled, true);
});

test("所有值模式：JSON / XML 展平后列出全部值（含相同行），数组插入不误报", async function (t) {
  if (!await ensureBrowser(t)) return;
  const got = JSON.parse(await ev(`(function () {
    $("diffMode").value = "value";
    diffUpdateCount();
    $("diffLeft").value = '{"a":1,"b":{"c":2},"arr":[1,2,3]}';
    $("diffRight").value = '{"a":1,"b":{"c":9},"arr":[0,1,2,3]}';
    doDiffRun();
    var json = { stats: $("diffStats").textContent, plain: diffLastPlain, status: $("status").textContent };
    $("diffLeft").value = '<root id="1"><a>1</a></root>';
    $("diffRight").value = '<root id="1"><a>1</a></root>';
    doDiffRun();
    var xml = { stats: $("diffStats").textContent, plain: diffLastPlain };
    return JSON.stringify({ json: json, xml: xml, mode: $("diffMode").value });
  })()`));
  assert.ok(got.json.plain.includes("$.a: 1"), "相同值也应列出：" + got.json.plain);
  assert.ok(got.json.plain.includes("$.b.c: 2") && got.json.plain.includes("$.b.c: 9"), got.json.plain);
  assert.ok(got.json.plain.includes("$.arr[]: 3") && !got.json.plain.includes("$.arr[3]"), got.json.plain);
  assert.ok(got.json.status.includes("JSON 所有值"), got.json.status);
  assert.ok(got.xml.plain.includes("/root/@id: 1") && got.xml.plain.includes("/root/a[1]/#text: 1"), got.xml.plain);
  assert.equal(got.xml.stats, "+0 新增 · -0 删除 · = 2 相同");
  assert.equal(got.mode, "value");
});

test("结构模式：JSON 键顺序无关，输出路径与旧值新值", async function (t) {
  if (!await ensureBrowser(t)) return;
  const got = JSON.parse(await ev(`(function () {
    $("diffMode").value = "json";
    diffUpdateCount();
    $("diffLeft").value = '{"a":1,"b":{"c":2},"arr":[1,2,3]}';
    $("diffRight").value = '{"b":{"c":3,"d":4},"a":1,"arr":[1,3]}';
    var mode = diffDetectMode($("diffLeft").value, $("diffRight").value);
    doDiffRun();
    return JSON.stringify({ mode: mode, stats: $("diffStats").textContent, plain: diffLastPlain, status: $("status").textContent });
  })()`));
  assert.equal(got.mode, "json");
  assert.ok(got.plain.includes("$.b.c: 2") && got.plain.includes("$.b.c: 3"), got.plain);
  assert.ok(got.plain.includes("$.b.d: 4") && got.plain.includes("$.arr[1]: 2"), got.plain);
  assert.ok(!got.plain.includes("$.a:"), "键顺序变化且值相同不应报差异：" + got.plain);
  assert.ok(got.status.includes("JSON 结构"));
});

test("结构模式：XML 属性 / 文本 / 子节点路径，且忽略缩进空白", async function (t) {
  if (!await ensureBrowser(t)) return;
  const got = JSON.parse(await ev(`(function () {
    $("diffMode").value = "xml";
    diffUpdateCount();
    $("diffLeft").value = '<root id="1"><item a="x">hello</item></root>';
    $("diffRight").value = '<root id="2"><item a="x">world</item><item a="y"/></root>';
    var mode = diffDetectMode($("diffLeft").value, $("diffRight").value);
    doDiffRun();
    var plain = diffLastPlain;
    $("diffLeft").value = '<root>\n  <a>1</a>\n</root>';
    $("diffRight").value = '<root><a>1</a></root>';
    doDiffRun();
    return JSON.stringify({ mode: mode, plain: plain, formattedStats: $("diffStats").textContent });
  })()`));
  assert.equal(got.mode, "xml");
  assert.ok(got.plain.includes("/root/@id: 1") && got.plain.includes("/root/@id: 2"), got.plain);
  assert.ok(got.plain.includes("/root/item[1]/#text: hello") && got.plain.includes("/root/item[1]/#text: world"), got.plain);
  assert.ok(got.plain.includes("/root/item[2]: <item a=\"y\"/>"), got.plain);
  assert.equal(got.formattedStats, "+0 新增 · -0 删除 · = 0 相同");
});

test("并排 / 统一视图切换：DOM 结构、统计与 aria-pressed 同步", async function (t) {
  if (!await ensureBrowser(t)) return;
  const got = JSON.parse(await ev(`(function () {
    $("diffMode").value = "text";
    diffUpdateCount();
    $("diffLeft").value = "one\\ntwo";
    $("diffRight").value = "one\\nthree";
    doDiffRun();
    var splitCells = document.querySelectorAll("#diffOut .diff-cell").length;
    $("diffViewUnified").onclick();
    var marks = Array.prototype.slice.call(document.querySelectorAll("#diffOut .diff-mk")).map(function (n) { return n.textContent; });
    return JSON.stringify({
      splitCells: splitCells,
      unifiedClass: $("diffOut").classList.contains("unified"),
      marks: marks,
      cellsAfter: document.querySelectorAll("#diffOut .diff-cell").length,
      pressed: [$("diffViewSplit").getAttribute("aria-pressed"), $("diffViewUnified").getAttribute("aria-pressed")]
    });
  })()`));
  assert.equal(got.splitCells, 6);
  assert.equal(got.unifiedClass, true);
  assert.deepEqual(got.marks, [" ", "-", "+"]);
  assert.equal(got.cellsAfter, 0);
  assert.deepEqual(got.pressed, ["false", "true"]);
});

test("异常与边界：非法格式报错、空输入提示、单侧为空与超长输入拦截", async function (t) {
  if (!await ensureBrowser(t)) return;
  const got = JSON.parse(await ev(`(function () {
    doDiffRun();
    var empty = $("status").textContent;

    $("diffLeft").value = "";
    $("diffRight").value = "a\\nb";
    doDiffRun();
    var oneSide = { stats: $("diffStats").textContent, plain: diffLastPlain };

    $("diffMode").value = "json";
    diffUpdateCount();
    $("diffLeft").value = "a\\nb";
    $("diffRight").value = "c\\nd";
    doDiffRun();
    var textInStruct = $("status").textContent;

    $("diffLeft").value = "{bad";
    $("diffRight").value = "{}";
    doDiffRun();
    var badJson = { status: $("status").textContent, out: $("diffOut").textContent };

    $("diffMode").value = "xml";
    diffUpdateCount();
    $("diffLeft").value = "<root>";
    $("diffRight").value = "<root/>";
    doDiffRun();
    var badXml = $("status").textContent;

    $("diffMode").value = "text";
    diffUpdateCount();
    $("diffLeft").value = Array(2001).fill("line").join("\\n");
    $("diffRight").value = "";
    doDiffRun();
    var tooLong = $("status").textContent;

    return JSON.stringify({ empty: empty, oneSide: oneSide, textInStruct: textInStruct, badJson: badJson, badXml: badXml, tooLong: tooLong });
  })()`));
  assert.ok(got.empty.includes("请在左右两栏填入"), got.empty);
  assert.equal(got.oneSide.stats, "+2 新增 · -0 删除 · = 0 相同");
  assert.ok(got.oneSide.plain.includes("+ a") && got.oneSide.plain.includes("+ b"));
  assert.ok(got.textInStruct.includes("对比失败") && got.textInStruct.includes("纯文本"), got.textInStruct);
  assert.ok(got.badJson.status.includes("对比失败") && got.badJson.status.includes("所有值"), got.badJson.status);
  assert.equal(got.badJson.out, "");
  assert.ok(got.badXml.includes("XML 解析失败"), got.badXml);
  assert.ok(got.tooLong.includes("超过 2000"), got.tooLong);
});

test("面板入口与文件载入：导航归位、示例填充、本地读文件、零网络请求", async function (t) {
  if (!await ensureBrowser(t)) return;
  const got = JSON.parse(await ev(`(async function () {
    var cat = navCfg.filter(function (c) { return c.items.indexOf("diff") >= 0; })[0];
    $("diffSample").onclick();
    var sampleLeft = $("diffLeft").value;
    doDiffRun();
    var sampleStats = $("diffStats").textContent;
    var f = new File(["alpha\\nbeta"], "sample.txt", { type: "text/plain" });
    await new Promise(function (res) {
      var oldSet = setStatus;
      setStatus = function () { setStatus = oldSet; res(); };
      diffLoadFile("left", f);
    });
    return JSON.stringify({
      cat: cat && cat.name,
      title: $("fmtTitle").textContent,
      active: $("tool-diff").classList.contains("active"),
      sampleLeft: sampleLeft,
      sampleStats: sampleStats,
      loaded: $("diffLeft").value
    });
  })()`));
  assert.equal(got.cat, "格式化");
  assert.equal(got.title, "Diff 对比");
  assert.equal(got.active, true);
  assert.ok(got.sampleLeft.includes('"name": "demo"'));
  assert.equal(got.sampleStats, "+4 新增 · -2 删除 · = 0 相同");
  assert.equal(got.loaded, "alpha\nbeta");

  const src = readFileSync(join(ROOT, "src/js/tool-diff.js"), "utf8");
  assert.ok(!/fetch\s*\(|XMLHttpRequest|https?:\/\//.test(src), "tool-diff.js 不应发起外部请求");
});
