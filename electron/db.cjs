/**
 * KuraDocs 数据层
 * ------------------------------------------------------------
 * 使用 sql.js（SQLite 的 WebAssembly 发行版）保存“索引 + 标签 + 回收站”元数据。
 * 数据库文件位于 FilePocketData/kuradocs.db，绝不会写入被管理的原始文件目录。
 *
 * 设计取舍：
 *  - 避免 better-sqlite3 的原生模块编译，保证在任何 Windows 机器上 npm install
 *    后即可打包成便携 EXE；
 *  - 单进程桌面应用，写入频率低；使用防抖落盘 + 原子替换，足够安全；
 *  - 所有写操作都走事务，读操作返回纯对象，方便 IPC 序列化。
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SCHEMA_VERSION = 3;

const CATEGORY_COLORS = {
  主题: '#4F7CFF',
  技术: '#12A594',
  学科: '#8B5CF6',
  项目: '#F59E0B',
  状态: '#E05252',
  来源: '#64748B',
  自定义: '#EC4899',
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS files (
  id               TEXT PRIMARY KEY,
  path             TEXT NOT NULL UNIQUE,
  name             TEXT NOT NULL,
  ext              TEXT NOT NULL DEFAULT '',
  category         TEXT NOT NULL DEFAULT 'file',
  category_override TEXT,
  size             INTEGER NOT NULL DEFAULT 0,
  mtime            INTEGER NOT NULL DEFAULT 0,
  added_at         INTEGER NOT NULL,
  opened_at        INTEGER,
  content_text     TEXT NOT NULL DEFAULT '',
  summary          TEXT NOT NULL DEFAULT '',
  favorite         INTEGER NOT NULL DEFAULT 0,
  missing          INTEGER NOT NULL DEFAULT 0,
  trash_state      TEXT NOT NULL DEFAULT 'active', -- active | trashed | system
  deleted_at       INTEGER,
  ai_tagged_at     INTEGER,
  ai_summary       TEXT NOT NULL DEFAULT '',
  ai_summary_at    INTEGER,
  anomaly_kind     TEXT NOT NULL DEFAULT '',
  anomaly_reason   TEXT NOT NULL DEFAULT '',
  content_indexed_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_files_state_added ON files(trash_state, added_at DESC);
CREATE INDEX IF NOT EXISTS idx_files_state_opened ON files(trash_state, opened_at DESC);
CREATE INDEX IF NOT EXISTS idx_files_ext ON files(ext);

CREATE TABLE IF NOT EXISTS social_exclusions (
  key        TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tags (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL COLLATE NOCASE UNIQUE,
  color       TEXT NOT NULL,
  category    TEXT NOT NULL DEFAULT '主题',
  description TEXT NOT NULL DEFAULT '',
  source      TEXT NOT NULL DEFAULT 'user', -- user | heuristic | ai
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS file_tags (
  file_id    TEXT NOT NULL,
  tag_id     TEXT NOT NULL,
  source     TEXT NOT NULL DEFAULT 'manual',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (file_id, tag_id),
  FOREIGN KEY (file_id) REFERENCES files(id) ON DELETE CASCADE,
  FOREIGN KEY (tag_id)  REFERENCES tags(id)  ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_file_tags_tag ON file_tags(tag_id);

CREATE TABLE IF NOT EXISTS activity (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  type       TEXT NOT NULL,
  file_id    TEXT,
  detail     TEXT,
  created_at INTEGER NOT NULL
);
`;

function now() {
  return Date.now();
}

function safeJson(value, fallback) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

class FilePocketDatabase {
  constructor(db, filePath) {
    this.db = db;
    this.filePath = filePath;
    this._saveTimer = null;
    this._closed = false;
    this._dirty = false;
    this._onSaveError = null;
    this._saveErrorNotified = false;
  }

  setSaveErrorHandler(handler) {
    this._onSaveError = typeof handler === 'function' ? handler : null;
  }

  static async open(filePath) {
    // 延迟加载 sql.js，提升冷启动速度；把 wasm 直接读成二进制，兼容 asar 打包。
    const initSqlJs = require('sql.js');
    const sqlJsEntry = require.resolve('sql.js');
    const wasmPath = path.join(path.dirname(sqlJsEntry), 'sql-wasm.wasm');
    const SQL = await initSqlJs({ wasmBinary: fs.readFileSync(wasmPath) });

    let buffer;
    if (fs.existsSync(filePath)) {
      try {
        buffer = fs.readFileSync(filePath);
      } catch (error) {
        // 数据库损坏时保留现场，避免静默覆盖用户数据。
        const backup = `${filePath}.corrupt-${Date.now()}`;
        fs.copyFileSync(filePath, backup);
        console.error(`[db] 无法读取数据库，已备份到 ${backup}`, error);
        buffer = undefined;
      }
    }

    const raw = buffer ? new SQL.Database(buffer) : new SQL.Database();
    raw.run('PRAGMA foreign_keys = ON;');
    const instance = new FilePocketDatabase(raw, filePath);
    instance.migrate();
    instance._writeNow(true);
    return instance;
  }

  migrate() {
    this.db.exec(SCHEMA);
    const current = this.getMeta('schema_version');
    if (current && Number(current) > SCHEMA_VERSION) {
      throw new Error('数据库版本高于当前程序，请升级 KuraDocs 后再打开。');
    }

    // v1 -> v2：AI 摘要与内容异常标记。逐列检查，兼容已有数据库。
    const columns = new Set(this.all('PRAGMA table_info(files)').map((row) => row.name));
    const additions = [
      ['ai_summary', "TEXT NOT NULL DEFAULT ''"],
      ['ai_summary_at', 'INTEGER'],
      ['anomaly_kind', "TEXT NOT NULL DEFAULT ''"],
      ['anomaly_reason', "TEXT NOT NULL DEFAULT ''"],
    ];
    for (const [name, definition] of additions) {
      if (!columns.has(name)) this.db.run(`ALTER TABLE files ADD COLUMN ${name} ${definition}`);
    }

    this.setMeta('schema_version', String(SCHEMA_VERSION));
    if (!this.getMeta('created_at')) this.setMeta('created_at', String(now()));
    this._dirty = true;
  }

  all(sql, params = []) {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      const rows = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      return rows;
    } finally {
      stmt.free();
    }
  }

  one(sql, params = []) {
    return this.all(sql, params)[0] || null;
  }

  run(sql, params = []) {
    this.db.run(sql, params);
    this._dirty = true;
    this._scheduleSave();
  }

  transaction(fn) {
    this.db.run('BEGIN');
    try {
      const result = fn();
      this.db.run('COMMIT');
      this._dirty = true;
      this._scheduleSave();
      return result;
    } catch (error) {
      try {
        this.db.run('ROLLBACK');
      } catch {
        // ignore
      }
      throw error;
    }
  }

  _scheduleSave() {
    if (this._closed) return;
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this._writeNow(), 320);
    if (this._saveTimer.unref) this._saveTimer.unref();
  }

  _writeNow(throwOnError = false) {
    if (this._saveTimer) {
      clearTimeout(this._saveTimer);
      this._saveTimer = null;
    }
    if (this._closed) return true;
    let data;
    try {
      data = Buffer.from(this.db.export());
    } catch (error) {
      this._dirty = true;
      this._notifySaveError(error);
      if (throwOnError) throw error;
      return false;
    }
    if (!data.length) {
      const error = new Error('数据库导出为空，已保留原文件');
      this._dirty = true;
      this._notifySaveError(error);
      if (throwOnError) throw error;
      return false;
    }

    const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    let lastError = null;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const fd = fs.openSync(tmp, 'w');
      try {
        fs.writeFileSync(fd, data);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      // Windows 文件索引器/杀毒软件偶尔会短暂占用目标文件；重试原子替换，
      // 不再退回直接覆盖，避免写到一半损坏数据库。
      for (let attempt = 0; attempt < 6; attempt += 1) {
        try {
          fs.renameSync(tmp, this.filePath);
          this._dirty = false;
          this._saveErrorNotified = false;
          return true;
        } catch (error) {
          lastError = error;
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 90);
        }
      }
      throw lastError || new Error('数据库文件替换失败');
    } catch (error) {
      lastError = error;
      try {
        fs.rmSync(tmp, { force: true });
      } catch {
        // 临时文件留给下次清理，不覆盖原数据库。
      }
      this._dirty = true;
      this._notifySaveError(error);
      if (throwOnError) throw error;
      return false;
    }
  }

  _notifySaveError(error) {
    if (this._saveErrorNotified) return;
    this._saveErrorNotified = true;
    try {
      if (this._onSaveError) this._onSaveError(error);
    } catch {
      // 报告回调本身不能影响保存失败后的状态。
    }
  }

  // 用户修改标签/分类等操作使用该方法：写入失败必须让调用方收到错误，
  // 避免界面提示成功但磁盘上仍是旧数据。
  persist() {
    return this._writeNow(true);
  }

  flush() {
    return this._writeNow(false);
  }

  close() {
    this.flush();
    this._closed = true;
    try {
      this.db.close();
    } catch {
      // ignore
    }
  }

  getMeta(key) {
    const row = this.one('SELECT value FROM meta WHERE key = ?', [key]);
    return row ? row.value : null;
  }

  setMeta(key, value) {
    this.run('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value]);
  }

  // ---------------------------------------------------------------- files

  getFileByPath(filePath) {
    return this.one('SELECT * FROM files WHERE path = ?', [filePath]);
  }

  getFile(id) {
    return this.one('SELECT * FROM files WHERE id = ?', [id]);
  }

  /**
   * 扫描/监控到的文件 upsert。返回 { file, isNew }。
   * 关键：绝不触碰磁盘文件本身，只更新索引字段。
   */
  upsertFile(meta) {
    const existing = this.getFileByPath(meta.path);
    const stamp = now();
    if (existing) {
      const changed = Number(existing.size) !== Number(meta.size) || Number(existing.mtime) !== Number(meta.mtime);
      this.run(
        `UPDATE files
            SET name = ?, ext = ?, category = ?, size = ?, mtime = ?,
                missing = 0, content_indexed_at = CASE WHEN ? = 1 THEN NULL ELSE content_indexed_at END
          WHERE id = ?`,
        [meta.name, meta.ext, meta.category, meta.size, meta.mtime, changed ? 1 : 0, existing.id]
      );
      return { file: this.getFile(existing.id), isNew: false, changed };
    }
    const id = crypto.randomUUID();
    this.run(
      `INSERT INTO files
        (id, path, name, ext, category, size, mtime, added_at, content_text, summary)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', '')`,
      [id, meta.path, meta.name, meta.ext, meta.category, meta.size, meta.mtime, stamp]
    );
    this.run('INSERT INTO activity(type, file_id, detail, created_at) VALUES(?, ?, ?, ?)', [
      'import',
      id,
      meta.name,
      stamp,
    ]);
    return { file: this.getFile(id), isNew: true, changed: true };
  }

  updateContent(id, text, summary = '') {
    this.run('UPDATE files SET content_text = ?, summary = ?, content_indexed_at = ? WHERE id = ?', [
      String(text || '').slice(0, 120000),
      String(summary || '').slice(0, 500),
      now(),
      id,
    ]);
  }

  markMissing(filePath) {
    this.run('UPDATE files SET missing = 1 WHERE path = ? AND trash_state = ?', [filePath, 'active']);
  }

  /**
   * 删除一个资料库来源时，只隐藏该来源下的索引项。
   * 如果文件同时位于另一个保留来源（例如手动添加的父目录）中，则保持可见。
   */
  markMissingForRoot(rootPath, keepRoots = []) {
    const root = path.resolve(String(rootPath || ''));
    const escapeLike = (value) => value.replace(/[\\%_]/g, (match) => `\\${match}`);
    const separator = path.sep === '\\' ? '\\\\' : '/';
    const pattern = `${escapeLike(root)}${separator}%`;
    const clauses = ["trash_state = 'active'", "path LIKE ? ESCAPE '\\'"];
    const params = [pattern];
    for (const keep of keepRoots) {
      const keepPattern = `${escapeLike(path.resolve(String(keep)))}${separator}%`;
      clauses.push("path NOT LIKE ? ESCAPE '\\'");
      params.push(keepPattern);
    }
    this.run(`UPDATE files SET missing = 1 WHERE ${clauses.join(' AND ')}`, params);
    return this.db.getRowsModified ? this.db.getRowsModified() : 0;
  }

  /**
   * 一次完整扫描结束后，把本次没见到的活动文件标记为 missing。
   * 不删除记录，标签得以保留；文件恢复后再次扫描会自动复活。
   */
  syncSeen(seenIds) {
    this.transaction(() => {
      this.db.run('CREATE TEMP TABLE IF NOT EXISTS seen_ids(id TEXT PRIMARY KEY)');
      this.db.run('DELETE FROM seen_ids');
      const stmt = this.db.prepare('INSERT OR IGNORE INTO seen_ids(id) VALUES(?)');
      try {
        for (const id of seenIds) stmt.run([id]);
      } finally {
        stmt.free();
      }
      this.db.run(
        "UPDATE files SET missing = 1 WHERE trash_state = 'active' AND missing = 0 AND id NOT IN (SELECT id FROM seen_ids)"
      );
    });
  }

  touchOpened(id) {
    this.run('UPDATE files SET opened_at = ? WHERE id = ?', [now(), id]);
  }

  setFavorite(id, favorite) {
    this.run('UPDATE files SET favorite = ? WHERE id = ?', [favorite ? 1 : 0, id]);
  }

  setCategoryOverride(id, category) {
    this.run('UPDATE files SET category_override = ? WHERE id = ?', [category || null, id]);
  }

  setAiTagged(id) {
    this.run('UPDATE files SET ai_tagged_at = ? WHERE id = ?', [now(), id]);
  }

  setAiSummary(id, summary) {
    this.run('UPDATE files SET ai_summary = ?, ai_summary_at = ? WHERE id = ?', [
      String(summary || '').slice(0, 500),
      now(),
      id,
    ]);
  }

  setAnomaly(id, kind, reason) {
    this.run('UPDATE files SET anomaly_kind = ?, anomaly_reason = ? WHERE id = ?', [
      String(kind || ''),
      String(reason || '').slice(0, 300),
      id,
    ]);
  }

  /**
   * 主列表查询。所有筛选都在 SQL 中完成，方便以后替换为 FTS5。
   * tagIds + tagMode: any=命中任选标签，all=同时命中所有标签。
   */
  listFiles(options = {}) {
    const {
      scope = 'all',
      query = '',
      type = null,
      category = null,
      tagIds = [],
      tagMode = 'any',
      sort = 'added',
      direction = 'desc',
      limit = 600,
      rootPath = null,
    } = options;
    const where = ["f.trash_state = 'active'", 'f.missing = 0'];
    const params = [];

    if (scope === 'favorites') where.push('f.favorite = 1');
    if (scope === 'recent') where.push('f.opened_at IS NOT NULL');

    if (rootPath) {
      const root = path.resolve(String(rootPath));
      const escapeLike = (value) => value.replace(/[\\%_]/g, (match) => `\\${match}`);
      const separator = path.sep === '\\' ? '\\\\' : '/';
      where.push("f.path LIKE ? ESCAPE '\\'");
      params.push(`${escapeLike(root)}${separator}%`);
    }

    if (type) {
      where.push('f.ext = ?');
      params.push(String(type).toLowerCase());
    }
    if (category) {
      where.push('COALESCE(f.category_override, f.category) = ?');
      params.push(category);
    }

    const terms = String(query || '')
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 6);
    for (const term of terms) {
      const like = `%${term.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      where.push(`(
        lower(f.name) LIKE ? ESCAPE '\\'
        OR lower(f.content_text) LIKE ? ESCAPE '\\'
        OR EXISTS (
          SELECT 1 FROM file_tags ft2 JOIN tags t2 ON t2.id = ft2.tag_id
          WHERE ft2.file_id = f.id AND lower(t2.name) LIKE ? ESCAPE '\\'
        )
      )`);
      params.push(like, like, like);
    }

    const tags = Array.from(new Set(tagIds.filter(Boolean)));
    if (tags.length) {
      if (tagMode === 'all') {
        for (const tagId of tags) {
          where.push('EXISTS (SELECT 1 FROM file_tags ft WHERE ft.file_id = f.id AND ft.tag_id = ?)');
          params.push(tagId);
        }
      } else {
        where.push(
          `EXISTS (SELECT 1 FROM file_tags ft WHERE ft.file_id = f.id AND ft.tag_id IN (${tags
            .map(() => '?')
            .join(',')}))`
        );
        params.push(...tags);
      }
    }

    const sortMap = {
      added: 'f.added_at',
      opened: 'COALESCE(f.opened_at, f.added_at)',
      modified: 'f.mtime',
      name: 'f.name COLLATE NOCASE',
      size: 'f.size',
    };
    const orderBy = sortMap[sort] || sortMap.added;
    const dir = String(direction).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    const sql = `SELECT
        f.id, f.path, f.name, f.ext, f.category, f.category_override,
        f.size, f.mtime, f.added_at, f.opened_at, f.favorite, f.missing,
        f.trash_state, f.deleted_at, f.ai_tagged_at,
        f.ai_summary, f.ai_summary_at, f.anomaly_kind, f.anomaly_reason,
        f.summary, substr(f.content_text, 1, 280) AS content_text,
        length(f.content_text) AS content_length
      FROM files f WHERE ${where.join(' AND ')} ORDER BY ${orderBy} ${dir} LIMIT ?`;
    params.push(Math.max(1, Math.min(Number(limit) || 600, 2000)));

    const rows = this.all(sql, params);
    const tagsByFile = this.getTagsForFiles(rows.map((row) => row.id));
    return rows.map((row) => {
      const mapped = this.mapFile(row);
      mapped.tags = tagsByFile.get(row.id) || [];
      return mapped;
    });
  }

  mapFile(row) {
    if (!row) return null;
    return {
      id: row.id,
      path: row.path,
      name: row.name,
      ext: row.ext,
      category: row.category_override || row.category,
      actualCategory: row.category,
      categoryOverride: row.category_override,
      size: Number(row.size),
      mtime: Number(row.mtime),
      addedAt: Number(row.added_at),
      openedAt: row.opened_at ? Number(row.opened_at) : null,
      favorite: Boolean(row.favorite),
      missing: Boolean(row.missing),
      trashState: row.trash_state,
      deletedAt: row.deleted_at ? Number(row.deleted_at) : null,
      aiTaggedAt: row.ai_tagged_at ? Number(row.ai_tagged_at) : null,
      aiSummary: row.ai_summary || '',
      aiSummaryAt: row.ai_summary_at ? Number(row.ai_summary_at) : null,
      anomalyKind: row.anomaly_kind || '',
      anomalyReason: row.anomaly_reason || '',
      contentLength: row.content_length !== undefined ? Number(row.content_length) : String(row.content_text || '').length,
      summary: row.summary || '',
      hasContent: Boolean((row.content_length || row.content_text || '').toString().length),
      contentPreview: (row.content_text || '').slice(0, 280),
    };
  }

  getFileDetail(id) {
    const row = this.getFile(id);
    if (!row) return null;
    const file = this.mapFile(row);
    file.tags = this.getTagsForFile(id);
    file.contentText = row.content_text || '';
    return file;
  }

  getTagsForFiles(ids) {
    const map = new Map();
    if (!ids.length) return map;
    const placeholders = ids.map(() => '?').join(',');
    const rows = this.all(
      `SELECT ft.file_id, ft.source AS link_source, t.* FROM file_tags ft JOIN tags t ON t.id = ft.tag_id
        WHERE ft.file_id IN (${placeholders})
        ORDER BY t.category, t.name`,
      ids
    );
    for (const row of rows) {
      if (!map.has(row.file_id)) map.set(row.file_id, []);
      const tag = this.mapTag(row);
      tag.source = row.link_source || tag.source;
      map.get(row.file_id).push(tag);
    }
    return map;
  }

  getTagsForFile(fileId) {
    const rows = this.all(
      `SELECT ft.source AS link_source, t.* FROM file_tags ft JOIN tags t ON t.id = ft.tag_id
        WHERE ft.file_id = ? ORDER BY t.category, t.name`,
      [fileId]
    );
    return rows.map((row) => {
      const tag = this.mapTag(row);
      // 文件上的关联来源优先：同一标签在这里可能是 AI 选的，也可能是规则标签。
      tag.source = row.link_source || tag.source;
      return tag;
    });
  }

  /** 用完整标签 id 列表覆盖文件标签。保留原有 source，新增标记为 manual。 */
  setFileTags(fileId, tagIds, source = 'manual') {
    const clean = Array.from(new Set((tagIds || []).filter(Boolean)));
    this.transaction(() => {
      const existing = new Set(
        this.all('SELECT tag_id FROM file_tags WHERE file_id = ?', [fileId]).map((row) => row.tag_id)
      );
      this.run('DELETE FROM file_tags WHERE file_id = ?', [fileId]);
      const stamp = now();
      for (const tagId of clean) {
        this.run('INSERT OR IGNORE INTO file_tags(file_id, tag_id, source, created_at) VALUES(?, ?, ?, ?)', [
          fileId,
          tagId,
          existing.has(tagId) ? 'kept' : source,
          stamp,
        ]);
      }
    });
    return this.getTagsForFile(fileId);
  }

  addTagsToFile(fileId, tagIds, source = 'heuristic') {
    const stamp = now();
    let added = 0;
    this.transaction(() => {
      for (const tagId of Array.from(new Set(tagIds || []))) {
        const before = this.one('SELECT 1 FROM file_tags WHERE file_id = ? AND tag_id = ?', [fileId, tagId]);
        if (before) {
          if (source === 'ai') {
            this.run('UPDATE file_tags SET source = ? WHERE file_id = ? AND tag_id = ?', ['ai', fileId, tagId]);
          }
          continue;
        }
        this.run('INSERT OR IGNORE INTO file_tags(file_id, tag_id, source, created_at) VALUES(?, ?, ?, ?)', [
          fileId,
          tagId,
          source,
          stamp,
        ]);
        added += 1;
      }
    });
    return added;
  }

  removeFileTagsBySource(fileId, source) {
    this.run('DELETE FROM file_tags WHERE file_id = ? AND source = ?', [fileId, source]);
  }

  addTagsToFiles(fileIds, tagIds, source = 'manual') {
    const cleanFiles = Array.from(new Set((fileIds || []).filter(Boolean)));
    const cleanTags = Array.from(new Set((tagIds || []).filter(Boolean)));
    const stamp = now();
    let added = 0;
    this.transaction(() => {
      for (const fileId of cleanFiles) {
        for (const tagId of cleanTags) {
          const before = this.one('SELECT 1 FROM file_tags WHERE file_id = ? AND tag_id = ?', [fileId, tagId]);
          if (before) continue;
          this.run('INSERT OR IGNORE INTO file_tags(file_id, tag_id, source, created_at) VALUES(?, ?, ?, ?)', [
            fileId,
            tagId,
            source,
            stamp,
          ]);
          added += 1;
        }
      }
    });
    return added;
  }

  removeTagsFromFiles(fileIds, tagIds) {
    const cleanFiles = Array.from(new Set((fileIds || []).filter(Boolean)));
    const cleanTags = Array.from(new Set((tagIds || []).filter(Boolean)));
    let removed = 0;
    this.transaction(() => {
      for (const fileId of cleanFiles) {
        for (const tagId of cleanTags) {
          this.run('DELETE FROM file_tags WHERE file_id = ? AND tag_id = ?', [fileId, tagId]);
          removed += this.db.getRowsModified ? this.db.getRowsModified() : 0;
        }
      }
    });
    return removed;
  }

  removePlaceholderTags(fileIds) {
    const clean = Array.from(new Set((fileIds || []).filter(Boolean)));
    if (!clean.length) return 0;
    const placeholders = clean.map(() => '?').join(',');
    this.run(
      `DELETE FROM file_tags WHERE file_id IN (${placeholders})
        AND tag_id IN (SELECT id FROM tags WHERE name = '待整理')`,
      clean
    );
    return this.db.getRowsModified ? this.db.getRowsModified() : 0;
  }

  // ---------------------------------------------------------------- tags

  mapTag(row) {
    return {
      id: row.id,
      name: row.name,
      color: row.color,
      category: row.category || '主题',
      description: row.description || '',
      source: row.source || 'user',
      usage: row.usage === undefined ? undefined : Number(row.usage),
      createdAt: row.created_at ? Number(row.created_at) : undefined,
    };
  }

  listTags({ withUsage = true } = {}) {
    if (!withUsage) {
      return this.all('SELECT * FROM tags ORDER BY category, name').map((row) => this.mapTag(row));
    }
    const rows = this.all(`
      SELECT t.*,
        (SELECT COUNT(*) FROM file_tags ft JOIN files f ON f.id = ft.file_id
          WHERE ft.tag_id = t.id AND f.trash_state = 'active' AND f.missing = 0) AS usage
      FROM tags t ORDER BY usage DESC, t.category, t.name
    `);
    return rows.map((row) => this.mapTag(row));
  }

  getTag(id) {
    const row = this.one('SELECT * FROM tags WHERE id = ?', [id]);
    return row ? this.mapTag(row) : null;
  }

  findTagByName(name) {
    const row = this.one('SELECT * FROM tags WHERE name = ? COLLATE NOCASE', [String(name || '').trim()]);
    return row ? this.mapTag(row) : null;
  }

  ensureTag({ name, color, category = '主题', description = '', source = 'user' }) {
    const cleanName = String(name || '').trim().slice(0, 32);
    if (!cleanName) return null;
    const existing = this.findTagByName(cleanName);
    if (existing) return existing;
    return this.createTag({ name: cleanName, color, category, description, source });
  }

  createTag({ name, color, category = '主题', description = '', source = 'user' }) {
    const cleanName = String(name || '').trim().slice(0, 32);
    if (!cleanName) throw new Error('标签名不能为空');
    if (this.findTagByName(cleanName)) throw new Error(`标签「${cleanName}」已存在`);
    const id = crypto.randomUUID();
    this.run('INSERT INTO tags(id, name, color, category, description, source, created_at) VALUES(?, ?, ?, ?, ?, ?, ?)', [
      id,
      cleanName,
      color || CATEGORY_COLORS[category] || '#4F7CFF',
      category || '主题',
      String(description || '').slice(0, 200),
      source,
      now(),
    ]);
    return this.getTag(id);
  }

  updateTag(id, patch = {}) {
    const current = this.getTag(id);
    if (!current) throw new Error('标签不存在');
    const name = patch.name !== undefined ? String(patch.name).trim().slice(0, 32) : current.name;
    if (!name) throw new Error('标签名不能为空');
    const duplicate = this.findTagByName(name);
    if (duplicate && duplicate.id !== id) throw new Error(`标签「${name}」已存在`);
    const next = {
      name,
      color: patch.color || current.color,
      category: patch.category || current.category,
      description: patch.description !== undefined ? String(patch.description).slice(0, 200) : current.description,
    };
    this.run('UPDATE tags SET name = ?, color = ?, category = ?, description = ? WHERE id = ?', [
      next.name,
      next.color,
      next.category,
      next.description,
      id,
    ]);
    return this.getTag(id);
  }

  deleteTag(id) {
    this.transaction(() => {
      this.run('DELETE FROM file_tags WHERE tag_id = ?', [id]);
      this.run('DELETE FROM tags WHERE id = ?', [id]);
    });
  }

  /**
   * 把 aliasIds 合并到 canonicalId：
   * 1. 文件关联迁移到规范标签；
   * 2. 删除别名标签；
   * 3. 原始文件完全不动，只操作索引。
   */
  mergeTags(canonicalId, aliasIds) {
    const canonical = this.getTag(canonicalId);
    if (!canonical) throw new Error('规范标签不存在');
    const aliases = Array.from(new Set((aliasIds || []).filter((id) => id && id !== canonicalId)));
    let affectedFiles = 0;
    this.transaction(() => {
      for (const aliasId of aliases) {
        const count = this.one(
          'SELECT COUNT(DISTINCT file_id) AS count FROM file_tags WHERE tag_id = ?',
          [aliasId]
        );
        affectedFiles += Number(count?.count || 0);
        this.run(
          `INSERT OR IGNORE INTO file_tags(file_id, tag_id, source, created_at)
           SELECT file_id, ?, source, created_at FROM file_tags WHERE tag_id = ?`,
          [canonicalId, aliasId]
        );
        this.run('DELETE FROM file_tags WHERE tag_id = ?', [aliasId]);
        this.run('DELETE FROM tags WHERE id = ?', [aliasId]);
      }
      if (aliases.length) {
        this.run('INSERT INTO activity(type, file_id, detail, created_at) VALUES(?, ?, ?, ?)', [
          'tag-merge',
          null,
          `${canonical.name} ← ${aliases.length} 个别名`,
          now(),
        ]);
      }
    });
    return { canonical: this.getTag(canonicalId), affectedFiles, merged: aliases.length };
  }

  // --------------------------------------------------------------- trash

  softDelete(ids) {
    const stamp = now();
    this.transaction(() => {
      for (const id of ids) {
        this.run(
          "UPDATE files SET trash_state = 'trashed', deleted_at = ? WHERE id = ? AND trash_state = 'active'",
          [stamp, id]
        );
        this.run('INSERT INTO activity(type, file_id, detail, created_at) VALUES(?, ?, ?, ?)', [
          'trash',
          id,
          'soft',
          stamp,
        ]);
      }
    });
  }

  restore(ids) {
    this.transaction(() => {
      for (const id of ids) {
        this.run("UPDATE files SET trash_state = 'active', deleted_at = NULL WHERE id = ? AND trash_state = 'trashed'", [
          id,
        ]);
        this.run('INSERT INTO activity(type, file_id, detail, created_at) VALUES(?, ?, ?, ?)', [
          'restore',
          id,
          '',
          now(),
        ]);
      }
    });
  }

  markSystemTrashed(ids) {
    const stamp = now();
    this.transaction(() => {
      for (const id of ids) {
        this.run("UPDATE files SET trash_state = 'system', deleted_at = ? WHERE id = ?", [stamp, id]);
      }
    });
  }

  listTrash() {
    const rows = this.all(
      `SELECT id, path, name, ext, category, category_override, size, mtime, added_at,
        opened_at, favorite, missing, trash_state, deleted_at, ai_tagged_at,
        ai_summary, ai_summary_at, anomaly_kind, anomaly_reason, summary,
        substr(content_text, 1, 280) AS content_text, length(content_text) AS content_length
       FROM files WHERE trash_state IN ('trashed', 'system') ORDER BY deleted_at DESC`
    );
    const tagsByFile = this.getTagsForFiles(rows.map((row) => row.id));
    return rows.map((row) => {
      const mapped = this.mapFile(row);
      mapped.tags = tagsByFile.get(row.id) || [];
      return mapped;
    });
  }

  listExpiredTrash(cutoff) {
    return this.listTrash().filter((file) => file.trashState === 'trashed' && file.deletedAt && file.deletedAt <= cutoff);
  }

  /** 只移除索引，不删除磁盘文件。 */
  purgeIndex(ids) {
    this.transaction(() => {
      for (const id of ids) {
        this.run('DELETE FROM file_tags WHERE file_id = ?', [id]);
        this.run('DELETE FROM files WHERE id = ?', [id]);
      }
    });
  }

  listSocialExclusions() {
    return this.all('SELECT key FROM social_exclusions').map((row) => row.key);
  }

  addSocialExclusion(key) {
    const value = String(key || '').trim();
    if (!value) return false;
    this.run('INSERT OR IGNORE INTO social_exclusions(key, created_at) VALUES(?, ?)', [value, now()]);
    return true;
  }

  // ---------------------------------------------------------------- stats

  getStats() {
    const base = this.one(
      "SELECT COUNT(*) AS count, COALESCE(SUM(size),0) AS size FROM files WHERE trash_state='active' AND missing=0"
    );
    const trash = this.one("SELECT COUNT(*) AS count FROM files WHERE trash_state IN ('trashed','system')");
    const missing = this.one("SELECT COUNT(*) AS count FROM files WHERE trash_state='active' AND missing=1");
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const today = this.one(
      "SELECT COUNT(*) AS count FROM files WHERE trash_state='active' AND added_at >= ?",
      [todayStart.getTime()]
    );
    const tags = this.one('SELECT COUNT(*) AS count FROM tags');
    const taggedFiles = this.one(`
      SELECT COUNT(*) AS count FROM files f
      WHERE f.trash_state='active' AND f.missing=0
        AND EXISTS (SELECT 1 FROM file_tags ft WHERE ft.file_id = f.id)
    `);
    const exts = this.all(
      `SELECT ext, COUNT(*) AS count FROM files
        WHERE trash_state='active' AND missing=0 GROUP BY ext ORDER BY count DESC`
    ).map((row) => ({ ext: row.ext, count: Number(row.count) }));
    const categories = this.all(
      `SELECT COALESCE(category_override, category) AS category, COUNT(*) AS count FROM files
        WHERE trash_state='active' AND missing=0 GROUP BY category ORDER BY count DESC`
    ).map((row) => ({ category: row.category, count: Number(row.count) }));
    return {
      totalFiles: Number(base?.count || 0),
      totalSize: Number(base?.size || 0),
      trashCount: Number(trash?.count || 0),
      missingCount: Number(missing?.count || 0),
      addedToday: Number(today?.count || 0),
      tagCount: Number(tags?.count || 0),
      taggedFiles: Number(taggedFiles?.count || 0),
      exts,
      categories,
    };
  }

  recentActivity(limit = 8) {
    return this.all(
      'SELECT * FROM activity ORDER BY created_at DESC LIMIT ?',
      [Math.max(1, Math.min(Number(limit) || 8, 50))]
    );
  }
}

module.exports = { FilePocketDatabase, SCHEMA_VERSION, CATEGORY_COLORS, safeJson };
