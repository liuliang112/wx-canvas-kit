import assert from "node:assert/strict";
import test from "node:test";
import { createAudioKit } from "../src/audio.js";
import { createCanvas, exportCanvasImage } from "../src/canvas.js";
import { roundRectPath } from "../src/draw.js";
import { pulse } from "../src/haptics.js";
import { shareContent } from "../src/share.js";

// 每个用例自己注入假 wx / 假 Audio / 假 fetch，用完恢复，避免用例之间互相影响。
function withWx(fake, run) {
  globalThis.wx = fake;
  return Promise.resolve()
    .then(run)
    .finally(() => {
      delete globalThis.wx;
    });
}

function mockContext() {
  const calls = [];
  const ctx = new Proxy({}, {
    get(target, key) {
      if (key in target) return target[key];
      return (...args) => calls.push({ type: key, args });
    },
    set(target, key, value) {
      target[key] = value;
      return true;
    },
  });
  return { ctx, calls };
}

test("canvas: creates a wechat canvas and applies the requested size", () =>
  withWx({
    createCanvas: () => ({ width: 1, height: 1 }),
  }, () => {
    const canvas = createCanvas(320, 480);
    assert.deepEqual([canvas.width, canvas.height], [320, 480]);
    const untouched = createCanvas();
    assert.deepEqual([untouched.width, untouched.height], [1, 1]);
  }));

test("canvas: falls back to a DOM canvas and returns null without one", () => {
  assert.equal(createCanvas(), null);
  const created = [];
  globalThis.document = {
    createElement: (tag) => {
      const canvas = { tag, width: 0, height: 0 };
      created.push(canvas);
      return canvas;
    },
  };
  try {
    const canvas = createCanvas(10, 20);
    assert.equal(created.length, 1);
    assert.deepEqual([canvas.tag, canvas.width, canvas.height], ["canvas", 10, 20]);
  } finally {
    delete globalThis.document;
  }
});

test("canvas: exports through wx temp file or dataURL and fails closed", async () => {
  await withWx({
    canvasToTempFilePath: ({ success }) => success({ tempFilePath: "wxfile://tmp.png" }),
  }, async () => {
    assert.equal(await exportCanvasImage({}), "wxfile://tmp.png");
  });
  await withWx({
    canvasToTempFilePath: () => { throw new Error("boom"); },
  }, async () => {
    assert.equal(await exportCanvasImage({}), "");
  });
  const canvas = { toDataURL: () => "data:image/png;base64,xxx" };
  assert.equal(await exportCanvasImage(canvas), "data:image/png;base64,xxx");
  const broken = { toDataURL: () => { throw new Error("boom"); } };
  assert.equal(await exportCanvasImage(broken), "");
  assert.equal(await exportCanvasImage(null), "");
});

test("draw: round rect builds a closed path with a clamped radius", () => {
  const { ctx, calls } = mockContext();
  roundRectPath(ctx, 10, 20, 100, 40, 999);
  assert.equal(calls[0].type, "beginPath");
  assert.deepEqual(calls[1].args, [30, 20]);
  assert.equal(calls.filter((call) => call.type === "arcTo").length, 4);
  assert.equal(calls.at(-2).type, "arcTo");
  assert.deepEqual(calls.at(-2).args, [10, 20, 110, 20, 20]);
  assert.equal(calls.at(-1).type, "closePath");
});

// Node 的 globalThis.navigator 是只读 getter，只能用 defineProperty 临时覆盖。
function withNavigator(value, run) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { value, configurable: true, writable: true });
  return Promise.resolve()
    .then(run)
    .finally(() => {
      if (descriptor) Object.defineProperty(globalThis, "navigator", descriptor);
      else delete globalThis.navigator;
    });
}

test("share: wechat path forwards title, image and query synchronously", () =>
  withWx({
    shareAppMessage: (payload) => { globalThis.__shared = payload; },
  }, () => {
    assert.equal(shareContent({ title: "t", imageUrl: "i", query: "q" }), "wechat");
    assert.deepEqual(globalThis.__shared, { title: "t", imageUrl: "i", query: "q" });
    delete globalThis.__shared;
    globalThis.wx.shareAppMessage = () => { throw new Error("boom"); };
    assert.equal(shareContent({ title: "t" }), "none");
  }));

test("share: browser uses the system sheet, then clipboard, then fails closed", async () => {
  globalThis.location = { href: "https://example.com/game" };
  try {
    await withNavigator({ canShare: () => true, share: () => Promise.resolve() }, () => {
      assert.equal(shareContent({ title: "t" }), "system");
    });

    const copied = [];
    await withNavigator(
      { clipboard: { writeText: (text) => { copied.push(text); return Promise.resolve(); } } },
      () => {
        assert.equal(shareContent({ title: "t" }), "copy");
        assert.deepEqual(copied, ["t https://example.com/game"]);
      },
    );

    await withNavigator(undefined, () => {
      assert.equal(shareContent({ title: "t" }), "none");
    });
  } finally {
    delete globalThis.location;
  }
});

function fakeBrowserAudio(created) {
  return class FakeAudio {
    constructor(src) {
      this.src = src;
      this.loop = false;
      this.volume = 1;
      this.currentTime = 12;
      this.plays = 0;
      this.pauses = 0;
      created.push(this);
    }
    play() { this.plays += 1; return Promise.resolve(); }
    pause() { this.pauses += 1; }
  };
}

