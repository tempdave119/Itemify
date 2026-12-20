/* Itemify · tool-bcrypt
 * 工具：Bcrypt 哈希与校验（本地，引擎为 vendor/bcrypt.iife.js —— bcryptjs）
 * 参考 Ctool packages/ctool-core/src/tools/bcrypt */
"use strict";

/* ============ 工具：Bcrypt ============ */
let bcryptDir = "hash";

function bcryptReady() {
  if (window.BCryptVendor) return true;
  setStatus("err", "Bcrypt 引擎未加载：vendor/bcrypt.iife.js 缺失");
  return false;
}
// bcrypt 按设计就是慢的（轮数每 +1 计算量翻倍），先让「计算中」渲染出来再算，否则界面像卡住
function bcryptDefer(fn) {
  setStatus("idle", "计算中…（bcrypt 按设计较慢，轮数越大越明显）");
  setTimeout(fn, 30);
}
function doBcryptHash() {
  const pw = $("bcryptInput").value;
  if (!pw) { setStatus("idle", "请输入要加密的密码"); return; }
  if (!bcryptReady()) return;
  const rounds = parseInt($("bcryptRounds").value, 10);
  if (!(rounds >= 4 && rounds <= 15)) { setStatus("err", "轮数需在 4-15 之间（常用 10-12）"); return; }
  bcryptDefer(function () {
    try {
      const h = window.BCryptVendor.hashSync(pw, rounds);
      $("bcryptOut").textContent = h;
      setStatus("ok", "✓ 已生成 bcrypt 哈希（轮数 " + rounds + "）");
    } catch (e) {
      $("bcryptOut").textContent = "";
      setStatus("err", "加密失败：" + (e && e.message ? e.message : e));
    }
  });
}
function doBcryptVerify() {
  const pw = $("bcryptVerifyPw").value;
  const hash = $("bcryptVerifyHash").value.trim();
  if (!hash) { setStatus("idle", "请输入要校验的 bcrypt 哈希"); return; }
  if (!bcryptReady()) return;
  // bcryptjs 对格式非法的哈希直接返回 false，不抛错，无法与「密码不匹配」区分，这里先自行校验格式
  if (!/^\$2[aby]?\$\d{2}\$[./A-Za-z0-9]{53}$/.test(hash)) {
    $("bcryptVerifyOut").textContent = "";
    setStatus("err", "哈希格式不正确：应为 $2b$10$ 开头、总长 60 字符的 bcrypt 哈希");
    return;
  }
  bcryptDefer(function () {
    try {
      const pass = window.BCryptVendor.compareSync(pw, hash);
      $("bcryptVerifyOut").textContent = pass ? "✓ 匹配：密码与该哈希一致" : "✗ 不匹配：密码与该哈希不一致";
      setStatus(pass ? "ok" : "err", pass ? "✓ 校验通过" : "✗ 校验不通过");
    } catch (e) {
      $("bcryptVerifyOut").textContent = "";
      setStatus("err", "校验失败：" + (e && e.message ? e.message : e) + "（请检查哈希格式，应为 $2a$ / $2b$ 开头）");
    }
  });
}
function bcryptSetDir(d) {
  bcryptDir = d;
  $("bcryptHashTab").classList.toggle("active", d === "hash");
  $("bcryptVerifyTab").classList.toggle("active", d === "verify");
  $("bcryptHashPane").classList.toggle("active", d === "hash");
  $("bcryptVerifyPane").classList.toggle("active", d === "verify");
  setStatus("idle", "等待操作…");
}
