/* Itemify · tool-qrcode
 * 工具：二维码生成与解析（本地，引擎为 vendor/qrcode.iife.js —— qrcode + jsqr）
 * 参考 Ctool packages/ctool-core/src/tools/qrCode 的生成 / 解析双向 */
"use strict";

/* ============ 工具：二维码 ============ */
let qrDir = "gen";
let qrLastDataUrl = "";

function qrReady() {
  if (window.QRVendor) return true;
  setStatus("err", "二维码引擎未加载：vendor/qrcode.iife.js 缺失");
  return false;
}
function doQrGen() {
  const text = $("qrInput").value;
  if (!text) { setStatus("idle", "请输入要生成二维码的内容"); return; }
  if (!qrReady()) return;
  const size = parseInt($("qrSize").value, 10);
  const margin = parseInt($("qrMargin").value, 10);
  if (!(size >= 64 && size <= 1024)) { setStatus("err", "尺寸需在 64-1024 之间"); return; }
  if (!(margin >= 0 && margin <= 10)) { setStatus("err", "边距需在 0-10 之间"); return; }
  const level = $("qrLevel").value;
  setStatus("idle", "生成中…");
  window.QRVendor.toCanvas($("qrCanvas"), text, { width: size, margin: margin, errorCorrectionLevel: level })
    .then(function () {
      qrLastDataUrl = $("qrCanvas").toDataURL("image/png");
      $("qrPreviewBox").style.display = "";
      setStatus("ok", "✓ 已生成二维码（" + size + "×" + size + "，容错 " + level + "）");
    })
    .catch(function (e) {
      qrLastDataUrl = "";
      setStatus("err", "生成失败：" + (e && e.message ? e.message : e) + "（内容过长时请降低容错等级，或拆短文本）");
    });
}
function doQrDownload() {
  if (!qrLastDataUrl) { setStatus("idle", "请先生成二维码"); return; }
  const a = document.createElement("a");
  a.href = qrLastDataUrl;
  a.download = "qrcode.png";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setStatus("ok", "✓ 已下载 qrcode.png");
}
function doQrParseFile(file) {
  if (!file) return;
  if (!qrReady()) return;
  if (!/^image\//.test(file.type)) { setStatus("err", "请选择图片文件"); return; }
  setStatus("idle", "解析中…");
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = function () {
    try {
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, c.width, c.height);
      const res = window.QRVendor.jsQR(data.data, data.width, data.height);
      if (res && res.data) {
        $("qrParseOut").textContent = res.data;
        setStatus("ok", "✓ 解析成功（" + res.data.length + " 字符）");
      } else {
        $("qrParseOut").textContent = "";
        setStatus("err", "没有识别到二维码，换张更清晰、四角完整的图片试试");
      }
    } catch (e) {
      $("qrParseOut").textContent = "";
      setStatus("err", "解析失败：" + (e && e.message ? e.message : e));
    } finally {
      URL.revokeObjectURL(url);
    }
  };
  img.onerror = function () {
    URL.revokeObjectURL(url);
    setStatus("err", "图片无法读取，请换一张");
  };
  img.src = url;
}
function qrSetDir(d) {
  qrDir = d;
  $("qrGenTab").classList.toggle("active", d === "gen");
  $("qrParseTab").classList.toggle("active", d === "parse");
  $("qrGenPane").classList.toggle("active", d === "gen");
  $("qrParsePane").classList.toggle("active", d === "parse");
  setStatus("idle", "等待操作…");
}
