#!/usr/bin/env bun
// bun bin/report.js <直接上级终端> "<汇报内容>"
import { readConfig } from "./config.js";
import { sendToAgent } from "./lead.js";
import { ui } from "../i18n.js";

const words = ui[readConfig().lang];
const [to, message, extra] = process.argv.slice(2);
if (!to || !message?.trim() || extra !== undefined) {
  console.error('Usage: bun bin/report.js <parent> "<message>"');
  process.exit(1);
}
try {
  if (to === process.env.HC_TERMINAL_ID) throw new Error(words.reportSelf);
  await sendToAgent(to, message, words);
  console.log(to);
} catch (err) {
  console.error(words.reportPending(to, err.message));
  process.exitCode = err.exitCode ?? 1;
}
