/**
 * 纯 JS 的 XLSX 读取器（基于 JSZip + XML），用于预览与正文抽取。
 * 不依赖原生模块，也不会因为工作簿内嵌图表/透视表而整体解析失败。
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('jszip');

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

function decodeXml(value) {
  return String(value || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function collectText(xml) {
  return [...String(xml || '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi)]
    .map((match) => decodeXml(match[1]))
    .join('');
}

function columnIndex(ref) {
  const letters = String(ref || '').match(/^[A-Z]+/i)?.[0]?.toUpperCase();
  if (!letters) return -1;
  let index = 0;
  for (const char of letters) index = index * 26 + (char.charCodeAt(0) - 64);
  return index - 1;
}

function excelDate(value) {
  if (!Number.isFinite(value)) return value;
  const ms = Math.round((value - 25569) * 86400 * 1000);
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (n) => String(n).padStart(2, '0');
  const hasTime = value % 1 !== 0;
  return hasTime
    ? `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(
        date.getUTCMinutes()
      )}`
    : `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function parseSharedStrings(xml) {
  const values = [];
  for (const match of String(xml || '').matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/gi)) {
    values.push(collectText(match[1]));
  }
  return values;
}

function parseDateStyles(stylesXml) {
  const xml = String(stylesXml || '');
  const customDateIds = new Set();
  for (const match of xml.matchAll(/<numFmt\b([^>]*)\/?>/gi)) {
    const attrs = match[1];
    const id = Number(attrs.match(/numFmtId="(\d+)"/)?.[1]);
    const code = attrs.match(/formatCode="([^"]*)"/)?.[1] || '';
    if (id && /[ymdhs]/i.test(code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, ''))) {
      customDateIds.add(id);
    }
  }
  const xfsBlock = xml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/i)?.[1] || '';
  const bools = [];
  for (const match of xfsBlock.matchAll(/<xf\b([^>]*)\/?>/gi)) {
    const numFmtId = Number(match[1].match(/numFmtId="(\d+)"/)?.[1] || 0);
    bools.push(BUILTIN_DATE_FORMATS.has(numFmtId) || customDateIds.has(numFmtId));
  }
  return bools;
}

function resolveTarget(target) {
  const clean = String(target || '').replace(/\\/g, '/');
  if (clean.startsWith('/')) return clean.slice(1);
  if (clean.startsWith('xl/')) return path.posix.normalize(clean);
  return path.posix.normalize(path.posix.join('xl', clean));
}

async function parseWorkbook(zip) {
  const workbookFile = zip.file('xl/workbook.xml');
  if (!workbookFile) throw new Error('不是有效的 XLSX 工作簿');
  const workbookXml = await workbookFile.async('string');
  const relsFile = zip.file('xl/_rels/workbook.xml.rels');
  const relsXml = relsFile ? await relsFile.async('string') : '';
  const relMap = new Map();
  for (const match of relsXml.matchAll(/<Relationship\b([^>]*)\/?>/gi)) {
    const attrs = match[1];
    const id = attrs.match(/Id="([^"]+)"/)?.[1];
    const target = attrs.match(/Target="([^"]+)"/)?.[1];
    if (id && target) relMap.set(id, target);
  }
  const sheets = [];
  for (const match of workbookXml.matchAll(/<sheet\b([^>]*)\/?>/gi)) {
    const attrs = match[1];
    const name = decodeXml(attrs.match(/name="([^"]*)"/)?.[1] || 'Sheet');
    const rid = attrs.match(/r:id="([^"]+)"/)?.[1];
    const target = relMap.get(rid);
    if (target) sheets.push({ name, path: resolveTarget(target) });
  }
  return sheets;
}

/**
 * @param {string} filePath
 * @param {{maxRows?: number, maxCols?: number}} options
 * @returns {Promise<{sheets: Array<{name:string, rows: Array<Array<string|number|boolean>>, columns:number, truncated:boolean}>}>}
 */
async function readXlsx(filePath, options = {}) {
  const maxRows = Math.max(1, options.maxRows || 300);
  const maxCols = Math.max(1, options.maxCols || 48);
  const zip = await JSZip.loadAsync(fs.readFileSync(filePath));
  const sheetDefs = await parseWorkbook(zip);
  const sharedStrings = parseSharedStrings(
    zip.file('xl/sharedStrings.xml') ? await zip.file('xl/sharedStrings.xml').async('string') : ''
  );
  const dateStyles = parseDateStyles(
    zip.file('xl/styles.xml') ? await zip.file('xl/styles.xml').async('string') : ''
  );

  const sheets = [];
  for (const def of sheetDefs.slice(0, 12)) {
    const sheetFile = zip.file(def.path);
    if (!sheetFile) continue;
    const xml = await sheetFile.async('string');
    const rowMap = new Map();
    let truncated = false;
    let maxColumn = 0;
    for (const rowMatch of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/gi)) {
      const rowNumber = Number(rowMatch[1].match(/\br="(\d+)"/)?.[1] || rowMap.size + 1);
      if (rowNumber > maxRows) {
        truncated = true;
        continue;
      }
      const cells = [];
      for (const cellMatch of rowMatch[2].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/gi)) {
        const attrs = cellMatch[1];
        const body = cellMatch[2];
        const ref = attrs.match(/\br="([A-Z]+\d+)"/i)?.[1];
        const col = ref ? columnIndex(ref) : cells.length;
        if (col < 0 || col >= maxCols) {
          truncated = true;
          continue;
        }
        const type = attrs.match(/\bt="([^"]+)"/)?.[1] || 'n';
        const styleIndex = Number(attrs.match(/\bs="(\d+)"/)?.[1] || 0);
        const raw = body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/i)?.[1];
        const inline = body.match(/<is(?:\s[^>]*)?>([\s\S]*?)<\/is>/i)?.[1];
        let value = '';
        if (type === 's') {
          value = sharedStrings[Number(raw)] ?? '';
        } else if (type === 'inlineStr') {
          value = collectText(inline || body);
        } else if (type === 'b') {
          value = raw === '1';
        } else if (type === 'str' || type === 'e') {
          value = decodeXml(raw || '');
        } else if (raw !== undefined) {
          const num = Number(raw);
          value = dateStyles[styleIndex] && Number.isFinite(num) ? excelDate(num) : Number.isFinite(num) ? num : decodeXml(raw);
        }
        cells[col] = value;
        maxColumn = Math.max(maxColumn, col + 1);
      }
      const normalized = Array.from({ length: Math.max(1, cells.length) }, (_, index) => cells[index] ?? '');
      if (normalized.some((value) => value !== '')) rowMap.set(rowNumber, normalized);
    }
    const rows = [];
    for (let row = 1; row <= Math.min(maxRows, Math.max(0, ...rowMap.keys())); row += 1) {
      if (rowMap.has(row)) rows.push(rowMap.get(row));
      else if (rows.length) rows.push([]);
    }
    sheets.push({ name: def.name, rows, columns: maxColumn, truncated });
  }
  return { sheets };
}

module.exports = { readXlsx, excelDate, parseSharedStrings, columnIndex };
