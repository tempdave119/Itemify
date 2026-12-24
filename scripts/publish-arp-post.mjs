/* Itemify · 发布成品页到 ARP-Post Release（工作流 WF-09）
 * 用法：GITHUB_TOKEN=<token> node scripts/publish-arp-post.mjs [--notes "更新说明"] [--file dist/Itemify-YYYY-MM-DD.html] [--tag v1.0.0] [--repo owner/repo]
 * 默认取 dist/ 下文件名日期最新的 Itemify-YYYY-MM-DD.html，替换 Release 里同名附件 Itemify.html（下载链接不变）并校验大小。
 * token 只从环境变量读取，不写进任何文件或输出。 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ASSET_NAME = "Itemify.html";

function argv(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log("用法：GITHUB_TOKEN=<token> node scripts/publish-arp-post.mjs [--notes \"更新说明\"] [--file <成品页>] [--tag v1.0.0] [--repo owner/repo]");
  process.exit(0);
}

const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
if (!token) {
  console.error("缺少 GITHUB_TOKEN（只从环境变量读取，不写进文件）：GITHUB_TOKEN=<token> node scripts/publish-arp-post.mjs");
  process.exit(1);
}
const repo = argv("--repo", "tempdave119/ARP-Post");
const tag = argv("--tag", "v1.0.0");
const notes = argv("--notes", "");

function latestBuild() {
  const dir = join(ROOT, "dist");
  if (!existsSync(dir)) return "";
  const files = readdirSync(dir).filter(function (f) { return /^Itemify-\d{4}-\d{2}-\d{2}\.html$/.test(f); }).sort();
  return files.length ? join(dir, files[files.length - 1]) : "";
}
const file = argv("--file", "") || latestBuild();
if (!file || !existsSync(file)) {
  console.error("找不到成品页：请先运行 node scripts/build-single-file.mjs，或指定 --file <路径>");
  process.exit(1);
}

const H = { Authorization: "Bearer " + token, Accept: "application/vnd.github+json" };
async function api(url, opt) {
  opt = opt || {};
  const headers = Object.assign({}, H, opt.headers || {});
  const res = await fetch(url, Object.assign({}, opt, { headers }));
  if (!res.ok) {
    let msg = "";
    try { msg = (await res.json()).message || ""; } catch (e) { /* 非 JSON 响应 */ }
    throw new Error((opt.method || "GET") + " " + url + " -> " + res.status + (msg ? "：" + msg : ""));
  }
  return res;
}

async function main() {
  const relRes = await api("https://api.github.com/repos/" + repo + "/releases/tags/" + tag).catch(function (e) {
    if (e.message.includes("404")) throw new Error("未找到 Release " + tag + "（先手动创建该 tag 的 Release）：" + e.message);
    throw e;
  });
  const rel = await relRes.json();
  console.log("目标 Release：" + repo + " " + tag + "「" + rel.name + "」");

  for (const a of rel.assets || []) {
    if (a.name !== ASSET_NAME) continue;
    await api("https://api.github.com/repos/" + repo + "/releases/assets/" + a.id, { method: "DELETE" });
    console.log("已删除旧附件 " + a.name + "（" + a.size + " bytes）");
  }

  const buf = readFileSync(file);
  const up = await api("https://uploads.github.com/repos/" + repo + "/releases/" + rel.id + "/assets?name=" + ASSET_NAME, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: buf
  });
  const asset = await up.json();
  if (asset.size !== buf.length) throw new Error("附件大小不一致：" + asset.size + " != " + buf.length);
  const sha = createHash("sha256").update(buf).digest("hex");
  console.log("已上传 " + ASSET_NAME + "：" + asset.size + " bytes，sha256 " + sha);
  console.log("下载地址：" + asset.browser_download_url);

  if (notes) {
    const dm = /Itemify-(\d{4}-\d{2}-\d{2})\.html$/.exec(basename(file));
    const date = dm ? dm[1] : new Date().toLocaleDateString("sv-SE");
    const lines = (rel.body || "").split("\n").filter(function (l) { return !/^最后更新：/.test(l.trim()); });
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    lines.push("", "最后更新：" + date + " —— " + notes);
    await api("https://api.github.com/repos/" + repo + "/releases/" + rel.id, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: lines.join("\n") })
    });
    console.log("已更新 Release 说明的最后更新行");
  }
}

main().catch(function (e) {
  console.error("发布失败：" + e.message);
  process.exit(1);
});
