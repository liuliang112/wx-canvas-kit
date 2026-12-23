/**
 * 通用开放数据域桥接：只做共享画布尺寸调整与消息转发。
 * 消息内容（类型、榜单键、排序方式）完全由调用方定义，本模块不解析、不校验。
 */

/**
 * 取开放数据域上下文。
 * @returns {object|null} 存在 `wx.getOpenDataContext` 且调用成功时返回上下文，否则返回 null。
 */
function openDataContext() {
  try {
    return globalThis.wx?.getOpenDataContext?.() || null;
  } catch {
    return null;
  }
}

/**
 * 调整共享画布的像素尺寸。
 * @param {number} width 目标宽度（像素，非逻辑像素）。
 * @param {number} height 目标高度（像素，非逻辑像素）。
 * @returns {object|null} 调整后的共享画布；开放数据域不可用时返回 null。
 */
export function resizeSharedCanvas(width, height) {
  const canvas = openDataContext()?.canvas;
  if (!canvas) return null;
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/**
 * 向开放数据域发送一条消息。
 * @param {*} message 任意可结构化克隆的消息体，协议由调用方与开放数据域共同约定。
 * @returns {boolean} 是否发送成功；开放数据域不可用或发送抛错时返回 false。
 */
export function postOpenDataMessage(message) {
  const context = openDataContext();
  if (!context) return false;
  try {
    context.postMessage(message);
    return true;
  } catch {
    return false;
  }
}
