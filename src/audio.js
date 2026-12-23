/**
 * 通用音频挂载点：按候选文件名探测真实存在的资源，创建播放器，并管理背景音乐开关。
 *
 * 资源清单、路径前缀与音量全部由调用方注入；本模块不认识任何具体音频文件，
 * 也不含产品文案。所有接口在「没有音频能力」的环境里静默降级，不抛异常。
 *
 * 背景音乐状态机（避免每次点击都从头重播）：
 *
 *   关闭 --setEnabled(true)--> 开启（wanted=false）
 *   开启 --startBgm()--> 想要播放（wanted=true）
 *   想要播放 --prime() 完成/已就绪--> 正在播放（active=true）
 *   正在播放 --startBgm()--> 保持（active 不变，不重播）
 *   任意 --setEnabled(false)/stopBgm()--> 关闭并复位进度
 */

/**
 * 默认路径解析：把候选文件名拼到 basePath 后面。
 * @param {string} file 候选文件名。
 * @param {string} basePath 目录前缀，可为空。
 * @returns {string} 实际传给播放器的地址。
 */
function defaultResolveUrl(file, basePath) {
  return basePath ? `${basePath}/${file}` : file;
}

/**
 * 默认的资源探测：微信端用文件系统 `accessSync`，浏览器端用 HEAD 请求。
 * 微信端探测能力缺失或抛错时，只加载 `fallbackLoad` 里列出的音频
 * （例如确定随包发布的背景音乐），避免给缺失文件建播放器刷报错。
 *
 * @param {string} url 资源地址。
 * @param {string} name 逻辑名。
 * @param {string[]} fallbackLoad 探测不可用时仍然加载的逻辑名。
 * @returns {Promise<boolean>} 资源是否可用。
 */
async function defaultProbe(url, name, fallbackLoad) {
  const wechat = globalThis.wx;
  if (wechat) {
    try {
      const fs = wechat.getFileSystemManager?.();
      if (typeof fs?.accessSync === "function") {
        try {
          fs.accessSync(url);
          return true;
        } catch {
          return fallbackLoad.includes(name);
        }
      }
      return fallbackLoad.includes(name);
    } catch {
      // 老基础库没有文件系统接口时按「探测不可用」处理。
      return fallbackLoad.includes(name);
    }
  }
  try {
    const response = await fetch(url, { method: "HEAD" });
    return Boolean(response?.ok);
  } catch {
    return false;
  }
}

/**
 * 创建一个音频管理器。
 *
 * @param {object} [options] 配置。
 * @param {Record<string, string[]|string>} [options.files] 逻辑名到候选文件名的映射；
 *   按顺序探测，命中第一个存在的文件。没有音频时传空对象。
 * @param {string} [options.bgm=""] 背景音乐使用的逻辑名；为空表示不管理背景音乐。
 * @param {number} [options.bgmVolume=1] 背景音乐音量（0~1），音效音量保持播放器默认值。
 * @param {string} [options.basePath=""] 默认路径解析的目录前缀。
 * @param {(file: string, name: string) => string} [options.resolveUrl] 自定义路径解析，优先于 basePath。
 * @param {boolean} [options.enabled=true] 初始是否允许播放背景音乐。
 * @param {string[]} [options.fallbackLoad=[]] 探测能力缺失或探测失败时仍然加载的逻辑名。
 * @param {(url: string, name: string) => boolean|Promise<boolean>} [options.probe] 自定义探测函数。
 * @returns {object} 管理器，方法见下方各函数的 JSDoc。
 */
