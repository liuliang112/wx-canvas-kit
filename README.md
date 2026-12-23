# wx-canvas-kit

一个纯 JavaScript（ESM）的小游戏通用能力库，沉淀与具体产品无关的基础设施：键值存档、激励视频闸门、短震动、开放数据域桥接、整屏底板绘制、离屏画布与图片导出、分享桥接、音频管理、Canvas 圆角矩形图元。

- **纯 JS、未加密、未混淆**：仓库里就是运行时实际执行的源码，没有任何编译产物或压缩文件。
- **不含业务逻辑**：没有关卡、数值、货币、定价、成就规则、商品定义、场景名或任何产品文案；所有业务语义都通过参数由调用方注入。
- **零依赖、零构建**：不需要 npm install，直接 `import` 源码即可；也可被 esbuild / vite 等工具在构建期打进最终包。
- **可静默降级**：在缺少 `wx` 的浏览器环境、或存储/震动/开放数据域/画布/音频不可用时，所有接口都不抛异常，只返回约定的失败值。

当前版本：**v1.1.0**（v1.0.0 的 5 个模块保持不变，新增 4 个模块，见下文「版本说明」）。

## 目录结构

```
src/storage.js       键值存档（wx 本地缓存 / localStorage）
src/reward-gate.js   激励视频闸门（能不能播 / 有没有看完）
src/haptics.js       短震动
src/open-data.js     开放数据域共享画布与消息转发
src/backdrop.js      整屏底板（纯色 / 素材铺底 / 天空渐变）
src/canvas.js        离屏画布创建与图片导出
src/share.js         分享桥接（微信 shareAppMessage / 系统分享 / 复制兜底）
src/audio.js         音频管理（资源探测、播放、背景音乐开关）
src/draw.js          Canvas 图元（圆角矩形路径）
test/kit.test.js     自测：v1.0.0 模块，用假 wx 对象覆盖关键路径
test/modules.test.js 自测：v1.1.0 模块，用假 wx / Audio / fetch 覆盖关键路径
```

## 安装与引用

本库以源码形式被引用，推荐两种方式。

1. git submodule（版本由 commit 固定）：

```bash
git submodule add <repository-url> vendor/wx-canvas-kit
git -C vendor/wx-canvas-kit checkout v1.0.0
```

```js
import { readValue, writeValue } from "./vendor/wx-canvas-kit/src/storage.js";
```

2. 直接拷贝 `src/` 目录到工程内，并记录所用版本号。

两种方式都不改变「构建期打包」的事实：库代码会和业务代码一起被构建工具打进最终产物，运行时没有任何额外加载步骤。

## 模块与接口

### src/storage.js

键值存档。后端优先级：`wx.getStorageSync` / `wx.setStorageSync` → 浏览器 `localStorage`（值按 JSON 存取）→ 静默降级。

| 导出 | 参数 | 返回 | 说明 |
| --- | --- | --- | --- |
| `readValue(key, fallback)` | `key: string`，`fallback: any` | 存档值或 `fallback` | 值为 `""` / `null` / `undefined`、键不存在、读取抛错，都返回 `fallback`，不抛异常 |
| `writeValue(key, value)` | `key: string`，`value: any` | `void` | 存储不可用或写入抛错时静默忽略 |

键名与值的结构由调用方定义，本库不认任何字段名。

### src/reward-gate.js

激励视频闸门，只回答「能不能播」与「有没有看完」；广告位 ID、场景名、提示文案、奖励发放都不在本库。

```js
import { createRewardGate } from "./vendor/wx-canvas-kit/src/reward-gate.js";

const gate = createRewardGate({
  scenes: ["default"],
  rehearse: () => false,   // 真实广告位缺失时是否走模拟播放
  timeoutMs: 30000,
  mockDelayMs: 700,
  messages: { unavailable: "ad is unavailable" }, // 只需覆盖想改的键
});

gate.configure({ default: "adunit-xxx" });
const result = await gate.play("default"); // { success: true } | { success: false, reason }
```

