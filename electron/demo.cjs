/**
 * 首次体验资料库。
 * 只复制程序自带的示例文档到 KuraData/demo-library，绝不触碰用户文件。
 * 示例内容全部为本项目原创，采用 CC0；可以放心修改、删除。
 */
'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const DEMO_TAGS = {
  实验报告: ['#0F9E87', '主题'],
  深度学习: ['#7C3AED', '主题'],
  图像分类: ['#8B5CF6', '主题'],
  人工智能: ['#8B5CF6', '主题'],
  学术写作: ['#475569', '主题'],
  实验数据: ['#0891B2', '学科'],
  卷积神经网络: ['#7C3AED', '学科'],
  PyTorch: ['#E05252', '技术'],
  模型评估: ['#0F9E87', '学科'],
  合同: ['#E05252', '主题'],
  法律: ['#B45309', '主题'],
  租赁: ['#D97706', '主题'],
  押金条款: ['#CA8A04', '主题'],
  风险审查: ['#E05252', '主题'],
  民法典: ['#B45309', '主题'],
  2024: ['#64748B', '主题'],
  票据: ['#D97706', '主题'],
  财务: ['#65A30D', '主题'],
  采购: ['#CA8A04', '主题'],
  报销: ['#B45309', '主题'],
  办公: ['#475569', '主题'],
  英语: ['#DB2777', '学科'],
  六级: ['#C026D3', '学科'],
  笔记: ['#CA8A04', '主题'],
  单词: ['#DB2777', '主题'],
  备考: ['#C026D3', '主题'],
  前端: ['#4F7CFF', '技术'],
  React: ['#0891B2', '技术'],
  设计系统: ['#C026D3', '主题'],
  组件: ['#4F7CFF', '技术'],
  工程规范: ['#475569', '技术'],
  可访问性: ['#0F9E87', '技术'],
  数据分析: ['#0891B2', '技术'],
  报表: ['#12A594', '主题'],
  预算: ['#65A30D', '主题'],
  季度复盘: ['#0F9E87', '主题'],
  经营分析: ['#65A30D', '主题'],
  收入结构: ['#12A594', '主题'],
  产品: ['#D97706', '主题'],
  汇报: ['#F08A4B', '主题'],
  发布会: ['#C026D3', '主题'],
  路线图: ['#D97706', '项目'],
  演示文稿: ['#F08A4B', '主题'],
  算法: ['#0891B2', '学科'],
  Python: ['#0891B2', '技术'],
  动态规划: ['#0F9E87', '学科'],
  竞赛: ['#E05252', '主题'],
  代码: ['#0F9E87', '技术'],
  后端: ['#475569', '技术'],
  API: ['#4F7CFF', '技术'],
  文档: ['#64748B', '主题'],
  鉴权: ['#E05252', '技术'],
  数据库: ['#0891B2', '技术'],
  会议: ['#CA8A04', '主题'],
  项目: ['#D97706', '项目'],
  纪要: ['#CA8A04', '主题'],
  里程碑: ['#F08A4B', '项目'],
  协作: ['#0F9E87', '主题'],
  数学: ['#4F7CFF', '学科'],
  极限: ['#7C3AED', '学科'],
  证明: ['#475569', '学科'],
  微积分: ['#4F7CFF', '学科'],
  设计: ['#C026D3', '主题'],
  视觉: ['#DB2777', '主题'],
  品牌: ['#C026D3', '主题'],
  封面: ['#8B5CF6', '主题'],
  数据: ['#0891B2', '技术'],
  可视化: ['#0F9E87', '技术'],
  图表: ['#12A594', '主题'],
  JSON: ['#CA8A04', '技术'],
  教程: ['#4F7CFF', '主题'],
  使用手册: ['#475569', '主题'],
  文档管理: ['#0F9E87', '主题'],
  标签: ['#C026D3', '主题'],
  标签体系: ['#7C3AED', '主题'],
  隐私: ['#B45309', '主题'],
  模板: ['#64748B', '主题'],
  灵感: ['#EC4899', '自定义'],
  重要: ['#E05252', '状态'],
};

// 示例标签来源：让标签库同时展示“AI 提炼 / 规则预生成 / 手动创建”三种来源。
const AI_DEMO_TAGS = new Set([
  '深度学习',
  '图像分类',
  '人工智能',
  '风险审查',
  '设计系统',
  '季度复盘',
  '路线图',
  '动态规划',
  '数据可视化',
  '标签体系',
  '学术写作',
  '经营分析',
  '收入结构',
  '卷积神经网络',
]);

const MANUAL_DEMO_TAGS = new Set(['2024', '项目', '重要', '隐私']);

