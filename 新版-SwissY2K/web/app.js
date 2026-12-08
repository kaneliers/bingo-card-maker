/* 编辑器界面：状态、预览、导出 */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var natives = {
    save: typeof window.nativeSaveSettings === "function" ? window.nativeSaveSettings : null,
    load: typeof window.nativeLoadSettings === "function" ? window.nativeLoadSettings : null,
    saveFile: typeof window.nativeSaveFile === "function" ? window.nativeSaveFile : null
  };

  var cards = [];   // 当前这批卡片
  var sheet = null; // 当前拼图排版结果
  var daub = {};    // "卡片序号:格子序号" -> true

  /* ---------- 输入 ---------- */

  function parseWords(text) {
    var parts = String(text || "").split(/[,，、;；|\n\r\t]+/);
    var out = [], seen = {};
    for (var i = 0; i < parts.length; i++) {
      var w = parts[i].trim();
      if (!w || seen[w]) continue;
      seen[w] = true;
      out.push(w);
    }
    return out;
  }

  function numVal(el, fallback, min, max) {
    var n = parseFloat(el.value);
    if (!isFinite(n)) n = fallback;
    if (n < min) n = min;
    if (n > max) n = max;
    return n;
  }

  function needCount(cols, rows, freeOn) {
    return cols * rows - (freeOn ? 1 : 0);
  }

  function readSpec() {
    return {
      w: numVal($("w"), 132, 40, 400),
      h: numVal($("h"), 120, 40, 400),
      fontSize: numVal($("fontSize"), 3.4, 1.2, 20),
      lineHeight: numVal($("lineHeight"), 1.3, 0.9, 2.5),
      perRow: numVal($("perRow"), 2, 1, 12),
      margin: numVal($("margin"), 10, 0, 60),
      gap: numVal($("gap"), 8, 0, 60)
    };
  }

  /* ---------- 提示与按钮状态 ---------- */

  function refresh() {
    var words = parseWords($("words").value);
    var cols = numVal($("cols"), 5, 2, 10);
    var rows = numVal($("rows"), 5, 2, 10);
    var need = needCount(cols, rows, $("freeOn").checked);
    var hint = $("hint");

    var meter = $("meter");
    if (meter.children.length !== need) {
      meter.textContent = "";
      for (var m = 0; m < need; m++) meter.appendChild(document.createElement("i"));
      meter.style.gap = need > 60 ? "1px" : "2px";
    }
    for (var k = 0; k < need; k++) {
      meter.children[k].className = k < words.length ? "f" : "";
    }

    if (words.length >= need) {
      hint.className = "hint";
      hint.textContent = "已识别 " + words.length + " 个关键词，" + cols + "×" + rows + " 需要 " + need + " 个。";
      $("gen").disabled = false;
    } else {
      hint.className = "hint bad";
      hint.textContent = "关键词只有 " + words.length + " 个，" + cols + "×" + rows + " 还差 " +
        (need - words.length) + " 个。";
      $("gen").disabled = true;
    }
    persist();
  }

  /* ---------- 生成 ---------- */

  function pickRandom(list, n) {
    var pool = list.slice(), out = [], i, j, tmp;
    for (i = pool.length - 1; i > 0; i--) {
      j = Math.floor(Math.random() * (i + 1));
      tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    for (i = 0; i < n; i++) out.push(pool[i]);
    return out;
  }

  function makeCard(opts, no, total) {
    var slots = opts.cols * opts.rows;
    var freeIndex = -1;
    if (opts.freeOn) {
      freeIndex = opts.freePos === "random"
        ? Math.floor(Math.random() * slots)
        : Math.floor(opts.rows / 2) * opts.cols + Math.floor(opts.cols / 2);
    }
    var words = pickRandom(opts.words, slots - (opts.freeOn ? 1 : 0));
    var cells = [], wi = 0;
    for (var i = 0; i < slots; i++) {
      if (i === freeIndex) cells.push({ text: opts.freeText || "免费", free: true });
      else cells.push({ text: words[wi++], free: false });
    }
    return {
      title: opts.title, cols: opts.cols, rows: opts.rows, cells: cells,
      no: no, total: total, font: null
    };
  }

  function generate() {
    var words = parseWords($("words").value);
    var cols = numVal($("cols"), 5, 2, 10);
    var rows = numVal($("rows"), 5, 2, 10);
    var freeOn = $("freeOn").checked;
    if (words.length < needCount(cols, rows, freeOn)) { refresh(); return; }

    var opts = {
      words: words, cols: cols, rows: rows, freeOn: freeOn,
      freeText: $("freeText").value.trim(),
      freePos: $("freePos").value,
      title: $("title").value.trim() || "关键词 Bingo"
    };
    var count = numVal($("count"), 8, 1, 60);

    cards = [];
    for (var k = 0; k < count; k++) cards.push(makeCard(opts, k + 1, count));
    daub = {};
    render();
    document.querySelector(".stage").scrollTop = 0;
    persist();
  }

  /* ---------- 预览 ---------- */

  function stat(value, zh, en) {
    var box = document.createElement("div");
    box.className = "stat";
    var b = document.createElement("b");
    b.textContent = value;
    var s = document.createElement("span");
    s.textContent = zh;
    var e = document.createElement("span");
    e.className = "en";
    e.textContent = en;
    box.appendChild(b);
    box.appendChild(s);
    box.appendChild(e);
    return box;
  }

  function render() {
    if (!cards.length) return;
    var fontChoice = $("font").value;
    cards.forEach(function (c) { c.font = fontChoice === "auto" ? null : fontChoice; });
    sheet = Bingo.layoutSheet(cards, readSpec(), $("style").value);
    $("sheet").innerHTML = Bingo.sheetSVG(sheet, daub);
    $("empty").hidden = true;
    $("sheetWrap").hidden = false;

    var spec = sheet.spec, style = sheet.style;
    var bars = $("bars");
    bars.hidden = false;
    bars.textContent = "";
    bars.appendChild(stat(cards.length, "张卡片", "Cards"));
    bars.appendChild(stat(cards[0].cols + "×" + cards[0].rows, "网格", "Grid"));
    bars.appendChild(stat(Math.round(spec.w) + "×" + Math.round(spec.h), "毫米", "Size mm"));
    bars.appendChild(stat(style.label, "风格", "Style"));
  }

  $("sheet").addEventListener("click", function (e) {
    var g = e.target.closest ? e.target.closest(".cell") : null;
    if (!g) return;
    var key = g.getAttribute("data-c") + ":" + g.getAttribute("data-i");
    if (daub[key]) { delete daub[key]; g.classList.remove("on"); }
    else { daub[key] = true; g.classList.add("on"); }
  });

  /* ---------- 导出 ---------- */

  function setStatus(msg, isBad) {
    var el = $("status");
    el.textContent = msg;
    el.className = "status" + (isBad ? " bad" : "");
  }

  function fileBase() {
    var title = ($("title").value.trim() || "关键词Bingo").replace(/[\\/:*?"<>|]/g, "");
    return title + "-" + cards.length + "张";
  }

  function saveBlob(blob, name) {
    if (natives.saveFile) {
      var reader = new FileReader();
      reader.onload = function () {
        var b64 = String(reader.result).split(",")[1];
        Promise.resolve(natives.saveFile(name, b64)).then(function (path) {
          setStatus("已保存到 " + path);
        }, function () {
          setStatus("保存失败。", true);
        });
      };
      reader.readAsDataURL(blob);
      return;
    }
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    setStatus("已导出 " + name);
  }

  function ensureCards() {
    if (!cards.length) generate();
    return !!sheet;
  }

  function exportPNG() {
    if (!ensureCards()) return;
    var dpi = numVal($("dpi"), 150, 72, 600);
    var k = dpi / 25.4;
    var canvas = document.createElement("canvas");
    canvas.width = Math.round(sheet.w * k);
    canvas.height = Math.round(sheet.h * k);
    Bingo.paintSheet(canvas.getContext("2d"), sheet, k, daub);
    canvas.toBlob(function (blob) {
      saveBlob(blob, fileBase() + "-" + dpi + "dpi.png");
    }, "image/png");
  }

  function exportSVG() {
    if (!ensureCards()) return;
    var svg = Bingo.sheetSVG(sheet, daub);
    saveBlob(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }), fileBase() + ".svg");
  }

  function exportHTML() {
    if (!ensureCards()) return;
    var html = interactiveHTML(Bingo.sheetSVG(sheet, daub), $("title").value.trim() || "关键词 Bingo");
    saveBlob(new Blob([html], { type: "text/html;charset=utf-8" }), fileBase() + ".html");
  }

  function interactiveHTML(svg, title) {
    return '<!doctype html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">\n' +
      "<title>" + title.replace(/[<&]/g, "") + "</title>\n<style>\n" +
      "body{margin:0;padding:24px;background:#EFEEE8;display:flex;flex-direction:column;" +
      'align-items:center;gap:18px;font-family:"Noto Sans SC","Microsoft YaHei UI",sans-serif}\n' +
      "svg{max-width:100%;height:auto;box-shadow:0 12px 32px rgba(10,10,11,.14)}\n" +
      "#banner{display:none;padding:10px 22px;background:#0A0A0B;color:#D4FF33;" +
      'font:900 22px/1 "Helvetica Neue",Arial,sans-serif;letter-spacing:.08em}\n' +
      "#banner.show{display:block}\n</style>\n</head>\n<body>\n" +
      '<div id="banner">BINGO!</div>\n' + svg + "\n<script>\n" +
      "(function(){\n" +
      "  function check(){\n" +
      "    var won=false;\n" +
      "    document.querySelectorAll('.card').forEach(function(card){\n" +
      "      var cols=+card.dataset.cols, rows=+card.dataset.rows, free=+card.dataset.free, on=[], i, r, c;\n" +
      "      for(i=0;i<cols*rows;i++){\n" +
      "        var g=card.querySelector('.cell[data-i=\"'+i+'\"]');\n" +
      "        on.push(g.classList.contains('on')||i===free);\n" +
      "      }\n" +
      "      var lines=[];\n" +
      "      for(r=0;r<rows;r++){var a=[];for(c=0;c<cols;c++)a.push(r*cols+c);lines.push(a);}\n" +
      "      for(c=0;c<cols;c++){var b=[];for(r=0;r<rows;r++)b.push(r*cols+c);lines.push(b);}\n" +
      "      if(cols===rows){\n" +
      "        var d1=[],d2=[];\n" +
      "        for(i=0;i<cols;i++){d1.push(i*cols+i);d2.push(i*cols+(cols-1-i));}\n" +
      "        lines.push(d1,d2);\n" +
      "      }\n" +
      "      card.querySelectorAll('.cell.win').forEach(function(g){g.classList.remove('win');});\n" +
      "      lines.forEach(function(line){\n" +
      "        if(line.every(function(k){return on[k];})){\n" +
      "          won=true;\n" +
      "          line.forEach(function(k){card.querySelector('.cell[data-i=\"'+k+'\"]').classList.add('win');});\n" +
      "        }\n" +
      "      });\n" +
      "    });\n" +
      "    document.getElementById('banner').classList.toggle('show',won);\n" +
      "  }\n" +
      "  document.querySelectorAll('.cell').forEach(function(g){\n" +
      "    g.addEventListener('click',function(){g.classList.toggle('on');check();});\n" +
      "  });\n" +
      "  check();\n" +
      "})();\n<\/script>\n</body>\n</html>\n";
  }

  /* ---------- 风格缩略图 ---------- */

  function buildSwatches() {
    var host = $("styleSwatches");
    var current = $("style").value;
    host.textContent = "";
    Object.keys(Bingo.STYLES).forEach(function (id) {
      var style = Bingo.STYLES[id];
      var cells = [];
      for (var i = 0; i < 9; i++) cells.push({ text: i === 4 ? "免" : "词", free: i === 4 });
      var mini = Bingo.layoutSheet(
        [{ title: "BINGO", cols: 3, rows: 3, cells: cells, no: 1, total: 1, font: null }],
        { w: 34, h: 31, fontSize: 3, lineHeight: 1.2, perRow: 1, margin: 0, gap: 0 }, id);
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "swatch" + (id === current ? " on" : "");
      btn.setAttribute("data-style", id);
      btn.setAttribute("aria-label", style.label);
      btn.innerHTML = Bingo.sheetSVG(mini, {});
      var label = document.createElement("span");
      label.textContent = style.label;
      btn.appendChild(label);
      btn.addEventListener("click", function () {
        $("style").value = id;
        host.querySelectorAll(".swatch").forEach(function (b) { b.classList.remove("on"); });
        btn.classList.add("on");
        render();
        persist();
      });
      host.appendChild(btn);
    });
  }

  /* ---------- 记住上次的设置 ---------- */

  var FIELDS = ["title", "words", "freeText", "freePos", "cols", "rows", "count",
                "w", "h", "fontSize", "lineHeight", "perRow", "margin", "gap",
                "style", "font", "dpi"];

  var saveTimer = null;
  function snapshot() {
    var data = { freeOn: $("freeOn").checked };
    FIELDS.forEach(function (id) { data[id] = $(id).value; });
    return JSON.stringify(data);
  }
  function persist() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      var data = snapshot();
      try {
        if (natives.save) natives.save(data);
        else localStorage.setItem("bingo-settings", data);
      } catch (err) { /* 存不上就算了，不影响使用 */ }
    }, 400);
  }
  function restore() {
    var raw = "";
    try {
      raw = natives.load ? natives.load() : (localStorage.getItem("bingo-settings") || "");
    } catch (err) { raw = ""; }
    if (!raw) return;
    var s;
    try { s = JSON.parse(raw); } catch (err) { return; }
    if (!s || typeof s !== "object") return;
    FIELDS.forEach(function (id) {
      if (typeof s[id] === "string" && s[id] !== "") $(id).value = s[id];
    });
    if (typeof s.freeOn === "boolean") $("freeOn").checked = s.freeOn;
  }

  /* ---------- 事件绑定 ---------- */

  ["words", "cols", "rows", "count", "freeOn", "freeText", "freePos", "title"].forEach(function (id) {
    $(id).addEventListener("input", refresh);
    $(id).addEventListener("change", refresh);
  });
  ["w", "h", "fontSize", "lineHeight", "perRow", "margin", "gap", "style", "font"].forEach(function (id) {
    $(id).addEventListener("input", function () { render(); persist(); });
    $(id).addEventListener("change", function () { render(); persist(); });
  });
  $("gen").addEventListener("click", generate);
  $("pngBtn").addEventListener("click", exportPNG);
  $("svgBtn").addEventListener("click", exportSVG);
  $("htmlBtn").addEventListener("click", exportHTML);

  restore();
  refresh();
  buildSwatches();
  Bingo.fontsReady($("words").value).then(function () {
    buildSwatches();
    render();
  });
})();
