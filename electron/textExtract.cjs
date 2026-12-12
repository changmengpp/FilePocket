/**
 * 轻量文本提取器（供全文搜索 + AI 标签使用）。
 * 所有解析都在主进程完成，不上传原始文件；只有 AI 开启且用户触发时才会发送截断后的正文。
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('jszip');
const { readXlsx } = require('./xlsxReader.cjs');

const MAX_READ_BYTES = 8 * 1024 * 1024;

function stripXml(xml) {
  return String(xml || '')
    .replace(/<a:br\s*\/>/g, '\n')
    .replace(/<\/a:p>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

async function extractPdf(filePath, maxChars) {
  // pdfjs-dist 的 legacy 构建可以在 Node/Electron 主进程中做文字抽取。
  const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');
  const data = new Uint8Array(fs.readFileSync(filePath));
  const doc = await pdfjs.getDocument({
    data,
    useWorkerFetch: false,
    isEvalSupported: false,
    useSystemFonts: true,
  }).promise;
  const chunks = [];
  let size = 0;
  const pageCount = Math.min(doc.numPages, 120);
  for (let pageNo = 1; pageNo <= pageCount; pageNo += 1) {
    const page = await doc.getPage(pageNo);
    const content = await page.getTextContent();
    const line = content.items.map((item) => item.str).join(' ');
    chunks.push(line);
    size += line.length;
    if (size >= maxChars) break;
  }
  try {
    await doc.destroy();
  } catch {
    // ignore
  }
  return chunks.join('\n\n').slice(0, maxChars);
}

async function extractDocx(filePath, maxChars) {
  const mammoth = require('mammoth');
  const result = await mammoth.extractRawText({ path: filePath });
  return String(result.value || '').slice(0, maxChars);
}

async function extractXlsx(filePath, maxChars) {
  const { sheets } = await readXlsx(filePath, { maxRows: 500, maxCols: 48 });
  const parts = [];
  for (const sheet of sheets) {
    parts.push(`# ${sheet.name}`);
    for (const row of sheet.rows) {
      if (parts.join('\n').length > maxChars) break;
      parts.push(row.map((value) => String(value ?? '')).join('\t'));
    }
  }
  return parts.join('\n').slice(0, maxChars);
}

async function extractPptx(filePath, maxChars) {
  const buffer = fs.readFileSync(filePath);
  const zip = await JSZip.loadAsync(buffer);
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = Number(a.match(/(\d+)/)?.[1] || 0);
      const nb = Number(b.match(/(\d+)/)?.[1] || 0);
      return na - nb;
    });
  const parts = [];
  let size = 0;
  for (let i = 0; i < slideFiles.length; i += 1) {
    const xml = await zip.file(slideFiles[i]).async('string');
    const text = stripXml(xml);
    parts.push(`# 第 ${i + 1} 页\n${text}`);
    size += text.length;
    if (size >= maxChars) break;
  }
  return parts.join('\n\n').slice(0, maxChars);
}

async function extractPlain(filePath, maxChars, isHtml = false) {
  const stat = fs.statSync(filePath);
  const length = Math.min(stat.size, MAX_READ_BYTES);
  const fd = fs.openSync(filePath, 'r');
  const buffer = Buffer.alloc(length);
  try {
    fs.readSync(fd, buffer, 0, length, 0);
  } finally {
    fs.closeSync(fd);
  }
  let text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  if (isHtml) text = stripHtml(text);
  return text.slice(0, maxChars);
}

/**
 * @param {string} filePath
 * @param {string} ext
 * @param {{maxChars?: number, maxBytes?: number}} [options]
 * @returns {Promise<{text: string, parser: string}>}
 */
