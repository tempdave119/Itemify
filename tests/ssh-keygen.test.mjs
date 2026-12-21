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
    // 沙箱 / 无 GPU 环境下 Chrome 会拒绝启动，测试用浏览器不需要这两项隔离
    "--no-sandbox",
    "--disable-gpu",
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

test("云效场景区分 Region 版 / 中心版；Region 版 Host 由站点用户名与站点区域拼出", async function () {
  await ensureBrowser();
  const got = JSON.parse(await evalAsync(`(function () {
    var options = Array.from($("sshScene").options).map(function (o) { return o.value + "|" + o.textContent; });
    var regionOptions = Array.from($("sshRegion").options).map(function (o) { return o.value + "|" + o.textContent; });
    $("sshScene").value = "yunxiao_region"; sshResetScene();
    var def = { user: $("sshUser").value, region: $("sshRegion").value, host: $("sshHost").dataset.value || "",
      regionSelectShown: $("sshRegion").style.display !== "none", regionFixedShown: $("sshRegionFixed").style.display !== "none",
      userLabel: $("sshUserLabel").textContent,
      hint: $("sshHint").textContent.indexOf("Region 版") >= 0, tag: $("sshHost").tagName,
      userInputShown: $("sshUser").style.display !== "none", fixedUserShown: $("sshUserFixed").style.display !== "none",
      customShown: $("sshRegionCustom").style.display !== "none",
      phClass: $("sshHost").classList.contains("placeholder"),
      phHasPattern: $("sshHost").textContent.indexOf("cn-shenzhen") >= 0 && $("sshHost").textContent.indexOf("站点用户名") >= 0 };
    function colW(el) { return Math.round(el.closest(".labeled").getBoundingClientRect().width); }
    var defW = { user: colW($("sshUser")), region: colW($("sshRegion")), host: colW($("sshHost")) };
    var defFile = $("sshFile").value;
    var defComment = $("sshComment").value;
    var d0 = new Date();
    var todayYmd = String(d0.getFullYear()).slice(-2) + ("0" + (d0.getMonth() + 1)).slice(-2) + ("0" + d0.getDate()).slice(-2);
    $("sshUser").value = "abc01"; $("sshUser").dispatchEvent(new Event("input"));
    var fileUser = $("sshFile").value;
    var commentUser = $("sshComment").value;
    var hostUser = $("sshHost").textContent;
    $("sshRegion").value = "cn-hangzhou"; $("sshRegion").dispatchEvent(new Event("change"));
    var hostBoth = $("sshHost").textContent;
    var hostPhClassOff = $("sshHost").classList.contains("placeholder") === false;
    var hasSt = $("sshOut").textContent.indexOf("ssh -T abc01@abc01-cn-hangzhou.devops.aliyuncs.com") >= 0;
    var hasCfg = $("sshOut").textContent.indexOf("Host abc01-cn-hangzhou.devops.aliyuncs.com") >= 0;
    $("sshRegion").value = "__custom__"; $("sshRegion").dispatchEvent(new Event("change"));
    var customShown = $("sshRegionCustom").style.display !== "none";
    var hostCustomEmpty = $("sshHost").dataset.value || "";
    var hostCustomPh = $("sshHost").textContent;
    $("sshRegionCustom").value = "cn-beijing"; $("sshRegionCustom").dispatchEvent(new Event("input"));
    var hostCustom = $("sshHost").textContent;
    $("sshRegion").value = "cn-hangzhou"; $("sshRegion").dispatchEvent(new Event("change"));
    var customHiddenBack = $("sshRegionCustom").style.display === "none";
    var hostPresetBack = $("sshHost").textContent;
    $("sshHost").dataset.value = "tampered.example.com";
    $("sshRegion").value = "cn-beijing"; $("sshRegion").dispatchEvent(new Event("change"));
    var hostAutoWins = $("sshHost").textContent;
    $("sshScene").value = "yunxiao_center"; $("sshScene").dispatchEvent(new Event("change"));
    var centerTyped = { text: $("sshUserFixed").textContent, inputHidden: $("sshUser").style.display === "none",
      hasSt: $("sshOut").textContent.indexOf("ssh -T git@codeup.aliyun.com") >= 0 };
    $("sshScene").value = "yunxiao_region"; $("sshScene").dispatchEvent(new Event("change"));
    var userRestored = $("sshUser").value;
    $("sshReset").click();
    var reset = { user: $("sshUser").value, region: $("sshRegion").value, host: $("sshHost").dataset.value || "",
      customShown: $("sshRegionCustom").style.display !== "none" };
    $("sshScene").value = "yunxiao_center"; $("sshScene").dispatchEvent(new Event("change"));
    var centerW = { user: colW($("sshUser")), region: colW($("sshRegion")), host: colW($("sshHost")) };
    var center = { regionSelectShown: $("sshRegion").style.display !== "none",
      regionFixedShown: $("sshRegionFixed").style.display !== "none", regionFixedText: $("sshRegionFixed").textContent,
      host: $("sshHost").textContent, file: $("sshFile").value, comment: $("sshComment").value,
      userLabel: $("sshUserLabel").textContent, userText: $("sshUserFixed").textContent,
      inputHidden: $("sshUser").style.display === "none", hint: $("sshHint").textContent.indexOf("中心版") >= 0,
      hasSt: $("sshOut").textContent.indexOf("ssh -T git@codeup.aliyun.com") >= 0 };
    $("sshScene").value = "github"; $("sshScene").dispatchEvent(new Event("change"));
    var gh = { regionSelectShown: $("sshRegion").style.display !== "none",
      regionFixedShown: $("sshRegionFixed").style.display !== "none", host: $("sshHost").textContent, file: $("sshFile").value,
      comment: $("sshComment").value,
      userLabel: $("sshUserLabel").textContent, userText: $("sshUserFixed").textContent,
      inputHidden: $("sshUser").style.display === "none" };
    $("sshScene").value = "yunxiao_region"; $("sshScene").dispatchEvent(new Event("change"));
    var back = { host: $("sshHost").dataset.value || "", hostText: $("sshHost").textContent, user: $("sshUser").value,
      region: $("sshRegion").value, file: $("sshFile").value, comment: $("sshComment").value,
      regionSelectShown: $("sshRegion").style.display !== "none",
      regionFixedShown: $("sshRegionFixed").style.display !== "none" };
    return JSON.stringify({ options: options, regionOptions: regionOptions, def: def,
      defFile: defFile, defComment: defComment, todayYmd: todayYmd, commentUser: commentUser,
      hostUser: hostUser, fileUser: fileUser, hostBoth: hostBoth, hostPhClassOff: hostPhClassOff, hasSt: hasSt, hasCfg: hasCfg,
      customShown: customShown, hostCustomEmpty: hostCustomEmpty, hostCustomPh: hostCustomPh, hostCustom: hostCustom,
      customHiddenBack: customHiddenBack, hostPresetBack: hostPresetBack, hostAutoWins: hostAutoWins,
      centerTyped: centerTyped, userRestored: userRestored, defW: defW, centerW: centerW,
      reset: reset, center: center, gh: gh, back: back });
  })()`));
  assert.deepEqual(got.options, ["yunxiao_region|云效 Codeup · Region 版", "yunxiao_center|云效 Codeup · 中心版", "github|GitHub"]);
  assert.deepEqual(got.regionOptions, ["cn-hangzhou|华东1（杭州）", "cn-shanghai|华东2（上海）", "cn-beijing|华北2（北京）", "cn-shenzhen|华南1（深圳）", "__custom__|手工填写…"]);
  assert.deepEqual(got.def, { user: "", region: "cn-shenzhen", host: "", regionSelectShown: true, regionFixedShown: false, userLabel: "站点用户名", hint: true, tag: "SPAN", userInputShown: true, fixedUserShown: false, customShown: false, phClass: true, phHasPattern: true },
    "Region 版站点用户名不预设、站点区域默认 华南1（深圳）、Host 为纯文本占位显示拼出样式");
  assert.match(got.defFile, /^id_ed25519_yunxiao_region_[a-z0-9]{4}$/, "Region 版未填用户名时文件名场景段退回 yunxiao_region：" + got.defFile);
  assert.match(got.fileUser, /^id_ed25519_yunxiao_abc01_[a-z0-9]{4}$/, "Region 版文件名场景段应为 yunxiao_用户名：" + got.fileUser);
  assert.equal(got.fileUser.slice(-4), got.defFile.slice(-4), "打站点用户名时短码不应变（只换用户名段）");
  assert.match(got.defComment, /^yunxiao_region-\d{12}$/, "Region 版默认备注应为 yunxiao_region-YYMMDDHHmmss：" + got.defComment);
  assert.ok(got.defComment.indexOf("yunxiao_region-" + got.todayYmd) === 0, "备注时间戳应以今天开头：" + got.defComment);
  assert.match(got.commentUser, /^yunxiao_abc01-\d{12}$/, "打站点用户名后备注场景段应变为 yunxiao_用户名：" + got.commentUser);
  assert.equal(got.commentUser.slice(-12), got.defComment.slice(-12), "打站点用户名时备注时间戳不应变");
  assert.equal(got.hostUser, "abc01-cn-shenzhen.devops.aliyuncs.com", "填站点用户名后 Host 文本立即显示");
  assert.equal(got.hostBoth, "abc01-cn-hangzhou.devops.aliyuncs.com", "切换站点区域选项 Host 跟随");
  assert.equal(got.hostPhClassOff, true, "Host 有值时去掉占位样式");
  assert.equal(got.hasSt, true, "输出里的 ssh -T 应使用拼出的 Host");
  assert.equal(got.hasCfg, true, "输出里的 config 片段应使用拼出的 Host");
  assert.equal(got.customShown, true, "选「手工填写」应出现输入框");
  assert.equal(got.hostCustomEmpty, "", "手工填写为空时 Host 不拼");
  assert.ok(got.hostCustomPh.indexOf("填好站点用户名与站点区域") >= 0, "手工填写为空时 Host 显示通用占位提示：" + got.hostCustomPh);
  assert.equal(got.hostCustom, "abc01-cn-beijing.devops.aliyuncs.com", "手工填写的站点区域应参与拼 Host");
  assert.equal(got.customHiddenBack, true, "切回预设选项应隐藏手工输入框");
  assert.equal(got.hostPresetBack, "abc01-cn-hangzhou.devops.aliyuncs.com");
  assert.equal(got.hostAutoWins, "abc01-cn-beijing.devops.aliyuncs.com", "Host 始终由变量自动拼出（外部改值会被重新覆盖）");
  assert.equal(got.centerTyped.text, "git", "Region 已填站点用户名时切到中心版，用户名文本仍固定 git");
  assert.equal(got.centerTyped.inputHidden, true, "中心版不显示用户名输入框");
  assert.equal(got.centerTyped.hasSt, true, "中心版 ssh -T 用 git@codeup.aliyun.com（即使 Region 里填过别的用户名）");
  assert.equal(got.userRestored, "abc01", "切回 Region 版应保留之前填的站点用户名");
  assert.deepEqual(got.reset, { user: "", region: "cn-shenzhen", host: "", customShown: false });
  assert.equal(got.center.regionSelectShown, false, "中心版不显示站点区域下拉");
  assert.equal(got.center.regionFixedShown, true, "中心版站点区域位置保留、显示固定文本");
  assert.equal(got.center.regionFixedText, "—");
  assert.deepEqual(got.centerW, got.defW, "切到中心版三列宽度不变（布局不跳动）：" + JSON.stringify(got.defW) + " vs " + JSON.stringify(got.centerW));
  assert.match(got.center.file, /^id_ed25519_yunxiao_center_[a-z0-9]{4}$/, "中心版文件名应有 yunxiao_center：" + got.center.file);
  assert.match(got.center.comment, /^yunxiao_center-\d{12}$/, "中心版备注应为 yunxiao_center-YYMMDDHHmmss：" + got.center.comment);
  assert.equal(got.center.host, "codeup.aliyun.com");
  assert.equal(got.center.userText, "git");
  assert.equal(got.center.inputHidden, true, "中心版用户名是固定文本，不是输入框");
  assert.equal(got.center.userLabel, "用户名");
  assert.equal(got.center.hint, true);
  assert.equal(got.center.hasSt, true, "中心版 ssh -T 应为 git@codeup.aliyun.com");
  assert.equal(got.gh.regionSelectShown, false, "GitHub 场景不显示站点区域下拉");
  assert.equal(got.gh.regionFixedShown, true, "GitHub 场景站点区域位置保留、显示固定文本");
  assert.match(got.gh.file, /^id_ed25519_github_[a-z0-9]{4}$/, "GitHub 文件名场景段应为 github：" + got.gh.file);
  assert.match(got.gh.comment, /^github-\d{12}$/, "GitHub 备注应为 github-YYMMDDHHmmss：" + got.gh.comment);
  assert.equal(got.gh.host, "github.com");
  assert.equal(got.gh.userText, "git");
  assert.equal(got.gh.inputHidden, true, "GitHub 用户名是固定文本，不是输入框");
  assert.equal(got.gh.userLabel, "用户名");
  assert.equal(got.back.host, "");
  assert.equal(got.back.hostText, "<站点用户名>-cn-shenzhen.devops.aliyuncs.com", "切回 Region 版未填用户名时显示占位样式文本");
  assert.equal(got.back.user, "");
  assert.equal(got.back.region, "cn-shenzhen");
  assert.match(got.back.file, /^id_ed25519_yunxiao_region_[a-z0-9]{4}$/, "切回 Region 版文件名场景段回 yunxiao_region：" + got.back.file);
  assert.match(got.back.comment, /^yunxiao_region-\d{12}$/, "切回 Region 版备注回 yunxiao_region-YYMMDDHHmmss：" + got.back.comment);
  assert.equal(got.back.regionSelectShown, true);
  assert.equal(got.back.regionFixedShown, false);
});
