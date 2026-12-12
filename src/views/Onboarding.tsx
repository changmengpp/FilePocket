import { ArrowRight, Check, FolderOpen, HardDrive, LoaderCircle, ShieldCheck, Sparkles, Tags } from 'lucide-react';
import type { Tag } from '../types';
import { TagChip } from '../components/TagChip';
import { CategoryIcon } from '../components/Logo';

interface OnboardingProps {
  busy: boolean;
  onPickRoot: () => void;
  onLoadDemo: () => void;
}

const MOCK_TAGS: Tag[] = [
  { id: 'm1', name: '合同', color: '#E05252', category: '主题', description: '', source: 'heuristic' },
  { id: 'm2', name: '人工智能', color: '#7C3AED', category: '主题', description: '', source: 'ai' },
  { id: 'm3', name: '实验报告', color: '#0F9E87', category: '学科', description: '', source: 'heuristic' },
  { id: 'm4', name: '财务', color: '#65A30D', category: '主题', description: '', source: 'heuristic' },
  { id: 'm5', name: 'React', color: '#0891B2', category: '技术', description: '', source: 'heuristic' },
  { id: 'm6', name: '会议', color: '#CA8A04', category: '主题', description: '', source: 'ai' },
  { id: 'm7', name: '票据', color: '#D97706', category: '主题', description: '', source: 'heuristic' },
  { id: 'm8', name: '英语', color: '#DB2777', category: '学科', description: '', source: 'heuristic' },
  { id: 'm9', name: '算法', color: '#0891B2', category: '学科', description: '', source: 'ai' },
  { id: 'm10', name: '设计系统', color: '#C026D3', category: '主题', description: '', source: 'ai' },
];

export function Onboarding({ busy, onPickRoot, onLoadDemo }: OnboardingProps) {
  return (
    <div className="onboarding">
      <div className="onboarding-bg" aria-hidden="true">
        <span className="orb orb-one" />
        <span className="orb orb-two" />
      </div>

      <div className="onboarding-grid">
        <section className="onboarding-hero">
          <span className="hero-eyebrow">
            <span className="status-dot live" />
            LOCAL-FIRST · OPEN SOURCE
          </span>
          <h1>
            把散落的文件，
            <br />
            <span>变成一座可检索的库。</span>
          </h1>
          <p className="hero-lead">
            FilePocket 只为你的文件夹建立索引，不移动、不改名、不修改任何原文件。
            用彩色标签、全文检索和智能预览，把下载目录变成真正的工作台。
          </p>

          <div className="hero-actions">
            <button type="button" className="button primary large" onClick={onPickRoot} disabled={busy}>
              {busy ? <LoaderCircle className="spin" size={18} /> : <FolderOpen size={18} />}
              选择资料库文件夹
            </button>
            <button type="button" className="button ghost large demo-button" onClick={onLoadDemo} disabled={busy}>
              <Sparkles size={17} />
              先看看示例资料库
              <ArrowRight size={15} />
            </button>
          </div>

          <div className="hero-points">
            <span>
              <ShieldCheck size={15} /> 原文件零改动
            </span>
            <span>
              <Tags size={15} /> 标签独立存放
            </span>
            <span>
              <HardDrive size={15} /> 完全离线可用
            </span>
          </div>

          <p className="hero-note">
            示例资料库会复制到 <code>FilePocketData/demo-library</code>，随时可以删除。你的真实文件永远不会被移动。
          </p>
        </section>

        <section className="onboarding-visual" aria-hidden="true">
          <div className="mock-window">
            <div className="mock-titlebar">
              <span className="mock-dots"><i /><i /><i /></span>
              <span>库 · 全部文档</span>
              <span className="mock-pill">已索引 42</span>
            </div>
            <div className="mock-body">
              <div className="mock-side">
                <span className="mock-logo" />
                <span className="mock-nav active" />
                <span className="mock-nav" />
                <span className="mock-nav short" />
                <span className="mock-nav" />
              </div>
              <div className="mock-main">
                <div className="mock-tagpanel">
                  <span className="mock-panel-title">内容标签 <em>28</em></span>
                  <div className="mock-tag-flow">
                    {MOCK_TAGS.map((tag, index) => (
                      <TagChip key={tag.id} tag={tag} size="xs" index={index} count={index % 4 === 0 ? 12 - index : undefined} />
                    ))}
                    <span className="mock-more">展开全部</span>
                  </div>
                </div>
                <div className="mock-cards">
                  <div className="mock-file">
                    <span className="mock-cover cover-a"><CategoryIcon category="pdf" size={16} /><i>PDF</i></span>
                    <strong>房屋租赁合同_2024.pdf</strong>
                    <span className="mock-file-tags"><i style={{ background: '#E05252' }} /><i style={{ background: '#CA8A04' }} /><i style={{ background: '#475569' }} /></span>
                  </div>
                  <div className="mock-file">
                    <span className="mock-cover cover-b"><CategoryIcon category="slides" size={16} /><i>PPTX</i></span>
                    <strong>产品发布会_Kura.pptx</strong>
                    <span className="mock-file-tags"><i style={{ background: '#D97706' }} /><i style={{ background: '#C026D3' }} /><i style={{ background: '#F08A4B' }} /></span>
                  </div>
                  <div className="mock-file">
                    <span className="mock-cover cover-c"><CategoryIcon category="code" size={16} /><i>PY</i></span>
                    <strong>算法竞赛_动态规划.py</strong>
                    <span className="mock-file-tags"><i style={{ background: '#0891B2' }} /><i style={{ background: '#0F9E87' }} /><i style={{ background: '#E05252' }} /></span>
                  </div>
                </div>
                <div className="mock-recent">
                  <div className="mock-recent-head"><span>最近添加</span><em>今天</em></div>
                  <div className="mock-recent-row">
                    <span className="mock-mini-doc" />
                    <strong>会议纪要_项目Kickoff.txt</strong>
                    <em>3 个标签</em>
                  </div>
                  <div className="mock-recent-row">
                    <span className="mock-mini-doc warm" />
                    <strong>房屋租赁合同_2024.pdf</strong>
                    <em>7 个标签</em>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div className="floating-badge badge-tags">
            <Tags size={14} />
            <span><strong>28</strong> 个主题标签</span>
          </div>
          <div className="floating-badge badge-safe">
            <Check size={13} />
            原文没有被修改
          </div>
        </section>
      </div>

      <footer className="onboarding-foot">
        <div>
          <strong>不锁库</strong>
          <span>删掉索引，文件仍然完整地待在磁盘上。</span>
        </div>
        <div>
          <strong>不复制</strong>
          <span>多个位置合并索引，文件保持原有路径。</span>
        </div>
        <div>
          <strong>可带走</strong>
          <span>标签、收藏、回收站状态保存在轻量 SQLite 中。</span>
        </div>
        <span className="license-note">MIT License · 可自由二次开发</span>
      </footer>
    </div>
  );
}
