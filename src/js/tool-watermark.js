/* Itemify · tool-watermark
 * 工具：图片批量加水印（支持多水印叠加，全程无网络请求）
 * 迁移自 ~/Downloads/工具/静态页面工具/watermark.html，绘制逻辑未做改动 */
"use strict";

/* ============ 状态 ============ */
let wmIdCounter = 1;
let wmMarks = [];       // 水印配置列表，每项独立控制全部参数
let wmImages = [];      // { img, canvas, fileName, wrapper }
let wmPicType = "image/png";

/* ============ 字体列表 ============ */
const WM_FONTS = ["Arial", "Helvetica", "Times New Roman", "Courier New", "Verdana", "Georgia", "Impact", "Tahoma", "Palatino", "Garamond", "Bookman", "Comic Sans MS", "Century Gothic", "Arial Black", "Lucida Console",
  "幼圆", "新宋体", "文泉驿微米黑", "微软正黑体", "微软雅黑", "宋体", "思源宋体", "思源黑体", "苹方", "隶书", "楷体", "开源字体", "华文中宋", "华文行楷", "华文新魏", "华文细黑", "华文宋体", "华文隶书", "华文楷体", "华文琥珀", "华文黑体", "华文仿宋", "华文彩云", "黑体", "汉仪雅酷黑W", "汉仪小麦体", "汉仪尚魏手书W", "汉仪旗黑", "汉仪乐喵体简", "汉仪楷体", "汉仪家书简", "汉仪黑荔枝", "汉仪大宋简", "汉仪大黑简", "汉仪程行体", "汉仪PP体简", "仿宋"];

function wmFontOptionsHtml(selected) {
  return WM_FONTS.map(function (f) {
    return '<option value="' + f + '"' + (f === selected ? ' selected' : '') + ' style="font-family:' + f + '">' + f + '</option>';
  }).join('');
}

/* ============ 水印数据模型 ============ */
function wmCreateMark(d) {
  if (!d) d = {};
  return {
    id: wmIdCounter++,
    text: d.text || '',
    color: d.color || '#666666',
    alpha: d.alpha !== undefined ? d.alpha : 0.25,
    font: d.font || 'Arial',
    bold: d.bold !== undefined ? d.bold : true,
    italic: d.italic !== undefined ? d.italic : false,
    xx: d.xx !== undefined ? d.xx : false,
    size: d.size !== undefined ? d.size : 0.8,
    radio: d.radio !== undefined ? d.radio : -30,
    marginHorizon: d.marginHorizon !== undefined ? d.marginHorizon : 3,
    marginVertical: d.marginVertical !== undefined ? d.marginVertical : 3
  };
}

/* ============ 工具函数 ============ */
function wmEscapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
function wmFmt(n) { return isNaN(n) ? n : parseFloat(n).toFixed(1); }
function wmDataURItoBlob(dataURI, type) {
  const binStr = atob(dataURI.split(',')[1]);
  const len = binStr.length;
  const arr = new Uint8Array(len);
  for (let i = 0; i < len; i++) arr[i] = binStr.charCodeAt(i);
  return new Blob([arr], { type: type });
}

