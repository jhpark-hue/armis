type Row = Record<string, unknown> | unknown[];

function normalizeRows(rows: Row[]): string {
  const normalized = rows.map((row) => {
    const values = Array.isArray(row) ? row : Object.values(row);
    return values.map((value) => {
      if (value === null || value === undefined) return null;
      if (typeof value === "number") return Math.round(value * 1e8) / 1e8;
      return String(value);
    });
  });
  normalized.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return JSON.stringify(normalized);
}

function splitTopLevel(value: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let depth = 0;
  let quote = "";
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (quote) {
      if (character === quote && value[index + 1] === quote) index += 1;
      else if (character === quote) quote = "";
      continue;
    }
    if (character === "'" || character === '"' || character === "`") {
      quote = character;
      continue;
    }
    if (character === "(") depth += 1;
    else if (character === ")") depth -= 1;
    else if (character === "," && depth === 0) {
      parts.push(value.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(value.slice(start));
  return parts;
}

function finalSelectList(sql: string): string {
  let depth = 0;
  let quote = "";
  let selectStart = -1;
  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index];
    if (quote) {
      if (character === quote && sql[index + 1] === quote) index += 1;
      else if (character === quote) quote = "";
      continue;
    }
    if (character === "'" || character === '"' || character === "`") {
      quote = character;
      continue;
    }
    if (character === "(") depth += 1;
    else if (character === ")") depth -= 1;
    else if (depth === 0 && /\bselect\b/i.test(sql.slice(index, index + 6))) {
      selectStart = index + 6;
      index += 5;
    } else if (depth === 0 && selectStart >= 0 && /\bfrom\b/i.test(sql.slice(index, index + 4))) {
      return sql.slice(selectStart, index);
    }
  }
  return selectStart >= 0 ? sql.slice(selectStart) : "";
}

function topLevelKeywordIndex(sql: string, keyword: string, start = 0): number {
  let depth = 0;
  let quote = "";
  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index];
    if (quote) {
      if (character === quote && sql[index + 1] === quote) index += 1;
      else if (character === quote) quote = "";
      continue;
    }
    if (character === "'" || character === '"' || character === "`") {
      quote = character;
      continue;
    }
    if (character === "(") {
      depth += 1;
      continue;
    }
    if (character === ")") {
      depth -= 1;
      continue;
    }
    if (depth !== 0 || index < start) continue;
    const candidate = sql.slice(index, index + keyword.length);
    const before = sql[index - 1];
    const after = sql[index + keyword.length];
    if (
      candidate.toLowerCase() === keyword &&
      (!before || !/[\w$]/.test(before)) &&
      (!after || !/[\w$]/.test(after))
    ) {
      return index;
    }
  }
  return -1;
}

function topLevelClause(sql: string, keyword: string, endings: string[]): string {
  const start = topLevelKeywordIndex(sql, keyword);
  if (start < 0) return "";
  const contentStart = start + keyword.length;
  const end = endings
    .map((ending) => topLevelKeywordIndex(sql, ending, contentStart))
    .filter((index) => index >= 0)
    .reduce((minimum, index) => Math.min(minimum, index), sql.length);
  return sql.slice(contentStart, end);
}

type Projection = {
  expression: string;
  semanticName?: string;
  semanticKind: string;
  structureSignature: string;
  sourceLineage: string;
  lineageResolved: boolean;
};

const sqlWords = new Set([
  "as", "case", "when", "then", "else", "end", "filter", "where", "distinct",
  "extract", "date_trunc", "cast", "try_cast", "nullif", "coalesce",
  "count", "sum", "avg", "min", "max",
  "from", "year", "month", "day", "date", "timestamp", "varchar", "double",
  "integer", "decimal", "numeric", "true", "false", "null",
]);

function sourceLineage(expression: string): string {
  const withoutLiterals = expression.replace(/'(?:''|[^'])*'/g, " ");
  const identifiers = [...withoutLiterals.matchAll(/"([^"]+)"|`([^`]+)`|\b([a-z_][\w$]*)\b/gi)]
    .map((match) => (match[1] ?? match[2] ?? match[3]).toLowerCase())
    .filter((identifier) => !sqlWords.has(identifier));
  return identifiers.length > 0 ? identifiers.join("|") : expression.includes("*") ? "*" : "";
}

function expressionOperators(expression: string): Set<string> {
  const operators = new Set<string>();
  let depth = 0;
  let quote = "";
  for (let index = 0; index < expression.length; index += 1) {
    const character = expression[index];
    if (quote) {
      if (character === quote && expression[index + 1] === quote) index += 1;
      else if (character === quote) quote = "";
      continue;
    }
    if (character === "'" || character === '"' || character === "`") {
      quote = character;
    } else if (character === "(") {
      depth += 1;
    } else if (character === ")") {
      depth -= 1;
    } else if (/[+\-*/]/.test(character)) {
      const previous = expression.slice(0, index).match(/\S(?=\s*$)/)?.[0];
      const next = expression.slice(index + 1).match(/\S/)?.[0];
      if (character === "*" && previous === "(" && next === ")") continue;
      operators.add(character);
    }
  }
  return operators;
}

