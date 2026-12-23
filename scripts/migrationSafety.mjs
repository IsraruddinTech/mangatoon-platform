/**
 * SQL-aware safety validator for MangaToon PostgreSQL migrations.
 *
 * Security design:
 *  - Strips line comments (`-- ...`), nested block comments (`/* ... *\/`),
 *    single-quoted string literals (`'...'`, `E'...'`), and non-DO dollar-quoted
 *    data literals (`$$...$$`) before scanning executable SQL.
 *  - Preserves double-quoted identifiers (`"users"`) so destructive DDL cannot
 *    bypass validation via quoting.
 *  - Recursively scans executable PL/pgSQL bodies inside `DO $$ ... $$` and
 *    `DO [LANGUAGE plpgsql] $tag$ ... $tag$` blocks (never blindly skipped).
 *  - Blocks DROP <object>, ALTER TABLE ... DROP [COLUMN], TRUNCATE, dynamic
 *    PL/pgSQL EXECUTE, and any un-allowlisted executable DELETE statement.
 *  - Allows ONLY the three verified, context-guarded DELETE statements in
 *    `0003_merge_scifi_genre.sql`, each at most once.
 */
import path from 'node:path';

/**
 * Exact allowlist scoped strictly to `0003_merge_scifi_genre.sql`.
 * Each entry requires:
 *  1. Exact normalized statement match
 *  2. Verified preceding safeguard SQL within the same migration
 *  3. Maximum occurrence count of 1
 */
const ALLOWED_MIGRATION_DELETES = {
  '0003_merge_scifi_genre.sql': [
    {
      id: 'merge-scifi-manga-genres',
      table: 'manga_genres',
      normalizedStatement: 'delete from manga_genres where genre_id = v_source_id',
      requiredContextBefore: [
        'if v_source_id is not null and v_target_id is not null and v_source_id <> v_target_id then',
        'insert into manga_genres (manga_id, genre_id) select manga_id, v_target_id from manga_genres where genre_id = v_source_id on conflict (manga_id, genre_id) do nothing',
      ],
      reason:
        'Menghapus relasi sumber sci-fi di manga_genres setelah seluruh relasi dipindahkan ke science-fiction dengan ON CONFLICT DO NOTHING.',
    },
    {
      id: 'merge-scifi-user-genre-prefs',
      table: 'user_genre_preferences',
      normalizedStatement: 'delete from user_genre_preferences where genre_id = v_source_id',
      requiredContextBefore: [
        'insert into user_genre_preferences (user_id, genre_id, created_at) select user_id, v_target_id, created_at from user_genre_preferences where genre_id = v_source_id on conflict (user_id, genre_id) do nothing',
      ],
      reason:
        'Menghapus preferensi sumber sci-fi di user_genre_preferences setelah seluruh baris dipindahkan ke science-fiction dengan ON CONFLICT DO NOTHING.',
    },
    {
      id: 'merge-scifi-duplicate-genre-row',
      table: 'genres',
      normalizedStatement: 'delete from genres where id = v_source_id',
      requiredContextBefore: [
        'select count(*) into v_remaining_manga_refs from manga_genres where genre_id = v_source_id',
        'select count(*) into v_remaining_pref_refs from user_genre_preferences where genre_id = v_source_id',
        'if v_remaining_manga_refs = 0 and v_remaining_pref_refs = 0 then',
      ],
      reason:
        'Menghapus baris genre duplikat sci-fi hanya setelah terverifikasi nol referensi tersisa di manga_genres maupun user_genre_preferences.',
    },
  ],
};