`createRewardGate(options)` 参数：

| 参数 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `scenes` | `string[]` | `[]` | 场景名列表，仅作为广告位配置的键 |
| `rehearse` | `(scene) => boolean` | `() => false` | 判断该场景是否允许模拟播放（真实广告位缺失时使用） |
| `timeoutMs` | `number` | `30000` | 播放超时时间（毫秒） |
| `mockDelayMs` | `number` | `700` | 模拟播放耗时（毫秒） |
| `messages` | `object` | 中性英文默认值 | 可覆盖的提示文案：`unavailable` / `notCompleted` / `timeout` / `loadFailed` |

返回对象：

| 成员 | 签名 | 说明 |
| --- | --- | --- |
| `configure` | `(ids?: Record<string, string>) => void` | 设置各场景的广告位 ID，未知键忽略，值会 `trim()` |
| `unitFor` | `(scene) => string` | 该场景实际使用的广告位 ID；场景未配置时回退到任一已配置值，都没有则返回 `""` |
| `available` | `(scene) => boolean` | 当前环境能否播放：有广告位且存在 `wx.createRewardedVideoAd`，或处于模拟播放态 |
| `rehearsing` | `(scene) => boolean` | 该场景是否处于模拟播放态 |
| `play` | `(scene) => Promise<{success, reason?, simulated?}>` | 播放一次并返回结果，Promise 只会 settle 一次 |

播放状态机：

```
未配置广告位，非模拟态 → { success: false, reason: messages.unavailable }
未配置广告位，模拟态   → 等待 mockDelayMs → { success: true, simulated: true }
已配置广告位           → load() → show() → onClose({ isEnded })
                        isEnded 为真 → { success: true }
                        isEnded 为假 → { success: false, reason: messages.notCompleted }
                        timeoutMs 内无结果   → { success: false, reason: messages.timeout }
                        load/show 抛错或拒绝 → { success: false, reason: messages.loadFailed }
```

奖励如何发放、发放多少，完全由调用方根据返回的 `success` 决定。

### src/haptics.js

| 导出 | 参数 | 返回 | 说明 |
| --- | --- | --- | --- |
| `pulse(kind = "light", options?)` | `kind`：取值沿用微信 `wx.vibrateShort` 的 `type`（`"heavy"` / `"medium"` / `"light"`）；`options.browserMs`：浏览器下的震动时长（毫秒） | `void` | 存在 `wx.vibrateShort` 时走微信；否则只有传入正数 `browserMs` 才调用 `navigator.vibrate`，不传则保持 v1.0.0 的「浏览器不震动」行为 |

### src/open-data.js

开放数据域桥接。消息协议（`type`、榜单键、排序方式）由调用方与开放数据域共同约定，本模块不解析消息内容。

| 导出 | 参数 | 返回 | 说明 |
| --- | --- | --- | --- |
| `resizeSharedCanvas(width, height)` | 目标宽高（物理像素） | 共享画布对象或 `null` | 开放数据域不可用时返回 `null` 且不抛异常 |
| `postOpenDataMessage(message)` | 任意可结构化克隆的消息体 | `boolean` | 发送成功为 `true`；上下文缺失或 `postMessage` 抛错为 `false` |

### src/backdrop.js

整屏底板绘制，只读参数、不持状态。按高度分为三个档位：素材铺底（`height < cloudLine`）、天空渐变（`cloudLine <= height < orbitLine`）、深空收敛（`height >= orbitLine`）。

```js
import { paintSceneBackdrop } from "./vendor/wx-canvas-kit/src/backdrop.js";

paintSceneBackdrop(ctx, {
  canvas,
  height: 12,
  pixelRatio: 2,
  offsetX: 0,
  offsetY: viewTop,
  scale: viewScale,
  designWidth: 390,
  designHeight: 693,
  cloudLine: 40,
  orbitLine: 200,
  style: { top: "#8fd0e5", bottom: "#dbe9df" },
  useStyleTint: () => true,
  zone: { top: "#8ec8ee", bottom: "#bfe3f6" },
});
```

