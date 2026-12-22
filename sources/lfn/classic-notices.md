# LFN 经典随机的来源

网页经典模式使用 [LFN 网页词表](https://nai.lycoris-radiata.fans/data/random-wordlists.json) 的 `legacyAnime`，共 39 组 1,865 条。另一个入口 `launcher()` 使用启动器的 `characterPrompts`，共 39 组 2,456 条。两种模式都直接读取本地 ES 模块，运行时不联网。

两个数据集来自同一份 [L.F.Novel.launcher 词表](https://github.com/fuilyha56-wq/L.F.Novel.launcher/blob/3b6c08351871476fc344b8d6144f70ab7686afa9/assets/data/nai_official_random_wordlists.json)。下载时与网页词表逐字节一致，完整 JSON 的 SHA-256 为 `12d0a25ab6c0a675e2a7e9c204086cb644edff1f85f51d1e71c9a42e2bc06e23`，与[上游锁文件](https://github.com/fuilyha56-wq/L.F.Novel.launcher/blob/3b6c08351871476fc344b8d6144f70ab7686afa9/tool/random_tag_library/source_lock.json#L87-L100)相符。模块保留这两个分支的原始 groups 数组，含顺序、重复记录和条件字段。每个数组的独立哈希可运行 `node tools/verify_classic.mjs` 校验。

## 代码和数据声明

随机逻辑参考 [L.F.Novel.launcher 生成器](https://github.com/fuilyha56-wq/L.F.Novel.launcher/blob/3b6c08351871476fc344b8d6144f70ab7686afa9/lib/data/services/official_random_prompt_generator.dart) 及其[勘误](https://github.com/fuilyha56-wq/L.F.Novel.launcher/blob/3b6c08351871476fc344b8d6144f70ab7686afa9/lib/data/services/official_wordlist_errata.dart)移植。启动器代码版权归 2026 NAI Launcher Contributors，遵循同目录的 [MIT 许可](LICENSE)。

根据[上游第三方声明](https://github.com/fuilyha56-wq/L.F.Novel.launcher/blob/3b6c08351871476fc344b8d6144f70ab7686afa9/THIRD_PARTY_NOTICES.md#L93-L106)，词表数据提取自 [NovelAI 图像生成前端](https://novelai.net/image)。NovelAI 及前端内容版权归 Anlatan。上游代码的 MIT 许可不代表这些数据、商标或服务代码获得同等授权。本地未打包 NovelAI 或 LFN 的前端程序。

## 行为差异

- `classic()` 对照 [LFN 网页构建](https://nai.lycoris-radiata.fans/_next/static/chunks/28-zk1tc088gt.js) 的模块 131582。该构建的 SHA-256 为 `b376a5b6db1fe99799fe70453b23e080fcc8d688ddd449cc3f2874bd96f750d1`。网页使用完整权重区间选择人数、性别和衣物类别，词表内部使用总权重减一的区间。保留重复标签、原有顺序与 2% 的单词强调，无人场景跳过强调。生成结果以 `prompt` 为准，额外的全局和角色分组仅供本地编辑。
- `launcher()` 遵循启动器的 N4.5、N5 分栏规则，加载时应用五处词表勘误。使用 JavaScript 的随机数接口，未复现 Dart 的种子生成器。
