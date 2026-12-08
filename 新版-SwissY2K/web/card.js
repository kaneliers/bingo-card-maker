/* 卡片渲染核心
 *
 * 风格配置 → 绘制原语（单位毫米）→ SVG / Canvas 两个后端。
 * 屏幕预览、PNG、SVG、交互 HTML 全部走这里，保证四者一致。
 */
(function (global) {
  "use strict";

  var FONTS = {
    sans:  { label: "思源黑体", stack: '"Noto Sans SC","Source Han Sans SC","Microsoft YaHei UI",sans-serif' },
    mono:  { label: "Maple Mono", stack: '"Maple Mono NF CN","Maple Mono",Consolas,monospace' },
    pixel: { label: "像素体", stack: '"Fusion Pixel 12px Proportional Simplified Chinese",monospace' },
    serif: { label: "思源宋体", stack: '"Noto Serif SC","Source Han Serif SC",SimSun,serif' }
  };

  var DEFAULT_SPEC = {
    w: 132, h: 120,          // 卡片宽高 mm
    fontSize: 3.4,           // 格子字号 mm
    lineHeight: 1.3,
    perRow: 2,               // 拼图每行张数
    margin: 10,              // 拼图边距 mm
    gap: 8                  // 卡片间距 mm
  };

  /* ---------- 文字度量与折行 ---------- */

  var mctx = document.createElement("canvas").getContext("2d");
  var mcache = Object.create(null);

  function textEm(str, family, weight, spacing) {
    var key = weight + "|" + family + "|" + str;
    var w = mcache[key];
    if (w === undefined) {
      mctx.font = weight + " 100px " + family;
      w = mctx.measureText(str).width / 100;
      mcache[key] = w;
    }
    return w + (spacing || 0) * Math.max(0, str.length - 1);
  }

  var CJK = /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u3000-\u303F]/;
  var NO_HEAD = "，。、；：？！）」』】》”’%…·";

  function tokens(str) {
    var out = [], buf = "";
    for (var i = 0; i < str.length; i++) {
      var ch = str.charAt(i);
      if (CJK.test(ch)) {
        if (buf) { out.push(buf); buf = ""; }
        out.push(ch);
      } else if (ch === " ") {
        out.push(buf + ch);
        buf = "";
      } else {
        buf += ch;
      }
    }
    if (buf) out.push(buf);
    return out;
  }

  function wrap(str, maxEm, family, weight, spacing) {
    var tk = tokens(str), lines = [], cur = "";
    for (var i = 0; i < tk.length; i++) {
      var t = tk[i];
      if (cur && textEm((cur + t).trim(), family, weight, spacing) > maxEm &&
          NO_HEAD.indexOf(t.charAt(0)) < 0) {
        lines.push(cur.trim());
        cur = t;
      } else {
        cur += t;
      }
    }
    if (cur.trim()) lines.push(cur.trim());
    return lines.length ? lines : [""];
  }

  // 字号从 size 起逐级缩小，直到整段文字装进 boxW × boxH
  function fitLines(str, boxW, boxH, size, lh, family, weight, spacing) {
    var s = size, lines = wrap(str, boxW / s, family, weight, spacing), widest = 0, i;
    for (var guard = 0; guard < 40; guard++) {
      lines = wrap(str, boxW / s, family, weight, spacing);
      widest = 0;
      for (i = 0; i < lines.length; i++) {
        widest = Math.max(widest, textEm(lines[i], family, weight, spacing));
      }
      if (lines.length * lh * s <= boxH + 0.01 && widest * s <= boxW + 0.01) break;
      s *= 0.94;
      if (s < 1.1) break;
    }
    return { size: s, lines: lines };
  }

  /* ---------- 绘制原语 ---------- */

  function fmt(n) { return String(Math.round(n * 1000) / 1000); }

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function rect(x, y, w, h, o) {
    var p = { t: "rect", x: x, y: y, w: w, h: h };
    for (var k in o) p[k] = o[k];
    return p;
  }

  function line(x1, y1, x2, y2, o) {
    var p = { t: "line", x1: x1, y1: y1, x2: x2, y2: y2 };
    for (var k in o) p[k] = o[k];
    return p;
  }

  function text(str, x, y, size, o) {
    var p = { t: "text", str: str, x: x, y: y, size: size };
    for (var k in o) p[k] = o[k];
    return p;
  }

  // 以 (x, y) 为中心画一段多行文字，返回实际用到的字号
  function textBlock(p, str, cx, cy, boxW, boxH, size, lh, family, weight, o) {
    var fit = fitLines(str, boxW, boxH, size, lh, family, weight, (o && o.spacing) || 0);
    var total = fit.lines.length * lh * fit.size;
    var top = cy - total / 2 + lh * fit.size / 2;
    for (var i = 0; i < fit.lines.length; i++) {
      var opt = { family: family, weight: weight, anchor: "middle", fill: o && o.fill };
      if (o && o.spacing) opt.spacing = o.spacing;
      p.push(text(fit.lines[i], cx, top + i * lh * fit.size, fit.size, opt));
    }
    return fit.size;
  }

  /* ---------- 卡片几何 ---------- */

  function geometry(card, spec, style) {
    var W = spec.w, H = spec.h, b = style.border;
    var titleSize = spec.fontSize * style.titleScale;
    var titleH = Math.max(style.titleMinH, titleSize * 1.5 + style.titlePad * 2);
    var gx = b, gy = titleH, gw = W - b * 2, gh = H - b - titleH;
    return {
      W: W, H: H, b: b, titleH: titleH, gx: gx, gy: gy, gw: gw, gh: gh,
      cw: gw / card.cols, ch: gh / card.rows,
      cols: card.cols, rows: card.rows, spec: spec, style: style, card: card,
      font: FONTS[card.font || style.font].stack, titleSize: titleSize
    };
  }

  function eachCell(g, fn) {
    var geo = g.geo;
    for (var i = 0; i < geo.cols * geo.rows; i++) {
      fn(i, geo.gx + (i % geo.cols) * geo.cw, geo.gy + Math.floor(i / geo.cols) * geo.ch,
         geo.cw, geo.ch, geo.card.cells[i]);
    }
  }

  function noTag(card) {
    function pad(n) { return (n < 10 ? "0" : "") + n; }
    return "No." + pad(card.no) + " / " + pad(card.total);
  }

  /* ---------- 各风格共用部件 ---------- */

  function frame(g, o) {
    var geo = g.geo, st = g.style;
    g.p.push(rect(0, 0, geo.W, geo.H, { fill: st.bg, rx: st.radius || 0 }));
    if (o && o.before) o.before();
    g.p.push(rect(geo.b / 2, geo.b / 2, geo.W - geo.b, geo.H - geo.b, {
      fill: null, stroke: st.ink, sw: geo.b, rx: st.radius || 0
    }));
  }

  function gridLines(g, sw, color) {
    var geo = g.geo, i;
    for (i = 1; i < geo.cols; i++) {
      g.p.push(line(geo.gx + i * geo.cw, geo.gy, geo.gx + i * geo.cw, geo.gy + geo.gh,
        { stroke: color || g.style.ink, sw: sw }));
    }
    for (i = 1; i < geo.rows; i++) {
      g.p.push(line(geo.gx, geo.gy + i * geo.ch, geo.gx + geo.gw, geo.gy + i * geo.ch,
        { stroke: color || g.style.ink, sw: sw }));
    }
  }

  // 格子文字 + 角标 + 免费格 + 打点标记
  function cells(g, o) {
    var geo = g.geo, st = g.style, spec = geo.spec;
    o = o || {};
    var pad = o.pad === undefined ? st.cellPad : o.pad;
    var family = o.family || geo.font;
    var weight = o.weight || 600;
    var indexFont = FONTS[st.indexFont || "mono"].stack;
    var indexSize = Math.max(1.5, spec.fontSize * st.indexScale);

    eachCell(g, function (i, x, y, w, h, cell) {
      var free = cell.free;
      if (o.bg) o.bg(i, x, y, w, h, cell);
      else if (free && st.free.fill) g.p.push(rect(x, y, w, h, { fill: st.free.fill }));

      var fill = free ? st.free.ink : (o.ink || st.ink);
      var reserve = free && st.free.label ? st.free.labelSize * 1.5 : 0;
      var boxH = h - pad * 2 - reserve - (o.topReserve || 0);
      var cx = x + w / 2, cy = y + pad + (o.topReserve || 0) + boxH / 2;

      textBlock(g.p, cell.text, cx, cy, w - pad * 2, boxH,
        free ? spec.fontSize * (st.free.scale || 1) : spec.fontSize,
        spec.lineHeight, family, free ? (st.free.weight || 800) : weight,
        { fill: fill, spacing: o.spacing });

      if (free && st.free.label) {
        g.p.push(text(st.free.label, cx, y + h - pad - st.free.labelSize * 0.55,
          st.free.labelSize, {
            family: indexFont, weight: 700, anchor: "middle",
            fill: st.free.ink, o: 0.85, spacing: st.free.labelSpacing || 0.08
          }));
      }

      if (st.index) {
        g.p.push(text((i < 9 ? "0" : "") + (i + 1), x + pad * 0.55, y + pad * 0.55 + indexSize * 0.5,
          indexSize, {
            family: indexFont, weight: 700, anchor: "start",
            fill: free ? (st.free.indexInk || st.free.ink) : st.sub, o: free ? 0.8 : 1
          }));
      }

      var daub = daubPrims(st.daub, x, y, w, h);
      g.cells.push({ idx: i, x: x, y: y, w: w, h: h, daub: daub });
    });
  }

  function daubPrims(d, x, y, w, h) {
    var cx = x + w / 2, cy = y + h / 2;
    var r = Math.min(w, h) * 0.36;
    var out = [];
    if (d.type === "dot") {
      out.push({ t: "circle", cx: cx, cy: cy, r: r, fill: d.color, o: d.o });
      if (d.gloss) {
        out.push({ t: "ellipse", cx: cx - r * 0.28, cy: cy - r * 0.32, rx: r * 0.34, ry: r * 0.2,
                   fill: "#FFFFFF", o: 0.75, rot: -24 });
      }
    } else if (d.type === "ring") {
      out.push({ t: "circle", cx: cx, cy: cy, r: r, fill: null, stroke: d.color, sw: d.sw || 0.6, o: d.o });
    } else if (d.type === "square") {
      out.push(rect(cx - r, cy - r, r * 2, r * 2, { fill: d.color, o: d.o }));
    } else if (d.type === "diamond") {
      out.push({ t: "poly", points: [[cx, cy - r * 1.15], [cx + r * 1.15, cy], [cx, cy + r * 1.15], [cx - r * 1.15, cy]],
                 fill: d.color, o: d.o });
    } else if (d.type === "cross") {
      out.push(line(cx - r, cy - r, cx + r, cy + r, { stroke: d.color, sw: d.sw || 1.2, o: d.o }));
      out.push(line(cx + r, cy - r, cx - r, cy + r, { stroke: d.color, sw: d.sw || 1.2, o: d.o }));
    }
    return out;
  }

  /* ---------- 风格 ---------- */

  var STYLES = {};

  /* 瑞士网格：黑白粗线 + 信号红 */
  STYLES.swiss = {
    id: "swiss", label: "瑞士网格", font: "sans",
    bg: "#FFFFFF", ink: "#0A0A0B", sub: "#86868C", accent: "#FF3A1F",
    border: 0.6, grid: 0.22, titleRule: 0.6,
    titleScale: 1.25, titlePad: 2.2, titleMinH: 8, titleWeight: 800,
    cellPad: 1.5, index: true, indexFont: "mono", indexScale: 0.48,
    free: { fill: "#FF3A1F", ink: "#FFFFFF", label: "FREE SPACE", labelSize: 1.7, weight: 800 },
    daub: { type: "dot", color: "#FF3A1F", o: 0.55, gloss: true },
    gradients: {
      band: { type: "linear", x1: 0, y1: 0, x2: 0, y2: 1,
              stops: [[0, "#FFFFFF"], [1, "#E2E8ED"]] }
    },
    paint: function (g) {
      var geo = g.geo, st = g.style, card = geo.card;
      frame(g, {
        before: function () {
          g.p.push(rect(geo.b, geo.b, geo.W - geo.b * 2, geo.titleH - geo.b, { fill: "g:band" }));
        }
      });
      g.p.push(line(geo.b, geo.titleH, geo.W - geo.b, geo.titleH, { stroke: st.ink, sw: st.titleRule }));
      g.p.push(text(card.title, geo.b + st.titlePad, geo.b + (geo.titleH - geo.b) / 2, geo.titleSize, {
        family: geo.font, weight: st.titleWeight, anchor: "start", fill: st.ink
      }));
      g.p.push(text(noTag(card), geo.W - geo.b - st.titlePad, geo.b + (geo.titleH - geo.b) / 2,
        geo.titleSize * 0.5, {
          family: FONTS.mono.stack, weight: 700, anchor: "end", fill: st.sub, spacing: 0.06
        }));
      gridLines(g, st.grid);
      cells(g, { weight: 600 });
    }
  };

  /* 报纸活字：宋体 + 细线 + 双线框 */
  STYLES.newsprint = {
    id: "newsprint", label: "报纸活字", font: "serif",
    bg: "#F3EFE6", ink: "#1A1A1A", sub: "#8A8478", accent: "#9E2A1C",
    border: 0.5, grid: 0.16, titleRule: 0.5,
    titleScale: 1.5, titlePad: 2.4, titleMinH: 11, titleWeight: 700,
    cellPad: 1.8, index: true, indexFont: "serif", indexScale: 0.5,
    free: { fill: "#1A1A1A", ink: "#F3EFE6", label: "FREE", labelSize: 1.8, weight: 700, labelSpacing: 0.2 },
    daub: { type: "ring", color: "#9E2A1C", o: 0.9, sw: 0.55 },
    paint: function (g) {
      var geo = g.geo, st = g.style, card = geo.card;
      frame(g, {
        before: function () {
          g.p.push(rect(geo.b + 1.1, geo.b + 1.1, geo.W - (geo.b + 1.1) * 2, geo.H - (geo.b + 1.1) * 2,
            { fill: null, stroke: st.ink, sw: 0.14 }));
        }
      });
      var inset = geo.b + 1.1;
      g.p.push(line(inset, geo.titleH - 0.9, geo.W - inset, geo.titleH - 0.9, { stroke: st.ink, sw: 0.14 }));
      g.p.push(line(inset, geo.titleH, geo.W - inset, geo.titleH, { stroke: st.ink, sw: st.titleRule }));
      g.p.push(text(card.title, geo.W / 2, geo.b + (geo.titleH - geo.b - 1) / 2, geo.titleSize, {
        family: geo.font, weight: st.titleWeight, anchor: "middle", fill: st.ink, spacing: 0.06
      }));
      g.p.push(text("第 " + card.no + " 张 / 共 " + card.total + " 张", geo.W - inset - 1.6,
        geo.titleH - 0.45 - 1.2, 1.9, {
          family: geo.font, weight: 400, anchor: "end", fill: st.sub
        }));
      gridLines(g, st.grid);
      cells(g, { weight: 500, topReserve: 0.4 });
    }
  };

  /* Y2K 铬：金属渐变 + 圆角瓷砖 */
  STYLES.chrome = {
    id: "chrome", label: "Y2K 铬", font: "sans",
    bg: "#EEF3F7", ink: "#0A0A0B", sub: "#6C7A88", accent: "#19C8FF",
    border: 0.5, radius: 3.2, tileGap: 0.9, tileRadius: 1.8,
    titleScale: 1.25, titlePad: 2.6, titleMinH: 9, titleWeight: 900,
    cellPad: 1.6, index: true, indexFont: "mono", indexScale: 0.46,
    free: { fill: "g:free", ink: "#0A0A0B", label: "FREE SPACE", labelSize: 1.6, weight: 900 },
    daub: { type: "dot", color: "#FF4FD8", o: 0.6, gloss: true },
    gradients: {
      band: { type: "linear", x1: 0, y1: 0, x2: 0, y2: 1,
              stops: [[0, "#FFFFFF"], [0.45, "#C9D3DC"], [0.52, "#93A0AD"], [0.6, "#D4DCE4"], [1, "#F7FAFC"]] },
      free: { type: "linear", x1: 0, y1: 0, x2: 1, y2: 1,
              stops: [[0, "#D4FF33"], [1, "#19E0FF"]] },
      tile: { type: "linear", x1: 0, y1: 0, x2: 0, y2: 1,
              stops: [[0, "#FFFFFF"], [1, "#F1F5F9"]] }
    },
    paint: function (g) {
      var geo = g.geo, st = g.style, card = geo.card;
      var gap = st.tileGap;
      frame(g, {
        before: function () {
          g.p.push(rect(geo.b, geo.b, geo.W - geo.b * 2, geo.titleH - geo.b,
            { fill: "g:band", rx: st.radius - geo.b }));
          g.p.push(rect(geo.b + 1.5, geo.b + 1.1, geo.W - geo.b * 2 - 3, (geo.titleH - geo.b) * 0.42,
            { fill: "#FFFFFF", o: 0.55, rx: 2 }));
        }
      });
      g.p.push(line(geo.b, geo.titleH, geo.W - geo.b, geo.titleH, { stroke: st.ink, sw: 0.35 }));
      g.p.push(text(card.title, geo.b + st.titlePad, geo.b + (geo.titleH - geo.b) / 2, geo.titleSize, {
        family: geo.font, weight: st.titleWeight, anchor: "start", fill: st.ink
      }));
      g.p.push(text(noTag(card), geo.W - geo.b - st.titlePad, geo.b + (geo.titleH - geo.b) / 2,
        geo.titleSize * 0.5, {
          family: FONTS.mono.stack, weight: 700, anchor: "end", fill: st.sub, spacing: 0.06
        }));
      cells(g, {
        weight: 700,
        bg: function (i, x, y, w, h, cell) {
          g.p.push(rect(x + gap / 2, y + gap / 2, w - gap, h - gap, {
            fill: cell.free ? st.free.fill : "g:tile",
            stroke: cell.free ? st.ink : "#B6C2CE", sw: cell.free ? 0.35 : 0.18, rx: st.tileRadius
          }));
          if (cell.free) {
            g.p.push({ t: "ellipse", cx: x + w / 2, cy: y + h * 0.3, rx: w * 0.3, ry: h * 0.14,
                       fill: "#FFFFFF", o: 0.45 });
          }
        }
      });
    }
  };

  /* 像素点阵：硬边 + 像素字 + 方块打点 */
  STYLES.pixel = {
    id: "pixel", label: "像素点阵", font: "pixel",
    bg: "#F4F4EE", ink: "#111114", sub: "#6E6E76", accent: "#FF3A1F",
    border: 0.9, grid: 0.45, titleRule: 0.9, crisp: true,
    titleScale: 1.35, titlePad: 2.4, titleMinH: 9.5, titleWeight: 400,
    cellPad: 1.6, index: true, indexFont: "pixel", indexScale: 0.62,
    free: { fill: "#111114", ink: "#F4F4EE", label: "FREE", labelSize: 2, weight: 400, labelSpacing: 0.12 },
    daub: { type: "square", color: "#FF3A1F", o: 0.82 },
    paint: function (g) {
      var geo = g.geo, st = g.style, card = geo.card;
      frame(g, {
        before: function () {
          g.p.push(rect(geo.b, geo.b, geo.W - geo.b * 2, geo.titleH - geo.b, { fill: st.ink }));
          // 标题栏右侧的像素指示灯
          for (var i = 0; i < 6; i++) {
            g.p.push(rect(geo.W - geo.b - 3 - i * 2.6, geo.b + (geo.titleH - geo.b) / 2 - 0.8, 1.6, 1.6,
              { fill: i < 2 ? "#D4FF33" : "#4A4A52" }));
          }
        }
      });
      g.p.push(text(card.title, geo.b + st.titlePad, geo.b + (geo.titleH - geo.b) / 2, geo.titleSize, {
        family: geo.font, weight: st.titleWeight, anchor: "start", fill: "#F4F4EE"
      }));
      gridLines(g, st.grid);
      cells(g, { weight: 400 });
    }
  };

  /* 构成主义：红黑几何块 + 斜线 */
  STYLES.constructivist = {
    id: "constructivist", label: "构成主义", font: "sans",
    bg: "#EDE6D6", ink: "#141414", sub: "#7A7468", accent: "#E02B20",
    border: 1.0, grid: 0.45, titleRule: 1.0,
    titleScale: 1.5, titlePad: 2.6, titleMinH: 12, titleWeight: 900,
    cellPad: 1.7, index: true, indexFont: "mono", indexScale: 0.48,
    free: { fill: "#E02B20", ink: "#FFFFFF", label: "FREE", labelSize: 1.8, weight: 900, labelSpacing: 0.18, indexInk: "#7A7468" },
    daub: { type: "diamond", color: "#E02B20", o: 0.78 },
    paint: function (g) {
      var geo = g.geo, st = g.style, card = geo.card;
      var ty = geo.b + (geo.titleH - geo.b) / 2;
      frame(g, {
        before: function () {
          g.p.push({ t: "poly",
            points: [[geo.W * 0.52, geo.b], [geo.W - geo.b, geo.b], [geo.W - geo.b, geo.titleH], [geo.W * 0.4, geo.titleH]],
            fill: st.accent });
          g.p.push({ t: "circle", cx: geo.W - geo.b - 7, cy: ty, r: 3.4, fill: st.ink });
          g.p.push(line(geo.b, geo.titleH, geo.W - geo.b, geo.titleH, { stroke: st.ink, sw: st.titleRule }));
        }
      });
      g.p.push(rect(geo.b + st.titlePad - 1, ty - geo.titleSize * 0.78, geo.titleSize * 0.5, geo.titleSize * 1.56,
        { fill: st.ink }));
      g.p.push(text(card.title, geo.b + st.titlePad + 1.6, ty, geo.titleSize, {
        family: geo.font, weight: st.titleWeight, anchor: "start", fill: st.ink
      }));
      g.p.push(text(noTag(card), geo.W - geo.b - st.titlePad, geo.titleH - 2.2, 2, {
        family: FONTS.mono.stack, weight: 700, anchor: "end", fill: "#FFFFFF", spacing: 0.08
      }));
      gridLines(g, st.grid);
      cells(g, {
        weight: 800,
        bg: function (i, x, y, w, h, cell) {
          if (cell.free) {
            g.p.push({ t: "circle", cx: x + w / 2, cy: y + h / 2, r: Math.min(w, h) * 0.42, fill: st.accent });
          }
        }
      });
    }
  };

  /* ---------- 拼图排版 ---------- */

  function layoutSheet(cards, spec, styleId) {
    spec = mergeSpec(spec);
    var style = STYLES[styleId] || STYLES.swiss;
    var perRow = Math.max(1, Math.min(spec.perRow, cards.length || 1));
    var rowsCount = Math.max(1, Math.ceil(cards.length / perRow));
    var w = spec.margin * 2 + perRow * spec.w + (perRow - 1) * spec.gap;
    var h = spec.margin * 2 + rowsCount * spec.h + (rowsCount - 1) * spec.gap;
    var items = cards.map(function (card, i) {
      var g = { p: [], cells: [], geo: geometry(card, spec, style), style: style, card: card };
      style.paint(g);
      return {
        x: spec.margin + (i % perRow) * (spec.w + spec.gap),
        y: spec.margin + Math.floor(i / perRow) * (spec.h + spec.gap),
        prims: g.p, cells: g.cells, card: card
      };
    });
    return { w: w, h: h, items: items, style: style, spec: spec, bg: style.sheetBg || "#FFFFFF" };
  }

  function mergeSpec(spec) {
    var out = {}, k;
    for (k in DEFAULT_SPEC) out[k] = DEFAULT_SPEC[k];
    for (k in (spec || {})) {
      if (typeof spec[k] === "number" && isFinite(spec[k])) out[k] = spec[k];
    }
    return out;
  }

  /* ---------- SVG 后端 ---------- */

  var CELL_CSS =
    ".cell{cursor:pointer}" +
    ".cell .hit{fill:transparent}" +
    ".cell .daub,.cell .win{display:none}" +
    ".cell.on .daub,.cell.win .win{display:inline}";

  function gradDefs(style) {
    var out = "", name, gr;
    for (name in (style.gradients || {})) {
      gr = style.gradients[name];
      if (gr.type === "linear") {
        out += '<linearGradient id="g-' + name + '" x1="' + gr.x1 + '" y1="' + gr.y1 +
               '" x2="' + gr.x2 + '" y2="' + gr.y2 + '">';
      } else {
        out += '<radialGradient id="g-' + name + '" cx="' + (gr.cx === undefined ? 0.5 : gr.cx) +
               '" cy="' + (gr.cy === undefined ? 0.5 : gr.cy) + '" r="' + (gr.r || 0.5) + '">';
      }
      for (var i = 0; i < gr.stops.length; i++) {
        out += '<stop offset="' + gr.stops[i][0] + '" stop-color="' + gr.stops[i][1] + '"/>';
      }
      out += gr.type === "linear" ? "</linearGradient>" : "</radialGradient>";
    }
    return out;
  }

  function fillAttr(v) {
    if (!v) return ' fill="none"';
    if (v.indexOf("g:") === 0) return ' fill="url(#g-' + v.slice(2) + ')"';
    return ' fill="' + v + '"';
  }

  function primSVG(pr) {
    var s = "", op = pr.o === undefined ? "" : ' opacity="' + pr.o + '"';
    var rot = pr.rot ? ' transform="rotate(' + pr.rot + ' ' + fmt(pr.x !== undefined ? pr.x : pr.cx) +
                      ' ' + fmt(pr.y !== undefined ? pr.y : pr.cy) + ')"' : "";
    var common = fillAttr(pr.fill) +
      (pr.stroke ? ' stroke="' + pr.stroke + '" stroke-width="' + fmt(pr.sw || 0.2) + '"' : "");
    switch (pr.t) {
      case "rect":
        s = '<rect x="' + fmt(pr.x) + '" y="' + fmt(pr.y) + '" width="' + fmt(pr.w) +
            '" height="' + fmt(pr.h) + '"' + (pr.rx ? ' rx="' + fmt(pr.rx) + '"' : "") + common + op + rot + "/>";
        break;
      case "line":
        s = '<line x1="' + fmt(pr.x1) + '" y1="' + fmt(pr.y1) + '" x2="' + fmt(pr.x2) +
            '" y2="' + fmt(pr.y2) + '" stroke="' + pr.stroke + '" stroke-width="' + fmt(pr.sw || 0.2) +
            '"' + op + "/>";
        break;
      case "circle":
        s = '<circle cx="' + fmt(pr.cx) + '" cy="' + fmt(pr.cy) + '" r="' + fmt(pr.r) + '"' + common + op + "/>";
        break;
      case "ellipse":
        s = '<ellipse cx="' + fmt(pr.cx) + '" cy="' + fmt(pr.cy) + '" rx="' + fmt(pr.rx) +
            '" ry="' + fmt(pr.ry) + '"' + common + op + rot + "/>";
        break;
      case "poly":
        s = '<polygon points="' + pr.points.map(function (pt) {
          return fmt(pt[0]) + "," + fmt(pt[1]);
        }).join(" ") + '"' + common + op + "/>";
        break;
      case "text":
        s = '<text x="' + fmt(pr.x) + '" y="' + fmt(pr.y) + '" font-size="' + fmt(pr.size) +
            '" font-family="' + esc(pr.family) + '" font-weight="' + (pr.weight || 400) +
            '" text-anchor="' + (pr.anchor || "start") + '" dominant-baseline="central"' +
            (pr.spacing ? ' letter-spacing="' + fmt(pr.spacing * pr.size) + '"' : "") +
            fillAttr(pr.fill) + op + ">" + esc(pr.str) + "</text>";
        break;
    }
    return s;
  }

  function cellSVG(cell, cardIndex, daubed, freeIndex) {
    var cls = "cell" + (daubed ? " on" : "");
    var s = '<g class="' + cls + '" data-c="' + cardIndex + '" data-i="' + cell.idx + '"' +
            (cell.idx === freeIndex ? ' data-free="1"' : "") + ">";
    s += '<rect class="hit" x="' + fmt(cell.x) + '" y="' + fmt(cell.y) + '" width="' + fmt(cell.w) +
         '" height="' + fmt(cell.h) + '"/>';
    s += '<g class="daub">' + cell.daub.map(primSVG).join("") + "</g>";
    s += '<rect class="win" x="' + fmt(cell.x + 0.4) + '" y="' + fmt(cell.y + 0.4) + '" width="' +
         fmt(cell.w - 0.8) + '" height="' + fmt(cell.h - 0.8) + '" fill="none" stroke="#FF3A1F" stroke-width="0.9"/>';
    return s + "</g>";
  }

  function sheetSVG(sheet, daub) {
    daub = daub || {};
    var style = sheet.style;
    var s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + fmt(sheet.w) + " " + fmt(sheet.h) +
            '" width="' + fmt(sheet.w) + 'mm" height="' + fmt(sheet.h) + 'mm"' +
            (style.crisp ? ' shape-rendering="crispEdges"' : "") + ">";
    s += "<defs>" + gradDefs(style) + "<style>" + CELL_CSS + "</style></defs>";
    s += '<rect width="' + fmt(sheet.w) + '" height="' + fmt(sheet.h) + '" fill="' + sheet.bg + '"/>';
    sheet.items.forEach(function (it, ci) {
      var freeIndex = -1;
      for (var i = 0; i < it.card.cells.length; i++) if (it.card.cells[i].free) freeIndex = i;
      s += '<g class="card" data-c="' + ci + '" data-cols="' + it.card.cols + '" data-rows="' +
           it.card.rows + '" data-free="' + freeIndex + '" transform="translate(' + fmt(it.x) + "," + fmt(it.y) + ')">';
      s += it.prims.map(primSVG).join("");
      s += it.cells.map(function (c) {
        return cellSVG(c, ci, !!daub[ci + ":" + c.idx], freeIndex);
      }).join("");
      s += "</g>";
    });
    return s + "</svg>";
  }

  /* ---------- Canvas 后端 ---------- */

  function makeFill(ctx, v, x, y, w, h, style) {
    if (!v) return null;
    if (v.indexOf("g:") !== 0) return v;
    var gr = (style.gradients || {})[v.slice(2)];
    if (!gr) return "#000000";
    var g;
    if (gr.type === "linear") {
      g = ctx.createLinearGradient(x + gr.x1 * w, y + gr.y1 * h, x + gr.x2 * w, y + gr.y2 * h);
    } else {
      g = ctx.createRadialGradient(x + w / 2, y + h / 2, 0, x + w / 2, y + h / 2, Math.max(w, h) / 2);
    }
    for (var i = 0; i < gr.stops.length; i++) g.addColorStop(gr.stops[i][0], gr.stops[i][1]);
    return g;
  }

  function primCanvas(ctx, pr, k, style) {
    ctx.save();
    if (pr.o !== undefined) ctx.globalAlpha = pr.o;
    var bx = pr.x !== undefined ? pr.x : pr.cx - (pr.r || 0);
    var by = pr.y !== undefined ? pr.y : pr.cy - (pr.r || 0);
    var bw = pr.w !== undefined ? pr.w : (pr.rx !== undefined ? pr.rx * 2 : (pr.r || 0) * 2);
    var bh = pr.h !== undefined ? pr.h : (pr.ry !== undefined ? pr.ry * 2 : (pr.r || 0) * 2);
    var fill = makeFill(ctx, pr.fill, bx, by, bw, bh, style);
    if (fill) { ctx.fillStyle = fill; }
    if (pr.stroke) { ctx.strokeStyle = pr.stroke; ctx.lineWidth = (pr.sw || 0.2) * k; }

    switch (pr.t) {
      case "rect":
        if (pr.rot) rotateAbout(ctx, pr.x + pr.w / 2, pr.y + pr.h / 2, pr.rot, k);
        pathRect(ctx, pr.x * k, pr.y * k, pr.w * k, pr.h * k, (pr.rx || 0) * k);
        if (fill) ctx.fill();
        if (pr.stroke) ctx.stroke();
        break;
      case "line":
        ctx.beginPath();
        ctx.moveTo(pr.x1 * k, pr.y1 * k);
        ctx.lineTo(pr.x2 * k, pr.y2 * k);
        ctx.stroke();
        break;
      case "circle":
        ctx.beginPath();
        ctx.arc(pr.cx * k, pr.cy * k, pr.r * k, 0, Math.PI * 2);
        if (fill) ctx.fill();
        if (pr.stroke) ctx.stroke();
        break;
      case "ellipse":
        if (pr.rot) rotateAbout(ctx, pr.cx, pr.cy, pr.rot, k);
        ctx.beginPath();
        ctx.ellipse(pr.cx * k, pr.cy * k, pr.rx * k, pr.ry * k, 0, 0, Math.PI * 2);
        if (fill) ctx.fill();
        if (pr.stroke) ctx.stroke();
        break;
      case "poly":
        ctx.beginPath();
        pr.points.forEach(function (pt, i) {
          if (i === 0) ctx.moveTo(pt[0] * k, pt[1] * k);
          else ctx.lineTo(pt[0] * k, pt[1] * k);
        });
        ctx.closePath();
        if (fill) ctx.fill();
        if (pr.stroke) ctx.stroke();
        break;
      case "text":
        ctx.font = (pr.weight || 400) + " " + (pr.size * k) + "px " + pr.family;
        ctx.textAlign = pr.anchor === "middle" ? "center" : (pr.anchor === "end" ? "right" : "left");
        ctx.textBaseline = "middle";
        if (pr.spacing && "letterSpacing" in ctx) ctx.letterSpacing = (pr.spacing * pr.size * k) + "px";
        if (fill) ctx.fillText(pr.str, pr.x * k, pr.y * k);
        if (pr.spacing && "letterSpacing" in ctx) ctx.letterSpacing = "0px";
        break;
    }
    ctx.restore();
  }

  function rotateAbout(ctx, cx, cy, deg, k) {
    ctx.translate(cx * k, cy * k);
    ctx.rotate(deg * Math.PI / 180);
    ctx.translate(-cx * k, -cy * k);
  }

  function pathRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (!r) { ctx.rect(x, y, w, h); return; }
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // k = 每毫米对应的像素数
  function paintSheet(ctx, sheet, k, daub) {
    daub = daub || {};
    ctx.fillStyle = sheet.bg;
    ctx.fillRect(0, 0, sheet.w * k, sheet.h * k);
    sheet.items.forEach(function (it, ci) {
      ctx.save();
      ctx.translate(it.x * k, it.y * k);
      it.prims.forEach(function (pr) { primCanvas(ctx, pr, k, sheet.style); });
      it.cells.forEach(function (c) {
        if (daub[ci + ":" + c.idx]) {
          c.daub.forEach(function (pr) { primCanvas(ctx, pr, k, sheet.style); });
        }
      });
      ctx.restore();
    });
  }

  /* ---------- 字体加载 ---------- */

  // 字体就绪后才能准确折行；加载完成后清空度量缓存
  function fontsReady(sampleText) {
    var text = sampleText || "关键词 Bingo 0123";
    var jobs = [];
    Object.keys(FONTS).forEach(function (key) {
      var stack = FONTS[key].stack;
      jobs.push(document.fonts.load("400 40px " + stack, text).catch(function () {}));
      jobs.push(document.fonts.load("700 40px " + stack, text).catch(function () {}));
    });
    return Promise.all(jobs).then(function () {
      mcache = Object.create(null);
    });
  }

  global.Bingo = {
    FONTS: FONTS, STYLES: STYLES, DEFAULT_SPEC: DEFAULT_SPEC,
    layoutSheet: layoutSheet, sheetSVG: sheetSVG, paintSheet: paintSheet,
    fontsReady: fontsReady, mergeSpec: mergeSpec
  };
})(window);
