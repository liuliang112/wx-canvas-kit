/**
 * 通用触感反馈：把强度映射到微信 `wx.vibrateShort`，不支持震动的环境静默跳过。
 */

/**
 * 触发一次短震动。
 * @param {string} [kind="light"] 震动强度，取值沿用微信 API 的 `type`（"heavy" | "medium" | "light"）。
 * @param {object} [options] 可选配置。
 * @param {number} [options.browserMs] 不在微信环境时改用浏览器 `navigator.vibrate` 的时长（毫秒）；
 *   不传或非正数则浏览器下不震动，保持与旧版本一致的行为。
 * @returns {void} 无论成功、失败还是环境不支持，都不会抛异常。
 */
export function pulse(kind = "light", options = {}) {
  const vibrate = globalThis.wx?.vibrateShort;
  if (typeof vibrate === "function") {
    try {
      vibrate({ type: kind });
    } catch {
      // 部分机型不支持短震动，忽略即可。
    }
    return;
  }
  const ms = Number(options?.browserMs);
  if (!Number.isFinite(ms) || ms <= 0) return;
  try {
    globalThis.navigator?.vibrate?.(ms);
  } catch {
    // 浏览器不支持震动时同样静默跳过。
  }
}
