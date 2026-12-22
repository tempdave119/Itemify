/* Itemify · main
 * 事件绑定与初始化
 * 迁移自 archive/legacy-2026-08-12/Codeify.html 原第 1340-1378、1757-1786 行，逻辑未做改动 */
"use strict";

/* ============ 事件绑定 ============ */
/* 导航（左侧归类 + 右侧功能清单）由 nav.js 渲染并自行绑定点击，这里只做启动与归类管理按钮 */
navLoad();
navRender();
$("sysToggle").onclick = navToggleEdit;
$("catAdd").onclick = navAddCat;
$("catSetDefault").onclick = navSetBase;
$("catReset").onclick = navResetCats;
$("catFactory").onclick = navResetBase;
$("catCancel").onclick = navCancelEdit;
$("dirXml2Json").onclick = () => setDir("xml2json");
$("dirJson2Xml").onclick = () => setDir("json2xml");
$("btnConvert").onclick = doConvert;
$("btnFormat").onclick = doFormat;
$("btnMinify").onclick = doMinify;
$("btnValidate").onclick = doValidate;
$("btnClear").onclick = () => { input.value = ""; clearOutput(); updateCounts(); setStatus("idle", "已清空"); };
$("btnCopy").onclick = async () => {
  const text = getPlain();
  if (!text) { setStatus("idle", "没有可复制的内容"); return; }
  try { await navigator.clipboard.writeText(text); setStatus("ok", "✓ 已复制到剪贴板"); }
  catch { setStatus("err", "复制失败，请手动选择"); }
};
$("btnLoad").onclick = () => $("fileInput").click();
$("fileInput").onchange = (e) => { const f = e.target.files[0]; if (f) loadFile(f); };
$("btnSave").onclick = () => {
  const text = getPlain();
  if (!text) { setStatus("idle", "没有可保存的内容"); return; }
  const blob = new Blob([text], { type: saveMime() });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "codeify." + saveExt();
  a.click();
  URL.revokeObjectURL(a.href);
};
$("btnExpandAll").onclick = () => setAllCollapsed(false);
$("btnCollapseAll").onclick = () => setAllCollapsed(true);

input.addEventListener("input", updateCounts);
input.addEventListener("dragover", (e) => e.preventDefault());
input.addEventListener("drop", (e) => {
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (f) loadFile(f);
});

