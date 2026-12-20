/* 浏览器内生成的 SSH 密钥，必须能被 ssh-keygen 真的读出来 ——
 * 这是「看起来对」和「能用」的分界线：自己拼的 openssh-key-v1 少一个字段，
 * ssh-keygen 只回一句 invalid format，看不出缺什么。
 * 所以这里起真 Chrome 跑页面里的 sshGenPair，再把私钥交给本机 ssh-keygen -y 反推公钥比对。 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9345;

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

async function evalAsync(expr) {
  const r = await cdp("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  const res = r.result || {};
  if (res.exceptionDetails) {
    throw new Error((res.exceptionDetails.exception && res.exceptionDetails.exception.description) || res.exceptionDetails.text);
  }
  return res.result && res.result.value;
}

async function ensureBrowser() {
  if (ws) return;
  chrome = spawn(CHROME, [
    "--headless=new",
    "--remote-debugging-port=" + PORT,
    "--no-first-run",
    "--user-data-dir=" + mkdtempSync(join(tmpdir(), "itemify-test-chrome-")),
    "file://" + join(ROOT, "src/index.html")
  ], { stdio: ["ignore", "ignore", "ignore"] });
  const page = await waitPage();
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(function (res, rej) { ws.onopen = res; ws.onerror = rej; });
  for (let i = 0; i < 40; i++) {
    if (await evalAsync("typeof sshGenPair") === "function") return;
    await sleep(250);
  }
  throw new Error("页面加载后仍找不到 sshGenPair");
}

after(function () {
  if (ws) { try { ws.close(); } catch (e) { /* 已关闭 */ } }
  if (chrome) chrome.kill();
});

const KINDS = [
  { kind: "ed25519", want: "ssh-ed25519 " },
  { kind: "ecdsa-p256", want: "ecdsa-sha2-nistp256 " },
  { kind: "rsa-2048", want: "ssh-rsa " }
];

for (const item of KINDS) {
  test("浏览器生成的 " + item.kind + " 私钥能被 ssh-keygen 读出且公钥一致", async function (t) {
    if (!existsSync(CHROME)) { t.skip("本机没有 Chrome，跳过真浏览器验证"); return; }
    try { execFileSync("sh", ["-c", "command -v ssh-keygen >/dev/null"]); }
    catch (e) { throw new Error("本机没有 ssh-keygen，无法验证"); }
    await ensureBrowser();
    const raw = await evalAsync("(async function () { const r = await sshGenPair('" + item.kind + "', 'itemify-test'); return JSON.stringify(r); })()");
    const key = JSON.parse(raw);
    assert.ok(key.pub.startsWith(item.want), "公钥类型不对：" + key.pub.slice(0, 40));
    assert.ok(key.priv.startsWith("-----BEGIN OPENSSH PRIVATE KEY-----"), "私钥不是 OpenSSH 格式");

    const dir = mkdtempSync(join(tmpdir(), "itemify-ssh-"));
    const file = join(dir, "key");
    writeFileSync(file, key.priv, { mode: 0o600 });
    /* -y 反推公钥会带上密钥里存的注释，所以比较的是整行 */
    const got = execFileSync("ssh-keygen", ["-y", "-f", file], { encoding: "utf8" }).trim();
    assert.equal(got, key.pub.trim(), "ssh-keygen 反推的公钥与本工具算出的不一致");
    const fp = execFileSync("ssh-keygen", ["-l", "-f", file], { encoding: "utf8" }).trim();
    assert.match(fp, /^\d+ /, "指纹读不出来：" + fp);
  });
}

