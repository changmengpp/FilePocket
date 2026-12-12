/**
 * 文档预览生成器。
 * 设计原则：能本地解析的全部本地解析，不依赖 Office / LibreOffice / 网络。
 *  - DOCX -> HTML（mammoth）
 *  - XLSX/CSV -> 结构化单元格
 *  - PPTX -> 幻灯片文字与内嵌图片
 *  - PDF -> 原始字节交给渲染进程的 PDF.js
 *  - 图片/文本/代码 -> 直读或协议流
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('jszip');

const { canPreview, TEXT_EXTS } = require('./fileTypes.cjs');
const { readXlsx } = require('./xlsxReader.cjs');

const MAX_PREVIEW_BYTES = 80 * 1024 * 1024;

const MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  avif: 'image/avif',
  pdf: 'application/pdf',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
};

function mimeFor(ext) {
  return MIME[String(ext || '').toLowerCase()] || 'application/octet-stream';
}

function fileUrlForId(id) {
  return `kura://file/${encodeURIComponent(id)}`;
}

function decodeXmlText(value) {
  return String(value || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

async function parsePdf(_filePath, row) {
  return { kind: 'pdf', url: fileUrlForId(row.id), ext: row.ext };
}

async function parseDocx(filePath) {
  const mammoth = require('mammoth');
  const result = await mammoth.convertToHtml(
    { path: filePath },
    {
      convertImage: mammoth.images.imgElement(async (image) => {
        const base64 = await image.read('base64');
        return { src: `data:${image.contentType};base64,${base64}` };
      }),
    }
  );
  return {
    kind: 'html',
    html: String(result.value || '').slice(0, 2_000_000),
    warnings: (result.messages || []).map((message) => message.message).slice(0, 8),
  };
}

async function parseXlsx(filePath) {
  const parsed = await readXlsx(filePath, { maxRows: 300, maxCols: 48 });
  return { kind: 'sheet', sheets: parsed.sheets, workbookName: path.basename(filePath) };
}

function parseCsvText(text) {
  const delimiter = text.includes('\t') ? '\t' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      if (rows.length >= 500) break;
    } else if (ch !== '\r') {
      cell += ch;
    }
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

async function parseCsv(filePath) {
  const text = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  const rows = parseCsvText(text.slice(0, 2_000_000));
  return {
    kind: 'sheet',
    sheets: [{ name: path.basename(filePath), rows, columns: Math.max(...rows.map((row) => row.length), 0), truncated: rows.length >= 500 }],
  };
}

function paragraphTexts(xml) {
  const paragraphs = String(xml || '').split(/<\/a:p>/i);
  const lines = [];
  for (const paragraph of paragraphs) {
    const parts = [...paragraph.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/gi)].map((match) => decodeXmlText(match[1]));
    const line = parts.join('').trim();
    if (line) lines.push(line);
  }
  return lines;
}

async function parsePptx(filePath) {
  const zip = await JSZip.loadAsync(fs.readFileSync(filePath));
  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => Number(a.match(/(\d+)/)?.[1] || 0) - Number(b.match(/(\d+)/)?.[1] || 0));
  const slides = [];
  for (const slideName of slideNames.slice(0, 60)) {
    const xml = await zip.file(slideName).async('string');
    const lines = paragraphTexts(xml);
    const relName = slideName.replace('slides/', 'slides/_rels/') + '.rels';
    const relFile = zip.file(relName);
    const images = [];
    if (relFile) {
      const rels = await relFile.async('string');
      const targets = [...rels.matchAll(/Target="([^"]*media\/[^"]+)"/gi)].map((match) => match[1]);
      for (const target of targets.slice(0, 3)) {
        const mediaPath = path.posix.normalize(path.posix.join('ppt/slides', target));
        const imageFile = zip.file(mediaPath);
        if (!imageFile) continue;
        const ext = path.extname(mediaPath).slice(1).toLowerCase();
        if (!MIME[ext]) continue;
        const base64 = await imageFile.async('base64');
        images.push({ src: `data:${MIME[ext]};base64,${base64}`, alt: path.basename(mediaPath) });
      }
    }
    slides.push({
      index: slides.length + 1,
      title: lines[0] || `第 ${slides.length + 1} 页`,
      lines: lines.slice(0, 24),
      images,
    });
  }
  return { kind: 'slides', slides, slideCount: slideNames.length };
}

function looksBinary(buffer) {
  const probe = buffer.subarray(0, 4096);
  for (const byte of probe) if (byte === 0) return true;
  return false;
}

/**
 * @param {{id:string,path:string,name:string,ext:string,size:number}} row
 * @param {object} config
 */
async function getPreview(row, config) {
  const ext = String(row.ext || '').toLowerCase();
  const exists = fs.existsSync(row.path);
  if (!exists) {
    return { kind: 'missing', message: '原始文件已不在原路径。索引仍然保留，你可以恢复文件后重新扫描。' };
  }
  if (!canPreview(ext)) {
    return {
      kind: 'unsupported',
      message: `.${ext || '文件'} 暂不支持内置预览。KuraDocs 不会为了预览而转换或修改原文件，请使用系统默认程序打开。`,
    };
  }
  if (row.size > Math.min(config.preview.maxFileSizeMB * 1024 * 1024, MAX_PREVIEW_BYTES)) {
    return {
      kind: 'too-large',
      message: `文件超过 ${config.preview.maxFileSizeMB} MB 的预览上限。可调整设置，或直接使用系统程序打开。`,
    };
  }

  try {
    if (ext === 'pdf') return parsePdf(row.path, row);
    if (ext === 'docx') return parseDocx(row.path);
    if (ext === 'xlsx') return parseXlsx(row.path);
    if (ext === 'csv' || ext === 'tsv') return parseCsv(row.path);
    if (ext === 'pptx') return parsePptx(row.path);
    if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif'].includes(ext)) {
      return { kind: 'image', url: fileUrlForId(row.id), ext };
    }
    if (['mp4', 'webm', 'mov', 'mp3', 'wav', 'm4a'].includes(ext)) {
      return { kind: 'media', url: fileUrlForId(row.id), ext, mime: mimeFor(ext) };
    }
    if (TEXT_EXTS.has(ext) || ext === '') {
      const buffer = fs.readFileSync(row.path);
      if (looksBinary(buffer)) return { kind: 'unsupported', message: '检测到二进制内容，无法作为文本预览。' };
      const text = buffer.toString('utf8').replace(/^\uFEFF/, '').slice(0, config.preview.maxTextChars);
      return { kind: ext === 'md' || ext === 'markdown' ? 'markdown' : 'text', text, ext, language: ext };
    }
    return { kind: 'unsupported', message: '暂不支持该格式的内置预览。' };
  } catch (error) {
    return { kind: 'error', message: `预览解析失败：${error.message}` };
  }
}

function readFileBytes(row, config) {
  if (!row) throw new Error('文件不存在');
  if (!fs.existsSync(row.path)) throw new Error('原始文件已不在原路径');
  const limit = Math.min(config.preview.maxFileSizeMB * 1024 * 1024, MAX_PREVIEW_BYTES);
  if (row.size > limit) throw new Error(`文件超过 ${config.preview.maxFileSizeMB} MB 的预览上限`);
  return fs.readFileSync(row.path);
}

module.exports = {
  getPreview,
  readFileBytes,
  fileUrlForId,
  mimeFor,
  parseCsvText,
  MAX_PREVIEW_BYTES,
};