/* ============ 工具事件绑定 ============ */
function copyText(text, okMsg) {
  if (!text) { setStatus("idle", "没有可复制的内容"); return; }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(
      () => setStatus("ok", okMsg || "✓ 已复制"),
      () => setStatus("err", "复制失败，请手动选择")
    );
  } else { setStatus("err", "当前环境不支持自动复制"); }
}
$("pwLen").oninput = () => { $("pwLenVal").textContent = $("pwLen").value; };
$("pwGen").onclick = doPwGen;
$("pwCopy").onclick = () => copyText($("pwOut").value, "✓ 密码已复制");
$("pwClear").onclick = () => { $("pwOut").value = ""; renderStrength(""); setStatus("idle", "已清空"); };
$("b64Enc").onclick = () => b64SetDir("enc");
$("b64Dec").onclick = () => b64SetDir("dec");
$("b64Run").onclick = doB64;
$("b64Copy").onclick = () => copyText($("b64Out").textContent, "✓ 已复制结果");
$("b64Clear").onclick = () => { $("b64Input").value = ""; $("b64Out").textContent = ""; setStatus("idle", "已清空"); };
$("hashRun").onclick = doHash;
$("hashCopy").onclick = () => copyText(hashLastResult, "✓ 已复制全部摘要");
$("hashClear").onclick = () => { $("hashInput").value = ""; $("hashOut").innerHTML = ""; hashLastResult = ""; setStatus("idle", "已清空"); };
$("rsaGenTab").onclick = () => rsaSetDir("gen");
$("rsaEncTab").onclick = () => rsaSetDir("enc");
$("rsaDecTab").onclick = () => rsaSetDir("dec");
$("rsaGenRun").onclick = doRsaGen;
$("rsaCopyPriv").onclick = () => copyText($("rsaPrivOut").value, "✓ 已复制私钥");
$("rsaCopyPub").onclick = () => copyText($("rsaPubOut").value, "✓ 已复制公钥");
$("rsaEncRun").onclick = doRsaEncrypt;
$("rsaEncCopy").onclick = () => copyText($("rsaEncOut").textContent, "✓ 已复制密文");
$("rsaDecRun").onclick = doRsaDecrypt;
$("rsaDecCopy").onclick = () => copyText($("rsaDecOut").textContent, "✓ 已复制明文");
$("signSignTab").onclick = () => signSetDir("sign");
$("signVerifyTab").onclick = () => signSetDir("verify");
$("signAlgo").onchange = signUpdateHint;
$("signRun").onclick = doSign;
$("signCopy").onclick = () => copyText($("signOut").textContent, "✓ 已复制签名");
$("signVerifyRun").onclick = doVerify;
$("qrGenTab").onclick = () => qrSetDir("gen");
$("qrParseTab").onclick = () => qrSetDir("parse");
$("qrGenRun").onclick = doQrGen;
$("qrDownload").onclick = doQrDownload;
$("qrClear").onclick = () => { $("qrInput").value = ""; $("qrPreviewBox").style.display = "none"; qrLastDataUrl = ""; setStatus("idle", "已清空"); };
$("qrParseFile").onchange = (e) => { doQrParseFile(e.target.files[0]); e.target.value = ""; };
$("bcryptHashTab").onclick = () => bcryptSetDir("hash");
$("bcryptVerifyTab").onclick = () => bcryptSetDir("verify");
$("bcryptRun").onclick = doBcryptHash;
$("bcryptCopy").onclick = () => copyText($("bcryptOut").textContent, "✓ 已复制哈希");
$("bcryptClear").onclick = () => { $("bcryptInput").value = ""; $("bcryptOut").textContent = ""; setStatus("idle", "已清空"); };
$("bcryptVerifyRun").onclick = doBcryptVerify;
$("ipV4Tab").onclick = () => ipcalcSetDir("v4");
$("ipV6Tab").onclick = () => ipcalcSetDir("v6");
$("ipV4Run").onclick = doIpV4;
$("ipV4Clear").onclick = () => { $("ipV4Out").innerHTML = ""; setStatus("idle", "已清空"); };
$("ipV6Run").onclick = v6Render;
$("ipV6Clear").onclick = () => { $("ipV6Out").innerHTML = ""; setStatus("idle", "已清空"); };
$("ueEnc").onclick = () => ueSetDir("enc");
$("ueDec").onclick = () => ueSetDir("dec");
$("ueRun").onclick = doUrlEnc;
$("ueCopy").onclick = () => copyText($("ueOut").textContent, "✓ 已复制结果");
$("ueClear").onclick = () => { $("ueInput").value = ""; $("ueOut").textContent = ""; setStatus("idle", "已清空"); };
document.querySelectorAll(".ue-mode").forEach(r => {
  r.onchange = () => { if (r.checked) ueSetMode(r.value); };
});
$("uuidGen").onclick = doUuidGen;
$("uuidRefresh").onclick = doUuidGen;
$("uuidFormat").onchange = uuidRenderOut;
$("uuidCopy").onclick = () => copyText($("uuidOut").textContent, "✓ 已复制全部");
$("uuidClear").onclick = () => { $("uuidOut").textContent = ""; $("uuidParseOut").innerHTML = ""; setStatus("idle", "已清空"); };
$("uuidParseBtn").onclick = doUuidParse;
$("uuidKind").onchange = () => { $("uuidCount").disabled = $("uuidKind").value === "nil"; };
$("rndGen").onclick = doRndGen;
$("rndCopy").onclick = () => copyText($("rndOut").textContent, "✓ 已复制全部");
$("rndClear").onclick = () => { $("rndOut").textContent = ""; setStatus("idle", "已清空"); };

