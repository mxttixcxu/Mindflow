/**
 * Quote-aware, single-pass Mermaid code sanitizer & repair engine.
 * Fixes common LLM syntax pitfalls (unquoted parentheses/brackets/colons in node or edge labels,
 * unescaped nested double quotes, spaces in subgraph IDs, `end` keyword collisions)
 * WITHOUT ever corrupting text that is already inside a node or edge label!
 */

const MERMAID_HEADERS =
  /^(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|gantt|pie|timeline|mindmap|gitGraph|journey|quadrantChart|requirementDiagram|C4Context|C4Container|C4Component|C4Dynamic|C4Deployment|sankey-beta|xychart-beta|block-beta)\b/i;

const SKIP_FLOWCHART_LINE =
  /^\s*(%%|end\b|direction\b|classDef\b|class\b|style\b|linkStyle\b|click\b|accTitle:|accDescr)/i;

interface ShapeDef {
  open: string;
  close: string;
}

// Ordered longest-first so `([` matches before `(`, `(((` before `((` before `(`, etc.
const NODE_SHAPES: ShapeDef[] = [
  { open: '(((', close: ')))' },
  { open: '((', close: '))' },
  { open: '([', close: '])' },
  { open: '[[', close: ']]' },
  { open: '[(', close: ')]' },
  { open: '{{', close: '}}' },
  { open: '[/', close: '/]' },
  { open: '[\\', close: '\\]' },
  { open: '[/', close: '\\]' },
  { open: '[\\', close: '/]' },
  { open: '[', close: ']' },
  { open: '(', close: ')' },
  { open: '{', close: '}' },
];

const EDGE_OPERATORS = [
  '<-->',
  'o--o',
  'x--x',
  '-.->',
  '-..->',
  '--->',
  '===>',
  '-->',
  '==>',
  '---',
  '-.-',
  '===',
  '--x',
  '--o',
  '-.x',
  '-.o',
  '==x',
  '==o',
  '~~~',
  '-->',
  '->',
];

function sanitizeLabelContent(raw: string): string {
  let s = raw.trim();
  // Strip single outer pair of matching quotes if already quoted
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    s = s.slice(1, -1);
  }
  // Normalize HTML line breaks and prevent inner unescaped double quotes from breaking Mermaid lexer
  s = s.replace(/<br\s*\/?>/gi, '<br/>');
  s = s.replace(/"/g, "'");
  return s.trim();
}

function makeSubgraphId(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_\-\s]/g, '')
    .replace(/\s+/g, '_')
    .replace(/^_+/, '');
  return cleaned || 'Subgraph';
}

