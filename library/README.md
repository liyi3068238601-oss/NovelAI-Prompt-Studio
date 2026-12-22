# 三层词库的换机恢复

下载完整仓库后，Windows 双击根目录的「启动提示词工作台.cmd」即可从本目录还原。恢复过程不访问网络，不依赖原件和解压口令。命令行等效操作如下。

```sh
python -B -X utf8 tools/restore_library.py
python -B -X utf8 tools/restore_library.py --check
python -B -X utf8 tools/verify_pools.py
python -B -X utf8 tools/studio_server.py
```

请为解压和索引生成预留约 1.5 GB 空闲空间。已有数据库时安装会停止，不会覆盖。再次启动无须运行恢复命令。当前目录的数据包与 [清单](manifest.json) 是一组，清单记录格式版本、各表行数、文件大小和 SHA-256。

## 包内数据

每个文件都是 XZ 压缩的 UTF-8 JSON Lines。各表以一行表名开始，后接清单指定行数的数组。字段由 [整理版结构](../tools/portable.sql) 固定，加载器只导入数据，不执行数据包中的脚本。

| 文件 | 内容 |
| --- | --- |
| core.jsonl.xz | 核心词库 344,373 个原键、译名、别名、用法、模型提示和检索词 |
| extra.jsonl.xz | 327,719 个补充原键，以及 3,124 个核心原键的补充译名 |
| catalog.jsonl.xz | 分类和胶囊、角色作品关系、标签分组和别名。共 673,601 条概念记录，对应 673,573 个不同英文键 |
| library.jsonl.xz | 去重组合、角色和权重分段、中文标题与说明、分册、术语、服装关联、短语反查与图鉴链接 |

组合按有序分段去重，来源记录指向代表组合。相同组合的多处引用保留。整理版没有原始文本行、章节正文、段落排版、原件名称、文档成员路径和相邻原文。旧版命令行的原文查询会提示当前版本并显示整理条目。

随机候选使用 [LFN 两套随机词表的本地模块](../studio/classic-data.js)、[分类筛选及分册校验](../tools/studio_pools.py)、[自定义词表](../studio/random.js) 和 [画面关联候选](../studio/scenes.js)。N4.5 使用 840 项增强候选，N5 使用 816 项。两版共用的分类标签计入各自总数。原版随机模块可用 [生成脚本](../tools/prepare_classic.py) 对照锁定的上游版本重新生成。

## 维护和重新导入

- 换机只需 [restore_library.py](../tools/restore_library.py)。[public_catalog.py](../tools/public_catalog.py) 仅用于开发小型示例，使用独立副本运行。
- 从含完整本地来源的工作台重新整理分包，可执行 `python -B -X utf8 tools/pack_library.py --output 新的空目录`。导出采用指定字段和表，须核验内容后再提交。不要公开本机 SQLite、来源文件、导入统计或原文导出。
- 原始构建工具包括 [基础库](../tools/build.py)、[分类](../tools/categories.py)、[分册和组合](../tools/import_library.py)、[服装](../tools/wardrobe.py) 与 [核验](../tools/verify_library.py)。只有开发者重新构建时才需自行准备与清单和格式匹配的本地来源。这些命令会更新本地派生库，请在独立副本操作。Windows 读取原始加密文档需要 tar.exe。
- [图鉴](../tools/quicktag_source.py)和 [Danbooru](../tools/danbooru.py) 更新工具需联网。恢复已整理的分组和关联时不运行这些工具。

## 来源

- [上游清单](../sources/manifest.json) 记录基础词条、注释和别名来源。保留 [ffdkj](../sources/ffdkj/LICENSE)、[amenorira](../sources/amenorira/LICENSE)、[LFN](../sources/lfn/LICENSE) 与 [别名表](../sources/aliases/LICENSE) 的许可文件。
- [Langbai 胶囊清单](../sources/langbai/manifest.json) 和 [代码许可](../sources/langbai/LICENSE)。补充标签整理自 [2026-11-26 简中标签包](https://github.com/2786886095/novelai-image-desktop/releases/tag/tag-packs-2026-11-26)。分组参考 [StoryAura 数据清单](../sources/storyaura/manifest.json) 与 [许可](../sources/storyaura/LICENSE)。
- 分组与别名另参考 [Danbooru](https://danbooru.donmai.us/)。图鉴关联保留 [QuickTagCloud](https://novelai.quicktagcloud.com/) 外链。组合来源包括所长个人法典、旧版标签整理与服装分享版，保留原有版本和分类。未收录图鉴图片。
- 各来源的许可范围各自独立。第三方词表、商标和原始资料的权利归各自权利人，项目代码许可不自动适用于所有数据。详见 [LFN 来源说明](../sources/lfn/classic-notices.md)。
