/**
 * 通用触感反馈：把强度映射到微信 `wx.vibrateShort`，不支持震动的环境静默跳过。
 */

/**
 * 触发一次短震动。
 * @param {string} [kind="light"] 震动强度，取值沿用微信 API 的 `type`（"heavy" | "medium" | "light"）。
 * @returns {void} 无论成功、失败还是环境不支持，都不会抛异常。
 */
export function pulse(kind = "light") {
  const vibrate = globalThis.wx?.vibrateShort;
  if (typeof vibrate !== "function") return;
  try {
    vibrate({ type: kind });
  } catch {
    // 部分机型不支持短震动，忽略即可。
  }
}
