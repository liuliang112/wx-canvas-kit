import assert from "node:assert/strict";
import test from "node:test";
import { paintSceneBackdrop } from "../src/backdrop.js";
import { pulse } from "../src/haptics.js";
import { postOpenDataMessage, resizeSharedCanvas } from "../src/open-data.js";
import { createRewardGate } from "../src/reward-gate.js";
import { readValue, writeValue } from "../src/storage.js";

// 每个用例都自己注入假 wx / 假 localStorage，用完删掉，避免用例之间互相影响。
function withWx(fake, run) {
  globalThis.wx = fake;
  return Promise.resolve()
    .then(run)
    .finally(() => {
      delete globalThis.wx;
    });
}

test("storage: reads and writes through a wx-like backend", () =>
  withWx({ getStorageSync: (key) => (key === "k" ? "v" : ""), setStorageSync: () => {} }, () => {
    assert.equal(readValue("k", "fallback"), "v");
    assert.equal(readValue("missing", "fallback"), "fallback");
    let written;
    globalThis.wx.setStorageSync = (key, value) => { written = { key, value }; };
    writeValue("k", 42);
    assert.deepEqual(written, { key: "k", value: 42 });
  }));

test("storage: falls back to localStorage when wx is absent", () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, value),
  };
  try {
    writeValue("obj", { a: 1 });
    assert.equal(store.get("obj"), "{\"a\":1}");
    assert.deepEqual(readValue("obj", null), { a: 1 });
    assert.equal(readValue("none", "fallback"), "fallback");
  } finally {
    delete globalThis.localStorage;
  }
});

test("storage: never throws when the backend fails", () =>
  withWx({
    getStorageSync: () => { throw new Error("boom"); },
    setStorageSync: () => { throw new Error("boom"); },
  }, () => {
    assert.equal(readValue("k", "fallback"), "fallback");
    assert.doesNotThrow(() => writeValue("k", 1));
  }));

test("haptics: forwards the strength and stays silent without support", () =>
  withWx({ vibrateShort: (options) => { globalThis.__kind = options.type; } }, () => {
    pulse("medium");
    assert.equal(globalThis.__kind, "medium");
    pulse();
    assert.equal(globalThis.__kind, "light");
    delete globalThis.__kind;
    globalThis.wx.vibrateShort = () => { throw new Error("unsupported"); };
    assert.doesNotThrow(() => pulse("heavy"));
  }));

test("haptics: no-op outside a wx runtime", () => {
  assert.equal(typeof globalThis.wx, "undefined");
  assert.doesNotThrow(() => pulse("heavy"));
});

test("open-data: resizes the shared canvas and forwards messages", () =>
  withWx({
    getOpenDataContext: () => ({
      canvas: { width: 0, height: 0 },
      postMessage: (message) => { globalThis.__message = message; },
    }),
  }, () => {
    const canvas = resizeSharedCanvas(320, 480);
    assert.deepEqual([canvas.width, canvas.height], [320, 480]);
    assert.equal(postOpenDataMessage({ type: "any" }), true);
    assert.deepEqual(globalThis.__message, { type: "any" });
    delete globalThis.__message;
  }));

test("open-data: fails closed without a context", () => {
  assert.equal(resizeSharedCanvas(10, 10), null);
  assert.equal(postOpenDataMessage({}), false);
  return withWx({ getOpenDataContext: () => { throw new Error("boom"); } }, () => {
    assert.equal(resizeSharedCanvas(10, 10), null);
    return withWx({ getOpenDataContext: () => ({ postMessage: () => { throw new Error("boom"); } }) }, () => {
      assert.equal(postOpenDataMessage({}), false);
    });
  });
});

test("reward gate: closed until an ad unit is configured", () =>
  withWx({}, async () => {
    const gate = createRewardGate({ scenes: ["default"] });
    assert.equal(gate.available("default"), false);
    assert.deepEqual(await gate.play("default"), { success: false, reason: "reward ad is unavailable" });
  }));

test("reward gate: rehearses with custom messages when no unit is configured", () =>
  withWx({}, async () => {
    const gate = createRewardGate({
      scenes: ["default"],
      rehearse: () => true,
      mockDelayMs: 1,
      messages: { unavailable: "custom-unavailable" },
    });
    assert.equal(gate.rehearsing("default"), true);
    assert.deepEqual(await gate.play("default"), { success: true, simulated: true });
  }));

