/**
 * 通用键值存档。
 *
 * 运行时按顺序选择后端：
 * 1. 微信小游戏 / 小程序环境下的 `wx.getStorageSync` / `wx.setStorageSync`；
 * 2. 浏览器下的 `localStorage`（值以 JSON 字符串存放）；
 * 3. 两者都不可用时静默降级，读永远拿到调用方给的默认值，写无效。
 *
 * 本模块不认任何字段名：键名与值的结构完全由调用方定义。
 */

/**
 * 取当前可用的微信存储 API。
 * @returns {object|null} 存在全局 `wx` 时返回它，否则返回 null。
 */
function storageApi() {
  return typeof wx !== "undefined" ? wx : null;
}

/**
 * 读取一个键对应的值。
 * @param {string} key 存档键，由调用方定义。
 * @param {*} fallback 读不到、值为空或读取抛错时原样返回的默认值。
 * @returns {*} 存档值；任何失败路径都返回 `fallback`，不会抛异常。
 */
export function readValue(key, fallback) {
  try {
    const api = storageApi();
    if (api) {
      const value = api.getStorageSync(key);
      if (value === "" || value === undefined || value === null) return fallback;
      return value;
    }
    const raw = globalThis.localStorage?.getItem(key);
    if (raw === null || raw === undefined) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/**
 * 写入一个键值。
 * @param {string} key 存档键，由调用方定义。
 * @param {*} value 任意可被存储结构接收的值；浏览器下需要能 JSON 序列化。
 * @returns {void} 存储不可用或写入失败时静默忽略，不影响调用方流程。
 */
export function writeValue(key, value) {
  try {
    const api = storageApi();
    if (api) api.setStorageSync(key, value);
    else globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // 存储不可用时调用方照常运行，只是不保留数据。
  }
}