function repairSubgraphLine(line: string): string {
  const indentMatch = line.match(/^(\s*)/);
  const indent = indentMatch ? indentMatch[1] : '';
  const rest = line.trim().replace(/^subgraph\s+/i, '').trim();
  if (!rest) return line;

  // Case 1: `subgraph ID [Label]` or `subgraph Some ID ["Label"]`
  const bracketIdx = rest.indexOf('[');
  if (bracketIdx > 0 && rest.endsWith(']')) {
    const rawId = rest.slice(0, bracketIdx).trim();
    const rawLabel = rest.slice(bracketIdx + 1, -1);
    const id = makeSubgraphId(rawId);
    const label = sanitizeLabelContent(rawLabel);
    return `${indent}subgraph ${id} ["${label}"]`;
  }

  // Case 2: `subgraph ID (Label)` -> invalid parens in subgraph!
  const parenIdx = rest.indexOf('(');
  if (parenIdx > 0 && rest.endsWith(')')) {
    const rawId = rest.slice(0, parenIdx).trim();
    const rawLabel = rest.slice(parenIdx + 1, -1);
    const id = makeSubgraphId(rawId);
    const label = sanitizeLabelContent(rawLabel);
    return `${indent}subgraph ${id} ["${label}"]`;
  }

  // Case 3: `subgraph "Label Title"` -> preserve clean quoted label with safe ID
  if (rest.startsWith('"') && rest.endsWith('"') && rest.length >= 2) {
    const label = sanitizeLabelContent(rest);
    const id = makeSubgraphId(label);
    return `${indent}subgraph ${id} ["${label}"]`;
  }

  // Case 4: `subgraph Rete Locale (LAN)` (bare title with spaces/special chars)
  if (/[\s()[\]{}:;"']/.test(rest)) {
    const id = makeSubgraphId(rest);
    const label = sanitizeLabelContent(rest);
    return `${indent}subgraph ${id} ["${label}"]`;
  }

  return `${indent}subgraph ${rest}`;
}

/**
 * Finds the matching closing delimiter of a Mermaid node shape starting right after `open`.
 * Handles both quoted labels (even with accidental inner double quotes like `A["foo "bar" baz"]`)
 * and unquoted labels containing nested parentheses/brackets/braces like `A[Host A (192.168.1.10)]`.
 */
function findShapeClose(line: string, contentStart: number, shape: ShapeDef): number {
  const { open, close } = shape;
  const openChar = open[0];
  const closeChar = close[close.length - 1];
  const startsQuoted = line[contentStart] === '"';

  // For already-quoted labels, look for `"` followed immediately by `close` (taking the outermost match
  // before a statement boundary so accidental inner `"` in `A["Chi ha "IP"?"]` stays intact!).
  if (startsQuoted) {
    // Find the first `"` + `close` that is followed by EOL, whitespace, arrow, `&`, `;`, or `:::`
    for (let i = contentStart + 1; i <= line.length - close.length; i++) {
      if (line.startsWith(close, i) && line[i - 1] === '"') {
        const after = line.slice(i + close.length);
        if (after === '' || /^(\s|:::|&|;|-->|-.->|==>|---|-\.-|===|--|->)/.test(after)) {
          return i;
        }
      }
    }
    // Fallback: any `close` preceded by `"`
    for (let i = contentStart + 1; i <= line.length - close.length; i++) {
      if (line.startsWith(close, i) && line[i - 1] === '"') {
        return i;
      }
    }
  }

  // Unquoted label: track bracket/paren/brace nesting depth so `A[Host A (192.168.1.10)]`
  // or `A(Calc (x+1))` closes at the true matching shape delimiter!
  let depth = 0;
  let inQuotes = false;
  for (let i = contentStart; i <= line.length - close.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (inQuotes) continue;

    if (depth === 0 && line.startsWith(close, i)) {
      return i;
    }
    if (ch === openChar && openChar !== closeChar) {
      depth++;
    } else if (ch === closeChar && depth > 0) {
      depth--;
    }
  }

  return -1;
}

function repairFlowchartLine(line: string): string {
  if (!line.trim() || SKIP_FLOWCHART_LINE.test(line)) return line;
  if (/^\s*subgraph\b/i.test(line)) return repairSubgraphLine(line);

  // Convert inline arrow labels with special characters (e.g. `A -- ARP (Broadcast) --> B`)
  // into pipe-quoted syntax (`A -->|"ARP (Broadcast)"| B`) before scanning nodes.
  let work = line.replace(
    /(\s)--\s+([^->\n]+?)\s+-->(\s)/g,
    (_m, pre, text, post) => `${pre}-->|"${sanitizeLabelContent(text)}"|${post}`
  );
  work = work.replace(
    /(\s)-\.\s+([^.\n]+?)\s+\.->(\s)/g,
    (_m, pre, text, post) => `${pre}-.->|"${sanitizeLabelContent(text)}"|${post}`
  );
  work = work.replace(
    /(\s)==\s+([^=>\n]+?)\s+==>(\s)/g,
    (_m, pre, text, post) => `${pre}==>|"${sanitizeLabelContent(text)}"|${post}`
  );

  let out = '';
  let i = 0;
  let justSawEdgeOp = false;

  while (i < work.length) {
    // 1. Preserve whitespace
    if (work[i] === ' ' || work[i] === '\t') {
      out += work[i];
      i++;
      continue;
    }

    // 2. Pipe edge label right after an edge operator: `-->|label|`
    if (justSawEdgeOp && work[i] === '|') {
      const closePipe = work.indexOf('|', i + 1);
      if (closePipe > i) {
        const rawEdge = work.slice(i + 1, closePipe);
        const cleanEdge = sanitizeLabelContent(rawEdge);
        out += `|"${cleanEdge}"|`;
        i = closePipe + 1;
        justSawEdgeOp = false;
        continue;
      }
    }

    // 3. Edge operators (`-->`, `-.->`, `==>`, `---`, etc.)
    let matchedOp = '';
    for (const op of EDGE_OPERATORS) {
      if (work.startsWith(op, i)) {
        matchedOp = op;
        break;
      }
    }
    if (matchedOp) {
      out += matchedOp;
      i += matchedOp.length;
      justSawEdgeOp = true;
      continue;
    }

    // 4. Class attachment (`:::className`) — preserve verbatim
    if (work.startsWith(':::', i)) {
      const clsMatch = work.slice(i).match(/^:::[A-Za-z0-9_\-]+/);
      if (clsMatch) {
        out += clsMatch[0];
        i += clsMatch[0].length;
        justSawEdgeOp = false;
        continue;
      }
    }

    // 5. Node identifier (optionally followed by a shape opener)
    const idMatch = work.slice(i).match(/^([A-Za-z_][A-Za-z0-9_\-]*)/);
    if (idMatch) {
      const rawId = idMatch[1];
      let cursor = i + rawId.length;
      // Optional spaces between node ID and shape opener (e.g. `A ["Label"]`)
      let wsBetween = '';
      while (cursor < work.length && (work[cursor] === ' ' || work[cursor] === '\t')) {
        wsBetween += work[cursor];
        cursor++;
      }

      // Check if followed by a node shape opener
      let matchedShape: ShapeDef | null = null;
      for (const shape of NODE_SHAPES) {
        if (work.startsWith(shape.open, cursor)) {
          matchedShape = shape;
          break;
        }
      }

      if (matchedShape) {
        const contentStart = cursor + matchedShape.open.length;
        const closeIdx = findShapeClose(work, contentStart, matchedShape);
        if (closeIdx !== -1) {
          const rawContent = work.slice(contentStart, closeIdx);
          const cleanContent = sanitizeLabelContent(rawContent);
          const safeId = rawId === 'end' ? 'EndNode' : rawId;
          out += `${safeId}${matchedShape.open}"${cleanContent}"${matchedShape.close}`;
          i = closeIdx + matchedShape.close.length;
          justSawEdgeOp = false;
          continue;
        }
      }

      // Bare node ID (no shape on this occurrence)
      const safeId = rawId === 'end' ? 'EndNode' : rawId;
      out += safeId + wsBetween;
      i = cursor;
      justSawEdgeOp = false;
      continue;
    }

    // 6. Any other punctuation (`&`, `;`, etc.)
    out += work[i];
    i++;
    justSawEdgeOp = false;
  }

  return out;
}

export function cleanMermaidInput(rawCode: string): string {
  return String(rawCode || '')
    .replace(/\r\n/g, '\n')
    .replace(/```mermaid/gi, '')
    .replace(/```/g, '')
    .replace(/%%\{init[\s\S]*?\}%%/g, '')
    .trim()
    .replace(/;$/gm, '');
}

export function repairMermaidCode(rawCode: string): string {
  let fixed = cleanMermaidInput(rawCode);
  if (!fixed) return '';

  const lines = fixed.split('\n');
  const firstCodeIdx = lines.findIndex((l) => l.trim() !== '' && !l.trim().startsWith('%%'));
  if (firstCodeIdx === -1) return fixed;

  const firstLine = lines[firstCodeIdx].trim();
  if (!MERMAID_HEADERS.test(firstLine)) {
    lines.splice(firstCodeIdx, 0, 'flowchart TD');
  } else if (/^graph\b/i.test(firstLine)) {
    lines[firstCodeIdx] = lines[firstCodeIdx].replace(/^(\s*)graph\b/i, '$1flowchart');
  }

  const header = lines[firstCodeIdx].trim();
  const isFlowchart = /^flowchart\b/i.test(header);
  if (!isFlowchart) {
    // Do NOT apply flowchart bracket quoting to sequenceDiagram / erDiagram / classDiagram / mindmap / etc.
    return lines.join('\n');
  }

  for (let idx = firstCodeIdx + 1; idx < lines.length; idx++) {
    lines[idx] = repairFlowchartLine(lines[idx]);
  }

  return lines.join('\n');
}
