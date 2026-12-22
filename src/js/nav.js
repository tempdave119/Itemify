/* Itemify · nav
 * 导航：左侧「归类」+ 右侧顶部「该归类下的功能清单」
 * 支持把功能拖到别的归类、新建 / 重命名 / 删除归类，配置存 localStorage（file:// 下已实测可用） */
"use strict";

const NAV_STORE_KEY = "itemify.nav.v1";
/* 用户自己设的「默认」：恢复默认优先回到这里；没设过才回出厂布局 NAV_DEFAULT。
 * 单独一个键而不是覆盖 NAV_STORE_KEY —— 当前配置与「默认」是两件事，
 * 前者随时会被改动，后者要一直稳着，混在一起就没法「恢复」了 */
const NAV_BASE_KEY = "itemify.nav.base.v1";

/* 全部功能：fmt → [显示名, 是否需联网] */
const NAV_ITEMS = {
  xml: ["XML", 0], json: ["JSON", 0], css: ["CSS", 0], html: ["HTML", 0],
  convert: ["XML⇄JSON", 0],
  wm: ["图片水印", 0], ts: ["时间日期", 0],
  b64: ["Base64 编解码", 0], urlenc: ["URL 编解码", 0],
  uuid: ["UUID / ULID", 0], rnd: ["随机字符串", 0], qr: ["二维码", 0], ipcalc: ["IP 网络计算器", 0],
  hash: ["Hash 摘要", 0], rsa: ["RSA 加解密", 0], sign: ["签名 / 验签", 0], bcrypt: ["Bcrypt 哈希", 0], pw: ["密码生成", 0],
  ssh: ["SSH 密钥", 0],
  ipq: ["IP 地址查询", 1], dk: ["Docker ↔ Compose", 0], yaml: ["YAML 格式化", 0],
  mask: ["敏感信息脱敏", 0], diff: ["Diff 对比", 0]
};

/* 默认归类；用户改动后以 localStorage 里的为准 */
/* 导航分类方案版本：分类重排（方案升级）时 +1，不带当前版本的旧配置与旧自定义默认一次性失效、回到新出厂布局 */
const NAV_VERSION = 5;
const NAV_DEFAULT = [
  { id: "c1", name: "格式化", items: ["xml", "json", "css", "html", "convert", "yaml", "diff"] },
  { id: "c3", name: "编码生成", items: ["b64", "urlenc", "uuid", "qr", "ts"] },
  { id: "c4", name: "加密/安全", items: ["sign", "hash", "bcrypt", "rsa"] },
  { id: "c5", name: "网络运维", items: ["ipcalc", "ipq", "dk"] },
  { id: "c6", name: "隐私安全", items: ["wm"] },
  { id: "c2", name: "密钥生成", items: ["ssh", "pw", "rnd"] },
  { id: "c7", name: "信息脱敏", items: ["mask"] }
];

let navCfg = [];
let navCurCat = "c1";
let navFmtCat = {};   // fmt → 所属归类 id
let navDragFmt = null;
let navDragCat = null;
// 默认只能浏览；点右下角「系统」进入编辑模式后才允许拖拽与增删改
let navEditMode = false;

/* 计算拖拽落点应插入到第几个元素之前（按纵向用 clientY、横向用 clientX 与元素中点比较） */
function navDropIndex(container, selector, e, axis) {
  const items = Array.prototype.slice.call(container.querySelectorAll(selector));
  const pos = axis === "y" ? e.clientY : e.clientX;
  for (let i = 0; i < items.length; i++) {
    const rect = items[i].getBoundingClientRect();
    const mid = axis === "y" ? rect.top + rect.height / 2 : rect.left + rect.width / 2;
    if (pos < mid) return i;
  }
  return items.length;
}

