/* Itemify · 打包成一个自包含的 HTML
 * 用法：node scripts/build-single-file.mjs
 * 产物：dist/Itemify-<日期>.html —— 单文件、双击即用，拷到别的机器不用带目录
 *
 * 这不是运行 Itemify 的前置步骤（src/index.html 本来就双击可用），只是「带出门」用的打包：
 * 把 css 与全部本地 js 内联进 HTML，CDN 上的引擎也尽量抓下来一起内联 —— 抓不到就保留原地址，
 * 并在产物顶部注明哪几项仍需联网，免得拿到文件的人以为坏了。
 * 内联顺序完全照抄 index.html 里的 script 顺序：这些脚本是经典 script 顺序加载、共享全局函数，
 * 顺序一变就挂。 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "src");
const OUT_DIR = join(ROOT, "dist");

const stamp = new Date().toISOString().slice(0, 10);
let html = readFileSync(join(SRC, "index.html"), "utf8");

/* 1) CSS：页面里只有一个外链样式表，直接换成 <style> */
let cssInlined = 0;
html = html.replace(/[ \t]*<link rel="stylesheet" href="([^"]+)">/, function (m, href) {
  cssInlined++;
  return "<style>\n" + readFileSync(join(SRC, href), "utf8") + "\n</style>";
});

/* 2) 脚本：本地的一律内联；CDN 的先抓，抓不到就留着原地址 */
const stillOnline = [];
let inlined = 0;
const reScript = /[ \t]*<script src="([^"]+)"><\/script>/g;
const pieces = [];
let last = 0;
let hit;
while ((hit = reScript.exec(html)) !== null) {
  pieces.push(html.slice(last, hit.index));
  const src = hit[1];
  if (/^https?:\/\//.test(src)) {
    let body = null;
    try {
      const res = await fetch(src);
      if (res.ok) body = await res.text();
    } catch (e) { /* 无网 / 被墙，走下面的保底 */ }
    if (body) {
      pieces.push("<script>/* 内联自 " + src + " */\n" + body + "\n</script>");
      inlined++;
    } else {
      stillOnline.push(src);
      pieces.push(hit[0]);
    }
  } else {
    pieces.push("<script>/* 内联自 " + src + " */\n" + readFileSync(join(SRC, src), "utf8") + "\n</script>");
    inlined++;
  }
  last = hit.index + hit[0].length;
}
pieces.push(html.slice(last));
html = pieces.join("");

/* 3) 顶部说明：拿到文件的人要能判断它能不能离线用 */
const note = [
  "",
  "<!--",
  "  Itemify · 单文件打包版（" + stamp + " 生成）",
  "  由 scripts/build-single-file.mjs 从 src/ 生成，把 css 与 " + inlined + " 个脚本内联进本文件。",
  stillOnline.length
    ? "  ⚠ 以下脚本未能内联，使用相关功能时仍需联网：\n" + stillOnline.map(function (s) { return "    " + s; }).join("\n")
    : "  全部脚本已内联，断网可用。",
  "  除了「IP 地址查询」（本来就是在线的），其余功能全部在本机浏览器里算，数据不出本机。",
  "-->",
  ""
].join("\n");
html = html.replace("<!DOCTYPE html>", "<!DOCTYPE html>" + note);

mkdirSync(OUT_DIR, { recursive: true });
const outFile = join(OUT_DIR, "Itemify-" + stamp + ".html");
writeFileSync(outFile, html, "utf8");

const kb = (Buffer.byteLength(html) / 1024).toFixed(0);
console.log("已生成 " + outFile);
console.log("  体积 " + kb + " KB；内联 css " + cssInlined + " 个、脚本 " + inlined + " 个");
if (stillOnline.length) {
  console.log("  仍有 " + stillOnline.length + " 个 CDN 脚本未内联（相关功能需联网）：");
  stillOnline.forEach(function (s) { console.log("    " + s); });
} else {
  console.log("  全部内联完成，断网可用");
}