async function extractText(filePath, ext, options = {}) {
  const maxChars = options.maxChars || 60000;
  const maxBytes = (options.maxBytes || 25) * 1024 * 1024;
  const lower = String(ext || '').toLowerCase();
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return { text: '', parser: 'missing' };
  }
  if (stat.size > maxBytes) return { text: '', parser: 'too-large' };
  try {
    switch (lower) {
      case 'pdf':
        return { text: await extractPdf(filePath, maxChars), parser: 'pdf' };
      case 'docx':
        return { text: await extractDocx(filePath, maxChars), parser: 'docx' };
      case 'xlsx':
      case 'xlsm':
        return { text: await extractXlsx(filePath, maxChars), parser: 'xlsx' };
      case 'pptx':
        return { text: await extractPptx(filePath, maxChars), parser: 'pptx' };
      case 'csv':
      case 'tsv':
        return { text: await extractPlain(filePath, maxChars), parser: 'csv' };
      case 'html':
      case 'htm':
        return { text: await extractPlain(filePath, maxChars, true), parser: 'html' };
      case 'doc':
      case 'xls':
      case 'ppt':
      case 'exe':
      case 'msi':
      case 'zip':
      case 'rar':
      case '7z':
      case 'png':
      case 'jpg':
      case 'jpeg':
      case 'gif':
      case 'webp':
      case 'bmp':
      case 'mp4':
      case 'mkv':
      case 'mov':
      case 'mp3':
      case 'wav':
        return { text: '', parser: 'unsupported' };
      default:
        return { text: await extractPlain(filePath, maxChars), parser: 'text' };
    }
  } catch (error) {
    console.warn(`[text] 解析失败 ${path.basename(filePath)}: ${error.message}`);
    return { text: '', parser: 'error', error: error.message };
  }
}

function summarizeText(text, maxLength = 180) {
  const clean = String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`~[\]()|-]{1,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, maxLength).trim()}…`;
}

const ANOMALY_TEXT_EXTS = new Set([
  'txt', 'md', 'markdown', 'mdx', 'json', 'jsonc', 'csv', 'tsv',
  'pdf', 'docx', 'xlsx', 'xlsm', 'pptx',
  'py', 'js', 'ts', 'tsx', 'jsx', 'html', 'css', 'xml', 'yml', 'yaml',
]);

/**
 * 空文档 / 乱码检测。只在真正有内容语义的格式上启用图片、EXE、压缩包没有正文是正常的。
 * @param {string} text
 * @param {string} ext
 * @param {string} parser
 */
function detectAnomaly(text, ext, parser = '') {
  const lower = String(ext || '').toLowerCase();
  if (!ANOMALY_TEXT_EXTS.has(lower) && !String(parser).startsWith('text')) {
    return { kind: '', reason: '' };
  }
  const value = String(text || '').trim();
  if (!value) {
    return { kind: 'empty', reason: '没有提取到可分析正文（可能是空文档、扫描件或受保护文件）。' };
  }

  const sample = value.slice(0, 20000);
  const replacement = (sample.match(/\uFFFD/g) || []).length;
  const controls = (sample.match(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g) || []).length;
  const privateUse = (sample.match(/[\uE000-\uF8FF]/g) || []).length;
  const visible = (sample.match(/[\p{L}\p{N}]/gu) || []).length;
  const ratio = (count) => count / Math.max(1, sample.length);

  if (ratio(replacement) > 0.02) {
    return { kind: 'garbled', reason: '正文包含较多替换字符，可能是编码错误的乱码文档。' };
  }
  if (ratio(controls) > 0.012 || ratio(privateUse) > 0.04) {
    return { kind: 'garbled', reason: '正文包含大量控制字符或私有区字符，疑似二进制/乱码。' };
  }
  // 长文本中几乎没有字母/数字/汉字，通常是错误解析出来的二进制内容。
  if (sample.length > 160 && ratio(visible) < 0.12) {
    return { kind: 'garbled', reason: '正文可读字符比例过低，疑似乱码或非文本内容。' };
  }
  return { kind: '', reason: '' };
}

module.exports = { extractText, summarizeText, stripHtml, stripXml, detectAnomaly };
