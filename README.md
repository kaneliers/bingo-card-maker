# 关键词 Bingo 卡片生成器

把一堆关键词打散，生成可以打印、可以发给别人、也可以直接在浏览器里玩的 Bingo 卡片。
界面是瑞士国际主义加 Y2K 的混搭，编辑器本身用 Maple Mono 和思源黑体。

详细用法见 [使用说明.md](使用说明.md)。

## 功能

- 卡片规格自由设定：尺寸（毫米）、字号、行高、列数行数、张数、每行几张、边距与间距。
- 五种美术风格：瑞士网格、报纸活字、Y2K 铬、像素点阵、构成主义。
- 卡片字体可选：跟随风格、思源黑体、Maple Mono、像素体、宋体。
- 三种导出：
  - PNG（150 / 300 / 600 dpi，字体固化在图里）
  - SVG（矢量，文件里只写字体名）
  - 可交互 HTML（点格子打点，连成一线自动判定 BINGO）
- 免费格可关、可改字、可放在正中间或随机一格。
- 桌面程序离线可用，配置自动记住。

## 怎么跑起来

**在线用**：打开 <https://kaneliers.github.io/bingo-card-maker/>，不用装任何东西，发给朋友一个链接就行。

**直接用**：从 Releases 下载 `Bingo-SwissY2K.exe`，双击即可。需要 Windows 10/11 和 Microsoft Edge WebView2。

**当网页用**：`新版-SwissY2K/web/` 是纯静态站点，不依赖 Go 外壳，本地双击 `index.html` 就能用，也可以整个目录上传到任意静态托管。

**自己编译**（需要 Go 1.26 以上）：

```bat
cd 新版-SwissY2K
build.bat
```

## 目录结构

```
新版-SwissY2K\
├─ main.go        程序外壳：本地 HTTP 服务 + WebView2 窗口，导出文件写到桌面 Bingo导出
├─ build.bat      编译脚本
└─ web\
   ├─ index.html  界面结构
   ├─ style.css   界面样式与 @font-face
   ├─ card.js     卡片渲染：风格定义 + SVG 与 Canvas 两套画法
   ├─ app.js      状态、预览、导出
   └─ fonts\      随程序分发的字体及许可文件
```

渲染只有一份数据源：`card.js` 先把卡片算成一组绘图指令，再分别输出成 SVG（预览、SVG 导出、交互 HTML）和 Canvas（PNG 导出），所以预览和导出不会走样。

## 许可

- 本仓库的代码（Go 外壳与 `web/` 下的 HTML/CSS/JS）以 MIT 许可发布，见 [LICENSE](LICENSE)。
- `新版-SwissY2K/web/fonts/` 里的字体各自以 SIL Open Font License 1.1 授权，不适用 MIT：
  - 思源黑体 / Noto Sans SC，© Adobe，保留字体名 “Source”
  - Maple Mono NF CN，© The Maple Mono Project Authors
  - Fusion Pixel Font 12px，© TakWolf

  版权声明与许可全文见 [web/fonts/NOTICE.md](新版-SwissY2K/web/fonts/NOTICE.md)。
- 思源宋体没有随程序分发，用到宋体的地方会回退到系统字体。

## 致谢

点子来自 Chris Herdt 的 [BingoCardGenerator](https://github.com/cherdt/BingoCardGenerator)（osric.com/bingo-card-generator）。
本仓库没有使用它的代码，界面和渲染都是重新写的；上游仓库没有许可证，因此它的源码不包含在本仓库中。
