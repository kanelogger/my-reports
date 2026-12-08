const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../lib/report-pin-store.js"), "utf8");
const defaults = ["./reports/first.html", "./reports/second.html"];
const extra = "./reports/extra/";

// 每个窗口有独立脚本状态，同一来源共享 OPFS 文件和命名锁。
function origin() {
  const files = new Map();
  const locks = new Map();
  const state = { files, failClose: false };

  function directory(prefix) {
    return {
      async getDirectoryHandle(name) {
        return directory(prefix + name + "/");
      },
      async getFileHandle(name, { create = false } = {}) {
        const key = prefix + name;
        if (!files.has(key)) {
          if (!create) throw new DOMException("File not found", "NotFoundError");
          files.set(key, "");
        }
        return {
          async getFile() {
            return new File([files.get(key)], name);
          },
          async createWritable() {
            let pending;
            return {
              async write(data) { pending = await new Blob([data]).text(); },
              async close() {
                if (state.failClose) throw new DOMException("Quota exceeded", "QuotaExceededError");
                files.set(key, pending);
              },
              async abort() {},
            };
          },
        };
      },
    };
  }

  state.navigator = {
    storage: { async getDirectory() { return directory(""); } },
    locks: {
      request(name, ...args) {
        const callback = args.at(-1);
        const result = (locks.get(name) || Promise.resolve()).then(() => callback({ name }));
        locks.set(name, result.catch(() => {}));
        return result;
      },
    },
  };
  return state;
}

function openStore(navigator) {
  const context = vm.createContext({ navigator, DOMException, defaults });
  return vm.runInContext(source + "\ncreateReportPinStore(defaults)", context);
}

async function expectPins(store, pins) {
  assert.deepEqual(Array.from(await store.read()), pins);
}

test("首次读取默认置顶；取消全部后重新打开仍为空", async () => {
  const site = origin();
  const store = openStore(site.navigator);
  await expectPins(store, defaults);
  await store.setPinned(defaults[0], false);
  await store.setPinned(defaults[1], false);
  await expectPins(openStore(site.navigator), []);
});

test("两个窗口同时增删置顶保留各自的修改，重复置顶保持顺序", async () => {
  const site = origin();
  const first = openStore(site.navigator);
  const second = openStore(site.navigator);
  await Promise.all([expectPins(first, defaults), expectPins(second, defaults)]);
  await Promise.all([first.setPinned(defaults[0], false), second.setPinned(extra, true)]);
  const saved = await first.setPinned(defaults[1], true);
  assert.deepEqual(Array.from(saved), [defaults[1], extra]);
  await expectPins(openStore(site.navigator), [defaults[1], extra]);
});

test("写入关闭失败保留上次成功设置，原窗口可以重试", async () => {
  const site = origin();
  const store = openStore(site.navigator);
  await store.setPinned(extra, true);
  site.failClose = true;
  await assert.rejects(() => store.setPinned(defaults[0], false));
  await expectPins(openStore(site.navigator), [...defaults, extra]);
  site.failClose = false;
  await store.setPinned(defaults[0], false);
  await expectPins(openStore(site.navigator), [defaults[1], extra]);
});

test("损坏的置顶文件回退到默认值，下次修改可以恢复持久化", async () => {
  const site = origin();
  await openStore(site.navigator).setPinned(extra, true);
  for (const key of site.files.keys()) site.files.set(key, "{");
  const store = openStore(site.navigator);
  await expectPins(store, defaults);
  await store.setPinned(defaults[1], false);
  await expectPins(openStore(site.navigator), [defaults[0]]);
});

test("OPFS 被拒绝时读写均报告失败", async () => {
  const site = origin();
  site.navigator.storage.getDirectory = async () => {
    throw new DOMException("Storage blocked", "SecurityError");
  };
  const store = openStore(site.navigator);
  await assert.rejects(() => store.read());
  await assert.rejects(() => store.setPinned(extra, true));
});
