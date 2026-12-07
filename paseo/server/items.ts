import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseFile } from "./generated/parser.js";

async function readTodoDir() {
  const home = homedir();
  const path = join(home, ".config", "herdr-todo", "config.json");
  try {
    const config = JSON.parse(await readFile(path, "utf8"));
    if (config === null || typeof config !== "object" || Array.isArray(config))
      throw new Error("配置应为 JSON 对象");
    if ("todoFile" in config) throw new Error("旧版 todoFile 配置需要迁移到 todoDir");
    const dir = config.todoDir ?? "todo";
    if (typeof dir !== "string" || !dir.trim()) throw new Error("todoDir 应为非空路径");
    if (dir === "~") return home;
    return dir.startsWith("~/") ? join(home, dir.slice(2)) : resolve(dirname(path), dir);
  } catch (error) {
    throw new Error(`无法读取事项配置 ${path}（${error instanceof Error ? error.message : error}）`);
  }
}

export async function readGroups() {
  const dir = await readTodoDir();
  try {
    const files = (await readdir(dir, { withFileTypes: true }))
      .filter(entry => entry.isFile() && entry.name.endsWith(".md"))
      .map(entry => entry.name)
      .sort();
    return await Promise.all(files.map(async file => {
      const text = await readFile(join(dir, file), "utf8");
      const items = parseFile(file, text).map(({ title, done, indent, flags, tags, due, agent }) => ({
        title, done, indent, tags: [...flags, ...tags], due, agent,
      }));
      return { file, items };
    }));
  } catch (error) {
    throw new Error(`无法读取事项目录 ${dir}（${error instanceof Error ? error.message : error}）`);
  }
}