| 参数 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `canvas` | `{ width, height }` | 必填 | 画布尺寸（物理像素） |
| `solidColor` | `string` | `undefined` | 传入时只填一层纯色并立即返回（不透明子页面用） |
| `artwork` | `{ width, height } \| null` | `null` | 已加载的背景素材 |
| `height` | `number` | `0` | 当前高度，用于切换档位 |
| `pixelRatio` | `number` | `1` | 设备像素比 |
| `offsetX` / `offsetY` | `number` | `0` | 逻辑坐标原点在画布上的偏移（逻辑像素） |
| `scale` | `number` | `1` | 逻辑坐标到画布坐标的缩放 |
| `designWidth` / `designHeight` | `number` | `390` / `693` | 逻辑设计尺寸 |
| `cloudLine` | `number` | `0` | 进入「云层」档位的高度阈值 |
| `orbitLine` | `number` | `Infinity` | 进入「深空」档位的高度阈值 |
| `style` | `{ top?, bottom? } \| null` | `null` | 调用方当前配色，仅使用 `top` / `bottom` |
| `useStyleTint` | `(style) => boolean` | `null` | 是否允许用 `style` 配色染天；返回 `false` 时改用 `zone` |
| `zone` | `{ top, bottom }` | `{ top: "#8ec8ee", bottom: "#bfe3f6" }` | 区域天空渐变的起止色 |

### src/canvas.js

离屏画布创建与图片导出。只调用运行环境的原生能力，不认识任何素材。

| 导出 | 参数 | 返回 | 说明 |
| --- | --- | --- | --- |
| `createCanvas(width?, height?)` | 可选的目标像素尺寸 | 画布对象或 `null` | 微信用 `wx.createCanvas()`，浏览器用 `document.createElement("canvas")`；两个环境都不可用时返回 `null`，不抛异常 |
| `exportCanvasImage(canvas, options?)` | `canvas`；`options.type`（默认 `image/png`）、`options.quality` | `Promise<string>` | 微信走 `wx.canvasToTempFilePath` 拿临时文件路径，浏览器走 `canvas.toDataURL`；失败时 resolve 为空字符串，不会 reject |

```js
import { createCanvas, exportCanvasImage } from "./vendor/wx-canvas-kit/src/canvas.js";

const canvas = createCanvas(750, 1000);
// ...用 canvas.getContext("2d") 自行绘制
const url = await exportCanvasImage(canvas); // 微信为临时文件路径，浏览器为 dataURL
```

### src/share.js

分享桥接。标题、图片与携带参数由调用方传入，本模块不生成文案。

| 导出 | 参数 | 返回 | 说明 |
| --- | --- | --- | --- |
| `shareContent({ title?, imageUrl?, query? })` | 分享内容，均可省略 | `"wechat" \| "system" \| "copy" \| "none"` | 微信端同步调用 `wx.shareAppMessage`；浏览器优先 `navigator.share`，其次复制「标题 + 当前链接」，都没有则返回 `none` |

返回的是「实际走通的通道」，提示文案由调用方按状态码自行决定。

### src/audio.js

音频管理器。资源清单、路径、音量、探测策略全部由调用方注入。

```js
import { createAudioKit } from "./vendor/wx-canvas-kit/src/audio.js";

const audio = createAudioKit({
  files: { click: ["click.mp3"], bgm: ["bgm.mp3"] }, // 逻辑名 → 候选文件名（按序探测）
  bgm: "bgm",
  bgmVolume: 0.6,
  basePath: "res/audio",
  fallbackLoad: ["bgm"], // 老基础库没有探测能力时仍然加载背景音乐
});

await audio.prime();
audio.play("click");
audio.startBgm();
```

