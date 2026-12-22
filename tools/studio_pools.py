"""经典随机增强。只读本地快照，不在工作台源码中复制个人组合。"""
from contextlib import closing
from functools import lru_cache
from hashlib import sha256
import re

if __package__:
    from .studio_queries import CAT, LIB, readonly
else:
    from studio_queries import CAT, LIB, readonly


# 按原胶囊目录选常用的独立属性。避免需要其他角色、特定道具或场地的动作。
GROUPS = {
    "outfit": ("服饰", "连衣裙 和风汉服 民族风格 风格服饰 制服"),
    "pose": ("动作姿势", "手部 手部动作 头颈姿态 站立 动作 姿势 日常行为"),
    "expression": ("表情", "情绪 情感氛围"),
    "scene": ("场景", "室内 室外 城市 自然 幻想场景 科幻场景"),
    "light": ("光影画质", "光照"),
    "camera": ("画面构图", "景别 视角 构图技法"),
}
SKIP = set("""
off-shoulder dress|lolita fashion|gothic lolita|backless dress|halter dress|slip dress|
babydoll dress|bodycon dress|kemonomimi mode|lolita|elegant|vintage|punk|goth|gothic|
tribal|kabuto|oiran attire|sailor collar|maid apron|race queen|hospital gown|train conductor|
flight attendant|marching band|altar server|kunoichi|bunny suit|swim team uniform|prisoner uniform|
holding|hug|sleeping|falling|lying|on back|on stomach|arched back|back arch|hands on thighs|
crossed arms under chest|against wall|leaning on object|wall lean|leaning on railing|
hand in pocket|hands in pockets|finger to mouth|adjusting clothes|skirt hold|claw pose|
finger gun|covering chest|holding skirt|adjusting glasses|pinky promise|covering face|
covering eyes|eating|drinking|bathing|cooking|waking up|applying makeup|cleaning|shopping|
window shopping|checking watch|gaming|stretching in bed|putting on shoes|tying shoelaces|
buttoning shirt|feeding animals|playing with pet|napping|watering plants|holding umbrella walking|
naughty face|ahegao|evil smile|drunk|seductive smile|crazy smile|taunting|menacing|sadistic|
flirty|sinister|yandere|indoors|outdoors|onsen|bathroom|locker room|sauna|casino|fitting room|
prison cell|dressing room|nightclub|bar counter|wine cellar|spa|nursery|bar|public bath|
vanity room|indoor pool|infirmary room|industrial|underworld|crypt|demon realm|underwater|
volcano|coral reef|hot spring|seabed|tide pool|dystopia|sci-fi|holodeck|underwater light|
caustics|disco lights|strobe light|feet out of frame|cropped torso|cropped legs|lower body|
extreme close-up|cut in|two shot|group shot|insert shot|detail shot|hip shot|eye close-up|
hand close-up|lips close-up|from behind|rear view|pov|first-person view|upside-down|
through window|through door|peeking view|looking up at|looking down at viewer|looking up at viewer|
isolated subject|fill the frame|empty space|midground|foreground|busy composition
""".replace("\n", "").split("|"))

# 本地来源编号，完整组合按 combo_id 去重。只取可独立使用的正面词段。
# 分享版未标注型号，两种模型共享。长套装仅供单人，避免挤占其他角色的篇幅。
SETS = (26563, 26605, 26617, 26623, 26629, 26635, 26654, 26684, 26690, 26696, 26702, 26714)
COMBOS = {
    "N4.5": {
        "outfit": (805, 808, 810, 811, 817, 818, 823, 828, 840, 843, 868, 871, 913, 927,
                   928, 931, 948, 1026, 1028, 1031, 1033, 1034, 1037, 1050, 1056),
        "pose": (3326,), "expression": (3226,), "light": (2311,),
        "scene": (4275, 4278, 4285, 4288, 4299, 4304, 4316),
    },
    "N5": {"outfit": (18275, 18276, 18278, 18281, 18282, 18283, 18290)},
}

# 部分法典原文同时包含场景、构图和人物。逐条核对范围，保留连续原文及整段
# 权重。范围是逗号分隔的 [start,stop)，不把其余角色、自然语言和说明串入提示。
EXCERPTS = {
    "N4.5": {
        "scene": ((4268, 2, 10), (4317, 4, 11), (4320, 4, 9)),
        "pose": ((1259, 0, 2), (3060, 2, 4), (3272, 4, 6)),
        "expression": ((3277, 0, 5), (1259, 4, 7)),
        "light": ((4262, 6, 15), (3292, 5, 8)),
        "camera": ((4262, 18, 21), (2300, 1, 2)),
    },
    "N5": {
        "scene": ((18302, 9, 20), (18304, 3, 5), (18317, 14, 17), (18469, 2, 7),
                  (18470, 7, 18), (18471, 10, 14), (18473, 0, 9)),
        "pose": ((18303, 1, 4), (18317, 6, 8)),
        "expression": ((18317, 8, 11), (18323, 10, 14)),
        "light": ((18470, 19, 22), (18304, 17, 19)),
        "camera": ((18303, 7, 10), (18471, 20, 23), (18304, 7, 8)),
    },
}