/* 配置校验：结构完整才收，功能项必须是已知 fmt 且不重复；坏数据一律返回 null 交给调用方兜底 */
function navNormalize(o) {
  if (!o || !Array.isArray(o.cats) || !o.cats.length) return null;
  const seen = {};
  const cats = o.cats.filter(function (c) {
    const valid = c && typeof c.id === "string" && typeof c.name === "string" && Array.isArray(c.items);
    if (valid) {
      const before = c.items.length;
      c.items = c.items.filter(function (f) {
        if (!NAV_ITEMS[f] || seen[f]) return false;
        seen[f] = 1;
        return true;
      });
      // 功能被移除后空掉的归类（如「在线格式化」）一并丢弃；本来就空的用户自建归类保留
      if (before > 0 && !c.items.length) return false;
    }
    return valid;
  }).map(function (c) { return { id: c.id, name: c.name, items: c.items }; });
  if (!cats.length) return null;
  // 新增的功能（本版才有的 fmt）归到它的出厂归类：旧配置里没有该归类就按出厂名新建，不塞进第一个归类
  Object.keys(NAV_ITEMS).forEach(function (f) {
    if (seen[f]) return;
    const home = NAV_DEFAULT.filter(function (c) { return c.items.indexOf(f) >= 0; })[0];
    if (!home) { cats[0].items.push(f); return; }
    const exists = cats.filter(function (c) { return c.id === home.id; })[0];
    if (exists) exists.items.push(f);
    else cats.push({ id: home.id, name: home.name, items: [f] });
  });
  return cats;
}
/* 默认布局 = 用户设过的自定义默认；没设过 / 存坏了才回出厂 NAV_DEFAULT */
function navBaseCfg() {
  try {
    const raw = localStorage.getItem(NAV_BASE_KEY);
    const o = raw ? JSON.parse(raw) : null;
    const cats = o && o.v === NAV_VERSION ? navNormalize(o) : null;
    if (cats) return cats;
  } catch (e) { /* 坏了就当没设过 */ }
  return JSON.parse(JSON.stringify(NAV_DEFAULT));
}
function navHasBase() {
  try {
    const o = JSON.parse(localStorage.getItem(NAV_BASE_KEY) || "null");
    return !!(o && o.v === NAV_VERSION && navNormalize(o));
  } catch (e) { return false; }
}
function navLoad() {
  let cfg = null;
  try {
    const raw = localStorage.getItem(NAV_STORE_KEY);
    const o = raw ? JSON.parse(raw) : null;
    if (o && o.v === NAV_VERSION) cfg = navNormalize(o);
  } catch (e) { /* 解析失败就走默认 */ }
  navCfg = cfg || navBaseCfg();
  navCurCat = navCfg[0].id;
}
function navSave() {
  try { localStorage.setItem(NAV_STORE_KEY, JSON.stringify({ v: NAV_VERSION, cats: navCfg })); } catch (e) { /* 存不了就算了，不影响本次使用 */ }
}
function navFmtName(fmt) { return NAV_ITEMS[fmt] ? NAV_ITEMS[fmt][0] : fmt; }

