/**
 * 通用激励视频闸门。
 *
 * 只回答两件事：「当前场景能不能播广告」与「这次播放有没有看完」。
 * 场景名、广告位 ID、提示文案、是否为开发预览、奖励如何发放，全部由调用方决定；
 * 本模块不包含任何业务文案、广告位常量与奖励规则。
 *
 * 播放时序（返回的 Promise 只会 settle 一次）：
 * - 未配置广告位且未处于预览态 → 立即 `{ success: false, reason }`；
 * - 未配置广告位但处于预览态 → 等待 `mockDelayMs` 后 `{ success: true, simulated: true }`；
 * - 已配置广告位 → `load()` → `show()` → 等待 `onClose`：
 *   `isEnded` 为真才 `{ success: true }`，中途退出为失败；
 *   `timeoutMs` 内没有任何结果按超时失败；`load`/`show` 抛错按加载失败。
 */

/** 默认超时时间（毫秒）。 */
const DEFAULT_TIMEOUT = 30000;
/** 预览态模拟广告的默认耗时（毫秒）。 */
const DEFAULT_MOCK_DELAY = 700;

/** 默认提示文案，保持中性；调用方可用 `messages` 覆盖其中任意一条。 */
const DEFAULT_MESSAGES = {
  unavailable: "reward ad is unavailable",
  notCompleted: "the video must be watched to the end",
  timeout: "reward ad load timed out",
  loadFailed: "reward ad failed to load",
};

/**
 * 创建激励视频闸门。
 * @param {object} [options] 配置。
 * @param {string[]} [options.scenes=[]] 场景名列表，仅作为广告位配置的键。
 * @param {(scene: string) => boolean} [options.rehearse=() => false] 判断某场景是否走模拟播放（真实广告位缺失时使用）。
 * @param {number} [options.timeoutMs=30000] 播放超时时间（毫秒）。
 * @param {number} [options.mockDelayMs=700] 模拟播放的耗时（毫秒）。
 * @param {object} [options.messages] 提示文案覆盖项，键为 `unavailable` / `notCompleted` / `timeout` / `loadFailed`。
 * @returns {{
 *   configure: (ids?: Record<string, string>) => void,
 *   unitFor: (scene: string) => string,
 *   available: (scene: string) => boolean,
 *   rehearsing: (scene: string) => boolean,
 *   play: (scene: string) => Promise<{ success: boolean, reason?: string, simulated?: boolean }>,
 * }} 闸门实例。
 */
export function createRewardGate({
  scenes = [],
  rehearse = () => false,
  timeoutMs = DEFAULT_TIMEOUT,
  mockDelayMs = DEFAULT_MOCK_DELAY,
  messages = {},
} = {}) {
  const unitIds = new Map(scenes.map((scene) => [scene, ""]));
  const text = { ...DEFAULT_MESSAGES, ...messages };

  const ownUnit = (scene) => String(unitIds.get(scene) || "").trim();
  // 场景未单独配置时回退到任一已配置广告位，对应「一个广告位覆盖全部场景」的常见用法。
  const unitFor = (scene) => ownUnit(scene) || [...unitIds.values()].find((id) => id) || "";
  const rehearsing = (scene) => !unitFor(scene) && Boolean(rehearse(scene));

  const available = (scene) => {
    if (typeof wx === "undefined") return false;
    if (unitFor(scene)) return typeof wx.createRewardedVideoAd === "function";
    return rehearsing(scene);
  };

  const configure = (ids = {}) => {
    for (const scene of unitIds.keys()) {
      if (typeof ids[scene] === "string") unitIds.set(scene, ids[scene].trim());
    }
  };

  const play = (scene) => {
    if (!available(scene)) return Promise.resolve({ success: false, reason: text.unavailable });
    const unitId = unitFor(scene);
    if (!unitId) {
      return new Promise((resolve) => {
        setTimeout(() => resolve({ success: true, simulated: true }), mockDelayMs);
      });
    }

    let ad;
    try {
      ad = wx.createRewardedVideoAd({ adUnitId: unitId });
    } catch {
      return Promise.resolve({ success: false, reason: text.unavailable });
    }
    if (!ad || typeof ad.show !== "function") {
      return Promise.resolve({ success: false, reason: text.unavailable });
    }

    // 只有 isEnded 为真才算看完，中途退出不发奖励。
    return new Promise((resolve) => {
      let settled = false;
      let timer;
      let onClose;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (onClose) ad.offClose?.(onClose);
        resolve(result);
      };
      onClose = (result) => {
        finish(result?.isEnded
          ? { success: true }
          : { success: false, reason: text.notCompleted });
      };
      ad.onClose?.(onClose);
      timer = setTimeout(() => finish({ success: false, reason: text.timeout }), timeoutMs);
      Promise.resolve(ad.load?.())
        .then(() => ad.show())
        .catch(() => finish({ success: false, reason: text.loadFailed }));
    });
  };

  return { configure, unitFor, available, rehearsing, play };
}