`createAudioKit(options)` 参数：

| 参数 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `files` | `Record<string, string[]\|string>` | `{}` | 逻辑名到候选文件名的映射，按顺序探测并命中第一个存在的文件 |
| `bgm` | `string` | `""` | 背景音乐的逻辑名；空字符串表示不管理背景音乐 |
| `bgmVolume` | `number` | `1` | 背景音乐音量；音效音量保持播放器默认值 |
| `basePath` | `string` | `""` | 默认路径解析的目录前缀 |
| `resolveUrl` | `(file, name) => string` | 基于 `basePath` 拼接 | 自定义路径解析，优先于 `basePath` |
| `enabled` | `boolean` | `true` | 初始是否允许播放背景音乐 |
| `fallbackLoad` | `string[]` | `[]` | 探测能力缺失或探测失败时仍然加载的逻辑名 |
| `probe` | `(url, name) => boolean\|Promise<boolean>` | 微信 `accessSync` / 浏览器 HEAD | 自定义资源探测 |

返回对象：

| 成员 | 签名 | 说明 |
| --- | --- | --- |
| `prime` | `() => Promise<Record<string, object\|null>>` | 预加载全部音频，就绪后补播背景音乐 |
| `play` | `(name) => void` | 播放一次音效（先停止并复位） |
| `startBgm` | `() => boolean` | 循环播放背景音乐；已在播放时不重播，返回本次是否真正发起播放 |
| `stopBgm` | `() => void` | 停止背景音乐并复位进度 |
| `setEnabled` | `(enabled) => boolean` | 切换背景音乐开关并返回最终状态 |
| `isEnabled` | `() => boolean` | 当前开关状态 |
| `clip` | `(name) => object\|null` | 取某逻辑名的播放器，便于额外控制 |

### src/draw.js

纯几何图元：只生成路径，不设置颜色、线宽、字体，也不读取游戏状态。

| 导出 | 参数 | 返回 | 说明 |
| --- | --- | --- | --- |
| `roundRectPath(ctx, x, y, w, h, r)` | Canvas 2D 上下文与矩形参数 | `void` | 生成一条闭合圆角矩形路径（内部先 `beginPath()`）；半径超过短边一半时自动收敛；调用方自行 `fill()` / `stroke()` |

## 自测

```bash
npm test        # 等价于 node --test test/*.test.js，Node 18+
```

自测不依赖任何第三方库：每个用例自己注入假的 `wx` / `localStorage` / `Audio` / `fetch`，覆盖存储读写失败、广告未配置 / 看完 / 中途退出 / 超时 / 加载失败、震动不可用与浏览器兜底、开放数据域缺失、底板纯色 / 素材 / 渐变 / 深空、离屏画布创建与导出失败、分享三条通道、音频探测与背景音乐状态机、圆角矩形路径等关键路径。

## 边界（不做什么）

- 不包含任何产品玩法、关卡、数值、货币、定价、成就、榜单字段与商品定义。
- 不定义任何业务场景名、广告位 ID、提示文案、素材名与音频文件名；这些全部由调用方传入。
- 不负责奖励发放、埋点、网络请求与账号体系。

## 版本说明

- **v1.0.0**：首批 5 个模块（`storage`、`reward-gate`、`haptics`、`open-data`、`backdrop`），对外接口如上表。
- **v1.1.0**：新增 4 个模块（`canvas`、`share`、`audio`、`draw`）；`haptics.pulse` 新增可选第二参数 `options.browserMs`。v1.0.0 的导出、签名与默认行为保持不变。
- 版本策略：`v1.x.0` 只新增模块或可选参数，`v1.x.y` 修 bug；已发布的 tag 与 release 不删除、不改写历史。
- 升级方式：在引用方更新子模块 / 拷贝目录到新版本，并在提交说明里记录所用版本号。

## 许可

未声明特定开源许可，保留所有权利；如需在其他项目中使用，请与作者联系。