$("maskRun").onclick = doMaskRun;
$("maskCopy").onclick = () => copyText(maskLastOut, "✓ 已复制脱敏结果");
$("maskSave").onclick = maskSaveResult;
$("maskSample").onclick = maskFillSample;
$("maskLoad").onclick = () => $("maskFile").click();
$("maskFile").onchange = (e) => { const f = e.target.files[0]; if (f) maskLoadFile(f); e.target.value = ""; };
$("maskClear").onclick = maskClearAll;
$("maskPresetPersonal").onclick = () => maskTogglePreset("personal");
$("maskPresetOps").onclick = () => maskTogglePreset("ops");
$("maskPresetDevice").onclick = () => maskTogglePreset("device");
$("maskPresetDebug").onclick = () => maskTogglePreset("debug");
$("maskPresetFinance").onclick = () => maskTogglePreset("finance");
$("maskPresetAll").onclick = () => maskTogglePreset("all");
$("maskPresetAdd").onclick = () => maskOpenPresetEdit({ mode: "create" });
$("maskPresetNameOk").onclick = maskSavePresetEdit;
$("maskPresetNameCancel").onclick = maskClosePresetEdit;
$("maskPresetName").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); maskSavePresetEdit(); }
  else if (e.key === "Escape") { e.preventDefault(); maskClosePresetEdit(); }
});
$("maskInput").addEventListener("input", maskUpdateCount);
$("maskInput").addEventListener("dragover", (e) => e.preventDefault());
$("maskInput").addEventListener("drop", (e) => {
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (f) maskLoadFile(f);
});

$("ipqRun").onclick = () => doIpQuery($("ipqInput").value);
$("ipqMine").onclick = () => { $("ipqInput").value = ""; doIpQuery(""); };
$("ipqCopy").onclick = () => copyText(ipqRawJson, "✓ 已复制原始 JSON");
$("ipqClear").onclick = ipqClear;
$("ipqInput").onkeydown = (e) => { if (e.key === "Enter") doIpQuery($("ipqInput").value); };
$("dkDir").onchange = dkSyncDir;
$("dkRun").onclick = doDockerCompose;
$("dkCopy").onclick = () => { const out = $("dkOut").textContent; if (out) copyText(out, "✓ 已复制结果"); };
$("dkSave").onclick = dkSaveResult;
$("dkLoad").onclick = () => $("dkFile").click();
$("dkFile").onchange = (e) => { const f = e.target.files[0]; if (f) dkLoadFile(f); e.target.value = ""; };
$("dkSample").onclick = dkFillSample;
$("dkClear").onclick = dkClear;
dkSyncDir();

$("yamlFormat").onclick = doYamlFormat;
$("yamlMinify").onclick = doYamlMinify;
$("yamlValidate").onclick = doYamlValidate;
$("yamlCopy").onclick = yamlCopyResult;
$("yamlSave").onclick = yamlSaveResult;
$("yamlSample").onclick = yamlFillSample;
$("yamlClear").onclick = yamlClearAll;
$("yamlInput").addEventListener("input", yamlUpdateCount);

$("diffMode").onchange = () => {
  diffUpdateCount();
  diffClearOut();
  setStatus("idle", "已切换对比模式，点「对比」重新计算");
};
$("diffViewSplit").onclick = () => diffSetView("split");
$("diffViewUnified").onclick = () => diffSetView("unified");
$("diffRun").onclick = doDiffRun;
$("diffCopy").onclick = diffCopyResult;
$("diffSave").onclick = diffSaveResult;
$("diffSample").onclick = diffFillSample;
$("diffClear").onclick = diffClearAll;
$("diffLoadLeft").onclick = () => $("diffLeftFile").click();
$("diffLoadRight").onclick = () => $("diffRightFile").click();
$("diffLeftFile").onchange = (e) => { diffLoadFile("left", e.target.files[0]); e.target.value = ""; };
$("diffRightFile").onchange = (e) => { diffLoadFile("right", e.target.files[0]); e.target.value = ""; };
["diffLeft", "diffRight"].forEach(function (id) {
  const el = $(id);
  el.addEventListener("input", diffUpdateCount);
  el.addEventListener("dragover", (e) => e.preventDefault());
  el.addEventListener("drop", (e) => {
    e.preventDefault();
    diffLoadFile(id === "diffLeft" ? "left" : "right", e.dataTransfer.files[0]);
  });
});
diffUpdateCount();

$("wmFile").onchange = (e) => { wmPickFiles(e.target.files); e.target.value = ""; };
$("wmAdd").onclick = wmAddMark;
$("wmDownloadAll").onclick = wmDownloadAll;
$("wmClearAll").onclick = wmClearImages;
$("wmQuality").oninput = () => { $("wmQualityVal").textContent = $("wmQuality").value; };
document.querySelectorAll(".wm-type").forEach(r => {
  r.onchange = () => { if (r.checked) wmSetPicType(r.value); };
});

updateCounts();
