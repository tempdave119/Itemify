/* Itemify · core
 * 基础 DOM 引用、状态条、计数与结果渲染
 * 迁移自 archive/legacy-2026-08-12/Codeify.html 原第 442-483、1249-1251 行，逻辑未做改动 */
"use strict";

const $ = (id) => document.getElementById(id);
const input = $("input");
const output = $("output");
const statusEl = $("status");
const inCount = $("inCount");
const outCount = $("outCount");

const INDENT_MAP = { "2": "  ", "4": "    ", "tab": "\t" };
let currentFormat = "xml";
let convertMode = "xml2json";

function setStatus(type, msg) {
  statusEl.className = "status " + type;
  statusEl.textContent = msg;
}
function updateCounts() {
  inCount.textContent = input.value ? input.value.length + " 字符" : "";
}
function clearOutput() { output.innerHTML = ""; outCount.textContent = ""; output.dataset.plain = ""; }
function escapeHtmlLight(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/* ============ 通用渲染 ============ */
// XML 走树视图
function renderResult(treeEl, result) {
  output.innerHTML = "";
  output.appendChild(treeEl);
  outCount.textContent = result.length + " 字符";
  output.dataset.plain = result;
}
// JSON / CSS / HTML / JS / SQL / Java / 转换结果走高亮或纯文本
function renderText(text, highlighted) {
  output.innerHTML = "";
  const pre = document.createElement("pre");
  pre.className = "codeout";
  pre.innerHTML = highlighted;
  output.appendChild(pre);
  outCount.textContent = text.length + " 字符";
  output.dataset.plain = text;
}

function getPlain() {
  return output.dataset.plain || output.textContent || "";
}