test("reward gate: only a fully watched video succeeds", () =>
  withWx({
    createRewardedVideoAd: () => {
      const ad = {
        load: () => Promise.resolve(),
        show: () => { globalThis.__shown = (globalThis.__shown || 0) + 1; return Promise.resolve(); },
        onClose: (handler) => { globalThis.__close = handler; },
        offClose: () => { globalThis.__closed = true; },
      };
      return ad;
    },
  }, async () => {
    const gate = createRewardGate({ scenes: ["default"] });
    gate.configure({ default: "unit-test" });
    assert.equal(gate.unitFor("default"), "unit-test");

    const watched = gate.play("default");
    await Promise.resolve();
    globalThis.__close({ isEnded: true });
    assert.deepEqual(await watched, { success: true });

    const skipped = gate.play("default");
    await Promise.resolve();
    globalThis.__close({ isEnded: false });
    assert.deepEqual(await skipped, { success: false, reason: "the video must be watched to the end" });
    assert.equal(globalThis.__shown, 2);
    assert.equal(globalThis.__closed, true);
    delete globalThis.__shown;
    delete globalThis.__closed;
  }));

test("reward gate: times out and reports load failures", async () => {
  await withWx({
    createRewardedVideoAd: () => ({
      load: () => new Promise(() => {}),
      show: () => Promise.resolve(),
      onClose: () => {},
      offClose: () => {},
    }),
  }, async () => {
    const gate = createRewardGate({ scenes: ["default"], timeoutMs: 5 });
    gate.configure({ default: "unit-test" });
    assert.deepEqual(await gate.play("default"), { success: false, reason: "reward ad load timed out" });
  });

  await withWx({
    createRewardedVideoAd: () => ({
      load: () => Promise.reject(new Error("boom")),
      show: () => Promise.resolve(),
      onClose: () => {},
      offClose: () => {},
    }),
  }, async () => {
    const gate = createRewardGate({ scenes: ["default"] });
    gate.configure({ default: "unit-test" });
    assert.deepEqual(await gate.play("default"), { success: false, reason: "reward ad failed to load" });
  });

  await withWx({ createRewardedVideoAd: () => { throw new Error("boom"); } }, async () => {
    const gate = createRewardGate({ scenes: ["default"] });
    gate.configure({ default: "unit-test" });
    assert.deepEqual(await gate.play("default"), { success: false, reason: "reward ad is unavailable" });
  });
});

function createMockContext() {
  const calls = [];
  const ctx = {
    fillStyle: null,
    fillRect: (...args) => calls.push({ type: "fillRect", style: ctx.fillStyle, args }),
    drawImage: (...args) => calls.push({ type: "drawImage", args }),
    createLinearGradient: (...args) => {
      const stops = [];
      calls.push({ type: "gradient", args, stops });
      return { addColorStop: (offset, color) => stops.push([offset, color]) };
    },
  };
  return { ctx, calls };
}

test("backdrop: a solid color paints one full-canvas rect and returns", () => {
  const { ctx, calls } = createMockContext();
  paintSceneBackdrop(ctx, { canvas: { width: 20, height: 40 }, solidColor: "#000" });
  assert.deepEqual(calls, [{ type: "fillRect", style: "#000", args: [0, 0, 20, 40] }]);
});

test("backdrop: artwork fills the canvas below the cloud line", () => {
  const { ctx, calls } = createMockContext();
  const artwork = { width: 100, height: 200 };
  paintSceneBackdrop(ctx, {
    canvas: { width: 20, height: 40 },
    artwork,
    height: 0,
    cloudLine: 10,
    pixelRatio: 2,
    designWidth: 10,
    designHeight: 20,
  });
  assert.equal(calls.filter((call) => call.type === "drawImage").length, 1);
  assert.deepEqual(calls.find((call) => call.type === "drawImage").args, [artwork, 0, 0, 100, 200, 0, 0, 20, 40]);
  assert.equal(calls.filter((call) => call.type === "fillRect").length, 2);
});

test("backdrop: style tint can be disabled by the caller", () => {
  const style = { top: "#111111", bottom: "#222222" };
  const zone = { top: "#333333", bottom: "#444444" };
  const view = {
    canvas: { width: 20, height: 40 },
    height: 5,
    cloudLine: 10,
    orbitLine: 100,
    style,
    zone,
  };

  const tinted = createMockContext();
  paintSceneBackdrop(tinted.ctx, view);
  assert.deepEqual(tinted.calls.find((call) => call.type === "gradient").stops[0], [0, "#111111"]);

  const plain = createMockContext();
  paintSceneBackdrop(plain.ctx, { ...view, useStyleTint: () => false });
  assert.deepEqual(plain.calls.find((call) => call.type === "gradient").stops[0], [0, "#333333"]);
});

test("backdrop: deep space converges to the space color", () => {
  const { ctx, calls } = createMockContext();
  paintSceneBackdrop(ctx, {
    canvas: { width: 20, height: 40 },
    height: 200,
    cloudLine: 10,
    orbitLine: 100,
    zone: { top: "#333333", bottom: "#444444" },
  });
  assert.deepEqual(calls.find((call) => call.type === "gradient").stops.at(-1), [1, "#05070f"]);
});
