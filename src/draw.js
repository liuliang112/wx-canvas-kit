/**
 * 通用 Canvas 图元：只按传入坐标生成路径，不设置颜色、线宽、字体，也不读取任何游戏状态。
 *
 * 调用方画完路径后自行 `fill()` / `stroke()`，因此同一个图元可以复用到面板、按钮、徽章等任意用途。
 */

/**
 * 生成一个圆角矩形路径（不填充、不描边，调用前会自动 `beginPath()`）。
 * 圆角半径超过短边一半时自动收敛，避免半径过大画出畸形。
 *
 * @param {object} ctx Canvas 2D 上下文。
 * @param {number} x 左上角横坐标。
 * @param {number} y 左上角纵坐标。
 * @param {number} w 宽度。
 * @param {number} h 高度。
 * @param {number} r 圆角半径。
 * @returns {void} 无返回值；参数非法时仍会生成一条空路径，不抛异常由调用方自行把控。
 */
export function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(Number(r) || 0, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}
