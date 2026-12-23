/**
 * 通用分享桥接：把「分享一次内容」这件事在微信小游戏与浏览器里统一成同一组返回值。
 *
 * 标题、图片、携带参数全部由调用方传入；本模块不生成任何文案，也不解析业务字段。
 * 返回值是状态码而不是提示文案，方便调用方决定展示什么。
 */

/**
 * 发起一次分享。
 *
 * - 微信：同步调用 `wx.shareAppMessage`（微信要求在用户点击的同步调用栈里触发，
 *   因此本函数不会先 await 再调用）。
 * - 浏览器：优先系统分享面板 `navigator.share`，不支持时复制「标题 + 当前链接」兜底。
 *
 * @param {object} [content] 分享内容。
 * @param {string} [content.title=""] 分享标题，由调用方拼好。
 * @param {string} [content.imageUrl=""] 分享图地址；仅微信端会用到。
 * @param {string} [content.query=""] 微信端分享路径携带的参数，由调用方定义。
 * @returns {"wechat"|"system"|"copy"|"none"} 实际走通的通道；全部失败时返回 `"none"`，不抛异常。
 */
export function shareContent({ title = "", imageUrl = "", query = "" } = {}) {
  const wechat = globalThis.wx;
  if (wechat) {
    try {
      if (typeof wechat.shareAppMessage === "function") {
        wechat.shareAppMessage({ title, imageUrl, query: query || "" });
        return "wechat";
      }
    } catch {
      return "none";
    }
    return "none";
  }
  // 浏览器：系统分享面板优先。
  try {
    const url = typeof globalThis.location !== "undefined" ? globalThis.location.href : "";
    if (typeof navigator !== "undefined" && navigator.canShare && navigator.share) {
      navigator.share({ title, text: title, url }).catch(() => {});
      return "system";
    }
  } catch {
    // 继续走复制兜底。
  }
  // 兜底：把标题和链接复制到剪贴板；两种复制手段都不可用时如实返回 none。
  try {
    const url = typeof globalThis.location !== "undefined" ? globalThis.location.href : "";
    const text = `${title} ${url}`.trim();
    let copied = false;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
      copied = true;
    } else if (typeof globalThis.document !== "undefined") {
      const textarea = globalThis.document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      globalThis.document.body.appendChild(textarea);
      textarea.select();
      globalThis.document.execCommand?.("copy");
      globalThis.document.body.removeChild(textarea);
      copied = true;
    }
    return copied ? "copy" : "none";
  } catch {
    return "none";
  }
}