function navRender() {
  // 左侧：归类
  const catsEl = $("navCats");
  catsEl.innerHTML = "";
  navCfg.forEach(function (c) {
    const row = document.createElement("div");
    row.className = "nav-title" + (c.id === navCurCat ? " active" : "");
    row.dataset.cat = c.id;
    row.title = "点击切换归类；把右侧的功能拖到这里可以改归类";
    const name = document.createElement("span");
    name.className = "cat-name";
    name.textContent = c.name;
    const ops = document.createElement("span");
    ops.className = "cat-ops";
    ops.appendChild(navOpBtn("✎", "重命名归类", function (e) {
      e.stopPropagation();
      navStartRename(c.id, name);
    }));
    ops.appendChild(navOpBtn("✕", "删除归类（需先移走其中的功能）", function (e) {
      e.stopPropagation();
      navDelCat(c.id);
    }));
    row.appendChild(name);
    row.appendChild(ops);
    row.onclick = function () { navSetCat(c.id, true); };
    row.draggable = navEditMode;
    row.addEventListener("dragstart", function (e) {
      if (!navEditMode) return;
      navDragCat = c.id;
      e.dataTransfer.effectAllowed = "move";
      try { e.dataTransfer.setData("text/plain", "cat:" + c.id); } catch (err) { /* 忽略 */ }
      row.classList.add("dragging");
    });
    row.addEventListener("dragend", function () {
      navDragCat = null;
      row.classList.remove("dragging");
      navClearDropMarks();
    });
    row.addEventListener("dragover", function (e) {
      if (!navEditMode || (!navDragFmt && !navDragCat)) return;
      e.preventDefault();
      row.classList.add("drop-target");
    });
    row.addEventListener("dragleave", function () { row.classList.remove("drop-target"); });
    row.addEventListener("drop", function (e) {
      if (!navEditMode) return;
      e.preventDefault();
      navClearDropMarks();
      if (navDragCat) {
        // 拖动的是归类：按落点算插入位置，调整上下顺序
        const idx = navDropIndex(catsEl, ".nav-title", e, "y");
        const id = navDragCat;
        navDragCat = null;
        navMoveCat(id, idx);
      } else if (navDragFmt) {
        // 拖动的是功能：落到归类上表示改归类，追加到该归类末尾
        const fmt = navDragFmt;
        navDragFmt = null;
        navMove(fmt, c.id);
      }
    });
    catsEl.appendChild(row);
  });

  // 右侧顶部：当前归类下的功能清单
  const subEl = $("navSub");
  subEl.innerHTML = "";
  navFmtCat = {};
  navCfg.forEach(function (c) {
    const group = document.createElement("div");
    group.className = "nav-items" + (c.id === navCurCat ? " active" : "");
    group.dataset.cat = c.id;
    c.items.forEach(function (fmt) {
      navFmtCat[fmt] = c.id;
      const info = NAV_ITEMS[fmt] || [fmt, 0];
      const btn = document.createElement("button");
      btn.className = "nav-item" + (info[1] ? " online" : "");
      btn.dataset.fmt = fmt;
      btn.draggable = navEditMode;
      btn.title = navEditMode ? "拖动可调整左右顺序，或拖到左侧归类改归类" : info[0];
      btn.textContent = info[0];
      if (info[1]) {
        const dot = document.createElement("span");
        dot.className = "dot";
        btn.appendChild(dot);
      }
      btn.onclick = function () { setTab(fmt); };
      btn.addEventListener("dragstart", function (e) {
        if (!navEditMode) return;
        navDragFmt = fmt;
        e.dataTransfer.effectAllowed = "move";
        try { e.dataTransfer.setData("text/plain", fmt); } catch (err) { /* 部分环境不允许，忽略 */ }
        btn.classList.add("dragging");
      });
      btn.addEventListener("dragend", function () {
        navDragFmt = null;
        btn.classList.remove("dragging");
        navClearDropMarks();
      });
      group.appendChild(btn);
    });
    // 在同一归类内左右拖 = 调整顺序
    group.addEventListener("dragover", function (e) {
      if (!navEditMode || !navDragFmt) return;
      e.preventDefault();
      group.classList.add("drop-target");
    });
    group.addEventListener("dragleave", function () { group.classList.remove("drop-target"); });
    group.addEventListener("drop", function (e) {
      if (!navEditMode || !navDragFmt) return;
      e.preventDefault();
      e.stopPropagation();
      const idx = navDropIndex(group, ".nav-item", e, "x");
      const fmt = navDragFmt;
      navDragFmt = null;
      navClearDropMarks();
      navPlace(fmt, c.id, idx);
    });
    subEl.appendChild(group);
  });
  // 注意：这里不要再 navHighlight(currentFormat)，否则新建归类 / 手动切归类后会被当前工具所属归类抢回去。
  // active 状态由 navCurCat 决定，切工具时的跟随由 setTab 调 navHighlight 完成。
  // 但空归类的提示要跟着走：新建 / 拖走最后一个功能后同样要显示提示
  const cur = navCfg.filter(function (c) { return c.id === navCurCat; })[0];
  navShowPanels(!cur || cur.items.length > 0);
  // 「恢复出厂」只在真的设过自定义默认时才给出来 —— 没有可清的东西，摆着只会让人以为是坏的
  const fac = $("catFactory");
  if (fac) fac.style.display = navHasBase() ? "" : "none";
}
function navOpBtn(text, title, handler) {
  const b = document.createElement("button");
  b.className = "cat-op";
  b.textContent = text;
  b.title = title;
  b.setAttribute("aria-label", title);
  b.onclick = handler;
  return b;
}

/* 空归类时把内容区让给提示，别残留上一个工具的面板 */
function navShowPanels(show) {
  const topbar = document.querySelector(".content .topbar");
  if (topbar) topbar.style.display = show ? "" : "none";
  $("emptyHint").style.display = show ? "none" : "";
  if (!show) {
    $("formatPanel").style.display = "none";
    $("toolPanel").style.display = "none";
    return;
  }
  if (isTool(currentFormat)) {
    $("formatPanel").style.display = "none";
    $("toolPanel").style.display = "";
  } else {
    $("formatPanel").style.display = "";
    $("toolPanel").style.display = "none";
  }
}

/* 切归类。autoOpen 为真时（用户点左侧归类）连带打开该归类下的第一个功能，
 * 免得内容区还停在上一个归类的工具上；由 navHighlight 调用时传 false，避免和 setTab 互相打架 */
