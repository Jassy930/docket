# Docket 的 Paseo 事项列表

在侧栏打开“Docket”，按 Markdown 文件查看 Herdr 清单。刷新会从 docket 数据目录读取 `config.json`，再读取事项目录中的顶层文件。默认数据目录为 `~/.config/docket`，可用 `DOCKET_HOME` 指定。与面板共用数据时，给 Paseo 服务进程设置相同的环境变量。插件只读，包含子事项和已勾选事项。

在包含 `mods/docket/` 的完整仓库中，从 `paseo/` 目录运行：

```sh
bun run build
paseo plugin install "$PWD"
```

构建从同一仓库导入 `parseFile`，生成 Paseo 0.19.1 可加载的服务端模块。修改原解析器后，重新执行 `bun run build` 和 `paseo plugin reload docket`。从 Git 的 `:paseo` 子目录安装时，Paseo 会在宿主上调用 Bun 完成构建。开发时可用 `bun install` 安装类型依赖，再运行 `bun run typecheck`。

卸载命令为 `paseo plugin remove docket`。