const DEMO_FILES = [
  {
    match: '实验报告_深度学习图像分类.docx',
    tags: ['实验报告', '人工智能', '深度学习', '图像分类', '卷积神经网络', 'PyTorch', '模型评估', '实验数据', '重要', '学术写作'],
    favorite: true,
  },
  {
    match: '房屋租赁合同_2024.pdf',
    tags: ['合同', '法律', '租赁', '押金条款', '风险审查', '民法典', '2024'],
    favorite: true,
  },
  { match: '采购发票_办公设备.csv', tags: ['票据', '财务', '采购', '报销', '办公'] },
  { match: '英语六级备考笔记.md', tags: ['英语', '六级', '笔记', '单词', '备考'] },
  { match: 'React组件设计规范.docx', tags: ['前端', 'React', '设计系统', '组件', '工程规范', '可访问性'] },
  { match: '季度财务分析.xlsx', tags: ['财务', '数据分析', '报表', '预算', '季度复盘', '经营分析', '收入结构', '2024'] },
  { match: '产品发布会_Kura.pptx', tags: ['产品', '汇报', '发布会', '路线图', '演示文稿'] },
  { match: '算法竞赛_动态规划.py', tags: ['算法', 'Python', '动态规划', '竞赛', '代码'] },
  { match: 'API接口文档.md', tags: ['后端', 'API', '文档', '鉴权', '数据库'] },
  { match: '会议纪要_项目Kickoff.txt', tags: ['会议', '项目', '纪要', '里程碑', '协作'] },
  { match: '数学分析_极限与连续.md', tags: ['数学', '微积分', '极限', '证明', '笔记'] },
  { match: 'Kura_视觉概念.png', tags: ['设计', '视觉', '品牌', '封面'] },
  { match: '数据可视化_dashboard.json', tags: ['数据', '可视化', '图表', 'JSON', '前端'] },
  { match: 'KuraDocs_使用手册.md', tags: ['教程', '使用手册', '文档管理', '标签', '标签体系'] },
  { match: '隐私政策_模板.md', tags: ['隐私', '法律', '模板', '文档'] },
];

const DEMO_TRASH = [
  { match: '采购发票_办公设备.csv', days: 2 },
  { match: '隐私政策_模板.md', days: 6 },
];

function findSampleSource(app) {
  const candidates = [
    path.join(process.resourcesPath || '', 'sample-library'),
    path.join(__dirname, '..', 'resources', 'sample-library'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, '研究'))) return candidate;
    if (fs.existsSync(candidate)) {
      const entries = fs.readdirSync(candidate);
      if (entries.length) return candidate;
    }
  }
  return null;
}

async function copyDirectory(source, target) {
  await fsp.mkdir(target, { recursive: true });
  const entries = await fsp.readdir(source, { withFileTypes: true });
  for (const entry of entries) {
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isDirectory()) await copyDirectory(from, to);
    else if (entry.isFile()) await fsp.copyFile(from, to);
  }
}

/**
 * @param {{app: import('electron').App, db: object, library: object, configStore: object, dataDir: string}} deps
 */
async function loadDemoLibrary({ app, db, library, configStore, dataDir }) {
  const source = findSampleSource(app);
  if (!source) throw new Error('示例资料库资源缺失，请重新安装或从仓库获取 resources/sample-library');
  const target = path.join(dataDir, 'demo-library');
  if (!fs.existsSync(target) || fs.readdirSync(target).length === 0) {
    await copyDirectory(source, target);
  }

  const currentRoots = configStore.get().libraryRoots || [];
  const nextRoots = Array.from(new Set([target, ...currentRoots]));
  configStore.save({ libraryRoots: nextRoots });
  await library.stop();
  await library.scan({ reason: 'demo' });
  await library.waitForContent();
  await library.startWatcher();
  library.started = true;

  // 精选标签覆盖规则标签，让首次打开就有完整的多维标签墙。
  for (const spec of DEMO_FILES) {
    const row = db
      .all('SELECT * FROM files WHERE name = ? COLLATE NOCASE', [spec.match])
      .find((item) => item.trash_state === 'active');
    if (!row) continue;
    const ids = [];
    for (const name of spec.tags) {
      const [color, category] = DEMO_TAGS[name] || ['#64748B', '主题'];
      const source = AI_DEMO_TAGS.has(name) ? 'ai' : MANUAL_DEMO_TAGS.has(name) ? 'user' : 'heuristic';
      const tag = db.ensureTag({ name, color, category, source });
      if (tag) {
        ids.push(tag.id);
        db.run('UPDATE tags SET source = ? WHERE id = ?', [source, tag.id]);
      }
    }
    db.setFileTags(row.id, ids, 'curated');
    if (spec.favorite) db.setFavorite(row.id, true);
  }

  // 放两份演示文件在回收站，展示“原文件不动”的软删除。
  for (const spec of DEMO_TRASH) {
    const row = db
      .all('SELECT * FROM files WHERE name = ? COLLATE NOCASE', [spec.match])
      .find((item) => item.trash_state === 'active');
    if (!row) continue;
    db.softDelete([row.id]);
    db.run('UPDATE files SET deleted_at = ? WHERE id = ?', [Date.now() - spec.days * 86400_000, row.id]);
  }

  // 制造一点“最近打开”的差异，展示时间排序。
  const opened = db.all("SELECT id FROM files WHERE trash_state='active' ORDER BY name LIMIT 5");
  opened.forEach((row, index) => {
    if (row.id) db.run('UPDATE files SET opened_at = ? WHERE id = ?', [Date.now() - index * 3600_000, row.id]);
  });
  db.flush();
  return { root: target, files: db.getStats().totalFiles };
}

module.exports = { loadDemoLibrary, DEMO_TAGS, findSampleSource };