function navSetCat(id, autoOpen) {
  navCurCat = id;
  $("navCats").querySelectorAll(".nav-title").forEach(function (el) {
    el.classList.toggle("active", el.dataset.cat === id);
  });
  $("navSub").querySelectorAll(".nav-items").forEach(function (el) {
    el.classList.toggle("active", el.dataset.cat === id);
  });
  const cat = navCfg.filter(function (c) { return c.id === id; })[0];
  if (autoOpen && cat && cat.items.length) {
    setTab(cat.items[0]);
    return;  // 面板显示交给 setTab（它会经 navHighlight 回来补齐状态）
  }
  navShowPanels(!cat || cat.items.length > 0);
}
/* 切功能时让它所属的归类也高亮，两侧始终对得上 */
function navHighlight(fmt) {
  const cat = navFmtCat[fmt];
  if (cat) navSetCat(cat, false);
}

function navStartRename(id, nameEl) {
  if (!navEditMode) return;
  const c = navCfg.filter(function (x) { return x.id === id; })[0];
  if (!c) return;
  const input = document.createElement("input");
  input.className = "cat-rename";
  input.value = c.name;
  nameEl.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const commit = function (save) {
    if (done) return;
    done = true;
    const v = input.value.trim();
    if (save && v) {
      c.name = v;
      setStatus("ok", "✓ 归类已重命名为「" + v + "」（点「保存设置」后写入）");
    }
    navRender();
  };
  input.addEventListener("keydown", function (e) {
    if (e.key === "Enter") commit(true);
    else if (e.key === "Escape") commit(false);
  });
  input.addEventListener("blur", function () { commit(true); });
  input.addEventListener("click", function (e) { e.stopPropagation(); });
}

function navClearDropMarks() {
  document.querySelectorAll(".drop-target").forEach(function (el) { el.classList.remove("drop-target"); });
}

function navMove(fmt, catId) {
  const to = navCfg.filter(function (c) { return c.id === catId; })[0];
  if (!to) return;
  if (navFmtCat[fmt] === catId) return;
  navPlace(fmt, catId, to.items.length);
  setStatus("ok", "✓ 已把「" + navFmtName(fmt) + "」移到「" + to.name + "」");
}

/* 把功能放到某个归类的指定位置：既用于改归类，也用于同一归类内调整左右顺序 */
function navPlace(fmt, catId, toIndex) {
  if (!NAV_ITEMS[fmt]) return;
  const to = navCfg.filter(function (c) { return c.id === catId; })[0];
  if (!to) return;
  const fromCat = navFmtCat[fmt];
  let fromIdx = -1;
  navCfg.forEach(function (c) {
    const i = c.items.indexOf(fmt);
    if (i > -1) { fromIdx = i; c.items.splice(i, 1); }
  });
  // 同一个归类内挪动时，摘掉自己会让后面元素前移一位
  let idx = toIndex;
  if (fromCat === catId && fromIdx > -1 && fromIdx < toIndex) idx = toIndex - 1;
  idx = Math.max(0, Math.min(idx, to.items.length));
  to.items.splice(idx, 0, fmt);
  navCurCat = catId;
  navRender();
}

/* 调整归类本身的上下顺序 */
function navMoveCat(id, toIndex) {
  const from = navCfg.findIndex(function (c) { return c.id === id; });
  if (from < 0) return;
  let idx = toIndex;
  if (from < toIndex) idx = toIndex - 1;
  idx = Math.max(0, Math.min(idx, navCfg.length - 1));
  if (idx === from) return;
  const cat = navCfg.splice(from, 1)[0];
  navCfg.splice(idx, 0, cat);
  navRender();
  setStatus("ok", "✓ 已调整归类「" + cat.name + "」的顺序");
}

/* 编辑模式：默认不可编辑，点左侧「⚙ 自定义」才进得来
 * 编辑过程中的改动只留在内存，点「✓ 保存设置」才写入 localStorage；点「放弃修改」还原到进入时的快照 */
let navEditSnapshot = null;

function navEditUi() {
  document.body.classList.toggle("nav-editing", navEditMode);
  const btn = $("sysToggle");
  if (btn) {
    btn.classList.toggle("active", navEditMode);
    btn.textContent = navEditMode ? "✓ 保存设置" : "⚙ 自定义";
    btn.title = navEditMode ? "保存本次改动并退出自定义模式" : "进入自定义模式后可调整归类与顺序";
  }
}

