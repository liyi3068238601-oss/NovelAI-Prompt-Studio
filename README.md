# NovelAI Prompt Studio

本地运行的中英提示词工作台，支持 N4.5 和 N5。输入半个英文单词或中文关键词即可补全标签。可以单独编辑正负提示词和多角色卡，浏览灵感胶囊，预览三套随机方案，再把选中的提示词复制到绘图工具。

工作台只处理文本。日常运行无须联网、登录或配置 API，生成图片的操作留在绘图工具中。

## 快速开始

需要 Python 3.12，运行时只用标准库。首次使用在仓库根目录执行以下命令。

```sh
python -B -X utf8 tools/prepare_classic.py
python -B -X utf8 tools/public_catalog.py
python -B -X utf8 tools/studio_server.py
```

第一步从 LFN 锁定提交获取随机词表并校验 SHA-256。已有对应文件时可离线执行 `python -B -X utf8 tools/prepare_classic.py --source path/to/nai_official_random_wordlists.json`。第二步创建本地示例数据库，仅在全新目录执行一次，不会覆盖已有数据库。已有完整工作台的用户可以直接启动，无须重建词库。

之后在 Windows 上双击 [启动提示词工作台.cmd](启动提示词工作台.cmd) 即可。服务只监听本机的 [工作台](http://127.0.0.1:18749/) 和 [独立词库](http://127.0.0.1:18749/library)，空闲 30 分钟后自动退出。可用 `--port 18751 --no-browser` 在独立端口启动测试实例。

**公开版数据范围**　仓库提供 4,121 条已分类的 Langbai 灵感胶囊记录、补充角色以及按模型区分的原创示例组合。公开版用于开发、体验和验证三层检索。私人词表、个人法典、下载的原始随机词表和构建后的数据库均不随仓库分发。完整本地库仍可沿用原路径和校验规则。部分词表含成人向文字。

## 写词与固定标签

- 在「描述画面」或「排除内容」输入 `流萤` 或 `backl`。用方向键选择，Tab 或回车插入，Esc 收起。切换 Tag 视图可拖动排序，Alt 加滚轮调权重。
- 在「固定词」中保存角色、画师串或固定排除内容。绿色锁表示固定正面词，紫红色锁表示固定负面词。点击锁即可修改。文本与 Tag 模式都会显示固定词，重抽和清空只影响可编辑部分。
- 在「词库」浏览基础标签、完整组合和法典原文。模型决定选用的组合分册。复制可以选择当前正面、负面、两段或全部角色。
- Ctrl + Z 撤销，Ctrl + Shift + Z 重做，Ctrl + S 保存方案。编辑框的时钟可对照最近 60 秒的修改。草稿、方案、收藏、最近 45 条历史与随机配置保存在当前浏览器的站点数据中。更换浏览器或端口会使用独立记录。

## 四种随机模式

| 模式 | 点击骰子或按 Alt + R 后的行为 |
| --- | --- |
| LFN 网页版 | 默认模式。沿用 legacyAnime 的 39 组词表、抽取顺序和随机强调，替换主正面。 |
| LFN 启动器 | 按 characterPrompts 抽取全局描述并重建角色卡。 |
| 三层词库增强 | 分组判断参与开关和概率，按当前模型从基础词、完整组合和法典节选中选择。保留负面和角色卡。 |
| 自定义 | 配置自选候选、锁定组、排除词和概率。支持单组重抽，随机段接在手写词后。 |

### 三层词库增强

选择增强模式，打开「设置分类与概率」。22 个分类均可独立勾选，概率可通过滑块或数字框设置为 0–100%。0% 跳过，100% 在存在兼容候选时必抽。保护规则和固定词优先。组合保留完整权重，冲突项按整段筛选。每类概率控制该类的抽取机会，不代表某个英文单词在最终文本中的频率。

**角色保护** 默认开启。固定 `firefly (honkai: star rail)` 后，通常补入 `1girl, solo`，跳过随机换人、发色、瞳色、发长、身体特征、年龄、艺术风格和年代。发型默认关闭，可单独开启。显式人数和 `no humans` 优先。工作台参考固定正面词、已启用角色卡和本地角色词典，未知性别不作猜测。自创的 `名字 (作品)` 写法可能被识别为角色。

**画面关联** 默认开启。可以自动选择场景，也可以指定海边、咖啡馆、雪景等主题。固定场景优先于主题选择。关闭「场景」后不再额外抽取场景，已有的固定场景仍可影响其他分类。系统通过本地规则为相关候选加权并排除常见冲突，例如夜景避免阳光、近景减少全身动作。规则无法覆盖所有语义。两种 LFN 原版模式独立运行，不套用增强保护规则。

## 开发与检查

- [studio/app.js](studio/app.js) 管理编辑、随机配置和浏览器保存。[composer.js](studio/composer.js) 控制概率和组合，[identity.js](studio/identity.js) 识别角色，[scenes.js](studio/scenes.js) 处理场景关联。
- [studio_server.py](tools/studio_server.py) 提供回环 HTTP 服务。[studio_queries.py](tools/studio_queries.py) 只读查询 SQLite，[studio_pools.py](tools/studio_pools.py) 按模型构建候选。
- 初始化后使用 Node.js 22.7 或更新版本运行离线回归。最后一项需要启动本地工作台。

```sh
node tools/verify_web.mjs
node tools/verify_classic.mjs
node tools/verify_identity.mjs
node tools/verify_scenes.mjs
node tools/verify_composer.mjs
python -B -X utf8 tools/verify_studio.py
```

## 来源与声明

本项目为非官方工具。LFN 随机逻辑、原版词表的来源和差异见 [来源说明](sources/lfn/classic-notices.md) 与 [LFN MIT 许可](sources/lfn/LICENSE)。[灵感胶囊](sources/langbai/capsules.csv) 整理自 [Langbai 的 novelai-image-desktop](https://github.com/2786886095/novelai-image-desktop/tree/ca45dd8e177c947259428a93577fca04d28b117c)，附 [Langbai MIT 许可](sources/langbai/LICENSE)。第三方数据和商标的权利归相应权利人。