function expressionStructure(expression: string): string {
  const normalized = expression
    .replace(/\btry_cast\s*\(/gi, "cast(")
    .replace(/!=/g, "<>");
  let result = "";
  let quote = "";
  for (let index = 0; index < normalized.length; index += 1) {
    const character = normalized[index];
    if (quote) {
      result += character;
      if (character === quote && normalized[index + 1] === quote) {
        result += normalized[index + 1];
        index += 1;
      } else if (character === quote) {
        quote = "";
      }
      continue;
    }
    if (character === "'") {
      quote = character;
      result += character;
    } else if (character === '"' || character === "`" || /\s/.test(character)) {
      continue;
    } else {
      result += character.toLowerCase();
    }
  }
  return result;
}

function normalizeDateRange(filter: string): string {
  return filter
    .replace(
      /cast\(([a-z_][\w$]*)asdate\)betweendate'(\d{4})-01-01'anddate'(\d{4})-12-31'/g,
      (match, column: string, startYear: string, endYear: string) =>
        startYear === endYear
          ? `extract(yearfromcast(${column}asdate))=${startYear}`
          : match,
    )
    .replace(
    /cast\(([a-z_][\w$]*)asdate\)>='(\d{4})-01-01'andcast\(\1asdate\)<'(\d{4})-01-01'/g,
    (match, column: string, startYearText: string, endYearText: string) => {
      const startYear = Number(startYearText);
      return Number(endYearText) === startYear + 1
        ? `extract(yearfromcast(${column}asdate))=${startYear}`
        : match;
    },
    );
}

function splitTopLevelAnd(filter: string): string[] {
  const clauses: string[] = [];
  let start = 0;
  let depth = 0;
  let quote = "";
  for (let index = 0; index < filter.length; index += 1) {
    const character = filter[index];
    if (quote) {
      if (character === quote && filter[index + 1] === quote) index += 1;
      else if (character === quote) quote = "";
      continue;
    }
    if (character === "'") {
      quote = character;
    } else if (character === "(") {
      depth += 1;
    } else if (character === ")") {
      depth -= 1;
    } else if (depth === 0 && filter.slice(index, index + 3) === "and") {
      clauses.push(filter.slice(start, index));
      start = index + 3;
      index += 2;
    }
  }
  clauses.push(filter.slice(start));
  return clauses;
}

function queryScopeContract(sql: string): string {
  const endings = ["where", "group", "having", "qualify", "order", "limit", "offset", "union", "intersect", "except"];
  const from = expressionStructure(topLevelClause(sql, "from", endings));
  const where = normalizeDateRange(expressionStructure(
    topLevelClause(sql, "where", endings.filter((keyword) => keyword !== "where")),
  ));
  return JSON.stringify({
    from,
    where: splitTopLevelAnd(where).filter(Boolean).sort(),
  });
}

function projectionContract(sql: string): Projection[] {
  const hasDerivedSource = /^\s*with\b/i.test(sql) || /\bfrom\s*\(/i.test(sql);
  return splitTopLevel(finalSelectList(sql)).map((rawProjection) => {
    const projection = rawProjection.trim();
    const aliasMatch = projection.match(/\s+as\s+("[^"]+"|`[^`]+`|[a-z_][\w$]*)\s*$/i);
    const alias = aliasMatch?.[1]?.replace(/^["`]|["`]$/g, "").toLowerCase();
    const expression = (aliasMatch ? projection.slice(0, aliasMatch.index) : projection)
      .replace(/\s+/g, " ")
      .trim();
    const semanticName = alias
      ?.replace(/^month_change_rate$/, "change_rate")
      .replace(/^(record|review|total)_count$/, "count");
    const selectors = [...new Set([
      ...expression.matchAll(/'(.*?)'/g),
      ...expression.matchAll(/\b\d+(?:\.\d+)?\b/g),
    ].map((match) => match[0].replace(/^'|'$/g, "")))].sort();
    const operators = expressionOperators(expression);
    let kind = "expression";
    if (operators.has("/")) {
      kind = "rate";
    } else if (operators.size > 0) {
      kind = "derived";
    } else if (/\bcount\s*\(/.test(expression) || (semanticName?.startsWith("count") && /\brecord_count\b/.test(expression))) {
      kind = "count";
    } else if (/\bsum\s*\(/.test(expression)) {
      kind = "sum";
    } else if (/\bavg\s*\(/.test(expression)) {
      kind = "avg";
    } else if (/\bmin\s*\(/.test(expression)) {
      kind = "min";
    } else if (/\bmax\s*\(/.test(expression)) {
      kind = "max";
    } else if (/^(?:"[^"]+"|`[^`]+`|[a-z_][\w$]*|extract\s*\(|date_trunc\s*\()/i.test(expression)) {
      kind = "dimension";
    }
    return {
      expression,
      semanticName,
      semanticKind: selectors.length > 0 ? `${kind}:${selectors.join("|")}` : kind,
      structureSignature: expressionStructure(expression),
      sourceLineage: sourceLineage(expression),
      lineageResolved: !hasDerivedSource,
    };
  });
}

export function sqlResultsMatch(
  candidateRows: Row[],
  goldRows: Row[],
  candidateSql: string,
  goldSql: string,
): boolean {
  if (normalizeRows(candidateRows) !== normalizeRows(goldRows)) return false;
  const hasDerivedSource = (sql: string) => /^\s*with\b/i.test(sql) || /\bfrom\s*\(/i.test(sql);
  const normalizedCandidateSql = expressionStructure(candidateSql.trim().replace(/;$/, ""));
  const normalizedGoldSql = expressionStructure(goldSql.trim().replace(/;$/, ""));
  if (hasDerivedSource(candidateSql) || hasDerivedSource(goldSql)) {
    return normalizedCandidateSql === normalizedGoldSql;
  }
  if (queryScopeContract(candidateSql) !== queryScopeContract(goldSql)) return false;
  const candidate = projectionContract(candidateSql);
  const gold = projectionContract(goldSql);
  if (candidate.length !== gold.length) return false;
  return gold.every((expected, index) => {
    const actual = candidate[index];
    if (!expected.lineageResolved || !actual.lineageResolved) {
      return normalizedCandidateSql === normalizedGoldSql;
    }
    if (expected.expression === actual.expression) return true;
    return expected.semanticKind === actual.semanticKind &&
      expected.structureSignature === actual.structureSignature &&
      expected.sourceLineage === actual.sourceLineage;
  });
}
type QueryNode = Record<string, unknown>;

function canonicalDuckDbNode(value: unknown, stripProjectionAlias = false): unknown {
  if (Array.isArray(value)) return value.map((item) => canonicalDuckDbNode(item, stripProjectionAlias));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as QueryNode)
    .filter(([key]) => key !== "query_location" && !(stripProjectionAlias && key === "alias"))
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, field]) => [key, canonicalDuckDbNode(field)]));
}

function outputNode(node: QueryNode): QueryNode {
  if (node.type === "SET_OPERATION_NODE") {
    // Right-side aliases do not participate in positional UNION/INTERSECT/EXCEPT.
    if (String(node.setop_type).includes("BY_NAME")) return node;
    return { ...node, left: outputNode(node.left as QueryNode), right: outputNode(node.right as QueryNode) };
  }
  if (node.type !== "SELECT_NODE") return node;
  const clauses = [node.where_clause, node.having, node.qualify, node.group_expressions, node.modifiers];
  const aliases = (node.select_list as QueryNode[]).map(({ alias }) => alias).filter(Boolean);
  // Preserve aliases potentially used by ORDER/GROUP/HAVING/QUALIFY to avoid changing bindings.
  const clauseText = JSON.stringify(clauses).toLowerCase();
  if (aliases.some((alias) => clauseText.includes(JSON.stringify(String(alias).toLowerCase())))) return node;
  return { ...node, select_list: canonicalDuckDbNode(node.select_list, true) };
}

export async function sqlResultsMatchWithDuckDbAst(
  candidateRows: Row[],
  goldRows: Row[],
  candidateSql: string,
  goldSql: string,
  parse: (sql: string) => Promise<string>,
): Promise<boolean> {
  if (normalizeRows(candidateRows) !== normalizeRows(goldRows)) return false;
  const parsed = await Promise.all([candidateSql, goldSql].map(async (sql) => {
    const tree = JSON.parse(await parse(sql));
    if (tree.error || tree.statements?.length !== 1) return null;
    return tree.statements[0].node as QueryNode | undefined;
  }));
  const [candidate, gold] = parsed;
  if (!candidate || !gold) return false;
  if (JSON.stringify(canonicalDuckDbNode(outputNode(candidate))) ===
      JSON.stringify(canonicalDuckDbNode(outputNode(gold)))) return true;

  // Keep established semantic equivalences for straightforward SELECTs only.
  function requiresAst(node: QueryNode): boolean {
    const source = node.from_table as QueryNode | null;
    const structure = JSON.stringify(node);
    return node.type !== "SELECT_NODE" || source?.type !== "BASE_TABLE" ||
      /"type":"(?:DISTINCT_MODIFIER|SUBQUERY|SET_OPERATION_NODE)"|"class":"SUBQUERY"/.test(structure) ||
      Boolean((node.cte_map as { map?: unknown[] } | undefined)?.map?.length);
  }
  return !requiresAst(candidate) && !requiresAst(gold) && sqlResultsMatch(candidateRows, goldRows, candidateSql, goldSql);
}
