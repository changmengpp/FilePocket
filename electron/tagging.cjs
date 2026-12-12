/**
 * 规则标签生成器。
 * ------------------------------------------------------------
 * 即使不配置 AI，导入文件后也会立即得到一组“内容主题标签”。
 * 这是可解释的本地规则：文件路径 / 文件名 / 正文关键词 + 后缀语义。
 * AI 标签只作为增强层，两者可以共存，用户也可以随时手改。
 */
'use strict';

const path = require('node:path');

const TAG_COLORS = [
  '#E05252', '#D97706', '#CA8A04', '#65A30D', '#0F9E87', '#0891B2',
  '#4F7CFF', '#7C3AED', '#C026D3', '#DB2777', '#B45309', '#475569',
];

/**
 * patterns 针对文件名、目录名、正文都匹配；exts 用于限定只对特定格式生效。
 * weight 是排序权重，正文中重复出现会加分，但最多计算 5 次，避免刷屏。
 */
const TAG_RULES = [
  { name: '合同', category: '主题', color: '#E05252', weight: 8, patterns: [/合同/i, /协议/i, /contract/i, /agreement/i, /nda\b/i, /条款/i] },
  { name: '票据', category: '主题', color: '#D97706', weight: 8, patterns: [/发票/i, /票据/i, /收据/i, /invoice/i, /receipt/i, /报销单/i] },
  { name: '实验报告', category: '学科', color: '#0F9E87', weight: 8, patterns: [/实验报告/i, /实验记录/i, /lab\s*report/i, /实验数据/i] },
  { name: '学术论文', category: '学科', color: '#7C3AED', weight: 7, patterns: [/论文/i, /文献/i, /研究综述/i, /abstract\b/i, /references?\b/i, /paper\b/i] },
  { name: '数学', category: '学科', color: '#4F7CFF', weight: 6, patterns: [/数学/i, /微积分/i, /线性代数/i, /概率论/i, /calculus/i, /algebra/i, /theorem\b/i] },
  { name: '英语', category: '学科', color: '#DB2777', weight: 6, patterns: [/英语/i, /四级/i, /六级/i, /雅思/i, /托福/i, /english/i, /ielts/i, /toefl/i, /vocabulary/i] },
  { name: '人工智能', category: '主题', color: '#8B5CF6', weight: 7, patterns: [/人工智能/i, /机器学习/i, /深度学习/i, /神经网络/i, /machine\s*learning/i, /deep\s*learning/i, /neural/i, /\bllm\b/i, /大模型/i] },
  { name: '深度学习', category: '学科', color: '#7C3AED', weight: 7, patterns: [/深度学习/i, /deep\s*learning/i, /反向传播/i, /backpropagation/i] },
  { name: '神经网络', category: '学科', color: '#4F7CFF', weight: 6, patterns: [/卷积神经网络/i, /\bcnn\b/i, /神经网络/i, /neural\s*network/i, /resnet/i, /transformer/i] },
  { name: '图像分类', category: '学科', color: '#8B5CF6', weight: 6, patterns: [/图像分类/i, /image\s*classification/i, /cifar/i, /imagenet/i, /分类准确率/i] },
  { name: '实验数据', category: '学科', color: '#0891B2', weight: 5, patterns: [/实验数据/i, /训练集/i, /测试集/i, /dataset/i, /准确率/i] },
  { name: 'PyTorch', category: '技术', color: '#E05252', weight: 5, patterns: [/pytorch/i, /torch\.nn/i] },
  { name: '算法', category: '学科', color: '#0891B2', weight: 6, patterns: [/算法/i, /数据结构/i, /动态规划/i, /leetcode/i, /algorithm/i, /复杂度/i] },
  { name: '编程', category: '技术', color: '#0F9E87', weight: 5, patterns: [/代码/i, /编程/i, /程序/i, /code\b/i, /function\b/i, /class\b/i] },
  { name: '前端', category: '技术', color: '#4F7CFF', weight: 5, patterns: [/前端/i, /react/i, /vue\b/i, /typescript/i, /javascript/i, /css\b/i, /组件/i] },
  { name: '后端', category: '技术', color: '#475569', weight: 5, patterns: [/后端/i, /服务端/i, /接口文档/i, /\bapi\b/i, /数据库/i, /backend/i] },
  { name: '会议', category: '主题', color: '#CA8A04', weight: 7, patterns: [/会议/i, /纪要/i, /meeting/i, /minutes\b/i, /周会/i, /评审会/i] },
  { name: '项目', category: '项目', color: '#D97706', weight: 5, patterns: [/项目/i, /项目计划/i, /里程碑/i, /roadmap/i, /kickoff/i, /需求文档/i, /\bprd\b/i] },
  { name: '财务', category: '主题', color: '#65A30D', weight: 6, patterns: [/财务/i, /预算/i, /报销/i, /成本/i, /营收/i, /利润/i, /finance/i, /budget/i] },
  { name: '数据', category: '技术', color: '#0891B2', weight: 4, patterns: [/数据分析/i, /数据可视化/i, /统计/i, /dataset/i, /dashboard/i, /报表/i, /excel/i] },
  { name: '设计', category: '主题', color: '#C026D3', weight: 5, patterns: [/设计/i, /视觉/i, /交互/i, /figma/i, /\bui\b/i, /\bux\b/i, /design/i] },
  { name: '教程', category: '主题', color: '#4F7CFF', weight: 4, patterns: [/教程/i, /指南/i, /入门/i, /tutorial/i, /guide/i, /how\s*to/i] },
  { name: '笔记', category: '主题', color: '#CA8A04', weight: 4, patterns: [/笔记/i, /notes?\b/i, /备忘/i, /知识点/i] },
  { name: '法律', category: '主题', color: '#B45309', weight: 5, patterns: [/法律/i, /法务/i, /诉讼/i, /legal/i, /law\b/i, /隐私政策/i] },
  { name: '简历', category: '主题', color: '#DB2777', weight: 6, patterns: [/简历/i, /resume\b/i, /\bcv\b/i, /求职/i] },
  { name: '安全', category: '技术', color: '#E05252', weight: 5, patterns: [/安全/i, /漏洞/i, /渗透/i, /security/i, /vulnerab/i, /加密/i] },
  { name: '产品', category: '主题', color: '#D97706', weight: 4, patterns: [/产品/i, /用户研究/i, /交互设计/i, /需求分析/i, /product\b/i] },
  { name: '汇报', category: '主题', color: '#F08A4B', weight: 4, patterns: [/汇报/i, /总结/i, /述职/i, /presentation/i, /发布会/i] },
  { name: '阅读', category: '主题', color: '#475569', weight: 3, patterns: [/读书/i, /书摘/i, /阅读/i, /reading/i] },
];