const FORBIDDEN_DDL_PATTERNS = [
  {
    code: 'DROP_TABLE',
    label: 'DROP TABLE',
    regex: /\bDROP\s+TABLE\b/gi,
  },
  {
    code: 'DROP_DATABASE',
    label: 'DROP DATABASE',
    regex: /\bDROP\s+DATABASE\b/gi,
  },
  {
    code: 'DROP_SCHEMA',
    label: 'DROP SCHEMA',
    regex: /\bDROP\s+SCHEMA\b/gi,
  },
  {
    code: 'DROP_OBJECT',
    label: 'DROP <object>',
    regex:
      /\bDROP\s+(?:INDEX|VIEW|MATERIALIZED\s+VIEW|TYPE|SEQUENCE|FUNCTION|PROCEDURE|TRIGGER|EXTENSION|ROLE|USER|POLICY|RULE|DOMAIN|COLLATION|TABLESPACE|OWNED)\b/gi,
  },
  {
    code: 'ALTER_TABLE_DROP',
    label: 'ALTER TABLE ... DROP',
    // Blocks DROP COLUMN / DROP <col> / DROP CONSTRAINT while still allowing
    // `ALTER TABLE <table> ALTER [COLUMN] <col> DROP NOT NULL`.
    regex:
      /\bALTER\s+TABLE\b[^;]*\bDROP\s+(?:COLUMN\b|CONSTRAINT\b|DEFAULT\b|IDENTITY\b|(?!NOT\s+NULL\b)(?:"[^"]+"|[a-z_][a-z0-9_]*))/gi,
  },
  {
    code: 'TRUNCATE',
    label: 'TRUNCATE',
    regex: /\bTRUNCATE\b/gi,
  },
  {
    code: 'DYNAMIC_EXECUTE',
    label: 'DYNAMIC EXECUTE',
    regex: /\bEXECUTE\b/gi,
  },
];

/**
 * Normalizes SQL whitespace and casing for exact allowlist/context comparisons.
 * Leaves punctuation attached consistently (e.g. `( a , b )` -> `(a, b)`).
 */
export function normalizeSql(sql) {
  return sql
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/;\s*$/, '')
    .trim();
}

function isDollarQuoteOpening(sql, pos) {
  if (sql[pos] !== '$') return null;
  const match = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(pos));
  return match ? match[0] : null;
}

/**
 * Returns true if the dollar-quoted literal at `pos` is the executable body
 * of a PostgreSQL `DO` statement (e.g. `DO $$ ... $$` or `DO LANGUAGE plpgsql $b$ ... $b$`).
 */