test("勾选密码短语时锁掉浏览器生成，且说明改走脚本路线", async function () {
  await ensureBrowser();
  const hint = await evalAsync(
    "(function () { $('sshUsePass').checked = true; sshSyncPass(); return JSON.stringify({ disabled: $('sshGen').disabled, hint: $('sshGenHint').textContent }); })()"
  );
  const got = JSON.parse(hint);
  assert.equal(got.disabled, true, "勾了密码短语仍允许浏览器生成");
  assert.ok(got.hint.indexOf("bcrypt_pbkdf") >= 0, "没有说明为什么做不到：" + got.hint);
  await evalAsync("(function () { $('sshUsePass').checked = false; sshSyncPass(); return 'ok'; })()");
});

test("云效 Host 由站点用户名与站点区域拼出：不预设、跟随改动、可手改覆盖、可恢复默认", async function () {
  await ensureBrowser();
  const got = JSON.parse(await evalAsync(`(function () {
    $("sshScene").value = "yunxiao"; sshResetScene();
    var def = { user: $("sshUser").value, region: $("sshRegion").value, host: $("sshHost").value,
      regionShown: $("sshRegionWrap").style.display !== "none", userLabel: $("sshUserLabel").textContent,
      hint: $("sshHint").textContent };
    $("sshRegion").value = "cn-hangzhou"; $("sshRegion").dispatchEvent(new Event("input"));
    var onlyRegion = $("sshHost").value;
    $("sshUser").value = "abc01"; $("sshUser").dispatchEvent(new Event("input"));
    var both = $("sshHost").value;
    var hasSt = $("sshOut").textContent.indexOf("ssh -T abc01@abc01-cn-hangzhou.devops.aliyuncs.com") >= 0;
    var hasCfg = $("sshOut").textContent.indexOf("Host abc01-cn-hangzhou.devops.aliyuncs.com") >= 0;
    $("sshHost").value = "codeup.aliyun.com"; $("sshHost").dispatchEvent(new Event("input"));
    $("sshRegion").value = "cn-beijing"; $("sshRegion").dispatchEvent(new Event("input"));
    var manual = $("sshHost").value;
    $("sshReset").click();
    var reset = { user: $("sshUser").value, region: $("sshRegion").value, host: $("sshHost").value };
    $("sshScene").value = "github"; $("sshScene").dispatchEvent(new Event("change"));
    var gh = { regionShown: $("sshRegionWrap").style.display !== "none", host: $("sshHost").value,
      userLabel: $("sshUserLabel").textContent, user: $("sshUser").value };
    $("sshScene").value = "yunxiao"; $("sshScene").dispatchEvent(new Event("change"));
    var back = { host: $("sshHost").value, user: $("sshUser").value, regionShown: $("sshRegionWrap").style.display !== "none" };
    return JSON.stringify({ def: def, onlyRegion: onlyRegion, both: both,
      hasSt: hasSt, hasCfg: hasCfg, manual: manual, reset: reset, gh: gh, back: back });
  })()`));
  assert.deepEqual(got.def, { user: "", region: "", host: "", regionShown: true, userLabel: "站点用户名", hint: "" },
    "云效的站点用户名 / 站点区域 / Host 都不应预设，提示文案应为空");
  assert.equal(got.onlyRegion, "", "只填站点区域时 Host 不拼（不能出现前导 -）");
  assert.equal(got.both, "abc01-cn-hangzhou.devops.aliyuncs.com", "两项都填后拼出 Host");
  assert.equal(got.hasSt, true, "输出里的 ssh -T 应使用拼出的 Host");
  assert.equal(got.hasCfg, true, "输出里的 config 片段应使用拼出的 Host");
  assert.equal(got.manual, "codeup.aliyun.com", "手改 Host 后不应被区域变动覆盖");
  assert.deepEqual(got.reset, { user: "", region: "", host: "" });
  assert.equal(got.gh.regionShown, false, "GitHub 场景不显示站点区域");
  assert.equal(got.gh.host, "github.com");
  assert.equal(got.gh.user, "git");
  assert.equal(got.gh.userLabel, "用户名");
  assert.equal(got.back.host, "");
  assert.equal(got.back.user, "");
  assert.equal(got.back.regionShown, true);
});
