PRAGMA foreign_keys=ON;
PRAGMA user_version=1;
CREATE TABLE documents(
 id TEXT PRIMARY KEY, source TEXT NOT NULL, member TEXT NOT NULL, edition TEXT NOT NULL,
 source_model TEXT NOT NULL, adult_book INTEGER NOT NULL, sha256 TEXT NOT NULL, total_lines INTEGER NOT NULL
);
CREATE TABLE sections(
 id INTEGER PRIMARY KEY, doc TEXT NOT NULL REFERENCES documents, parent INTEGER REFERENCES sections,
 pos INTEGER NOT NULL, title TEXT NOT NULL, depth INTEGER NOT NULL, path_json TEXT NOT NULL,
 UNIQUE(doc,pos)
);
CREATE TABLE lines(
 doc TEXT NOT NULL REFERENCES documents, pos INTEGER NOT NULL, text TEXT NOT NULL,
 section INTEGER REFERENCES sections, outline INTEGER, half_points INTEGER, highlights TEXT NOT NULL,
 PRIMARY KEY(doc,pos)
) WITHOUT ROWID;
CREATE TABLE blocks(
 id INTEGER PRIMARY KEY, doc TEXT REFERENCES documents, start INTEGER NOT NULL, end INTEGER NOT NULL,
 UNIQUE(doc,start,end), FOREIGN KEY(doc,start) REFERENCES lines, FOREIGN KEY(doc,end) REFERENCES lines
);
CREATE TABLE combinations(
 id INTEGER PRIMARY KEY, fingerprint TEXT NOT NULL UNIQUE, prompt TEXT NOT NULL
);
CREATE TABLE records(
 id INTEGER PRIMARY KEY, doc TEXT NOT NULL REFERENCES documents, section INTEGER NOT NULL REFERENCES sections,
 block_id INTEGER NOT NULL REFERENCES blocks, start INTEGER NOT NULL, end INTEGER NOT NULL,
 model TEXT NOT NULL, type TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL,
 prompt TEXT NOT NULL, combo_id INTEGER REFERENCES combinations,
 parent INTEGER REFERENCES records, slot TEXT NOT NULL, ordinal INTEGER, flag TEXT NOT NULL,
 FOREIGN KEY(doc,start) REFERENCES lines, FOREIGN KEY(doc,end) REFERENCES lines,
 CHECK(start<=end), CHECK((combo_id IS NULL)=(prompt=''))
);
CREATE TABLE glossary(
 record_id INTEGER NOT NULL REFERENCES records, seq INTEGER NOT NULL,
 pos INTEGER NOT NULL, term TEXT NOT NULL, explanation TEXT NOT NULL,
 PRIMARY KEY(record_id,seq)
) WITHOUT ROWID;
CREATE TABLE parts(
 record_id INTEGER NOT NULL REFERENCES records, seq INTEGER NOT NULL,
 pos INTEGER NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL, value TEXT NOT NULL,
 PRIMARY KEY(record_id,seq)
) WITHOUT ROWID;
CREATE TABLE previews(
 record_id INTEGER NOT NULL REFERENCES records, url TEXT NOT NULL,
 PRIMARY KEY(record_id,url)
) WITHOUT ROWID;
CREATE TABLE phrases(
 id INTEGER PRIMARY KEY, normalized TEXT UNIQUE NOT NULL, sample TEXT NOT NULL, match TEXT NOT NULL,
 base_tags TEXT NOT NULL
);
CREATE TABLE combo_phrases(
 combo_id INTEGER NOT NULL REFERENCES combinations, phrase_id INTEGER NOT NULL REFERENCES phrases,
 PRIMARY KEY(combo_id,phrase_id)
) WITHOUT ROWID;
CREATE TABLE phrase_tags(
 tag TEXT NOT NULL, phrase_id INTEGER NOT NULL REFERENCES phrases,
 PRIMARY KEY(tag,phrase_id)
) WITHOUT ROWID;
CREATE TABLE web_refs(
 url TEXT PRIMARY KEY, book TEXT NOT NULL, author TEXT, version TEXT, code TEXT
);
CREATE TABLE web_tags(
 tag TEXT NOT NULL, url TEXT NOT NULL REFERENCES web_refs, PRIMARY KEY(tag,url)
) WITHOUT ROWID;
CREATE VIEW codex AS
 SELECT r.*, d.source_model,d.edition,d.adult_book,s.path_json,d.source,d.member
 FROM records r JOIN documents d ON d.id=r.doc JOIN sections s ON s.id=r.section;
CREATE VIEW outfits AS
 SELECT parent.id AS outfit_id,parent.ordinal AS outfit_no,parent.title AS outfit,
 item.ordinal AS item_no,item.slot,item.title AS item,item.prompt AS item_prompt,
 parent.prompt AS full_prompt FROM records item JOIN records parent ON parent.id=item.parent;
CREATE VIEW rollup AS
 SELECT c.id,c.prompt,count(*) AS occurrences,count(DISTINCT r.doc) AS documents,
 group_concat(DISTINCT r.model) AS models FROM combinations c JOIN records r ON c.id=r.combo_id GROUP BY c.id;
CREATE INDEX by_source ON records(doc,start);
CREATE INDEX by_combo ON records(combo_id);
CREATE INDEX by_model ON records(model,type);
CREATE INDEX by_section ON records(section);
CREATE INDEX by_parent ON records(parent,ordinal);
CREATE INDEX by_phrase ON combo_phrases(phrase_id,combo_id);