const EXT_TAGS = {
  py: [{ name: 'Python', category: '技术', color: '#0891B2' }],
  js: [{ name: 'JavaScript', category: '技术', color: '#CA8A04' }],
  mjs: [{ name: 'JavaScript', category: '技术', color: '#CA8A04' }],
  cjs: [{ name: 'JavaScript', category: '技术', color: '#CA8A04' }],
  ts: [{ name: 'TypeScript', category: '技术', color: '#4F7CFF' }],
  tsx: [{ name: 'TypeScript', category: '技术', color: '#4F7CFF' }, { name: 'React', category: '技术', color: '#0891B2' }],
  jsx: [{ name: 'React', category: '技术', color: '#0891B2' }],
  go: [{ name: 'Go', category: '技术', color: '#0F9E87' }],
  rs: [{ name: 'Rust', category: '技术', color: '#B45309' }],
  java: [{ name: 'Java', category: '技术', color: '#E05252' }],
  sql: [{ name: 'SQL', category: '技术', color: '#475569' }],
  pptx: [{ name: '演示文稿', category: '主题', color: '#F08A4B' }],
  ppt: [{ name: '演示文稿', category: '主题', color: '#F08A4B' }],
  xlsx: [{ name: '表格数据', category: '主题', color: '#12A594' }],
  xls: [{ name: '表格数据', category: '主题', color: '#12A594' }],
  csv: [{ name: '表格数据', category: '主题', color: '#12A594' }],
  exe: [{ name: '软件安装包', category: '主题', color: '#64748B' }],
  msi: [{ name: '软件安装包', category: '主题', color: '#64748B' }],
};