/* ============ Canvas 操作 ============ */
function wmRedrawCanvas(canvas, img) {
  const w = canvas.width, h = canvas.height;
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(img, 0, 0);
}
function wmDownloadCanvas(canvas, fileName) {
  const link = document.createElement('a');
  link.download = fileName + "_watermark." + wmPicType.split("/")[1];
  const imageData = canvas.toDataURL(wmPicType, parseFloat($("wmQuality").value) / 100);
  link.href = URL.createObjectURL(wmDataURItoBlob(imageData, wmPicType));
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
function wmDownloadAll() {
  if (!wmImages.length) { setStatus("idle", "还没有图片，先选择本地图片"); return; }
  wmImages.forEach(function (item) { wmDownloadCanvas(item.canvas, item.fileName); });
  setStatus("ok", "✓ 已导出 " + wmImages.length + " 张图片");
}

/* ============ 水印绘制 ============ */
function wmMakeStyle(mark) {
  const m = mark.color.match(/^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i);
  if (!m) return 'rgba(0,0,0,' + mark.alpha + ')';
  return 'rgba(' + parseInt(m[1], 16) + ',' + parseInt(m[2], 16) + ',' + parseInt(m[3], 16) + ',' + mark.alpha + ')';
}
function wmDrawText(canvas, img) {
  wmRedrawCanvas(canvas, img);
  if (canvas == null) return;

  wmMarks.forEach(function (mark) {
    if (!mark.text || mark.text.trim() === '') return;

    const textSize = mark.size * Math.max(15, Math.min(canvas.width, canvas.height) / 25);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = wmMakeStyle(mark);
    ctx.font = (mark.bold ? "bold " : "") + (mark.italic ? "italic " : "") + textSize + "px " + mark.font;

    const baseWidth = ctx.measureText('啊').width;
    const textWidth = ctx.measureText(mark.text).width;
    let xAdd = textWidth + mark.marginHorizon * baseWidth;
    let yAdd = textWidth + mark.marginVertical * baseWidth;
    xAdd = Math.max(xAdd, 10);
    yAdd = Math.max(yAdd, 10);

    const border = 500;
    for (let i = -1 * border; i < canvas.width + border; i += xAdd) {
      for (let j = -1 * border, jj = 0; j < canvas.height + border; j += yAdd, jj++) {
        ctx.save();
        ctx.translate(i + Math.ceil(jj % 2 === 0 ? xAdd / (mark.xx ? 2 : 1) : 0), j);
        ctx.rotate(mark.radio * Math.PI / 180);
        ctx.fillText(mark.text, 0, 0);
        ctx.restore();
      }
    }
  });
}

/* ============ 图片读取 ============ */
function wmReadFile(file) {
  if (file == null) return;
  const reader = new FileReader();
  reader.onload = function () {
    const img = new Image();
    img.onload = function () {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      canvas.getContext('2d').drawImage(img, 0, 0);

      const wrapper = document.createElement('div');
      wrapper.className = 'wm-preview';

      const removeBtn = document.createElement('button');
      removeBtn.className = 'wm-remove';
      removeBtn.textContent = '×';
      removeBtn.title = '移除这张图片';
      removeBtn.setAttribute('aria-label', '移除这张图片');
      removeBtn.onclick = function (e) { e.stopPropagation(); wmRemoveImage(item); };

      wrapper.appendChild(removeBtn);
      wrapper.appendChild(canvas);

      const item = { img: img, canvas: canvas, fileName: file.name, wrapper: wrapper };
      wmImages.push(item);

      wmDrawText(canvas, img);
      $("wmGallery").appendChild(wrapper);

      canvas.onclick = function () { wmDownloadCanvas(canvas, file.name); };
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}
function wmRemoveImage(item) {
  const index = wmImages.indexOf(item);
  if (index > -1) wmImages.splice(index, 1);
  if (item.wrapper && item.wrapper.parentNode) item.wrapper.parentNode.removeChild(item.wrapper);
  setStatus("idle", "已移除，剩余 " + wmImages.length + " 张");
}
function wmClearImages() {
  wmImages.slice().forEach(wmRemoveImage);
  setStatus("idle", "已移除全部图片");
}

/* ============ 重绘辅助 ============ */
function wmRedrawAll() {
  wmImages.forEach(function (item) { wmDrawText(item.canvas, item.img); });
}
function wmUpdateDeleteButtons() {
  const disable = wmMarks.length <= 1;
  document.querySelectorAll('.wm-del').forEach(function (btn) { btn.disabled = disable; });
}
function wmRefreshIndices() {
  wmMarks.forEach(function (mark, i) {
    if (mark._el && mark._el.indexSpan) mark._el.indexSpan.textContent = '#' + (i + 1);
  });
}
function wmRemoveMark(id) {
  if (wmMarks.length <= 1) return;
  const index = wmMarks.findIndex(function (m) { return m.id === id; });
  if (index > -1) {
    const removed = wmMarks.splice(index, 1)[0];
    if (removed._el && removed._el.entryDiv) removed._el.entryDiv.remove();
  }
  wmUpdateDeleteButtons();
  wmRefreshIndices();
  wmRedrawAll();
}
function wmAddMark() {
  const src = wmMarks[0];
  const mark = wmCreateMark({
    text: src.text, color: '#FF4444', alpha: src.alpha, font: src.font,
    bold: src.bold, italic: src.italic, xx: src.xx, size: src.size, radio: src.radio,
    marginHorizon: src.marginHorizon, marginVertical: src.marginVertical
  });
  wmMarks.push(mark);
  wmRenderEntry(mark);
  wmUpdateDeleteButtons();
  wmRedrawAll();
}

/* ============ 水印条目渲染 ============ */
function wmRenderEntry(mark) {
  const container = $("wmList");
  const idx = wmMarks.indexOf(mark) + 1;

  const entryDiv = document.createElement('div');
  entryDiv.className = 'wm-entry';
  entryDiv.id = 'wm-entry-' + mark.id;

  entryDiv.innerHTML =
    '<div class="wm-row">' +
    '<span class="wm-index">#' + idx + '</span>' +
    '<input type="text" class="wm-text" value="' + wmEscapeHtml(mark.text) + '" placeholder="输入水印文字">' +
    '<input type="color" class="wm-color" value="' + mark.color + '">' +
    '<span class="wm-label">不透明度</span>' +
    '<input type="range" class="wm-alpha" min="0" max="1" step="0.01" value="' + mark.alpha + '">' +
    '<input type="number" class="wm-num wm-alpha-num" min="0" max="1" step="0.01" value="' + mark.alpha + '">' +
    '<button class="wm-del"' + (wmMarks.length <= 1 ? ' disabled' : '') + '>删除</button>' +
    '</div>' +

    '<div class="wm-row">' +
    '<span class="wm-label">字体</span>' +
    '<select class="wm-font">' + wmFontOptionsHtml(mark.font) + '</select>' +
    '<input type="checkbox" class="wm-bold"' + (mark.bold ? ' checked' : '') + '><span class="wm-label">加粗</span>' +
    '<input type="checkbox" class="wm-italic"' + (mark.italic ? ' checked' : '') + '><span class="wm-label">斜体</span>' +
    '<input type="checkbox" class="wm-xx"' + (mark.xx ? ' checked' : '') + '><span class="wm-label">交错</span>' +
    '<span class="wm-label">字号</span>' +
    '<input type="range" class="wm-size" min="0.1" max="5" step="0.01" value="' + mark.size + '">' +
    '<input type="number" class="wm-num wm-size-num" min="0.1" max="5" step="0.01" value="' + mark.size + '">' +
    '</div>' +

    '<div class="wm-row">' +
    '<span class="wm-label">角度</span>' +
    '<input type="range" class="wm-radio" min="-180" max="180" step="1" value="' + mark.radio + '">' +
    '<input type="number" class="wm-num wm-radio-num" min="-180" max="180" step="1" value="' + mark.radio + '">' +
    '<span class="wm-label">左右间隔</span>' +
    '<input type="range" class="wm-marginHorizon" min="-5" max="12" step="0.1" value="' + mark.marginHorizon + '">' +
    '<input type="number" class="wm-num wm-marginHorizon-num" min="-5" max="12" step="0.1" value="' + mark.marginHorizon + '">' +
    '<span class="wm-label">上下间隔</span>' +
    '<input type="range" class="wm-marginVertical" min="-5" max="12" step="0.1" value="' + mark.marginVertical + '">' +
    '<input type="number" class="wm-num wm-marginVertical-num" min="-5" max="12" step="0.1" value="' + mark.marginVertical + '">' +
    '</div>';

  container.appendChild(entryDiv);

  const els = {
    entryDiv: entryDiv,
    indexSpan: entryDiv.querySelector('.wm-index'),
    textInput: entryDiv.querySelector('.wm-text'),
    colorInput: entryDiv.querySelector('.wm-color'),
    alphaInput: entryDiv.querySelector('.wm-alpha'),
    alphaNum: entryDiv.querySelector('.wm-alpha-num'),
    fontSelect: entryDiv.querySelector('.wm-font'),
    boldCb: entryDiv.querySelector('.wm-bold'),
    italicCb: entryDiv.querySelector('.wm-italic'),
    xxCb: entryDiv.querySelector('.wm-xx'),
    sizeInput: entryDiv.querySelector('.wm-size'),
    sizeNum: entryDiv.querySelector('.wm-size-num'),
    radioInput: entryDiv.querySelector('.wm-radio'),
    radioNum: entryDiv.querySelector('.wm-radio-num'),
    marginHorizonInput: entryDiv.querySelector('.wm-marginHorizon'),
    marginHorizonNum: entryDiv.querySelector('.wm-marginHorizon-num'),
    marginVerticalInput: entryDiv.querySelector('.wm-marginVertical'),
    marginVerticalNum: entryDiv.querySelector('.wm-marginVertical-num'),
    deleteBtn: entryDiv.querySelector('.wm-del')
  };
  mark._el = els;

  // 文字
  els.textInput.addEventListener('input', function () { mark.text = this.value; wmRedrawAll(); });
  // 颜色
  els.colorInput.addEventListener('input', function () { mark.color = this.value; wmRedrawAll(); });
  // 不透明度
  els.alphaInput.addEventListener('input', function () {
    mark.alpha = parseFloat(this.value);
    els.alphaNum.value = mark.alpha.toFixed(2);
    wmRedrawAll();
  });
  els.alphaNum.addEventListener('input', function () {
    let v = parseFloat(this.value);
    if (isNaN(v)) return;
    v = Math.max(0, Math.min(1, v));
    mark.alpha = v;
    els.alphaInput.value = v;
    wmRedrawAll();
  });
  // 字体
  els.fontSelect.addEventListener('change', function () { mark.font = this.value; wmRedrawAll(); });
  // 加粗
  els.boldCb.addEventListener('change', function () { mark.bold = this.checked; wmRedrawAll(); });
  // 斜体
  els.italicCb.addEventListener('change', function () { mark.italic = this.checked; wmRedrawAll(); });
  // 交错
  els.xxCb.addEventListener('change', function () { mark.xx = this.checked; wmRedrawAll(); });
  // 字号
  els.sizeInput.addEventListener('input', function () {
    mark.size = parseFloat(this.value);
    els.sizeNum.value = wmFmt(mark.size);
    wmRedrawAll();
  });
  els.sizeNum.addEventListener('input', function () {
    let v = parseFloat(this.value);
    if (isNaN(v)) return;
    v = Math.max(0.1, Math.min(5, v));
    mark.size = v;
    els.sizeInput.value = v;
    wmRedrawAll();
  });
  // 角度
  els.radioInput.addEventListener('input', function () {
    mark.radio = parseInt(this.value, 10);
    els.radioNum.value = mark.radio;
    wmRedrawAll();
  });
  els.radioNum.addEventListener('input', function () {
    let v = parseInt(this.value, 10);
    if (isNaN(v)) return;
    v = Math.max(-180, Math.min(180, v));
    mark.radio = v;
    els.radioInput.value = v;
    wmRedrawAll();
  });
  // 左右间隔
  els.marginHorizonInput.addEventListener('input', function () {
    mark.marginHorizon = parseFloat(this.value);
    els.marginHorizonNum.value = wmFmt(mark.marginHorizon);
    wmRedrawAll();
  });
  els.marginHorizonNum.addEventListener('input', function () {
    let v = parseFloat(this.value);
    if (isNaN(v)) return;
    v = Math.max(-5, Math.min(12, v));
    mark.marginHorizon = v;
    els.marginHorizonInput.value = v;
    wmRedrawAll();
  });
  // 上下间隔
  els.marginVerticalInput.addEventListener('input', function () {
    mark.marginVertical = parseFloat(this.value);
    els.marginVerticalNum.value = wmFmt(mark.marginVertical);
    wmRedrawAll();
  });
  els.marginVerticalNum.addEventListener('input', function () {
    let v = parseFloat(this.value);
    if (isNaN(v)) return;
    v = Math.max(-5, Math.min(12, v));
    mark.marginVertical = v;
    els.marginVerticalInput.value = v;
    wmRedrawAll();
  });
  // 删除
  els.deleteBtn.addEventListener('click', function () { wmRemoveMark(mark.id); });

  return entryDiv;
}

/* ============ 全局交互 ============ */
function wmSetPicType(type) {
  wmPicType = type;
  $("wmQualityField").style.display = (type === "image/jpeg" || type === "image/webp") ? "" : "none";
}
function wmPickFiles(fileList) {
  Array.prototype.slice.call(fileList).forEach(function (file) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setStatus("err", "仅支持 png / jpg / webp 图片格式：" + file.name);
      return;
    }
    wmReadFile(file);
  });
}

/* ============ 初始化默认水印 ============ */
wmMarks.push(wmCreateMark({
  text: '这里是水印文字', color: '#000000', alpha: 0.25, font: 'Arial',
  bold: true, italic: false, xx: false, size: 0.8, radio: -30,
  marginHorizon: 3, marginVertical: 3
}));
wmRenderEntry(wmMarks[0]);
