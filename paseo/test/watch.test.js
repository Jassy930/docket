import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { watchItems } from "../server/items";

test("事项目录暂时不存在时监听退避重开，目录出现后恢复推送", async () => {
  const root = mkdtempSync(join(tmpdir(), "docket-watch-"));
  const dir = join(root, "todo");
  const abort = new AbortController();
  let pushes = 0;
  const done = watchItems(dir, { push: async () => { pushes++; }, signal: abort.signal });
  try {
    await Bun.sleep(200);
    expect(pushes).toBe(1); // 首次推送后监听因目录不存在出错，旧代码在此抛出并结束订阅
    mkdirSync(dir);
    await Bun.sleep(2500); // 第一次退避 2 秒后重开监听
    const reopened = pushes;
    expect(reopened).toBe(2);
    writeFileSync(join(dir, "demo.md"), "- [ ] 事项\n");
    for (let i = 0; i < 20 && pushes === reopened; i++) await Bun.sleep(100);
    expect(pushes).toBeGreaterThan(reopened);
  } finally {
    abort.abort();
    await done;
    rmSync(root, { recursive: true, force: true });
  }
}, 10_000);