test("audio: probes existing files, loops bgm without restarting, resets on disable", async () => {
  const originalAudio = globalThis.Audio;
  const originalFetch = globalThis.fetch;
  const created = [];
  const probed = [];
  globalThis.fetch = async (url) => {
    probed.push(url);
    return { ok: url.includes("bgm") || url.includes("click") };
  };
  globalThis.Audio = fakeBrowserAudio(created);
  try {
    const kit = createAudioKit({
      files: { click: ["click.mp3"], bite: ["bite.mp3"], bgm: ["bgm.mp3"] },
      bgm: "bgm",
      basePath: "res/audio",
      bgmVolume: 0.42,
      fallbackLoad: ["bgm"],
    });
    await kit.prime();
    assert.deepEqual(
      created.map((clip) => clip.src).sort(),
      ["res/audio/bgm.mp3", "res/audio/click.mp3"],
    );
    assert.ok(probed.includes("res/audio/bite.mp3"), "缺失的候选文件也探测过");
    assert.equal(kit.isEnabled(), true, "默认开启");

    const bgm = created.find((clip) => clip.src.endsWith("bgm.mp3"));
    assert.equal(kit.startBgm(), true);
    assert.equal(bgm.loop, true);
    assert.equal(bgm.volume, 0.42);
    assert.equal(bgm.plays, 1);
    kit.startBgm();
    assert.equal(bgm.plays, 1, "重复手势不从头重播");

    assert.equal(kit.setEnabled(false), false);
    assert.ok(bgm.pauses >= 1);
    assert.equal(bgm.currentTime, 0, "关闭后进度复位");
    assert.equal(kit.startBgm(), false, "关闭状态不再启动");

    assert.equal(kit.setEnabled(true), true);
    assert.equal(bgm.plays, 2, "重新开启后从头播放");
    assert.equal(kit.clip("bite"), null);
    kit.play("click");
    assert.equal(created.find((clip) => clip.src.endsWith("click.mp3")).plays, 1);
    kit.play("missing");
    kit.stopBgm();
    assert.equal(bgm.currentTime, 0);
  } finally {
    globalThis.Audio = originalAudio;
    globalThis.fetch = originalFetch;
  }
});

test("audio: wechat only builds players for files that really exist", () =>
  withWx({
    getFileSystemManager: () => ({
      accessSync(path) { if (!path.endsWith("bgm.mp3")) throw new Error("not found"); },
    }),
    createInnerAudioContext: () => {
      const clip = { src: "", loop: false, volume: 1, play: () => {}, stop: () => {}, pause: () => {} };
      globalThis.__clips = globalThis.__clips || [];
      globalThis.__clips.push(clip);
      return clip;
    },
  }, async () => {
    const kit = createAudioKit({
      files: { bite: ["bite.mp3"], bgm: ["bgm.mp3"] },
      bgm: "bgm",
      resolveUrl: (file) => `res/audio/${file}`,
      fallbackLoad: ["bgm"],
    });
    await kit.prime();
    assert.equal(globalThis.__clips.length, 1);
    assert.equal(globalThis.__clips[0].src, "res/audio/bgm.mp3");
    delete globalThis.__clips;
  }));

test("audio: wechat keeps bgm when the file probe API is missing or throwing", async () => {
  const createClip = () => {
    const clip = { src: "", loop: false, volume: 1, play: () => {}, stop: () => {}, pause: () => {} };
    globalThis.__clips = globalThis.__clips || [];
    globalThis.__clips.push(clip);
    return clip;
  };
  await withWx({ createInnerAudioContext: createClip }, async () => {
    const kit = createAudioKit({ files: { bgm: ["bgm.mp3"], bite: ["bite.mp3"] }, bgm: "bgm", fallbackLoad: ["bgm"] });
    await kit.prime();
    assert.equal(globalThis.__clips.length, 1);
    delete globalThis.__clips;
  });
  await withWx({
    getFileSystemManager: () => { throw new Error("boom"); },
    createInnerAudioContext: createClip,
  }, async () => {
    const kit = createAudioKit({ files: { bgm: ["bgm.mp3"] }, bgm: "bgm", fallbackLoad: ["bgm"] });
    await kit.prime();
    assert.equal(globalThis.__clips.length, 1);
    delete globalThis.__clips;
  });
});

test("audio: custom probe and resolveUrl override the defaults", async () => {
  const originalAudio = globalThis.Audio;
  const created = [];
  globalThis.Audio = fakeBrowserAudio(created);
  globalThis.fetch = async () => { throw new Error("must not be called"); };
  try {
    const kit = createAudioKit({
      files: { bgm: ["a.mp3", "b.mp3"] },
      bgm: "bgm",
      resolveUrl: (file) => `cdn/${file}`,
      probe: (url) => url.endsWith("b.mp3"),
    });
    await kit.prime();
    assert.deepEqual(created.map((clip) => clip.src), ["cdn/b.mp3"]);
  } finally {
    globalThis.Audio = originalAudio;
    delete globalThis.fetch;
  }
});

test("haptics: browser fallback only vibrates when a duration is given", async () => {
  const felt = [];
  await withNavigator({ vibrate: (ms) => felt.push(ms) }, () => {
    pulse("heavy");
    assert.deepEqual(felt, [], "未传时长时保持旧行为");
    pulse("heavy", { browserMs: 40 });
    assert.deepEqual(felt, [40]);
  });
});