function navToggleEdit() {
  if (!navEditMode) {
    // 进入：先留快照，便于「放弃修改」还原
    navEditSnapshot = JSON.parse(JSON.stringify(navCfg));
    navEditMode = true;
    navEditUi();
    navRender();
    setStatus("ok", "自定义模式：改动点「保存设置」才会写入，点「放弃修改」可还原");
    return;
  }
  // 退出即保存
  navSave();
  navEditMode = false;
  navEditSnapshot = null;
  navEditUi();
  navRender();
  setStatus("ok", "✓ 设置已保存（下次打开仍是这套归类）");
}

function navCancelEdit() {
  if (!navEditMode) return;
  if (navEditSnapshot) navCfg = JSON.parse(JSON.stringify(navEditSnapshot));
  navEditSnapshot = null;
  navEditMode = false;
  navEditUi();
  navRender();
  setStatus("idle", "已放弃本次修改，归类保持原样");
}

function navAddCat() {
  if (!navEditMode) { setStatus("err", "请先点右下角「系统」进入编辑模式"); return; }
  let n = 1;
  while (navCfg.some(function (c) { return c.id === "c" + n; })) n++;
  const id = "c" + n + "_" + Date.now().toString(36);
  navCfg.push({ id: id, name: "新归类", items: [] });
  navCurCat = id;
  navRender();
  const nameEl = $("navCats").querySelector('.nav-title[data-cat="' + id + '"] .cat-name');
  if (nameEl) navStartRename(id, nameEl);
}

function navDelCat(id) {
  if (!navEditMode) return;
  const c = navCfg.filter(function (x) { return x.id === id; })[0];
  if (!c) return;
  if (navCfg.length <= 1) { setStatus("err", "至少要保留一个归类"); return; }
  if (c.items.length) {
    setStatus("err", "「" + c.name + "」里还有 " + c.items.length + " 个功能，请先把它们拖到别的归类");
    return;
  }
  navCfg = navCfg.filter(function (x) { return x.id !== id; });
  if (navCurCat === id) navCurCat = navCfg[0].id;
  navRender();
  setStatus("ok", "✓ 已删除归类「" + c.name + "」");
}

/* 把当前布局记为默认。做成「保存 + 记默认 + 退出编辑」一个动作：
 * 若只记默认而不保存当前配置，之后点「放弃修改」就会出现「默认变了、当前却退回去了」的矛盾状态 */
function navSetBase() {
  if (!navEditMode) return;
  if (!window.confirm("把当前布局设为默认？\n之后点「恢复默认」就回到这套；出厂归类可用「恢复出厂」找回。\n本次改动也会一并保存。")) return;
  try {
    localStorage.setItem(NAV_BASE_KEY, JSON.stringify({ v: NAV_VERSION, cats: navCfg }));
  } catch (e) {
    setStatus("err", "写入失败：浏览器不允许写本地存储，这套布局没能设为默认");
    return;
  }
  navSave();
  navEditMode = false;
  navEditSnapshot = null;
  navEditUi();
  navRender();
  setStatus("ok", "✓ 已设为默认并保存当前布局");
}
/* 自定义默认的出口：没有它，设过一次就再也回不到出厂布局 */
function navResetBase() {
  if (!navHasBase()) { setStatus("idle", "当前没有自定义默认，本来就是出厂归类"); return; }
  if (!window.confirm("清掉自定义默认，恢复成出厂归类？点「保存设置」后才会写入，期间可用「放弃修改」还原。")) return;
  try { localStorage.removeItem(NAV_BASE_KEY); } catch (e) { /* 删不掉也不影响当前视图 */ }
  navCfg = JSON.parse(JSON.stringify(NAV_DEFAULT));
  navCurCat = navCfg[0].id;
  navRender();
  setStatus("ok", "✓ 已恢复出厂归类（点「保存设置」后写入）");
}

function navResetCats() {
  const custom = navHasBase();
  const what = custom ? "你设的自定义默认" : "出厂归类";
  if (!window.confirm("恢复成" + what + "？点「保存设置」后才会写入，期间可用「放弃修改」还原。")) return;
  navCfg = navBaseCfg();
  navCurCat = navCfg[0].id;
  navRender();
  setStatus("ok", "✓ 已恢复" + (custom ? "自定义默认" : "出厂归类"));
}
