# LED Physical Screen

[![License: MITNC-1.0](https://img.shields.io/badge/license-MITNC--1.0-blue.svg)](./LICENSE)

用 **WebGL2** 从物理特性上模拟一块 **128×256 低分辨率 RGB LED 点阵屏**：输入是 128×256 的 8-bit RGBA 驱动缓冲（1 格 = 1 颗 SMD 三合一灯珠），输出是有真实像素颗粒、发光串扰、模组拼缝、视角衰减、电源压降、热场、老化与拍屏伪影的 LED 面板；同时提供独立的 `TouchPanel` 触摸接口，把指针事件映射成逻辑屏幕坐标和触摸手势。

本项目从单文件原型重构而来，保留原有画面与全部物理特性，并拆分为可复用引擎模块 + 演示页面 + 自动化测试。

![preview](./docs/preview.jpg)

## 特性

**物理成像管线**

- 每格一颗 SMD 三合一灯珠：横向 R / G / B 三枚独立芯片 + 黑色支架/封装，不是整格单色 RGB 方块
- HDR 线性发光场（支持 `RGBA16F` 半浮点，不支持时退回 8-bit ×4 线性存储），4 级可分离高斯 PSF Bloom
- 真实宽色域校准、逐颗灯珠/模组制造公差、32×32 模组拼缝
- 视角衰减、盖板玻璃重影、AG 防眩雾度、装配错位/旋转/高度误差、压痕 Mura 亮度场
- 拍屏模式：相机 AE/AWB、PWM 条带、滚动快门、ISP 锐化/色度抽样/眩光

**驱动与硬件非理想性**

- 驱动 IC 恒流误差、灰度曲线偏差、漏电；灰阶驱动支持普通 PWM / BCM 子场 / 打散 PWM
- 11-bit PWM 量化、PWM 频率、逐行扫描刷新与行驱动传播延迟（斜切）
- 电流/PWM/混合三种调光，低电流波长漂移
- 缺陷谱系：坏点、弱灯、常亮、闪烁、坏点簇、失效整行/整列、失效模组（**默认全部为 0**，接口可注入）
- 动态热场：4×8 模组 RC 发热 + 二维四邻域扩散 + 边缘散热 + 热点加速老化
- 供电网络：顶部汇流排 IR 压降 + 横向母线电阻 + DC-DC 电源纹波
- 灯珠响应拖尾、行列电容串扰余辉、烧屏残影累积、蓝光衰减更快的老化模型

**点阵内容与驱动缓冲**

- 128×256 RGBA 驱动缓冲；`SceneBuffer` 提供像素、矩形、位图和文本绘制
- `LedScreen.submitFrame(rgba)` 支持直接提交外部 128×256 RGBA 帧，复用现有扫描/上传流程
- 1-bit 点阵中文字体烘焙（12px / 10px），阈值 160 修正 Windows DirectWrite 灰阶抗锯齿导致的糊字
- 演示页包含三种画面：播放页、纯色测试卡、驱动/灰阶测试卡

**触摸面板接口**

- `TouchPanel` 将鼠标 / 触摸 / 手写笔 Pointer Events 映射到 128×256 逻辑像素坐标（`x/y` 整数 + `nx/ny` 归一化）
- 原始触摸事件：`touch`（`down` / `move` / `up` / `cancel`，含多指 `id` 与 `pointerType`）
- 基础手势：`tap` / `doubleTap` / `longPress`；支持 `inject()` 合成触摸用于脚本与自动化测试
- 演示页原有“双击切换画面 / 长按开关参数面板”已迁移到 `TouchPanel`，交互语义保持不变

## 快速开始

要求 Node.js ≥ 22.12（开发/构建工具链要求；运行产物只需要支持 WebGL2 的浏览器）。

```bash
npm install
npm run dev      # 启动 Vite 开发服务器
npm test         # 运行 Vitest 单元测试
npm run build    # 构建演示页到 dist/
npm run preview  # 预览 dist/
```

## 目录结构

```text
.
├── index.html                 # 演示页入口（只保留最小 DOM 骨架）
├── src/
│   ├── index.js               # 库入口（对外导出）
│   ├── index.d.ts             # TypeScript 类型声明
│   ├── constants.js           # 分辨率、模组网格、调色板、视图枚举
│   ├── hardware.js            # 硬件参数默认值、范围、URL 参数解析
│   ├── LedScreen.js           # WebGL2 物理仿真引擎（5 个渲染 Pass + 动态状态）
│   ├── shaders/
│   │   ├── vertex.js
│   │   ├── emit.js            # Pass 1: 驱动/校准/BCM/缺陷/热/电源/老化/拖尾 → HDR
│   │   ├── preprocess.js      # Pass 2–3: 高光降采样 + 4 级 PSF
│   │   ├── present.js         # Pass 4: 灯珠成像 / 装配 / Mura / 盖板 / 色调映射
│   │   └── camera.js          # Pass 5: 拍屏 + 相机 ISP
│   ├── driver/
│   │   ├── dotFont.js         # 1-bit 点阵字体烘焙
│   │   └── SceneBuffer.js     # 128×256 驱动缓冲绘制封装
│   ├── input/
│   │   └── TouchPanel.js      # 逻辑坐标映射 + 原始触摸 + tap/doubleTap/longPress
│   └── demo/
│       ├── main.js            # 演示页启动、触摸接线、requestAnimationFrame 调度
│       ├── scenes.js          # 播放页 / 纯色卡 / 驱动测试卡
│       ├── panel.js           # 硬件参数面板
│       └── styles/            # 页面样式 + 内嵌字体的 @font-face
├── tests/                     # Vitest 单元测试（硬件/字体/缓冲/着色器/触摸）
├── .github/workflows/ci.yml   # GitHub Actions：npm ci + test + build
├── docs/preview.jpg           # README 预览图
├── licenses/                  # 第三方字体许可证
├── THIRD_PARTY_NOTICES.md
└── LICENSE                    # MITNC-1.0
```

## 作为库使用

`src/index.js` 不依赖演示页 DOM，可以直接被其他 Vite/ESM 项目引用。

```js
import { LedScreen, SceneBuffer, DotFont, GW, GH } from './src/index.js';

const canvas = document.querySelector('#gl');
const led = new LedScreen(canvas, {
  exposure: 0.45,
  onHardwareChange(hw) {
    console.log('hardware changed', hw);
  },
});

const font = new DotFont();
await font.ready(); // 需先在页面中加载点阵字体 @font-face（见 fonts.css）

const scene = new SceneBuffer(led.sceneData, font);
scene.rect(0, 0, GW, GH, [10, 52, 200]);
scene.drawText('HELLO LED', 64, 128, [255, 255, 255], '12', 'center');

led.layout(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
led.presentScene(performance.now()); // 上传场景并触发行扫描调度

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
| `LedScreen` | WebGL2 物理屏引擎：`setHardware()` / `getHardware()` / `presentScene()` / `submitFrame()` / `advance()` / `maybeRender()` / `layout()` / `setExposure()` / `clearBurnIn()` / `resetHardware()` / `getState()` / `dispose()` |
| `SceneBuffer` | 包装 128×256 RGBA 驱动缓冲：`pixel()` / `rect()` / `clear()` / `copyFrom()` / `drawBitmap()` / `drawText()` |
| `TouchPanel` | 逻辑触摸面板：`on('touch' \| 'tap' \| 'doubleTap' \| 'longPress')` / `off()` / `inject()` / `dispose()` |
| `DotFont` | 浏览器端将 10px/12px 字体烘焙为 1-bit 点阵字形；`glyph()` / `textWidth()` / `ready()` |
| `DEFAULT_HARDWARE` / `HARDWARE_SPEC` | 默认硬件参数与合法范围 |
| `parseHardwareQuery()` / `applyHardwarePatch()` | URL 参数解析与参数钳制/类型归一化 |
| `GW` / `GH` / `MODS` / `VIEW` / `COLORS` | 常量 |
| `EMIT_FRAG` 等着色器源码 | 便于二次开发或移植 |

> `LedScreen` 的构造需要传入一个 `<canvas>`，且浏览器必须支持 WebGL2；`DotFont` 需要页面先加载演示字体（`src/demo/styles/fonts.css`），或自行提供相同字族名 `Led12` / `Led10` 的字体。

## 画面输入与触摸

### 画面输入

引擎只接受一种逻辑输入：**128×256 的 8-bit RGBA 帧缓冲**。

- 长度固定为 `128 * 256 * 4` 字节，行优先，索引 `(y * GW + x) * 4`
- 一个格子对应一颗 SMD 灯珠；通道范围 0~255，A 通道当前不参与发光
- 坐标原点在左上角 `(0, 0)`

三种写入方式，最终都走同一条上传/行扫描管线：

```js
// 1. 直接写驱动缓冲，再提交
const data = led.sceneData; // Uint8Array(128 * 256 * 4)
data[0] = 255; data[1] = 0; data[2] = 0; data[3] = 255;
led.presentScene(now);

// 2. 用 SceneBuffer 绘制后提交
scene.clear([10, 52, 200]);
scene.drawText('HELLO', 64, 128, [255, 255, 255], '12', 'center');
led.presentScene(now);

// 3. 提交外部生成的一整帧 RGBA（内部复制，长度不符会抛 RangeError）
const frame = new Uint8Array(128 * 256 * 4);
led.submitFrame(frame, now);
```

### 触摸 API

`TouchPanel` 只负责触摸面板层，不包含业务逻辑：

```js
import { TouchPanel, GW, GH } from './src/index.js';

const touch = new TouchPanel(canvas, {
  width: GW,
  height: GH,
  longPressMs: 520,     // 默认 520
  doubleTapMs: 340,     // 默认 340
  moveTolerance: 14,    // 默认 14（DOM 指针事件按 CSS px，inject 按逻辑像素）
});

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

## 硬件参数

所有参数都可通过 `led.setHardware({...})`、页面右侧面板（长按画面或按 `H`）或 URL 查询参数控制。默认值定义在 [`src/hardware.js`](./src/hardware.js)；**缺陷数量默认全部为 0**。

| 分组 | 参数（默认值） |
| --- | --- |
| 驱动/时序 | `pwmBits=11`、`pwmFreq=360`、`scanHz=24`、`driverIC=1`、`driverDelay=1`、`pwmMode=0`（普通 PWM / BCM / 打散）、`dimMode=1`、`brightness=1`、`tolerance=1`、`lowDrive=1`、`ghosting=1`、`responseMs=30` |
| 热/电源 | `thermal=1`、`heatTau=5.5`、`irDrop=1`、`ripple=1`、`hotAge=0` |
| 缺陷 | `deadPixels=0`、`weakPixels=0`、`stuckPixels=0`、`blinkPixels=0`、`deadClusters=0`、`deadRows=0`、`deadCols=0`、`moduleFail=0` |
| 老化/残影 | `agingHours=0`、`burnIn=0` |
| 光学/结构 | `seam=1`、`assembly=1`、`mura=1`、`bloom=1`、`viewAngle=1`、`glass=1` |
| 拍屏 | `camera=0`、`cameraStrength=1`、`isp=1` |

URL 查询参数使用兼容原型的短别名，例如：

```text
?view=2&dead=8&weak=6&scan=0&ir=0.6&ripple=1.2&pwmmode=1&camera=1&isp=0.9&exposure=0.5
```

完整别名表见 `HARDWARE_QUERY_ALIASES`（`dead/weak/stuck/blink/clusters/rows/cols/modfail/tol/seam/bloom/ghost/thermal/heattau/angle/driver/pwm/pwmfreq/scan/low/age/burn/bright/dim/camera/cam/ir/ripple/pwmmode/delay/resp/assembly/mura/glass/isp/hotage`）。

## 演示页操作

- 双击画面 / `T`：切换 播放页 → 纯色测试卡 → 驱动/灰阶测试卡（画面双击由 `TouchPanel` 的 `doubleTap` 驱动）
- `Space`：播放 / 暂停
- `C`：切换拍屏模式
- 长按画面 / `H`：打开/关闭硬件参数面板；`Esc` 关闭（画面长按由 `TouchPanel` 的 `longPress` 驱动）
- `window.__led`：调试接口，保留原型的 `getState()` / `setHardware()` / `setPos()` / `setView()` / `setExposure()` / `setCamera()` / `clearBurnIn()` / `openPanel()` 等方法

## 渲染管线

每次渲染由 5 个 Pass 组成：

1. **EMIT**（128×256，HDR）：驱动 IC 误差、PWM/BCM/打散调制、缺陷、热场与 IR 压降、老化、烧屏、响应拖尾、行串扰 → 线性发光场
2. **PRE**（64×128）：高光阈值提取 + 降采样
3. **BLUR**（64×128 → 8×16 共 4 级）：可分离高斯 PSF 模拟封装/盖板/镜头溢光
4. **PRESENT**（输出分辨率）：SMD 三芯片几何、装配误差、Mura、模组拼缝、视角、Bloom 合成、玻璃重影、色域回转与色调映射
5. **CAM**（可选）：拍屏模式下的 AE/AWB、滚动 PWM 条带、电源纹波、色度抽样与眩光

动态状态在 CPU 侧维护（4×8 模组热场、电源负载/压降、扫频相位、烧屏缓冲、相机 ISP），只在物理事件需要时重绘（行扫描、BCM、拍屏、闪烁、热漂、纹波、拖尾等），静态画面不会持续占用 GPU。

## 工程化与回归保护

- `npm test`：30 个单元测试，覆盖硬件默认值/钳制/URL 参数、1-bit 字体阈值与裁剪坐标、SceneBuffer 绘制、着色器关键回归点、TouchPanel 坐标映射/多指/手势/合成输入
- `tests/touchPanel.test.js`：验证逻辑坐标换算与边界钳制、主触点手势、移动取消、长按/双击时序、`inject()` 与 `dispose()` 清理
- `tests/dotFont.test.js`：锁定 **160** 阈值，防止 Windows DirectWrite 的 93/129 灰阶边缘把点阵字变粗变糊
- `tests/shaders.test.js`：锁定 `bcmGain()` 直接调用、不写成三元表达式，避免 Intel/ANGLE D3D11 下链接失败导致黑屏
- `npm run build`：Vite 生产构建；GitHub Actions 在 push/PR 时执行 `npm ci` + 测试 + 构建

## 许可证

本项目采用 **MIT + NO CLAUDE License (MITNC-1.0)**，协议来源：[the-shop/mitnc](https://github.com/the-shop/mitnc)，完整文本见 [`LICENSE`](./LICENSE)。

> 说明：MITNC-1.0 是在 MIT 基础上排除 Anthropic, PBC 及其关联方的 source-available 许可证，并非 OSI 定义的开源许可证。SPDX 标识符为 `LicenseRef-MITNC-1.0`。

内嵌的 10px/12px 点阵字体子集来自 [Ark Pixel Font / 方舟像素字体](https://github.com/TakWolf/ark-pixel-font)，按 **SIL Open Font License 1.1** 授权，详见 [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md) 与 [`licenses/Ark-Pixel-OFL-1.1.txt`](./licenses/Ark-Pixel-OFL-1.1.txt)。该字体许可证独立于本项目许可证，不会被 MITNC-1.0 覆盖。