# 快照变更后编号可能指向别的内容。对实际会进入随机池的分组、标题和提示词
# 做完整性检查，避免新导入的未知内容沿用旧编号或旧分隔位置。
REVIEWED = {
    "tags": "0c7ab02e6f55bff11629d54fccac433a6df9eb6ae8b6d2243b0c30d118201f7d",
    "N4.5": "e1ff946101d9ea5ec7c27d2852a2ffd46864f53b347b47dcbf7ff0c0c50c1230",
    "N5": "27c582b1030617d26caa99b87c8b891a2b97276059310b8530c9d5d10891f6c3",
}


def _tags():
    with closing(readonly(CAT)) as db:
        for group, (topic, subs) in GROUPS.items():
            for sub in subs.split():
                for prompt, title in db.execute("""
                    SELECT prompt,caption FROM facets WHERE topic=? AND subgroup=?
                    AND via='Langbai' AND category IN ('胶囊词','通用','补充短语')
                    ORDER BY id""", (topic, sub)):
                    if prompt not in SKIP and re.fullmatch(r"[a-zA-Z '-]+", prompt):
                        yield group, dict(kind="tag", prompt=prompt, title=title or prompt,
                                          source="基础标签 · " + sub)


def _books(model):
    with closing(readonly(LIB)) as db:
        seen = set()
        entries = [(g, n, None) for g, ids in COMBOS[model].items() for n in ids]
        entries += [(g, n, (i, j)) for g, spans in EXCERPTS[model].items() for n, i, j in spans]
        entries += [("outfit", n, None) for n in SETS]
        for group, ident, span in entries:
            shared = ident in SETS
            row = db.execute("""
                SELECT r.title,r.prompt,c.id,c.prompt FROM codex r
                JOIN combinations c ON r.combo_id=c.id
                JOIN parts p ON p.record_id=r.id AND p.kind='base' AND p.value=r.prompt
                WHERE r.id=? AND r.doc=? AND r.type=? AND r.model=? AND r.adult_book=0
                AND NOT EXISTS (SELECT 1 FROM parts WHERE record_id=r.id
                                AND kind IN ('character','negative','character_uc','settings'))
                """, (ident, "服装" if shared else model + "_常规", "套装" if shared else "法典",
                      "未标注" if shared else model)).fetchone()
            if row is None:
                raise ValueError(f"增强库与本地法典不匹配，请核对记录 {ident}")
            title, raw, combo, prompt = row
            if span:
                prompt = ",".join(raw.split(",")[slice(*span)])
                kind, source = "codex", f"法典节选 · {model}"
            elif shared:
                prompt, kind, source = raw, "outfit", "服装分享版"
            else:
                if combo in seen:
                    continue
                seen.add(combo)
                kind, source = "combo", f"组合 · {model}"
            yield group, dict(kind=kind, prompt=prompt.rstrip(", "), title=title,
                              source=f"{source} #{ident}", id=ident)


@lru_cache(maxsize=2)
def _pools(model):
    pools = {name: {} for name in GROUPS}
    # The portable sample lives in its own schema. Never apply snapshot IDs
    # to sample rows, or silently downgrade a mismatched personal library.
    with closing(readonly(LIB)) as library, closing(readonly(CAT)) as catalog:
        versions = [db.execute("PRAGMA user_version").fetchone()[0] for db in (library, catalog)]
        if 7301 in versions:
            if versions != [7301, 7301]:
                raise ValueError("示例库与本地资料混用，请检查分类和组合作品库")
            for group, item in _tags():
                pools[group][item["prompt"]] = item
            for group, title, prompt, ident in library.execute(
                "SELECT group_id,title,prompt,id FROM demo_pools WHERE model=? ORDER BY id", (model,)
            ):
                pools[group][prompt] = dict(kind="combo", prompt=prompt, title=title,
                                            source=f"示例组合 · {model} #{ident}", id=ident)
            return {name: tuple(rows.values()) for name, rows in pools.items()}
    for key, items in (("tags", _tags()), (model, _books(model))):
        lines = []
        for group, item in items:
            lines.append(f"{group}\t{item['title']}\t{item['prompt']}")
            pools[group][item["prompt"]] = item
        if sha256("\n".join(lines).encode()).hexdigest() != REVIEWED[key]:
            raise ValueError(f"离线增强库 {key} 内容已变更，需要重新核对候选")
    return {name: tuple(rows.values()) for name, rows in pools.items()}


def handle(params):
    model = params.get("model", "N4.5")
    if model not in COMBOS:
        raise ValueError("增强随机只支持 N4.5 或 N5")
    pools = _pools(model)
    return dict(model=model, counts={g: len(rows) for g, rows in pools.items()},
                pools={g: [row.copy() for row in rows] for g, rows in pools.items()})
