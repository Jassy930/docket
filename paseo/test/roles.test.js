import { expect, test } from "bun:test";
import { leaderEn, leaderZh, wakeMessages } from "../server/generated/core.js";

for (const [lang, guide] of [["zh", leaderZh], ["en", leaderEn]]) {
  test(`每条 ${lang} 唤醒消息都指向说明中的章节`, () => {
    const headings = [...guide.matchAll(/^## (.+)$/gm)].map(match => match[1]);
    const messages = wakeMessages(lang, "Docket", "docket_comment_done");
    for (const message of Object.values(messages)) {
      const text = message("item", "note", "date", "", 0, "project");
      expect(headings).toContain(text.match(/(?:中的|See )“([^”]+)”/)?.[1]);
    }
  });
}
