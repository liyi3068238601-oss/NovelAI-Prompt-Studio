-- [dictionary]
CREATE TABLE entries(
    id INTEGER PRIMARY KEY, tag TEXT UNIQUE NOT NULL, prompt TEXT NOT NULL,
    zh TEXT NOT NULL, category TEXT NOT NULL, posts INTEGER NOT NULL,
    zh_source TEXT NOT NULL, note TEXT NOT NULL, nai_group TEXT NOT NULL,
    models TEXT NOT NULL, usage TEXT NOT NULL, doc TEXT NOT NULL,
    has_han INTEGER NOT NULL CHECK(has_han IN (0,1)),
    name_han INTEGER NOT NULL CHECK(name_han IN (0,1))
);
CREATE TABLE terms(
    term TEXT NOT NULL, entry_id INTEGER NOT NULL REFERENCES entries(id),
    kind INTEGER NOT NULL, variant TEXT NOT NULL, source TEXT NOT NULL
);
CREATE TABLE extra_zh(tag TEXT PRIMARY KEY, zh TEXT, term TEXT, name_han INTEGER);
-- indexes
CREATE INDEX translation_text ON extra_zh(term);
CREATE UNIQUE INDEX search_key ON terms(term,entry_id);
CREATE INDEX aliases_by_id ON terms(entry_id) WHERE kind>=2;
-- [catalog]
CREATE TABLE concepts(id INTEGER PRIMARY KEY, tag TEXT, zh TEXT, prompt TEXT,
    category TEXT, origin TEXT, posts INTEGER, char_base TEXT, norm TEXT);
CREATE TABLE groups_map(concept_id INTEGER REFERENCES concepts, topic TEXT,
    subgroup TEXT, caption TEXT, via TEXT, PRIMARY KEY(concept_id,topic,subgroup,via)) WITHOUT ROWID;
CREATE TABLE series(concept_id INTEGER REFERENCES concepts, work TEXT, work_zh TEXT,
    via TEXT, PRIMARY KEY(concept_id,work)) WITHOUT ROWID;
CREATE TABLE wiki_groups(page TEXT PRIMARY KEY,source TEXT,updated TEXT,topic TEXT,topic_zh TEXT);
CREATE TABLE wiki_tags(page TEXT REFERENCES wiki_groups,section TEXT,tag TEXT,
    concept_id INTEGER REFERENCES concepts,PRIMARY KEY(page,section,tag)) WITHOUT ROWID;
CREATE TABLE wiki_aliases(id INTEGER PRIMARY KEY,alias TEXT UNIQUE,norm TEXT,tag TEXT,
    concept_id INTEGER REFERENCES concepts);
-- indexes
CREATE VIEW facets AS SELECT c.*,g.topic,g.subgroup,g.caption,g.via FROM concepts c
    JOIN groups_map g ON c.id=g.concept_id;
CREATE INDEX exact_tag ON concepts(tag);
CREATE INDEX exact_norm ON concepts(norm);
CREATE INDEX by_caption ON groups_map(caption);
CREATE INDEX by_group ON groups_map(topic,subgroup,concept_id);
CREATE INDEX by_series ON series(work,concept_id);
CREATE INDEX wiki_by_concept ON wiki_tags(concept_id);
CREATE INDEX wiki_by_norm ON wiki_aliases(norm);
CREATE INDEX wiki_by_target ON wiki_aliases(concept_id);
-- [library]
-- No document bodies, raw lines, filenames or archive metadata.
CREATE TABLE documents(id TEXT PRIMARY KEY, edition TEXT, source_model TEXT, adult_book INTEGER);
CREATE TABLE combinations(id INTEGER PRIMARY KEY, fingerprint TEXT UNIQUE, prompt TEXT NOT NULL);
CREATE TABLE catalog_rows(
 id INTEGER PRIMARY KEY, doc TEXT REFERENCES documents, block_id INTEGER, model TEXT, type TEXT,
 title TEXT, description TEXT, combo_id INTEGER REFERENCES combinations,
 parent INTEGER REFERENCES catalog_rows, slot TEXT, ordinal INTEGER, path_json TEXT
);
CREATE TABLE segments(
 combo_id INTEGER REFERENCES combinations, seq INTEGER, kind TEXT, label TEXT, value TEXT,
 PRIMARY KEY(combo_id,seq)
) WITHOUT ROWID;
CREATE TABLE glossary(record_id INTEGER REFERENCES catalog_rows,seq INTEGER,term TEXT,explanation TEXT,
 PRIMARY KEY(record_id,seq)) WITHOUT ROWID;
CREATE TABLE previews(record_id INTEGER REFERENCES catalog_rows,url TEXT,
 PRIMARY KEY(record_id,url)) WITHOUT ROWID;
CREATE TABLE phrases(id INTEGER PRIMARY KEY, normalized TEXT UNIQUE,sample TEXT,match TEXT,base_tags TEXT);
CREATE TABLE combo_phrases(combo_id INTEGER REFERENCES combinations,phrase_id INTEGER REFERENCES phrases,
 PRIMARY KEY(combo_id,phrase_id)) WITHOUT ROWID;
CREATE TABLE phrase_tags(tag TEXT,phrase_id INTEGER REFERENCES phrases,PRIMARY KEY(tag,phrase_id)) WITHOUT ROWID;
CREATE TABLE web_refs(url TEXT PRIMARY KEY,book TEXT,author TEXT,version TEXT,code TEXT);
CREATE TABLE web_tags(tag TEXT,url TEXT REFERENCES web_refs,PRIMARY KEY(tag,url)) WITHOUT ROWID;
-- indexes
CREATE INDEX by_combo ON catalog_rows(combo_id);
CREATE INDEX by_model ON catalog_rows(model,type);
CREATE INDEX by_parent ON catalog_rows(parent,ordinal);
CREATE INDEX by_phrase ON combo_phrases(phrase_id,combo_id);
CREATE VIEW records AS
 SELECT r.*,coalesce(c.prompt,'') prompt FROM catalog_rows r LEFT JOIN combinations c ON c.id=r.combo_id;
CREATE VIEW parts AS
 SELECT r.id record_id,s.seq,s.kind,s.label,s.value FROM catalog_rows r JOIN segments s USING(combo_id);
CREATE VIEW codex AS
 SELECT r.*,d.source_model,d.edition,d.adult_book FROM records r JOIN documents d ON d.id=r.doc;
CREATE VIEW outfits AS
 SELECT parent.id AS outfit_id,parent.ordinal AS outfit_no,parent.title AS outfit,
 item.ordinal AS item_no,item.slot,item.title AS item,item.prompt AS item_prompt,
 parent.prompt AS full_prompt FROM records item JOIN records parent ON parent.id=item.parent;
CREATE VIEW rollup AS
 SELECT c.id,c.prompt,count(*) AS occurrences,count(DISTINCT r.doc) AS documents,
 group_concat(DISTINCT r.model) AS models FROM combinations c JOIN catalog_rows r ON c.id=r.combo_id GROUP BY c.id;