export function createAudioKit(options = {}) {
  const files = options.files && typeof options.files === "object" ? options.files : {};
  const bgm = typeof options.bgm === "string" ? options.bgm : "";
  const basePath = typeof options.basePath === "string" ? options.basePath : "";
  const bgmVolume = Number.isFinite(Number(options.bgmVolume)) ? Number(options.bgmVolume) : 1;
  const fallbackLoad = Array.isArray(options.fallbackLoad) ? options.fallbackLoad : [];
  const customProbe = typeof options.probe === "function" ? options.probe : null;
  const resolveUrl = typeof options.resolveUrl === "function"
    ? options.resolveUrl
    : (file) => defaultResolveUrl(file, basePath);

  const clips = {};
  let bgmEnabled = options.enabled !== false; // 玩家设置：背景音乐是否开启（通常由调用方持久化）
  let bgmWanted = false; // 设置开启，但还没拿到用户手势或音频还没就绪
  let bgmActive = false; // 播放器已收到 play()，避免每次点击都从头播

  /** 按候选文件顺序探测，返回第一个可用地址；都不可用返回空字符串。 */
  async function findUrl(name, candidates) {
    for (const file of candidates) {
      const url = resolveUrl(file, name);
      let ok = false;
      try {
        ok = customProbe ? Boolean(await customProbe(url, name)) : await defaultProbe(url, name, fallbackLoad);
      } catch {
        ok = false;
      }
      if (ok) return url;
    }
    return "";
  }

  /** 按运行环境创建播放器：微信用 InnerAudioContext，浏览器用 Audio。 */
  function makePlayer(url) {
    try {
      const createInner = globalThis.wx?.createInnerAudioContext;
      if (typeof createInner === "function") {
        const clip = createInner();
        clip.src = url;
        return clip;
      }
      if (typeof globalThis.Audio === "function") return new globalThis.Audio(url);
    } catch {
      // 播放器创建失败按「没有这段音频」处理。
    }
    return null;
  }

  /**
   * 预加载全部音频：逐个探测候选文件，命中后创建播放器；就绪后补播背景音乐。
   * @returns {Promise<Record<string, object|null>>} 逻辑名到播放器的映射（可能为空对象）。
   */
  async function prime() {
    await Promise.all(Object.entries(files).map(async ([name, candidates]) => {
      const list = Array.isArray(candidates) ? candidates : [candidates];
      const url = await findUrl(name, list);
      if (!url) return;
      clips[name] = makePlayer(url);
    }));
    if (bgmWanted) startBgm();
    return clips;
  }

  /**
   * 播放一次指定音效（会先停止并复位到开头）。
   * @param {string} name 逻辑名。
   * @returns {void} 音频不存在或播放失败时静默跳过。
   */
  function play(name) {
    const clip = clips[name];
    if (!clip) return;
    try {
      if (typeof clip.stop === "function") clip.stop();
      if ("currentTime" in clip) clip.currentTime = 0;
      const result = clip.play?.();
      if (result && typeof result.catch === "function") result.catch(() => {});
    } catch {
      // 没解锁音频或文件损坏时跳过。
    }
  }

  /**
   * 循环播放背景音乐。浏览器禁止无手势自动播放时只记下意愿，下次调用会再试。
   * @returns {boolean} 本次是否真正发起了播放。
   */
  function startBgm() {
    if (!bgmEnabled) return false;
    bgmWanted = true;
    const clip = bgm ? clips[bgm] : null;
    if (!clip || bgmActive) return false;
    try {
      clip.loop = true;
      if ("volume" in clip) clip.volume = bgmVolume;
      // 先置位再 play()：HTMLAudio 的 play() 是异步 Promise，
      // 等 resolve 再置位会让首次点击期间重复调用，音乐被反复从 0 秒重播。
      bgmActive = true;
      const result = clip.play?.();
      if (result && typeof result.catch === "function") {
        result.catch(() => { bgmActive = false; });
      }
      return true;
    } catch {
      bgmActive = false;
      return false;
    }
  }

  /**
   * 停止背景音乐并复位进度，下次开启从头开始。
   * @returns {void}
   */
  function stopBgm() {
    bgmWanted = false;
    bgmActive = false;
    const clip = bgm ? clips[bgm] : null;
    if (!clip) return;
    try {
      clip.pause?.();
      clip.stop?.();
      if ("currentTime" in clip) clip.currentTime = 0;
    } catch {
      // 播放器已释放时跳过。
    }
  }

  /**
   * 切换背景音乐开关。
   * @param {boolean} enabled 是否开启。
   * @returns {boolean} 最终状态，调用方据此写入自己的存档。
   */
  function setEnabled(enabled) {
    bgmEnabled = Boolean(enabled);
    if (bgmEnabled) startBgm();
    else stopBgm();
    return bgmEnabled;
  }

  /**
   * 读取当前背景音乐开关。
   * @returns {boolean} 是否开启。
   */
  function isEnabled() {
    return bgmEnabled;
  }

  /**
   * 取某个逻辑名的播放器，便于调用方做额外控制。
   * @param {string} name 逻辑名。
   * @returns {object|null} 播放器；不存在时返回 null。
   */
  function clip(name) {
    return clips[name] || null;
  }

  return { prime, play, startBgm, stopBgm, setEnabled, isEnabled, clip };
}