function isExecutableDoBlock(sanitizedOutput) {
  const trimmed = sanitizedOutput.trimEnd();
  if (/\bDO$/i.test(trimmed)) return true;
  if (/\bDO\s+LANGUAGE\s+(?:"[^"]+"|[A-Za-z_][A-Za-z0-9_]*)$/i.test(trimmed)) return true;
  return false;
}

/**
 * Strips SQL comments and non-executable string literals while keeping
 * double-quoted identifiers and recursively scanning `DO $$ ... $$` bodies.
 */
export function stripCommentsAndLiterals(sql) {
  let out = '';
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1];

    // 1. Line comment: `-- ...` until newline
    if (ch === '-' && next === '-') {
      i += 2;
      while (i < len && sql[i] !== '\n') i += 1;
      out += ' ';
      continue;
    }

    // 2. Block comment (supports PostgreSQL nested `/* /* */ */`)
    if (ch === '/' && next === '*') {
      let depth = 1;
      i += 2;
      while (i < len && depth > 0) {
        if (sql[i] === '/' && sql[i + 1] === '*') {
          depth += 1;
          i += 2;
        } else if (sql[i] === '*' && sql[i + 1] === '/') {
          depth -= 1;
          i += 2;
        } else {
          if (sql[i] === '\n') out += '\n';
          i += 1;
        }
      }
      out += ' ';
      continue;
    }

    // 3. Single-quoted string literal (supports `''` and PostgreSQL `E'...'` escapes)
    if (ch === "'") {
      const prevChar = i > 0 ? sql[i - 1] : '';
      const prevPrevChar = i > 1 ? sql[i - 2] : '';
      const isEscapeString =
        (prevChar === 'e' || prevChar === 'E') &&
        !/[A-Za-z0-9_$]/.test(prevPrevChar);

      i += 1;
      while (i < len) {
        if (isEscapeString && sql[i] === '\\' && i + 1 < len) {
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      // Replace literal contents with an inert placeholder token
      out += "''";
      continue;
    }

    // 4. Double-quoted identifier (`"table_name"`) — preserve intact!
    if (ch === '"') {
      let ident = '"';
      i += 1;
      while (i < len) {
        ident += sql[i];
        if (sql[i] === '"') {
          if (sql[i + 1] === '"') {
            ident += sql[i + 1];
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      out += ident;
      continue;
    }

    // 5. Dollar-quoted block (`$$...$$` or `$tag$...$tag$`)
    if (ch === '$') {
      const tag = isDollarQuoteOpening(sql, i);
      if (tag) {
        const bodyStart = i + tag.length;
        const closeIdx = sql.indexOf(tag, bodyStart);
        if (closeIdx !== -1) {
          const body = sql.slice(bodyStart, closeIdx);
          if (isExecutableDoBlock(out)) {
            // Recursively sanitize executable PL/pgSQL body!
            out += `${tag}${stripCommentsAndLiterals(body)}${tag}`;
          } else {
            // Non-DO dollar-quoted data literal -> inert placeholder
            out += "''";
          }
          i = closeIdx + tag.length;
          continue;
        }
      }
    }

    out += ch;
    i += 1;
  }

  return out;
}

/**
 * Finds all executable DELETE statements (ignoring foreign-key `ON DELETE ...` clauses).
 */
function findExecutableDeleteStatements(sanitizedSql) {
  const results = [];
  const deleteRegex = /\bDELETE\b/gi;
  let match;

  while ((match = deleteRegex.exec(sanitizedSql)) !== null) {
    const start = match.index;
    const before = sanitizedSql.slice(0, start);

    // Foreign key clause: `ON DELETE CASCADE | SET NULL | SET DEFAULT | RESTRICT | NO ACTION`
    if (/\bON\s+$/i.test(before)) {
      const afterOnDelete = sanitizedSql.slice(start + match[0].length);
      if (/^\s+(?:CASCADE|RESTRICT|SET\s+(?:NULL|DEFAULT)|NO\s+ACTION)\b/i.test(afterOnDelete)) {
        continue;
      }
    }

    const semiIdx = sanitizedSql.indexOf(';', start);
    const end = semiIdx === -1 ? sanitizedSql.length : semiIdx;
    const rawStatement = sanitizedSql.slice(start, end);

    results.push({
      start,
      end,
      rawStatement,
      normalizedStatement: normalizeSql(rawStatement),
      normalizedBefore: normalizeSql(before),
    });

    if (semiIdx !== -1) {
      deleteRegex.lastIndex = semiIdx + 1;
    }
  }

  return results;
}

/**
 * Validates a PostgreSQL migration script for destructive or un-allowlisted SQL.
 *
 * @param {string} sql Raw SQL file content
 * @param {string} [migrationPath=''] File path or basename used for scoped allowlist lookup
 */
export function validateMigrationSql(sql, migrationPath = '') {
  const migrationName = migrationPath ? path.basename(migrationPath) : '';
  const sanitizedSql = stripCommentsAndLiterals(sql);
  const violations = [];
  const allowedDeletes = [];

  // 1. Check forbidden DDL / destructive commands on executable SQL only
  for (const rule of FORBIDDEN_DDL_PATTERNS) {
    rule.regex.lastIndex = 0;
    const match = rule.regex.exec(sanitizedSql);
    if (match) {
      violations.push(
        `Forbidden executable SQL (${rule.label}): "${match[0].replace(/\s+/g, ' ').trim()}"`,
      );
    }
  }

  // 2. Validate every executable DELETE statement strictly against the file's explicit allowlist
  const fileAllowlist = ALLOWED_MIGRATION_DELETES[migrationName] ?? [];
  const seenAllowlistIds = new Set();
  const deleteStatements = findExecutableDeleteStatements(sanitizedSql);

  for (const del of deleteStatements) {
    const allowedEntry = fileAllowlist.find(
      (entry) => entry.normalizedStatement === del.normalizedStatement,
    );

    if (!allowedEntry) {
      violations.push(
        `Unauthorized executable DELETE statement: "${del.rawStatement.replace(/\s+/g, ' ').trim()}"`,
      );
      continue;
    }

    if (seenAllowlistIds.has(allowedEntry.id)) {
      violations.push(
        `Duplicate allowlisted DELETE (${allowedEntry.id}) is not permitted: "${del.rawStatement.replace(/\s+/g, ' ').trim()}"`,
      );
      continue;
    }

    // Verify required safeguard context appears before the DELETE statement
    const missingContext = allowedEntry.requiredContextBefore.filter(
      (snippet) => !del.normalizedBefore.includes(snippet),
    );
    if (missingContext.length > 0) {
      violations.push(
        `Allowlisted DELETE (${allowedEntry.id}) is missing required safeguard context before execution.`,
      );
      continue;
    }

    seenAllowlistIds.add(allowedEntry.id);
    allowedDeletes.push({
      id: allowedEntry.id,
      table: allowedEntry.table,
      statement: del.rawStatement.replace(/\s+/g, ' ').trim(),
      reason: allowedEntry.reason,
    });
  }

  return {
    ok: violations.length === 0,
    migrationName,
    violations,
    allowedDeletes,
    sanitizedSql,
  };
}
