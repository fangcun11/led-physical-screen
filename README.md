# LED Physical Screen

[![License: MITNC-1.0](https://img.shields.io/badge/license-MITNC--1.0-blue.svg)](./LICENSE)

用 **WebGL2** 从物理特性上模拟一块低分辨率 RGB LED 点阵屏（默认 **128×256**，支持多分辨率）：输入是逻辑分辨率的 8-bit RGBA 驱动缓冲（1 格 = 1 颗 SMD 三合一灯珠），输出是有真实像素颗粒、发光串扰、模组拼缝、视角衰减、电源压降、热场、老化、完整盖板玻璃层与拍屏伪影的 LED 面板；同时提供独立的 `TouchPanel` 触摸接口，把指针事件映射成逻辑屏幕坐标和触摸手势。

本项目从单文件原型重构而来，保留原有画面与全部物理特性，并拆分为可复用引擎模块 + 演示页面 + 自动化测试。

![preview](./docs/preview.jpg)

## 特性

**物理成像管线**

- 每格一颗 SMD 三合一灯珠：横向 R / G / B 三枚独立芯片 + 黑色支架/封装，不是整格单色 RGB 方块
- HDR 线性发光场（支持 `RGBA16F` 半浮点，不支持时退回 8-bit ×4 线性存储），4 级可分离高斯 PSF Bloom
- 真实宽色域校准、逐颗灯珠/模组制造公差、32×32 模组拼缝
- 视角衰减、完整盖板玻璃层、装配错位/旋转/高度误差、压痕 Mura 亮度场
- 完整盖板玻璃层（独立 `GLASS` Pass）：圆角盖板曲面法线与方向空间环境反射（真实反射向量采样暗室柔光箱 / 透视 2×2 窗格自然光）、可选 **Equirectangular 全景环境贴图反射**（roughness → mip LOD 软化，未传贴图自动回退解析环境）、边缘倒角折射/色散与定向倒角高光、Beer-Lambert 青绿吸收、前后表面双面重影、各向异性 AG 雾面、灰尘/细划痕/指纹油膜；拍屏反光合并进同一玻璃层
- **3D PBR 盖板（`pbr3d` 模式，WebGL2 与 Godot 同步）**：真实透视 3D 视口 + 程序化“收边”盖板网格（约 1.8% 小圆角、1.2% 窄圆角倒角、2.6% 玻璃厚度、深色哑光侧边框与 1.6% 黑色丝印边，统一连续法线），GGX 直射高光 + Schlick Fresnel + Equirectangular 全景 IBL + 平面/弯曲法线反射 + 真实光线折射/厚度色散/Beer-Lambert 吸收；支持 `setCoverMode('pbr3d' | '2d')`、`setViewOrbit(yaw, pitch)`、`orbitDrag(dx, dy)` 与画面拖拽旋转，拍屏模式与 `glass=0` 直通同样联动
- 性能档位 `low / medium / high`（Web 与 Godot 同语义）：控制反射采样次数、3D 视口超采样倍率（0.85 / 1.0 / 1.25×）与输出分辨率 / DPR 上限
- 拍屏模式：相机 AE/AWB、PWM 条带、滚动快门、ISP 锐化/色度抽样/眩光

**驱动与硬件非理想性**

- 驱动 IC 恒流误差、灰度曲线偏差、漏电；灰阶驱动支持普通 PWM / BCM 子场 / 打散 PWM
- 11-bit PWM 量化、PWM 频率、逐行扫描刷新与行驱动传播延迟（斜切）
- 电流/PWM/混合三种调光，低电流波长漂移
- 缺陷谱系：坏点、弱灯、常亮、闪烁、坏点簇、失效整行/整列、失效模组（**默认全部为 0**，接口可注入）
- 动态热场：按分辨率划分的 32×32 模组网格（默认 4×8）RC 发热 + 二维四邻域扩散 + 边缘散热 + 热点加速老化
- 供电网络：顶部汇流排 IR 压降 + 横向母线电阻 + DC-DC 电源纹波
- 灯珠响应拖尾、行列电容串扰余辉、烧屏残影累积、蓝光衰减更快的老化模型

**多分辨率**

- 逻辑分辨率宽高必须是 32 的整数倍（保证 32×32 完整模组），总模组数上限 128（最大 256×512 点阵）
- 预设：`64×128`、`128×128`、`128×256`（默认）、`256×256`、`256×512`
- 构造参数支持 `{ width, height }` 或 `{ resolution: [w, h] }`；运行时可用 `setResolution(width, height)` 重建缓冲与纹理，并重置热场 / 烧屏 / 相机状态
- 着色器去除 128×256 硬编码，统一使用 `uGrid`；模组状态从固定 `vec3[32]` 改为 `mods×1` 状态纹理，不受 32 模组限制
- 缺陷数量上限随面积 / 模组 / 行 / 列缩放；`hardwareSpecForResolution()` 可返回对应分辨率的上限表
- 演示页支持面板切换分辨率或 `?res=256x256` 查询参数，三个场景均会适配当前分辨率

**点阵内容与驱动缓冲**

- 当前逻辑分辨率的 RGBA 驱动缓冲；`SceneBuffer` 提供像素、矩形、位图、文本绘制（支持 `{ width, height }` 与整数缩放）
- `LedScreen.submitFrame(rgba)` 支持直接提交当前分辨率的 RGBA 帧，复用现有扫描/上传流程
- 1-bit 点阵中文字体烘焙（12px / 10px），阈值 160 修正 Windows DirectWrite 灰阶抗锯齿导致的糊字
- 演示页包含三种画面：播放页、纯色测试卡、驱动/灰阶测试卡

**触摸面板接口**

- `TouchPanel` 将鼠标 / 触摸 / 手写笔 Pointer Events 映射到当前逻辑分辨率的像素坐标（`x/y` 整数 + `nx/ny` 归一化）
- `TouchPanel.setResolution(width, height)` 在引擎分辨率切换后同步触摸坐标映射
- 原始触摸事件：`touch`（`down` / `move` / `up` / `cancel`，含多指 `id` 与 `pointerType`，并带未钳制的 `clientX/clientY` 便于拖拽旋转 3D 视角）
- 基础手势：`tap` / `doubleTap` / `longPress`；支持 `inject()` 合成触摸用于脚本与自动化测试
- 演示页原有“双击切换画面 / 长按开关参数面板”已迁移到 `TouchPanel`，交互语义保持不变

**虚拟画布（VirtualCanvas）**

- `new VirtualCanvas(realCanvas, options)`：传入页面上的真实 canvas，内部自动创建逻辑分辨率 2D 画布与 `LedScreen`；调用方只画 2D，采样、扫描线调度、物理模拟、自动布局和输出到真实 canvas 全部由它接管
- 2D 上下文带绘制脏标记：只有调用绘制方法后才在下一帧采样提交，内容与上一帧相同时不重复触发扫描线；内部 `willReadFrequently` 避免 GPU 读回停顿
- 支持 `setResolution()`、`layout()`、`flush()`、`invalidate()`、`step()`、`start()` / `stop()` 与 `dispose()`；演示页 `?virtual=1` 可查看 VirtualCanvas 示例
- 透传 3D 盖板 API：`setCoverMode()` / `getCoverMode()` / `setViewOrbit()` / `getViewOrbit()` / `resetView()` / `orbitDrag()`；演示页默认使用 `pbr3d`，`?cover=2d` 回退旧 2D 玻璃

## 快速开始

要求 Node.js ≥ 22.12（开发/构建工具链要求；运行产物只需要支持 WebGL2 的浏览器）。

```bash
npm install
npm run dev      # 启动 Vite 开发服务器
npm test         # 运行 Vitest 单元测试
npm run build    # 构建演示页到 dist/
npm run preview  # 预览 dist/
```

### 打包发布（NPM 包 / Godot 插件）

```bash
npm run build:lib   # 构建 NPM 库产物到 lib/：ESM + UMD + index.d.ts
npm run pack:all    # 生成 release/led-physical-screen-1.0.0.tgz 与 release/led-physical-screen-godot-1.0.0.zip
```

- **NPM 包**：`release/led-physical-screen-1.0.0.tgz` 可直接本地安装（`npm install ./release/led-physical-screen-1.0.0.tgz`），登录 npm 后可执行 `npm publish` 发布；包内包含 `lib/led-physical-screen.js`（ESM）、`lib/led-physical-screen.umd.cjs`（UMD / CommonJS，浏览器 `<script>` 挂载全局 `LedPhysicalScreen`）与 `lib/index.d.ts`。`prepack` 会自动重新构建 `lib/`，发布内容只包含构建产物、许可证与 README，不含演示页源码
- **Godot 插件**：`release/led-physical-screen-godot-1.0.0.zip` 是标准 Godot 插件包（`addons/led_physical_screen/`，含 `plugin.cfg`、脚本、shader、`.uid`、插件 README 与许可证）；解压到任意 Godot 4.8+ 项目根目录，然后在 **项目 → 项目设置 → 插件** 中启用 **LED Physical Screen** 即可，详见 [`godot/README.md`](./godot/README.md)

## 目录结构

```text
.
├── index.html                 # 演示页入口（只保留最小 DOM 骨架）
├── src/
│   ├── index.js               # 库入口（对外导出）
│   ├── index.d.ts             # TypeScript 类型声明
│   ├── constants.js           # 默认分辨率、模组尺寸、分辨率校验/预设、调色板、视图枚举
│   ├── hardware.js            # 硬件参数默认值、范围、按分辨率缩放、URL 参数解析
│   ├── LedScreen.js           # WebGL2 物理仿真引擎（6 个渲染 Pass + 动态状态）
│   ├── cover3d.js             # 3D 盖板收边网格构建 + 透视相机/轨道矩阵（移植自 Godot）
│   ├── VirtualCanvas.js       # 逻辑分辨率虚拟 2D 画布 → LedScreen → 真实 canvas 自动输出
│   ├── shaders/
│   │   ├── vertex.js
│   │   ├── emit.js            # Pass 1: 驱动/校准/BCM/缺陷/热/电源/老化/拖尾 → HDR
│   │   ├── preprocess.js      # Pass 2–3: 高光降采样 + 4 级 PSF
│   │   ├── present.js         # Pass 4: 灯珠成像 / 装配 / Mura / Bloom → 线性 HDR 面板
│   │   ├── glass.js           # Pass 5: 独立 2D 盖板玻璃层 + 曝光 / 色调映射
│   │   ├── glassPbr3d.js      # Pass 5 (pbr3d): 3D 盖板玻璃 / 面板 / 缩放视口 Blit shader
│   │   └── camera.js          # Pass 6: 拍屏 + 相机 ISP
│   ├── driver/
│   │   ├── dotFont.js         # 1-bit 点阵字体烘焙
│   │   └── SceneBuffer.js     # 当前分辨率的驱动缓冲绘制封装
│   ├── input/
│   │   └── TouchPanel.js      # 逻辑坐标映射 + 原始触摸 + tap/doubleTap/longPress
│   └── demo/
│       ├── main.js            # 演示页入口（默认加载 player.js，?virtual 加载 virtual.js）
│       ├── player.js          # 原播放页启动、触摸接线、3D 拖拽旋转、分辨率切换、requestAnimationFrame 调度
│       ├── orbitDrag.js       # 3D 视角拖拽绑定（5px 阈值，区分点按/长按）
│       ├── virtual.js         # VirtualCanvas 2D 绘制示例（?virtual=1，默认 pbr3d 盖板）
│       ├── virtualVideo.js    # 虚拟屏幕播放 B 站/直链视频示例（?virtual=1&bili=1）
│       ├── biliSource.js      # B 站 playurl 解析 + CORS 代理兜底
│       ├── biliFallback.js    # 默认视频的临时 CDN 直链（部署前刷新）
│       ├── scenes.js          # 播放页 / 纯色卡 / 驱动测试卡（多分辨率适配）
│       ├── panel.js           # 中文硬件参数面板 + 分辨率选择 + 3D PBR 开关 / 视角滑杆
│       ├── assets/studio_env.png  # 演示用 2048×1024 Equirectangular 全景环境贴图
│       └── styles/            # 页面样式 + 内嵌字体的 @font-face
├── tests/                     # Vitest 单元测试（硬件/字体/缓冲/着色器/触摸/分辨率/演示场景/虚拟画布/扫描线/B 站解析）
├── .github/workflows/ci.yml   # GitHub Actions：npm ci + test + build
├── docs/preview.jpg           # README 预览图
├── godot/                     # Godot 4.8+ 移植版（插件 + Demo + 测试 + 截图工具）
├── licenses/                  # 第三方字体许可证
├── THIRD_PARTY_NOTICES.md
└── LICENSE                    # MITNC-1.0
```

## 作为库使用

### NPM 包

```bash
npm install led-physical-screen
# 或安装本地打包产物
npm install ./release/led-physical-screen-1.0.0.tgz
```

```js
/* ESM / Vite / Webpack */
import { LedScreen, VirtualCanvas, TouchPanel } from 'led-physical-screen';
/* CommonJS / `require` 走 lib/led-physical-screen.umd.cjs */
const { LedScreen } = require('led-physical-screen');
```

```html
<!-- 浏览器直接引入 UMD：全局变量 LedPhysicalScreen -->
<script src="https://cdn.jsdelivr.net/npm/led-physical-screen@1.0.0/lib/led-physical-screen.umd.cjs"></script>
<script>
  const { VirtualCanvas } = LedPhysicalScreen;
</script>
```

包入口：`main` / `require` → `lib/led-physical-screen.umd.cjs`，`module` / `import` → `lib/led-physical-screen.js`，`types` → `lib/index.d.ts`；无运行时依赖。仓库开发时也可直接引用源码 `src/index.js`：

```js
import { LedScreen, SceneBuffer, TouchPanel, DotFont } from './src/index.js';

const canvas = document.querySelector('#gl');
const led = new LedScreen(canvas, {
  resolution: [256, 256], // 或 { width: 256, height: 256 }；省略则默认 128×256
  exposure: 0.45,
  onHardwareChange(hw) {
    console.log('hardware changed', hw);
  },
});

const { width, height } = led.getResolution();
const font = new DotFont();
await font.ready(); // 需先在页面中加载点阵字体 @font-face（见 fonts.css）

let scene = new SceneBuffer(led.sceneData, font, { width, height });
scene.clear([10, 52, 200]);
scene.drawText('HELLO LED', width / 2, height / 2, [255, 255, 255], '12', 'center');

const touch = new TouchPanel(canvas, { width, height });

led.layout(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
led.presentScene(performance.now()); // 上传场景并触发行扫描调度

// 运行时切换分辨率（宽高必须为 32 的倍数）
led.setResolution(128, 128);
const next = led.getResolution();
touch.setResolution(next.width, next.height);
scene = new SceneBuffer(led.sceneData, font, { width: next.width, height: next.height });

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  led.advance(dt);                 // 热场 / 电源轨 / 相机 ISP / 烧屏累积
  led.maybeRender(now);            // 按物理事件与目标帧率按需渲染
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// 运行时调节硬件参数
led.setHardware({
  deadPixels: 12,
  pwmMode: 1,      // BCM 子场
  camera: 1,       // 拍屏模式
  scanHz: 30,
});
```

主要导出：

| 导出 | 说明 |
| --- | --- |
| `LedScreen` | WebGL2 物理屏引擎：`getResolution()` / `setResolution()` / `setHardware()` / `getHardware()` / `presentScene()` / `submitFrame()` / `advance()` / `maybeRender()` / `layout()` / `setExposure()` / `clearBurnIn()` / `resetHardware()` / `setEnvironmentMap()` / `setCoverMode()` / `setViewOrbit()` / `orbitDrag()` / `resetView()` / `getState()` / `dispose()` |
| `VirtualCanvas` | 虚拟画布：`new VirtualCanvas(realCanvas, options)` 后只用 `getContext('2d')` 绘制；自动完成采样、物理渲染、布局与输出。`setResolution()` / `layout()` / `flush()` / `invalidate()` / `step()` / `start()` / `stop()` / `dispose()`，并透传 `setCoverMode()` / `setViewOrbit()` / `orbitDrag()` / `resetView()` / 环境贴图方法 |
| `buildCoverGlass3D()` / `normalizeCoverMode()` / `clampOrbit()` | 3D 盖板网格与相机数学/参数工具，供测试或自定义渲染复用 |
| `SceneBuffer` | 包装当前分辨率 RGBA 驱动缓冲：`pixel()` / `rect()` / `clear()` / `copyFrom()` / `drawBitmap()` / `drawText()`（支持 `{ width, height }` 与整数缩放参数） |
| `TouchPanel` | 逻辑触摸面板：`setResolution()` / `on('touch' \| 'tap' \| 'doubleTap' \| 'longPress')` / `off()` / `inject()` / `dispose()` |
| `DotFont` | 浏览器端将 10px/12px 字体烘焙为 1-bit 点阵字形；`glyph()` / `textWidth()` / `ready()` |
| `DEFAULT_HARDWARE` / `HARDWARE_SPEC` | 默认硬件参数与 128×256 合法范围 |
| `hardwareSpecForResolution()` | 按逻辑分辨率缩放缺陷上限并返回对应 `HARDWARE_SPEC` |
| `parseHardwareQuery()` / `applyHardwarePatch()` | URL 参数解析（含 `?res=`）与参数钳制/类型归一化 |
| `GW` / `GH` / `MODULE_SIZE` / `MAX_MODULES` / `MODS_X` / `MODS_Y` / `MODS` | 默认分辨率与模组常量 |
| `RESOLUTION_PRESETS` / `normalizeResolution()` / `parseResolution()` | 分辨率预设、校验与字符串解析 |
| `VIEW` / `COLORS` | 视图枚举与演示配色 |
| `EMIT_FRAG` / `GLASS_FRAG` / `GLASS3D_FRAG` 等着色器源码 | 便于二次开发或移植 |

> `LedScreen` 的构造需要传入一个 `<canvas>`，且浏览器必须支持 WebGL2；`DotFont` 需要页面先加载演示字体（`src/demo/styles/fonts.css`），或自行提供相同字族名 `Led12` / `Led10` 的字体。

## 多分辨率

逻辑点阵的宽高必须是 **32 的整数倍**，且模组总数不超过 **128**（即最多 256×512 点阵）；不满足会抛出 `RangeError`。

```js
import { RESOLUTION_PRESETS, normalizeResolution, parseResolution } from './src/index.js';

RESOLUTION_PRESETS.map((p) => p.key);
// ['64x128', '128x128', '128x256', '256x256', '256x512']

normalizeResolution(256, 256); // { width: 256, height: 256, modsX: 8, modsY: 8, mods: 64 }
parseResolution('64×128');     // { width: 64, height: 128, modsX: 2, modsY: 4, mods: 8 }
parseResolution('100x100');    // null（不是 32 的倍数）

// 构造时指定
const led = new LedScreen(canvas, { width: 256, height: 256 });

// 运行中切换：重建缓冲/纹理，重置热场、烧屏、相机 ISP 与行扫描状态
led.setResolution(128, 128);
led.getResolution(); // { width: 128, height: 128, modsX: 4, modsY: 4, mods: 16 }
```

- 演示页参数面板顶部有“逻辑分辨率”预设按钮组，会同步更新 URL 的 `?res=`，方便刷新/分享
- URL 示例：`?res=256x256`、`?res=256x512&view=2`；非法 `res` 会被忽略并回退到默认 128×256
- 默认 128×256 的三个演示场景保持原有画面；更大的 1:2 分辨率（256×512）使用整数倍放大，方形/小屏使用响应式排版，64×128 使用原生小屏布局
- `getState()` 会返回 `resolution: [width, height]` 与 `modules: [modsX, modsY]`；`modHeat` / `modSag` / `modAge` 长度等于当前模组数

## 画面输入与触摸

### 画面输入

引擎只接受一种逻辑输入：**当前逻辑分辨率（默认 128×256）的 8-bit RGBA 帧缓冲**。

- 长度固定为 `width * height * 4` 字节，行优先，索引 `(y * width + x) * 4`
- 一个格子对应一颗 SMD 灯珠；通道范围 0~255，A 通道当前不参与发光
- 坐标原点在左上角 `(0, 0)`

三种写入方式，最终都走同一条上传/行扫描管线：

```js
const { width, height } = led.getResolution();

// 1. 直接写驱动缓冲，再提交
const data = led.sceneData; // Uint8Array(width * height * 4)
data[0] = 255; data[1] = 0; data[2] = 0; data[3] = 255;
led.presentScene(now);

// 2. 用 SceneBuffer 绘制后提交
scene.clear([10, 52, 200]);
scene.drawText('HELLO', width / 2, height / 2, [255, 255, 255], '12', 'center');
led.presentScene(now);

// 3. 提交外部生成的一整帧 RGBA（内部复制，长度不符会抛 RangeError）
const frame = new Uint8Array(width * height * 4);
led.submitFrame(frame, now);
```

切换分辨率后需要按新尺寸重建 `SceneBuffer` / 帧缓冲：

```js
led.setResolution(64, 128);
const r = led.getResolution();
scene = new SceneBuffer(led.sceneData, font, { width: r.width, height: r.height });
touch.setResolution(r.width, r.height);
```

### 触摸 API

`TouchPanel` 只负责触摸面板层，不包含业务逻辑：

```js
import { TouchPanel, GW, GH } from './src/index.js';

const touch = new TouchPanel(canvas, {
  width: GW,           // 默认 128；demo 中始终使用当前逻辑分辨率
  height: GH,          // 默认 256
  longPressMs: 520,     // 默认 520
  doubleTapMs: 340,     // 默认 340
  moveTolerance: 14,    // 默认 14（DOM 指针事件按 CSS px，inject 按逻辑像素）
});

// 分辨率切换后同步映射范围（x: 0..width-1, y: 0..height-1）
touch.setResolution(256, 256);

// 原始触摸：支持多指，每个 pointer 都会产生 down/move/up/cancel
const off = touch.on('touch', (e) => {
  // e = { type, x, y, nx, ny, id, pointerType, time }
  // x: 0..127, y: 0..255；nx/ny: 0..1
});

touch.on('tap', (e) => { /* 轻点 */ });
touch.on('doubleTap', (e) => { /* 双击（第二次按下时立即触发） */ });
touch.on('longPress', (e) => { /* 长按超过 longPressMs */ });

// 合成触摸（逻辑坐标），用于脚本或自动化测试
touch.inject('down', 64, 128);
touch.inject('move', 66, 130);
touch.inject('up', 66, 130);

off();        // on() 返回取消订阅函数，也可以 touch.off(type, handler)
touch.dispose();
```

手势约定：

- 只有第一根手指（主触点）参与 `tap` / `doubleTap` / `longPress` 判定，多指原始 `touch` 事件仍全部上报
- 指针移动超过 `moveTolerance` 后取消本次 `tap` 与 `longPress`
- 触发 `longPress` 后会抑制随后的 `tap`，并重置双击计时
- `doubleTap` 在第二次按下时触发，第二次不再安排长按定时器，本次抬起也不会再发 `tap`
- `pointerdown` 会尝试 `setPointerCapture`，滑出画布后仍能接收 `move` / `up` / `cancel`；无按下时的鼠标悬浮移动会被忽略
- 没有按下时的 `inject('move', ...)` 返回 `null` 并忽略

演示页在 `TouchPanel` 之上保留原有行为：

```js
touch.on('doubleTap', () => {
  if (!panel.isOpen()) cycleView();
});
touch.on('longPress', () => {
  panel.setOpen(!panel.isOpen());
});
```

## 虚拟画布（VirtualCanvas）

不想手动维护 RGBA 驱动缓冲时，可以用 `VirtualCanvas`：构造时传入页面上的真实 canvas，之后只把它当普通 2D canvas 绘制，LED 画面会自动渲染回真实 canvas。

```js
import { VirtualCanvas, TouchPanel } from './src/index.js';

const realCanvas = document.querySelector('#gl');
const vc = new VirtualCanvas(realCanvas, {
  resolution: { width: 128, height: 256 }, // 逻辑网格，也是虚拟 2D 画布的像素尺寸
  hardware: { daylight: 1 },
  exposure: 0.5,
});

const ctx = vc.getContext('2d');
const touch = new TouchPanel(vc.displayCanvas, { width: vc.width, height: vc.height });
touch.on('tap', () => {
  ctx.fillStyle = '#63e7ff';
  ctx.fillRect(20, 20, 40, 6);
});

function frame(now) {
  ctx.fillStyle = '#08152f';
  ctx.fillRect(0, 0, vc.width, vc.height); // 直接按 128×256 逻辑像素绘制
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('HELLO', vc.width / 2, 100);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
```

行为说明：

- 绘制坐标就是 LED 逻辑网格（默认为 128×256）；2D 画布不插入 DOM，`ctx.canvas === vc.canvas`，真实 canvas 是 `vc.displayCanvas`（也就是 `vc.led.canvas`）
- 只对你调用绘制方法（`fillRect` / `fillText` / `drawImage` / `fill` / `stroke` 等）的帧做 `getImageData` 采样，并将像素与上一帧比较；没有变化时不会重复 `submitFrame`，不会无故重播扫描线
- 内部默认启动 `requestAnimationFrame` 循环：推进物理模拟 → 需要时提交新帧 → 调度扫描线 / 热场 / 相机 ISP 渲染；默认按视口自动 `layout()` 并跟随窗口 resize，无需自己调用 `renderPipeline()`
- `flush(now)` 立即采样并提交当前内容（不推进时间）；`step(now)` 手动推进一帧；`start()` / `stop()` 控制内部循环；`autoStart: false`、`autoLayout: false` 可关闭自动行为
- `setResolution(width, height)` 切换 LED 逻辑分辨率，虚拟画布随之重建并清空；切换后重新绘制即可
- 如果绕过返回的上下文直接改内部 canvas 像素（例如 `vc.canvas.getContext('2d')` 原生调用），调用 `vc.invalidate()` 标记下一帧重新采样
- 完整引擎能力仍通过 `vc.led` 使用，例如 `vc.led.setHardware({ daylight: 1 })`、`vc.led.setExposure(...)`、`vc.led.getState()`；`dispose()` 会停止循环、移除 resize 监听并释放 WebGL 资源（不会移除真实 canvas 元素）
- **全景环境贴图反射**：`vc.setEnvironmentMap(source, { rotation, gain })`（转发到 `LedScreen`），`source` 支持 URL、`HTMLImageElement`、`HTMLCanvasElement`、`ImageBitmap` 或 `ImageData`，返回 `Promise<EnvironmentMapInfo>`；`null` / `vc.clearEnvironmentMap()` 回退到内置解析式环境；`vc.setEnvironmentMapTransform({ rotation, gain })` 可在不重新上传的情况下修改朝向与亮度；`vc.getEnvironmentMap()` 查看状态。也可在构造 options 中传 `environmentMap` / `environmentRotation` / `environmentGain`
- **3D PBR 盖板**：构造 options 传 `coverMode: 'pbr3d'`（或 `'3d'` / `'pbr'`；默认 `'2d'`）即启用 3D 收边盖板；运行时 `vc.setCoverMode('pbr3d' | '2d')`、`vc.setViewOrbit(yaw, pitch)`（yaw ±58° / pitch ±36°）、`vc.resetView()`、`vc.orbitDrag(dx, dy)` 与 `vc.getViewOrbit()` 与 `LedScreen` 一致
- **性能档位**：构造 options 传 `quality: 'low' | 'medium' | 'high'`（默认 `high`），或运行时 `vc.setQuality(level)` / `vc.getQuality()`。`low`：DPR 上限 1.5、每像素 1 次反射采样（跳过后表面两点重影）、3D 视口 0.85× 超采样；`medium`：DPR 上限 2.5、3 次采样、3D 视口 1.0×；`high`：DPR 上限 3.5、3 次采样、3D 视口 1.25× 超采样
- 演示页访问 `?virtual=1` 可查看 VirtualCanvas 2D 绘制示例（默认 `pbr3d` 盖板，`?cover=2d` 切回 2D 玻璃；鼠标/触摸按住画面拖动可旋转 3D 视角，`window.__virtualCanvas` 可调用 `setViewOrbit()` / `resetView()`）（`?virtual=1&res=128x256&daylight=1` 等参数同样生效）。演示默认加载内置全景图 `studio_env.png`（`?virtual=1` 与默认播放页均如此）：`?env=0` 回退解析环境，`?env=<自定义全景图URL>` 替换贴图，`?envRot=90&envGain=1.2` 调整朝向/亮度，`?quality=low|medium|high` 切换性能档位；开启 `daylight` 且未显式指定 `env` 时使用解析窗光（避免与全景图中的窗户重复叠加）
- 演示页访问 `?virtual=1&bili=1` 可让虚拟画布播放一段 B 站竖屏视频：`<video crossorigin="anonymous">` → `ctx.drawImage(video)` → VirtualCanvas → LED 物理屏；`?virtual=1&bvid=BV号` 可换视频，`?virtual=1&video=<允许跨域的 MP4 地址>` 可播放任意直链。轻点画面播放/暂停，长按画面开/关声音

## 硬件参数

所有参数都可通过 `led.setHardware({...})`、页面右侧面板（长按画面或按 `H`）或 URL 查询参数控制。默认值定义在 [`src/hardware.js`](./src/hardware.js)；**缺陷数量默认全部为 0**。

| 分组 | 参数（默认值） |
| --- | --- |
| 驱动/时序 | `pwmBits=11`、`pwmFreq=360`、`scanHz=24`、`driverIC=1`、`driverDelay=1`、`pwmMode=0`（普通 PWM / BCM / 打散）、`dimMode=1`、`brightness=1`、`tolerance=1`、`lowDrive=1`、`ghosting=1`、`responseMs=30` |
| 热/电源 | `thermal=1`、`heatTau=5.5`、`irDrop=1`、`ripple=1`、`hotAge=0` |
| 缺陷 | `deadPixels=0`、`weakPixels=0`、`stuckPixels=0`、`blinkPixels=0`、`deadClusters=0`、`deadRows=0`、`deadCols=0`、`moduleFail=0` |
| 老化/残影 | `agingHours=0`、`burnIn=0` |
| 光学/结构 | `seam=1`、`assembly=1`、`mura=1`、`bloom=1`、`viewAngle=1` |
| 盖板玻璃 | `glass=1`（总强度，0 直通）、`glassThickness=1`、`glassRough=1`、`glassReflect=1`、`glassDirt=0.4` |
| 拍屏 | `camera=0`、`cameraStrength=1`、`isp=1` |

URL 查询参数使用兼容原型的短别名，例如：

```text
?view=2&dead=8&weak=6&scan=0&ir=0.6&ripple=1.2&pwmmode=1&camera=1&isp=0.9&exposure=0.5
```

完整别名表见 `HARDWARE_QUERY_ALIASES`（`dead/weak/stuck/blink/clusters/rows/cols/modfail/tol/seam/bloom/ghost/thermal/heattau/angle/driver/pwm/pwmfreq/scan/low/age/burn/bright/dim/camera/cam/ir/ripple/pwmmode/delay/resp/assembly/mura/glass/gthick/grough/greflect/gdirt/isp/hotage`）。

玻璃分项参数示例：`?glass=1&gthick=2.5&grough=1.5&greflect=1.8&gdirt=1.2`。`glass=0` 时玻璃层直通，只保留曝光与色调映射。

分辨率使用单独的 `res` 参数（`WIDTHxHEIGHT`，支持 `x`/`X`/`×`），例如：

```text
?res=256x256&view=1&dead=12
?res=64x128
```

## 演示页操作

- 双击画面 / `T`：切换 播放页 → 纯色测试卡 → 驱动/灰阶测试卡（画面双击由 `TouchPanel` 的 `doubleTap` 驱动）
- `Space`：播放 / 暂停
- `C`：切换拍屏模式
- 长按画面 / `H`：打开/关闭硬件参数面板；`Esc` 关闭（画面长按由 `TouchPanel` 的 `longPress` 驱动）
- **3D 盖板（演示默认开启）**：在画面按住拖动（鼠标/触屏均可，5px 起转）旋转 3D 视角；面板顶部「盖板玻璃渲染」可在 `3D PBR` / `2D` 间切换，拖动「3D 视角」滑杆或点「复位」回正。`?cover=2d` 强制旧 2D 玻璃，`?cover=3d` 强制 3D，`?yaw=-30&pitch=5` 设置初始视角；`window.__led.setCoverMode()` / `setViewOrbit()` / `orbitDrag()` / `resetView()` 也可脚本控制
- 面板顶部“逻辑分辨率”：切换 `64×128` / `128×128` / `128×256` / `256×256` / `256×512`，同时更新 URL `?res=`
- `window.__led`：调试接口，保留原型的 `getState()` / `setHardware()` / `setPos()` / `setView()` / `setExposure()` / `setCamera()` / `clearBurnIn()` / `openPanel()` 等方法，并新增 `getResolution()` / `setResolution('256x256')`
- URL 加 `?virtual=1`：切到 `VirtualCanvas` 2D 绘制示例（默认 `pbr3d` 盖板；点击画面播放/暂停，按住拖动旋转 3D 视角；`window.__virtualCanvas` 为虚拟画布实例，`window.__setVirtualHardware(patch)` 可调硬件参数）
- URL 加 `?virtual=1&bili=1`：虚拟屏幕播放 B 站竖屏视频（`?bvid=BV...` 换视频，`?video=MP4直链` 换任意可跨域视频）；轻点播放/暂停，长按开/关声音，按住拖动旋转 3D 视角。`window.__biliState()` 可查看解析/播放状态

## 盖板玻璃层

画面先由 `PRESENT` 渲染成线性 HDR 面板光并写入离屏 `panelT`（优先 `RGBA16F`，不可用时退回 `RGBA8` ×4 缩放存储），随后由独立的 `GLASS` Pass 完成盖板玻璃与最终曝光/色调映射：

1. **透射与折射**：视差在 `PRESENT` 的解析灯珠坐标阶段完成，避免高分辨率摩尔纹；`GLASS` 在盖板四周倒角区对面板 UV 做向内的边缘折射弯折（默认约 1.9 颗灯珠、随厚度最高约 3.2 颗），并按 R/G/B 分别偏移形成色散彩边（`edgeDisp = 0.09 + 0.05 × 厚度`）；Beer-Lambert 吸收让厚玻璃和边缘略偏青绿
2. **方向空间环境反射**：盖板圆角区用曲面法线 `N` 与视向量算出真实反射向量 `R = reflect(-V, N)`，映射到房间的方位角/俯仰角后再采样解析环境——窗格和柔光箱会随视角平移，并在圆角边缘自然透视收窄、弯折，而不是贴在屏幕平面上的 2D 图层。传入 Equirectangular 全景环境贴图时，改为沿同一反射向量 `R` 做 `textureLod(uEnvMap, envUv(R), clamp(rough × 2.4, 0, maxLod))` 采样：`glassRough` 直接控制 mip 模糊程度（0 清晰、1 默认柔化、2 更雾），`glassReflect` 控制反射强度，仍保留圆角曲面透视、倒角、双面重影与 AG 调制；未设置贴图时自动回退到解析式环境
3. **自然光与窗光**：`daylight` 控制强度（默认 `0` 保持暗室观感）、`daylightTemp` 控制 2500~9000K 色温、`daylightAngle` 控制方向；窗格在环境球上按方向移动（半角约 0.185×0.235 rad，约占屏宽三分之一），含透视 2×2 窗格、圆角窗框、十字窗棂、天空渐变、云层与太阳高光；HDR 辐射使上部窗格接近局部过曝、窗棂保持深色对比，`glassRough` 柔化窗棂与窗沿并降低太阳锐度；面纱眩光被压低以保留屏幕对比度
4. **菲涅尔与暗室环境**：Schlick 近似（F0 = 0.04），圆角区 `edgeRim` 增强边缘 Fresnel 权重；暗室环境由冷色顶/墙漫射 + 一块可辨识的 HDR 柔光箱（扩散面、内部热区、微棱纹、热灯芯）+ 冷色辅灯带组成，rough 控制其模糊半径与能量；前表面清晰反射 + 后表面沿反射向量偏移并用两点模糊采样（权重 22%）形成双面反射
5. **双面重影**：前表面清晰反射 + 后表面偏移且略虚的反射；面板内部反射形成随厚度/视角变化的次级像，带轻微色散彩边
6. **AG 防眩雾度**：复用 Bloom 的 B3/B4 大角散射并叠加各向异性微表面（`agMicro`）对反射窗面霜化、反射强度与雾度做细腻调制，强度随粗糙度与屏幕视角变化
7. **表面瑕疵**：程序化灰尘颗粒（边缘略多）、细划痕、指纹/油膜低频斑；默认遮挡压低（灰尘 0.28 / 划痕 0.14），主要调制反射高光（灰尘/划痕处反射更亮）与自然光散射，避免高亮窗面出现脏斑
8. **玻璃边缘**：倒角区面板压暗、更长的吸收路径、倒角 RGB 折射色散；亮边改为窄而锐的定向倒角高光——暗室只点亮朝左上主光的窄线，自然光只点亮朝窗一侧，不再有整圈发光描边
9. **拍屏联动**：原 `CAM` 里写死的斜向玻璃反光合并进本 Pass；开启拍屏时 `GLASS` 写入 `viewT`，由 `CAM` 继续做相机 AE/AWB、PWM 条带、滚动快门与 ISP；拍屏模式下反射增益仅轻微提高（+12%），避免窗光被放大成整块死白

![盖板玻璃层 v2：方向空间环境反射改前 / 改后对比](docs/glass-v2-before-after.png)

初版（v5）相对原始实现的玻璃层对比见 [`docs/glass-before-after.png`](docs/glass-before-after.png)。

### 3D PBR 盖板（WebGL2 与 Godot 同步）

`pbr3d` 模式把盖板玻璃升级为真实 3D 几何 + 透视相机渲染（与 Godot `LedGlassPBR3D` 一一对应；收边前后对比见 [`docs/glass-pbr3d-comparison.png`](docs/glass-pbr3d-comparison.png)）：

- **收边几何**：`src/cover3d.js` 按与 Godot `_rebuild_geometry()` 相同的算法生成 23 环 × 64 点主壳（平面 + 窄弧边 + 相切窄倒角 + 深色侧壁连续法线）、背面扇面与正面中心扇面（3 个 surface，共 1602 顶点）；`BACK_Z=0.010`、`BASE_THICKNESS=0.026`、`MARGIN_RATIO=0.010`、`BEVEL_RATIO=0.012`、`CORNER_RATIO=0.018`、`FACE_TILT_TARGET=0.42`、`CURVE_BAND_RATIO=0.30` 等常量与 Godot 完全一致，弧边宽度取 `min(0.30*face_half, 0.75*outer_r)` 以避免小圆角处对角折面
- **WebGL2 真实 3D Pass**：`LedScreen` 在 Pass 5 用独立 `RGBA8 + DEPTH_COMPONENT16` 离屏目标（按质量档位超采样 0.85× / 1.0× / 1.25×）先绘制 z=0 的 LED 面板背板，再以 `gl.frontFace(gl.CW)` + 背面剔除绘制深色边框/倒角/弧边/平面玻璃壳体，最后 Blit 到画布或 `viewT`（拍屏模式继续走 `CAM` Pass）。相机垂直 FOV 24°、`CAMERA_FIT=1.025`、`near=0.05/far=50`，板体按 Godot YXZ 欧拉顺序 `Ry(yaw) * Rx(pitch)` 旋转，镜头固定在 `(0, 0, dist)`；背景清屏色 `#070b16`
- **着色器**：`src/shaders/glassPbr3d.js` 逐项移植 Godot 的 `led_glass_pbr3d.gdshader`（`u_bevel_w`/`u_back_z`/`u_base_thickness`、`front_k`/`frit` 黑色丝印边、`frame_col` 深色哑光边框、GGX 三灯直射、Fresnel F0=0.04、全景 IBL + 解析环境回退、二次重影反射、IOR 1.5 折射与 RGB 色散、Beer-Lambert 吸收、AG 雾度、灰尘/划痕/指纹散射、曝光/色调映射/gamma）；UV 适配 WebGL 纹理左下原点（`p.y / h + 0.5`），折射与面板方向与 Godot 一致
- **状态与 API**：`LedScreen` / `VirtualCanvas` 提供 `setCoverMode('pbr3d' | '2d')`（别名 `pbr` / `3d`）、`getCoverMode()`、`setViewOrbit(yaw, pitch)`、`getViewOrbit()`、`resetView()`、`orbitDrag(dx, dy)`；`getState()` 增加 `coverMode` 与 `viewOrbit`；`glass <= 0.0005` 时隐藏玻璃壳体只渲染面板背板（与 Godot 可见性规则一致）。库默认 `2d` 保持兼容；JS 演示页默认 `pbr3d` 并加载内置全景图，`?cover=2d` 可回退
- **拖拽与面板**：演示页 `bindOrbitDrag()` 在 5px 移动后开始调用 `orbitDrag()`（`px_scale = clamp(cssWidth / 336, 0.5, 2.5)`，`yaw += dx * 0.22 * px`，`pitch += dy * 0.18 * px`），并区分点按/长按（虚拟画布轻点播放/暂停、长按静音不会被拖拽误触）；硬件面板顶部新增中文「盖板玻璃渲染」开关与「3D 视角」滑杆/复位，与 Godot 右侧面板操作一致。拍屏模式（`camera=1`）下 3D 视口先 Blit 到 `viewT` 再由 `CAM` 处理；`glass=0` 时 `pbr3d` 正确输出面板背板

```js
import { VirtualCanvas } from './src/index.js';

const vc = new VirtualCanvas(document.querySelector('#gl'), { coverMode: 'pbr3d' });
vc.setViewOrbit(-30, 4);      // 查看右侧薄边/倒角（yaw ±58° / pitch ±36°）
vc.orbitDrag(12, -3);         // 拖拽增量（CSS 像素）
vc.resetView();               // 回正
vc.setCoverMode('2d');        // 退回旧 2D 解析玻璃
```

> 说明：Web 端以 3D 视口 1.25× 超采样近似 Godot 的高质量 MSAA 2×，不单独创建多重采样 renderbuffer；两端几何、相机、着色公式、参数与状态语义保持一致。

![3D PBR 盖板玻璃：Godot 4.8 与 WebGL2 收边版对比](docs/web-glass-pbr3d.png)

### 环境贴图与性能档位（Web + Godot）

```js
import { VirtualCanvas } from './src/index.js';

const vc = new VirtualCanvas(document.querySelector('#gl'), { quality: 'high' });
await vc.setEnvironmentMap('studio_env.png', { rotation: 0, gain: 1 });
vc.setEnvironmentMapTransform({ rotation: 90, gain: 1.1 }); // 不重新上传，只调朝向/亮度
await vc.clearEnvironmentMap();                             // 回退解析式环境
```

- **全景图约定**：2:1 Equirectangular，`u = 0.5` 对应 `+Z`（朝向屏幕/观察者，即反射中心），右侧 `+X`，上排为天顶 `+Y`；`rotation` 单位为度，绕竖轴旋转全景图；`gain` 范围 `0 ~ 16`，默认 `1`
- **亮度模型**：LDR sRGB 贴图在 shader 内 `pow(c, 2.2)` 线性化，再乘以 `30 × gain`（与解析 HDR 柔光箱/窗格的辐射量级对齐）；Web 端上传后 `generateMipmap`，Godot 端对无 mipmap 的 `Texture2D` 自动复制并 `generate_mipmaps()`，两端共用同一 `envUv` / `envMapRadiance` 数学
- **与自然光的关系**：全景贴图仅替换暗室解析环境；`daylight` 是独立的解析窗光层，可以在贴图之上叠加（`daylight=0` 时只用贴图）。演示页在开启自然光且未显式指定贴图时自动使用解析窗光，Godot Demo 长按切换自然光时也会自动关闭/恢复全景贴图，便于 A/B 对比
- **性能档位**：

| 档位 | Web DPR 上限 | Godot 输出 Pass 长边上限 | 玻璃反射采样 / 像素 |
| --- | --- | --- | --- |
| `low` | 1.5 | 1024 | 1（只采样前表面，跳过双面重影的两点） |
| `medium` | 2.5 | 1536 | 3（前表面 + 双面重影两点） |
| `high`（默认） | 3.5 | 2048 | 3 |

双端演示与对比见 [`docs/env-map-comparison.png`](docs/env-map-comparison.png)，全景源图见 [`docs/studio-env-map.jpg`](docs/studio-env-map.jpg)（`src/demo/assets/studio_env.png` 与 `godot/demo/assets/studio_env.png`，2048×1024 程序化生成的暗室工作室：左侧天光窗 + 右侧柔光箱/冷色灯带）。

| 参数 | 默认 | 范围 | 说明 |
| --- | --- | --- | --- |
| `glass` | `1` | 0~2 | 玻璃层总强度；`0` 时直通（只做曝光/色调映射） |
| `glassThickness` | `1` | 0~3 | 厚度倍率：折射视差、色散、重影偏移、吸收与倒角 |
| `glassRough` | `1` | 0~2 | AG 表面粗糙度：雾度散射、环境反射软化（全景贴图模式下映射为 mip LOD = rough × 2.4）、重影对比 |
| `glassReflect` | `1` | 0~2 | 环境反射强度（方向空间柔光箱 / 窗格反射与倒角高光）；拍屏模式下小幅增强（+12%） |
| `glassDirt` | `0.4` | 0~2 | 灰尘 / 细划痕 / 指纹油膜强度；`0` 完全干净 |
| `daylight` | `0` | 0~2 | 自然光 / 窗光强度；`0` 关闭（保持暗室默认观感） |
| `daylightTemp` | `5600` | 2500~9000 K | 自然光色温：2500 暖黄 → 5600 日光白 → 9000 冷蓝 |
| `daylightAngle` | `135` | 0~360° | 自然光方向：0° 右、90° 上、135° 左上、225° 左下 |

所有参数都支持 `led.setHardware()`、光学参数面板与 URL 别名（`gthick` / `grough` / `greflect` / `gdirt` / `daylight` / `daytemp` / `dayangle`）。`GLASS_FRAG` 同样从公共入口导出，便于二次开发或移植。

## 渲染管线

每次渲染由 6 个 Pass 组成（`CAM` 可选）：

1. **EMIT**（`width×height`，HDR）：驱动 IC 误差、PWM/BCM/打散调制、缺陷、热场与 IR 压降、老化、烧屏、响应拖尾、行串扰 → 线性发光场；网格尺寸通过 `uGrid`、模组列数通过 `uModCols`、模组状态通过 `uModState` 纹理传入
2. **PRE**（`width/2 × height/2`）：高光阈值提取 + 降采样
3. **BLUR**（`width/2 × height/2` 逐级缩小，共 4 级）：可分离高斯 PSF 模拟封装/盖板/镜头溢光
4. **PRESENT**（输出分辨率 → `panelT`）：盖板折射视差、SMD 三芯片几何、装配误差、Mura、模组拼缝、视角、Bloom 合成与色域回转，只输出线性 HDR 面板光
5. **GLASS / 3D PBR**（输出分辨率 → 画布或 `viewT`）：`2d` 模式为完整 2D 解析盖板玻璃层（折射/吸收/菲涅尔反射/双面重影/AG 雾度/表面瑕疵/边缘倒角）；`pbr3d` 模式先以 0.85× / 1.0× / 1.25× 视口渲染 3D 玻璃壳体 + 面板背板并 Blit，最后统一做曝光、色调映射与 gamma
6. **CAM**（可选）：采样 `viewT`，完成拍屏模式下的 AE/AWB、滚动 PWM 条带、电源纹波、色度抽样与眩光

动态状态在 CPU 侧维护（`modsX×modsY` 模组热场、电源负载/压降、扫频相位、烧屏缓冲、相机 ISP），只在物理事件需要时重绘（行扫描、BCM、拍屏、闪烁、热漂、纹波、拖尾等），静态画面不会持续占用 GPU。

## 工程化与回归保护

- `npm test`：103 个单元测试（14 个测试文件），覆盖硬件默认值/钳制/URL 参数（含 `res` 与玻璃分项）、多分辨率常量/校验/预设、1-bit 字体阈值与裁剪坐标、SceneBuffer 绘制与缩放、演示场景多分辨率适配、着色器关键回归点与分辨率 uniform、独立 GLASS Pass 契约与方向空间环境反射契约、Equirectangular 环境贴图 / 性能档位的 Web+Godot 双端契约、3D PBR 收边盖板几何/相机/shader/API 与 Godot 源码 parity、3D 拖拽绑定、TouchPanel 坐标映射/多指/手势/合成输入/分辨率同步、VirtualCanvas 脏帧采样/提交/布局/分辨率切换/生命周期、行扫描连续帧防饥饿、B 站 playurl 解析与代理兜底
- `tests/glass.test.js`：验证盖板玻璃默认值/范围/URL 别名/钳制，以及 `PRESENT` 只输出线性 HDR、`GLASS` 包含全部物理阶段和 `glass=0` 直通、反射向量与方向空间环境采样契约、`CAM` 不再写死旧斜向反光
- `tests/cover3d.test.js`：验证 3D PBR 盖板 shader 的收边 frame/frit/GGX/IBL/折射/色散/吸收公式与 Godot 源码常量一致、23 环 64 点收边网格顶点/法线/面板背板几何、相机 fit 与 YXZ 轨道矩阵、`setCoverMode`/`setViewOrbit`/`orbitDrag` 钳制语义、WebGL2 深度/剔除/缩放视口/pass-5 分支接线与 TypeScript 类型
- `tests/orbitDrag.test.js`：验证 5px 拖拽阈值、累计/增量 delta 转发、多指隔离、2D 模式不触发、点按/长按拖拽标记与取消订阅
- `tests/envMap.test.js`：验证 Web 与 Godot 玻璃 shader 的 `uEnvMap` / `u_env_map` 采样公式、mip LOD、线性化增益与解析 fallback 分支一致；`LedScreen` / `VirtualCanvas` / Godot `LedScreen` / `LedVirtualCanvas` 的环境贴图 API、参数钳制、mipmap 生成与清空回退；`low / medium / high` 性能档位在双端 shader 与 API 中语义一致
- `tests/resolution.test.js`：验证 32 倍数校验、模组数上限、预设表与 `parseResolution()` 格式
- `tests/demoScenes.test.js`：验证五种预设及任意合法分辨率下三个演示场景均可绘制并填满缓冲
- `tests/touchPanel.test.js`：验证逻辑坐标换算与边界钳制、`setResolution()` 后的映射更新、主触点手势、移动取消、长按/双击时序、`inject()` 与 `dispose()` 清理
- `tests/dotFont.test.js`：锁定 **160** 阈值，防止 Windows DirectWrite 的 93/129 灰阶边缘把点阵字变粗变糊
- `tests/shaders.test.js`：锁定 `bcmGain()` 直接调用、不写成三元表达式，避免 Intel/ANGLE D3D11 下链接失败导致黑屏；同时断言着色器不再硬编码 128×256
- `npm run build`：Vite 生产构建；GitHub Actions 在 push/PR 时执行 `npm ci` + 测试 + 构建

## Godot 4.8 移植版

仓库的 [`godot/`](./godot/) 目录提供了原生 Godot 4.8+（GDScript + CanvasItem Shader）移植版，与 Web 版共享同一套 43 键硬件参数 schema、默认值、分辨率规则和预设，并补齐了全部渲染 Pass 与动态模拟：

- `LedVirtualCanvas`：逻辑分辨率 `SubViewport` 虚拟画布 + 内嵌 `LedScreen`；只需写 `draw_callback` 做 2D 绘制，或向 `get_canvas_root()` 挂载节点。
- `LedScreen`：接收任意 `Texture2D`（`ViewportTexture` / `ImageTexture` / 视频帧等），提供多分辨率 LED + 玻璃 + 拍屏物理渲染；`set_environment_map(texture, rotation_deg, gain)` / `set_environment_map_transform(...)` / `clear_environment_map()` / `get_environment_map()` 与 `set_quality("low"|"medium"|"high")` 与 Web 端同语义。
- **发布形态**：JS 版为 NPM 包（`led-physical-screen`，ESM + UMD + 类型声明），Godot 版为标准插件包 `addons/led_physical_screen/`（`plugin.cfg` + 全局类 + shader），由 `npm run pack:all` 统一生成到 `release/`。
- **3D PBR 盖板（Godot 先行、WebGL2 已同步）**：`LedGlassPBR3D`（Godot）/ `src/cover3d.js` + `src/shaders/glassPbr3d.js` + `LedScreen` 3D Pass（WebGL2）共用同一套收边几何与 PBR 着色：约 1.8% 小圆角、1.2% 窄圆角倒角、2.6% 玻璃厚度、深色哑光侧边框与 1.6% 黑色丝印/遮光边，正面/弧边/倒角/侧壁统一连续法线，斜视时不再出现厚玻璃侧壁的多道亮棱。库默认仍为 `2d`，双端 Demo 默认开启 3D；Godot 用 `set_cover_mode("pbr3d" | "2d")` / `set_view_orbit(yaw, pitch)` / `reset_view()`，Web 用 `setCoverMode('pbr3d' | '2d')` / `setViewOrbit(yaw, pitch)` / `resetView()`。Demo 中按住画面拖动（鼠标/触摸均可）或使用面板「3D 视角」滑杆旋转查看薄边与倒角高光，面板「复位」回正；Godot Demo 还支持双击回正（Web 播放页保留原有双击切换测试画面的玩法，复位通过面板按钮/API 完成）。详见 [`godot/README.md`](./godot/README.md)。
- 完整管线：行扫描揭露（`driverDelay` 斜切）→ 烧屏累积 → EMIT（PWM/BCM/打散、缺陷、公差、二维热场 RC+扩散、IR 压降/纹波、热点老化、响应拖尾）→ 4 级 HDR Bloom → PRESENT（三芯片灯珠、装配、Mura、视角、邻格串扰、4 级 Bloom）→ GLASS（盖板/自然光/AG 雾度）→ 可选 CAM 拍屏 ISP。
- 运行 Demo：用 Godot 4.8 打开 `godot/project.godot`，或执行 `godot --path godot`；逻辑测试 `godot --headless --path godot --script res://tests/smoke_test.gd`，OpenGL 渲染测试 `godot --path godot --rendering-driver opengl3 --script res://tests/render_test.gd`。
- API、参数支持表、测试与实现差异见 [`godot/README.md`](./godot/README.md)。

![Godot demo：默认加载全景环境贴图反射](./docs/godot-preview.png)

![解析式环境 vs 全景环境贴图 vs 全景贴图 + 拍屏模式](docs/env-map-comparison.png)

## 许可证

本项目采用 **MIT + NO CLAUDE License (MITNC-1.0)**，协议来源：[the-shop/mitnc](https://github.com/the-shop/mitnc)，完整文本见 [`LICENSE`](./LICENSE)。

> 说明：MITNC-1.0 是在 MIT 基础上排除 Anthropic, PBC 及其关联方的 source-available 许可证，并非 OSI 定义的开源许可证。SPDX 标识符为 `LicenseRef-MITNC-1.0`。

内嵌的 10px/12px 点阵字体子集来自 [Ark Pixel Font / 方舟像素字体](https://github.com/TakWolf/ark-pixel-font)，按 **SIL Open Font License 1.1** 授权，详见 [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md) 与 [`licenses/Ark-Pixel-OFL-1.1.txt`](./licenses/Ark-Pixel-OFL-1.1.txt)。该字体许可证独立于本项目许可证，不会被 MITNC-1.0 覆盖。