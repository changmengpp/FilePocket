export interface CategoryVisual {
  label: string;
  short: string;
  color: string;
  coverA: string;
  coverB: string;
}

export const CATEGORY_VISUALS: Record<string, CategoryVisual> = {
  doc: { label: '文档', short: 'DOC', color: '#4F7CFF', coverA: '#dfe8ff', coverB: '#f4f7ff' },
  sheet: { label: '表格', short: 'SHEET', color: '#0F9E87', coverA: '#d4efe9', coverB: '#f3fbf8' },
  slides: { label: '演示', short: 'DECK', color: '#E07A3F', coverA: '#ffe3cf', coverB: '#fff8f1' },
  pdf: { label: 'PDF', short: 'PDF', color: '#D9534F', coverA: '#ffdcd8', coverB: '#fff6f4' },
  image: { label: '图片', short: 'IMAGE', color: '#8B5CF6', coverA: '#eadfff', coverB: '#faf6ff' },
  code: { label: '代码', short: 'CODE', color: '#0F9E87', coverA: '#cef0e8', coverB: '#f2fcf9' },
  archive: { label: '压缩包', short: 'ZIP', color: '#A16207', coverA: '#f4e6c8', coverB: '#fffbf1' },
  app: { label: '程序', short: 'APP', color: '#5B6B7C', coverA: '#e1e7ed', coverB: '#f7f9fb' },
  media: { label: '媒体', short: 'MEDIA', color: '#C0569C', coverA: '#f9dff1', coverB: '#fff7fc' },
  other: { label: '其他', short: 'FILE', color: '#7C8794', coverA: '#e9e6df', coverB: '#fbfaf6' },
};

export function categoryVisual(category: string | undefined): CategoryVisual {
  return CATEGORY_VISUALS[category || 'other'] || CATEGORY_VISUALS.other;
}

export const TAG_CATEGORY_ORDER = ['主题', '学科', '技术', '项目', '状态', '来源', '自定义'];

export const TAG_CATEGORY_META: Record<string, { label: string; color: string; description: string }> = {
  主题: { label: '内容主题', color: '#E05252', description: '文档在讲什么' },
  学科: { label: '学科领域', color: '#7C3AED', description: '知识领域与研究方向' },
  技术: { label: '技术栈', color: '#0F9E87', description: '语言、框架与工具' },
  项目: { label: '项目', color: '#D97706', description: '归属的项目或计划' },
  状态: { label: '状态', color: '#CA8A04', description: '处理状态与优先级' },
  来源: { label: '来源', color: '#64748B', description: '文件来源与渠道' },
  自定义: { label: '自定义', color: '#DB2777', description: '你亲手创建的标签' },
};

export const TAG_PALETTE = [
  '#E05252',
  '#D97706',
  '#CA8A04',
  '#65A30D',
  '#0F9E87',
  '#0891B2',
  '#4F7CFF',
  '#7C3AED',
  '#C026D3',
  '#DB2777',
  '#B45309',
  '#475569',
  '#EC4899',
  '#12A594',
  '#F08A4B',
  '#64748B',
];

export const CATEGORY_OPTIONS = [
  { key: 'doc', label: '文档' },
  { key: 'sheet', label: '表格' },
  { key: 'slides', label: '演示' },
  { key: 'pdf', label: 'PDF' },
  { key: 'image', label: '图片' },
  { key: 'code', label: '代码' },
  { key: 'archive', label: '压缩包' },
  { key: 'app', label: '程序' },
  { key: 'media', label: '媒体' },
  { key: 'other', label: '其他' },
];

export function tagCategoryMeta(category: string) {
  return TAG_CATEGORY_META[category] || {
    label: category || '其他',
    color: '#64748B',
    description: '自定义分类',
  };
}

export function sortTagGroups<T extends { category: string }>(tags: T[]): { category: string; tags: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const tag of tags) {
    const key = tag.category || '主题';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(tag);
  }
  return Array.from(groups.entries())
    .sort(([a], [b]) => {
      const ai = TAG_CATEGORY_ORDER.indexOf(a);
      const bi = TAG_CATEGORY_ORDER.indexOf(b);
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    })
    .map(([category, list]) => ({ category, tags: list }));
}
