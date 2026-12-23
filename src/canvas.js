/**
 * 通用离屏画布：在微信小游戏与浏览器里用同一种方式创建画布、导出图片。
 *
 * 本模块只调用运行环境的原生能力，不读取任何游戏状态，也不认识任何素材名。
 * 创建失败时返回 `null`，导出失败时返回空字符串，调用方无需 try/catch。
 */

/**
 * 创建一个离屏画布。
 * 微信小游戏必须用 `wx.createCanvas()`（没有 DOM）；浏览器回退到 `document.createElement("canvas")`。
 *
 * @param {number} [width] 需要的像素宽；传入正数时写入 `canvas.width`，否则沿用运行环境默认值。
 * @param {number} [height] 需要的像素高；规则同 `width`。
 * @returns {object|null} 画布对象；两个环境都不可用时返回 `null`，不抛异常。
 */
export function createCanvas(width, height) {
  let canvas = null;
  try {
    const create = globalThis.wx?.createCanvas;
    if (typeof create === "function") {
      canvas = globalThis.wx.createCanvas();
    } else if (typeof globalThis.document?.createElement === "function") {
      canvas = globalThis.document.createElement("canvas");
    }
  } catch {
    return null;
  }
  if (!canvas) return null;
  try {
    if (Number(width) > 0) canvas.width = Math.floor(Number(width));
    if (Number(height) > 0) canvas.height = Math.floor(Number(height));
  } catch {
    // 某些环境的画布尺寸只读，保持默认尺寸即可。
  }
  return canvas;
}

/**
 * 把画布导出为可分享的图片地址。
 * 微信走 `wx.canvasToTempFilePath` 得到临时文件路径；浏览器走 `canvas.toDataURL`。
 *
 * @param {object} canvas 由 `createCanvas` 或页面上的 canvas 得到的画布对象。
 * @param {object} [options] 导出参数。
 * @param {string} [options.type="image/png"] 浏览器下的 MIME 类型。
 * @param {number} [options.quality] 浏览器下的图片质量（0~1，仅对有损格式有效）。
 * @returns {Promise<string>} 图片地址；画布为空、接口缺失或导出失败时 resolve 为空字符串，不会 reject。
 */
export function exportCanvasImage(canvas, options = {}) {
  if (!canvas) return Promise.resolve("");
  const wechat = globalThis.wx;
  if (typeof wechat?.canvasToTempFilePath === "function") {
    return new Promise((resolve) => {
      try {
        wechat.canvasToTempFilePath({
          canvas,
          success: (result) => resolve(result?.tempFilePath || ""),
          fail: () => resolve(""),
        });
      } catch {
        resolve("");
      }
    });
  }
  try {
    const url = canvas.toDataURL(options.type || "image/png", options.quality);
    return Promise.resolve(typeof url === "string" ? url : "");
  } catch {
    return Promise.resolve("");
  }
}