function colorForName(name) {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return TAG_COLORS[Math.abs(hash) % TAG_COLORS.length];
}

function countHits(haystack, pattern, cap = 5) {
  if (!(pattern instanceof RegExp)) return 0;
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
  const re = new RegExp(pattern.source, flags);
  let count = 0;
  let match;
  while ((match = re.exec(haystack)) && count < cap) {
    count += 1;
    if (match[0].length === 0) re.lastIndex += 1;
  }
  return count;
}

/**
 * @param {{name: string, path: string, ext: string}} file
 * @param {string} text
 * @returns {Array<{name: string, category: string, color: string, score: number, source: string}>}
 */
function generateHeuristicTags(file, text = '') {
  const lowerText = String(text || '').toLowerCase().slice(0, 20000);
  // 只用文件名做“强证据”，不把所在目录拼进来，避免某个文件夹名污染所有文件。
  const fileName = String(file.name || '').toLowerCase();
  const candidates = new Map();

  const add = (entry, score) => {
    const current = candidates.get(entry.name);
    if (current) {
      current.score += score;
    } else {
      candidates.set(entry.name, {
        name: entry.name,
        category: entry.category || '主题',
        color: entry.color || colorForName(entry.name),
        source: 'heuristic',
        score,
      });
    }
  };

  for (const rule of TAG_RULES) {
    let nameHits = 0;
    let bodyHits = 0;
    for (const pattern of rule.patterns) {
      nameHits += countHits(fileName, pattern, 3);
      bodyHits += countHits(lowerText, pattern, 3);
    }
    // 收紧判定：文件名命中，或正文至少出现 2 次，才算主题匹配。
    // 正文只偶然提一次“简历/合同”不会再给无关文件打标签。
    if (nameHits > 0 || bodyHits >= 2) {
      add(rule, Math.min(nameHits * 3 + bodyHits, 12) + rule.weight);
    }
  }

  for (const tag of EXT_TAGS[file.ext] || []) {
    add(tag, 3);
  }

  if (file.ext && ['py', 'js', 'ts', 'tsx', 'jsx', 'go', 'rs', 'java', 'c', 'cpp', 'cs', 'php', 'rb', 'sql'].includes(file.ext)) {
    add({ name: '编程', category: '技术', color: '#0F9E87' }, 4);
  }

  if (!candidates.size) {
    add({ name: '待整理', category: '状态', color: '#64748B' }, 1);
  }

  const ranked = Array.from(candidates.values()).sort((a, b) => b.score - a.score);
  const picked = [];
  const usedCategories = new Map();
  // 规则标签同样保持克制：最多 4 个，每个分类最多 2 个。
  for (const item of ranked) {
    const count = usedCategories.get(item.category) || 0;
    if (count < 2 && picked.length < 4) {
      picked.push(item);
      usedCategories.set(item.category, count + 1);
    }
  }
  for (const item of ranked) {
    if (picked.length >= 4) break;
    if (!picked.includes(item)) picked.push(item);
  }
  return picked;
}

/** 把 AI 返回的字符串整理成稳定、去重、长度合理的标签；默认只保留一个。 */
function normalizeAiTags(rawTags, max = 1) {
  const seen = new Set();
  const tags = [];
  const generic = new Set(['文档', '文件', '内容', '资料', '其他', '未知', '标签']);
  for (const raw of rawTags || []) {
    const name = String(raw || '')
      .replace(/^#+/, '')
      .replace(/[，,。.;；:：]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 24);
    if (!name || generic.has(name)) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push({ name, category: '主题', color: colorForName(name), source: 'ai' });
    if (tags.length >= max) break;
  }
  return tags;
}

module.exports = { TAG_COLORS, TAG_RULES, generateHeuristicTags, normalizeAiTags, colorForName };
