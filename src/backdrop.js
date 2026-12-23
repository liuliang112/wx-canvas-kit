/**
 * 通用场景底板绘制：把视口、配色与一张可选的背景素材拼成整块画布底色。
 *
 * 只读传入参数，不持任何状态；网页与微信两端共用同一套铺底规则。
 * 三个高度档位由调用方给出（`cloudLine` / `orbitLine`）：
 * - 有素材且 `height < cloudLine`：素材铺底 + 一层极淡暗色压饱和；
 * - `cloudLine <= height < orbitLine`：由 `style` 或 `zone` 的颜色构成竖向渐变；
 * - `height >= orbitLine`：底部收敛到深空色。
 * `zone` / `style` / `useStyleTint` 都只是调用方的场景契约，本模块不认识任何具体场景或素材名。
 */

/** 背景素材之上的压饱和色。 */
const ARTWORK_TINT = "rgba(7,16,24,.14)";
/** 素材铺底时的留白填充色。 */
const LETTERBOX_FILL = "#94b6db";
/** 深空段落色。 */
const SPACE_FILL = "#05070f";

/**
 * 绘制整屏底板。
 * @param {CanvasRenderingContext2D} ctx 目标绘制上下文。
 * @param {object} view 视口与配色参数。
 * @param {{width: number, height: number}} view.canvas 画布尺寸（物理像素）。
 * @param {string} [view.solidColor] 传入时只填一层纯色并立即返回（不透明子页面使用）。
 * @param {{width: number, height: number}|null} [view.artwork=null] 已加载的背景素材，需带 `width` / `height`。
 * @param {number} [view.height=0] 当前场景高度，用于在三个高度档位之间切换。
 * @param {number} [view.pixelRatio=1] 设备像素比。
 * @param {number} [view.offsetX=0] 逻辑坐标原点在画布上的横向偏移（逻辑像素）。
 * @param {number} [view.offsetY=0] 逻辑坐标原点在画布上的纵向偏移（逻辑像素）。
 * @param {number} [view.scale=1] 逻辑坐标到画布坐标的缩放。
 * @param {number} [view.designWidth=390] 逻辑设计宽度。
 * @param {number} [view.designHeight=693] 逻辑设计高度。
 * @param {number} [view.cloudLine=0] 进入「云层」档位的高度阈值。
 * @param {number} [view.orbitLine=Infinity] 进入「深空」档位的高度阈值。
 * @param {{top?: string, bottom?: string}|null} [view.style=null] 调用方当前使用的配色方案（只用 `top` / `bottom`）。
 * @param {(style: object|null) => boolean|null} [view.useStyleTint=null] 是否允许用 `style` 的配色染天；返回 `false` 表示改用 `zone`。
 * @param {{top: string, bottom: string}} [view.zone] 区域天空渐变的起止色。
 * @returns {void}
 */
export function paintSceneBackdrop(ctx, {
  canvas,
  solidColor,
  artwork = null,
  height = 0,
  pixelRatio = 1,
  offsetX = 0,
  offsetY = 0,
  scale = 1,
  designWidth = 390,
  designHeight = 693,
  cloudLine = 0,
  orbitLine = Number.POSITIVE_INFINITY,
  style = null,
  useStyleTint = null,
  zone = { top: "#8ec8ee", bottom: "#bfe3f6" },
}) {
  if (solidColor) {
    ctx.fillStyle = solidColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return;
  }

  const dpr = pixelRatio || 1;
  const destX = Math.round(offsetX * dpr);
  const destW = Math.max(1, Math.round(designWidth * scale * dpr));
  const destH = Math.max(1, Math.round((offsetY + designHeight * scale) * dpr));

  // 低空：直接用素材铺满，再用一层极淡的暗色压住饱和，避免和前景 UI 抢视觉。
  if (artwork?.width && artwork?.height && height < cloudLine) {
    ctx.fillStyle = LETTERBOX_FILL;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(artwork, 0, 0, artwork.width, artwork.height, destX, 0, destW, destH);
    ctx.fillStyle = ARTWORK_TINT;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return;
  }

  // 高空：胶囊安全区与宽高比留白原本只填一层纯色，会与下方渐变形成硬分界
  // （真机看起来就是顶部一块死黑）。这里用与天空同一组颜色铺满整块画布，
  // 视口上方先铺起始色，保证逻辑 y=0 处无缝衔接。
  const inSpace = height >= orbitLine;
  // 是否允许用 style 自带的配色染天，由调用方决定：本模块不认识任何具体色板。
  const styleTintAllowed = typeof useStyleTint === "function" ? useStyleTint(style) !== false : true;
  const usePurchasedSky = !inSpace && height < cloudLine && styleTintAllowed && Boolean(style?.top);
  const topColor = usePurchasedSky ? style?.top : zone.top;
  const bottomColor = inSpace ? SPACE_FILL : zone.bottom;
  const baseColor = usePurchasedSky ? style?.bottom : zone.bottom;
  const viewTopPx = offsetY * dpr;

  if (viewTopPx > 0) {
    ctx.fillStyle = topColor;
    ctx.fillRect(0, 0, canvas.width, viewTopPx);
  }

  const gradient = ctx.createLinearGradient(0, viewTopPx, 0, canvas.height);
  gradient.addColorStop(0, topColor);
  gradient.addColorStop(0.58, baseColor);
  gradient.addColorStop(1, bottomColor);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, viewTopPx, canvas.width, canvas.height - viewTopPx);
}
