import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  ExternalLink,
  FolderOpen,
  LoaderCircle,
  MapPin,
  MessageSquare,
  Pencil,
  Plus,
  Sparkles,
  Star,
  Tags,
  WandSparkles,
} from 'lucide-react';
import type { Bootstrap, FileDetail, Tag } from '../types';
import { PreviewPane } from '../components/Preview';
import { TagBoard } from '../components/TagBoard';
import { TagChip } from '../components/TagChip';
import { TagPicker } from '../components/TagPicker';
import { FileMenu } from '../components/FileMenu';
import { ConfirmDialog } from '../components/Modal';
import { DocQaModal } from '../components/DocQaModal';
import { useToast } from '../components/Toast';
import { CategoryIcon } from '../components/Logo';
import { FileGlyph } from '../components/FileVisual';
import { CATEGORY_OPTIONS, categoryVisual } from '../lib/visuals';
import { errorMessage, formatBytes, formatDate, formatFullDate } from '../lib/format';

interface DetailViewProps {
  fileId: string;
  boot: Bootstrap;
  onBack: () => void;
  onTagFilter: (tag: Tag) => void;
  onRefresh: () => Promise<void>;
  onDeleted: () => void;
  onOpenSettings: () => void;
}

export function DetailView({ fileId, boot, onBack, onTagFilter, onRefresh, onDeleted, onOpenSettings }: DetailViewProps) {
  const [file, setFile] = useState<FileDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tagsExpanded, setTagsExpanded] = useState(true);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const [qaOpen, setQaOpen] = useState(false);
  const [tagBusy, setTagBusy] = useState(false);
  const [summaryBusy, setSummaryBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<'soft' | 'system' | null>(null);
  const toast = useToast();

  const load = async () => {
    setLoading(true);
    try {
      const detail = await window.kura.files.get(fileId);
      setFile(detail);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileId]);

  useEffect(() => {
    if (file) setTagsExpanded(file.tags.length <= 18);
  }, [file?.id]);

  const refreshFile = async () => {
    const detail = await window.kura.files.get(fileId);
    setFile(detail);
  };

  const openExternal = async () => {
    if (!file) return;
    try {
      await window.kura.files.open(file.id);
      await refreshFile();
      await onRefresh();
    } catch (err) {
      toast('无法打开文件', { tone: 'error', detail: errorMessage(err) });
    }
  };

  const reveal = async () => {
    if (!file) return;
    try {
      await window.kura.files.reveal(file.id);
    } catch (err) {
      toast('无法定位文件', { tone: 'error', detail: errorMessage(err) });
    }
  };

  const toggleFavorite = async () => {
    if (!file) return;
    try {
      const next = await window.kura.files.favorite(file.id, !file.favorite);
      setFile({ ...file, favorite: next.favorite });
      await onRefresh();
    } catch (err) {
      toast('操作失败', { tone: 'error', detail: errorMessage(err) });
    }
  };

  const copyPath = async () => {
    if (!file) return;
    try {
      await navigator.clipboard.writeText(file.path);
      toast('路径已复制', { tone: 'success' });
    } catch {
      toast('复制失败', { tone: 'error' });
    }
  };

  const saveTags = async (ids: string[]) => {
    if (!file) return;
    const tags = await window.kura.files.updateTags(file.id, ids);
    setFile({ ...file, tags });
    await onRefresh();
    toast('标签已更新', { tone: 'success' });
  };

  const runAi = async () => {
    if (!file) return;
    if (!boot.config.ai.enabled) {
      toast('AI 功能尚未开启', { tone: 'error', detail: '先在设置中接入 DSH / DeepSeek API' });
      onOpenSettings();
      return;
    }
    if (file.anomalyKind) {
      toast('已跳过低质量文档', { tone: 'error', detail: file.anomalyReason });
      return;
    }
    setTagBusy(true);
    try {
      const result = await window.kura.ai.tagFile(file.id);
      if (result.skipped) {
        setFile({
          ...file,
          anomalyKind: result.kind || file.anomalyKind,
          anomalyReason: result.reason || file.anomalyReason,
        });
        toast('已跳过 AI 处理', { tone: 'error', detail: result.reason || '文档没有可分析正文' });
        return;
      }
      setFile({
        ...file,
        tags: result.tags,
        aiTaggedAt: Date.now(),
      });
      await onRefresh();
      await refreshFile();
      const aiTags = result.aiTags || [];
      toast(
        aiTags.length ? `AI 生成了新标签：${aiTags[0]}` : 'AI 没有找到足够匹配的新标签',
        {
          tone: 'success',
          detail: `${result.latencyMs || 0} ms · 已保留规则与手动标签`,
        }
      );
    } catch (err) {
      toast('AI 生成标签失败', { tone: 'error', detail: errorMessage(err) });
    } finally {
      setTagBusy(false);
    }
  };

  const runSummary = async () => {
    if (!file) return;
    if (!boot.config.ai.enabled) {
      toast('AI 功能尚未开启', { tone: 'error', detail: '先在设置中接入 DSH / DeepSeek API' });
      onOpenSettings();
      return;
    }
    if (file.anomalyKind) {
      toast('已跳过低质量文档', { tone: 'error', detail: file.anomalyReason });
      return;
    }
    setSummaryBusy(true);
    try {
      const result = await window.kura.ai.summarize(file.id);
      setFile({
        ...file,
        aiSummary: result.summary || file.aiSummary,
        aiSummaryAt: Date.now(),
        hasContent: result.hasContent || file.hasContent,
        contentLength: result.contentLength ?? file.contentLength,
      });
      await onRefresh();
      toast('AI 摘要已生成', {
        tone: 'success',
        detail: result.latencyMs ? `${result.latencyMs} ms · 1–2 句话概括` : '1–2 句话概括',
      });
    } catch (err) {
      toast('AI 摘要生成失败', { tone: 'error', detail: errorMessage(err) });
    } finally {
      setSummaryBusy(false);
    }
  };

  const openQa = () => {
    if (!file) return;
    if (!boot.config.ai.enabled) {
      toast('AI 功能未开启', { tone: 'error', detail: '请先在设置中开启全局 AI。' });
      onOpenSettings();
      return;
    }
    if (file.anomalyKind) {
      toast('这份文档不能问答', { tone: 'error', detail: file.anomalyReason });
      return;
    }
    setQaOpen(true);
  };

  const changeCategory = async (category: string) => {
    if (!file) return;
    try {
      const next = await window.kura.files.category(file.id, category || null);
      setFile({ ...file, category: next.category, categoryOverride: next.categoryOverride });
      await onRefresh();
      toast('类型标记已更新', { tone: 'success', detail: '只影响索引中的归类，原文件不变。' });
    } catch (err) {
      toast('更新类型失败', { tone: 'error', detail: errorMessage(err) });
    }
  };

  const deleteFile = async () => {
    if (!file || !pending) return;
    setBusy(true);
    try {
      if (pending === 'soft') {
        await window.kura.files.softDelete([file.id]);
        toast('已排除该项目', { tone: 'success', detail: '只从索引列表隐藏，原文件仍在原路径，可随时恢复。' });
      } else {
        const result = await window.kura.files.systemTrash([file.id]);
        if (result.failed.length) throw new Error(result.failed[0].message);
        toast('已移入 Windows 系统回收站', { tone: 'success' });
      }
      setPending(null);
      await onRefresh();
      onDeleted();
    } catch (err) {
      toast('删除失败', { tone: 'error', detail: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="view detail-view">
        <div className="detail-loading">
          <LoaderCircle size={24} className="spin" />
          正在读取文档信息…
        </div>
      </div>
    );
  }

  if (!file || error) {
    return (
      <div className="view detail-view">
        <button type="button" className="back-link" onClick={onBack}>
          <ArrowLeft size={16} /> 返回资料库
        </button>
        <div className="empty-state">
          <strong>无法打开这份文档</strong>
          <p>{error || '文件记录不存在'}</p>
        </div>
      </div>
    );
  }

  const visual = categoryVisual(file.category);
  const tagGroups = new Set(file.tags.map((tag) => tag.category)).size;
  const aiTags = file.tags.filter((tag) => tag.source === 'ai');

  return (
    <div className="view detail-view">
      <div className="detail-topbar">
        <button type="button" className="back-link" onClick={onBack}>
          <ArrowLeft size={16} />
          返回资料库
        </button>
        <span className="detail-breadcrumb">
          {file.relativePath.split(/[\\/]/).slice(0, -1).join(' / ') || '资料库根目录'}
          <span>/</span>
          <strong>{file.name}</strong>
        </span>
      </div>

      <header className="detail-head">
        <div className="detail-identity">
          <FileGlyph file={file} size={58} />
          <div>
            <div className="detail-kicker">
              <span className="type-pill" style={{ color: visual.color, borderColor: `${visual.color}33`, background: `${visual.color}12` }}>
                <CategoryIcon category={file.category} size={12} />
                {visual.label}
              </span>
              <span className="dot-separator" />
              <span>{formatDate(file.addedAt)} 添加</span>
              {file.favorite ? (
                <>
                  <span className="dot-separator" />
                  <span className="favorite-flag"><Star size={11} fill="currentColor" /> 已收藏</span>
                </>
              ) : null}
            </div>
            <h1>{file.name}</h1>
            <button type="button" className="detail-path" onClick={copyPath} title="点击复制完整路径">
              <MapPin size={13} />
              {file.path}
              <Copy size={12} />
            </button>
          </div>
        </div>
        <div className="detail-actions">
          <button type="button" className="button primary" onClick={openExternal}>
            <ExternalLink size={15} />
            打开文件
          </button>
          <button type="button" className={`icon-button detail-icon ${file.favorite ? 'active' : ''}`} onClick={toggleFavorite} title="收藏">
            <Star size={17} fill={file.favorite ? 'currentColor' : 'none'} />
          </button>
          <button type="button" className="icon-button detail-icon" onClick={reveal} title="在文件夹中显示">
            <FolderOpen size={17} />
          </button>
          <FileMenu
            onOpen={openExternal}
            onReveal={reveal}
            onFavorite={toggleFavorite}
            favorite={file.favorite}
            onSoftDelete={() => setPending('soft')}
            onSystemTrash={() => setPending('system')}
            triggerClassName="icon-button detail-icon"
          />
        </div>
      </header>

      <section className="detail-ai-tag-module">
        <header className="ai-module-head">
          <span className="ai-orb on"><Sparkles size={16} /></span>
          <div>
            <span className="section-kicker">AI TAG</span>
            <h2>AI 标签</h2>
            <p>单文件可以生成一个新的最匹配标签；批量标签只会从已有标签库中匹配。</p>
          </div>
          <span className="ai-module-model">{boot.config.ai.enabled ? boot.config.ai.model : 'AI 未开启'}</span>
        </header>
        <div className="ai-tag-module-body">
          <div className="ai-tag-result">
            {aiTags.length ? (
              aiTags.map((tag, index) => (
                <TagChip key={tag.id} tag={tag} size="md" index={index} onClick={onTagFilter} />
              ))
            ) : (
              <span className="ai-empty-hint">还没有 AI 标签。规则标签和手动标签仍保留在下方内容标签区。</span>
            )}
          </div>
          <button
            type="button"
            className="button soft small"
            onClick={boot.config.ai.enabled ? runAi : onOpenSettings}
            disabled={tagBusy || (boot.config.ai.enabled && Boolean(file.anomalyKind))}
          >
            {tagBusy ? <LoaderCircle size={14} className="spin" /> : <WandSparkles size={14} />}
            {tagBusy ? 'AI 正在生成…' : boot.config.ai.enabled ? 'AI 生成新标签' : '前往设置接入 AI'}
          </button>
        </div>
        {file.anomalyKind ? (
          <div className="ai-skip-note">
            <AlertTriangle size={13} />
            <span>{file.anomalyReason || '检测到空文档/乱码，已跳过 AI 生成。'}</span>
          </div>
        ) : null}
        {file.aiTaggedAt ? <span className="ai-last-run">上次 AI 标签：{formatDate(file.aiTaggedAt)}</span> : null}
      </section>

      <section className="detail-ai-summary-module">
        <header className="ai-module-head">
          <span className="ai-orb on"><MessageSquare size={16} /></span>
          <div>
            <span className="section-kicker">AI SUMMARY</span>
            <h2>AI 内容提炼</h2>
            <p>只生成 1–2 句话主旨摘要，结果直接显示在这里；不修改原文。</p>
          </div>
          <button
            type="button"
            className="button primary small"
            onClick={boot.config.ai.enabled ? runSummary : onOpenSettings}
            disabled={summaryBusy || (boot.config.ai.enabled && Boolean(file.anomalyKind))}
          >
            {summaryBusy ? <LoaderCircle size={14} className="spin" /> : <Sparkles size={14} />}
            {summaryBusy ? 'AI 正在提炼…' : boot.config.ai.enabled ? '生成摘要' : '前往设置接入 AI'}
          </button>
        </header>
        <div key={file.aiSummary ? `summary-${file.aiSummary}` : 'summary-empty'} className={`ai-summary-result ${file.aiSummary ? 'has-summary' : ''}`}>
          {file.aiSummary ? (
            <>
              <p>{file.aiSummary}</p>
              <span>AI 摘要 · 1–2 句话概括</span>
            </>
          ) : (
            <p className="ai-summary-empty">
              {file.anomalyKind
                ? '该文档已被识别为空/乱码，跳过摘要生成。'
                : '尚未生成 AI 摘要。点击右上角「生成摘要」后会直接显示在这里。'}
            </p>
          )}
        </div>
        <div className="ai-summary-actions">
          <button type="button" className="button ghost small" onClick={openQa}>
            <MessageSquare size={14} />
            基于原文问答
          </button>
          {file.aiSummaryAt ? <span className="ai-last-run">上次摘要：{formatDate(file.aiSummaryAt)}</span> : null}
        </div>
      </section>

      <div className="detail-grid">
        <section className="preview-card">
          <header className="preview-card-head">
            <div>
              <span className="section-kicker">SMART PREVIEW</span>
              <strong>智能预览</strong>
            </div>
            <div className="preview-head-meta">
              <span>.{file.ext || 'file'}</span>
              <span>{formatBytes(file.size)}</span>
              <button type="button" className="text-button" onClick={openExternal}>
                默认程序打开 <ExternalLink size={12} />
              </button>
            </div>
          </header>
          <div className="preview-surface">
            <PreviewPane file={file} onOpen={openExternal} />
          </div>
          <footer className="preview-card-foot">
            <span className="local-indicator"><span className="status-dot live" /> 本地解析 · 不上传</span>
            <span>预览不会修改原文件</span>
          </footer>
        </section>

        <aside className="detail-side">
          <section className="info-card">
            <header>
              <span className="section-kicker">METADATA</span>
              <h2>文件信息</h2>
            </header>
            <div className="info-list">
              <div className="info-row">
                <span>类型标记</span>
                <label className="inline-select">
                  <select value={file.categoryOverride || file.actualCategory} onChange={(event) => changeCategory(event.target.value)}>
                    {CATEGORY_OPTIONS.map((option) => (
                      <option key={option.key} value={option.key}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={12} />
                </label>
              </div>
              <div className="info-row">
                <span>文件大小</span>
                <strong>{formatBytes(file.size)}</strong>
              </div>
              <div className="info-row">
                <span>添加时间</span>
                <strong title={formatFullDate(file.addedAt)}>{formatFullDate(file.addedAt)}</strong>
              </div>
              <div className="info-row">
                <span>最近打开</span>
                <strong>{file.openedAt ? formatFullDate(file.openedAt) : '尚未打开'}</strong>
              </div>
              <div className="info-row">
                <span>磁盘修改</span>
                <strong title={formatFullDate(file.mtime)}>{formatDate(file.mtime)}</strong>
              </div>
              <div className="info-row">
                <span>索引状态</span>
                <strong className="status-ok"><Check size={13} /> {file.hasContent ? '已建立全文索引' : '已建立元数据索引'}</strong>
              </div>
              <div className="info-row">
                <span>内容质量</span>
                <strong className={file.anomalyKind ? 'status-warn' : 'status-ok'}>
                  {file.anomalyKind ? (
                    <><AlertTriangle size={13} /> {file.anomalyKind === 'empty' ? '空文档 / 无正文' : '疑似乱码'}</>
                  ) : (
                    <><Check size={13} /> 正常</>
                  )}
                </strong>
              </div>
              <div className="info-row">
                <span>标签数量</span>
                <strong>{file.tags.length} 个 · {tagGroups} 类</strong>
              </div>
            </div>
          </section>

          {file.isOversize ? (
            <section className="excerpt-card">
              <span className="section-kicker">EXCERPT</span>
              <h2>内容速览</h2>
              <p>{file.summary || file.contentPreview || '尚未提取正文。扫描资料库后，FilePocket 会为可解析的文档建立全文索引。'}</p>
              <span className="summary-length-hint">内容过长，仅展示摘要</span>
            </section>
          ) : null}
        </aside>
      </div>

      <section className={`tag-wall ${tagsExpanded ? 'expanded' : ''}`}>
        <div className="tag-wall-deco" aria-hidden="true">
          <span style={{ background: file.tags[0]?.color || '#4F7CFF' }} />
          <span style={{ background: file.tags[1]?.color || '#0F9E87' }} />
          <span style={{ background: file.tags[2]?.color || '#E05252' }} />
        </div>
        <header className="tag-wall-head">
          <div>
            <span className="section-kicker">TAG CONSTELLATION</span>
            <h2>
              <Tags size={19} />
              内容标签
              <span>{file.tags.length}</span>
            </h2>
            <p>点击任意标签回到资料库，并以该标签筛选。标签只保存在 FilePocket 索引中。</p>
          </div>
          <div className="tag-wall-actions">
            {file.tags.length > 18 ? (
              <button type="button" className="button ghost small" onClick={() => setTagsExpanded((prev) => !prev)}>
                {tagsExpanded ? <ChevronsDownUp size={14} /> : <ChevronsUpDown size={14} />}
                {tagsExpanded ? '收起标签' : `更多标签 (${file.tags.length})`}
              </button>
            ) : null}
            <button type="button" className="button primary small" onClick={() => setTagPickerOpen(true)}>
              <Pencil size={14} />
              编辑标签
            </button>
          </div>
        </header>
        <div className="tag-wall-body">
          <TagBoard key={tagsExpanded ? 'expanded' : 'collapsed'} tags={file.tags} expanded={tagsExpanded} variant="detail" onToggle={onTagFilter} />
          <button type="button" className="tag-wall-add" onClick={() => setTagPickerOpen(true)}>
            <Plus size={13} />
            添加或新建标签
          </button>
        </div>
        <footer className="tag-wall-foot">
          <span><i className="legend-ai" /> AI 标签</span>
          <span><i className="legend-rule" /> 规则标签</span>
          <span><i className="legend-manual" /> 手动标签</span>
          <span className="tag-wall-hint">标签不会写入原文件 · 删除索引也不会影响文档本体</span>
        </footer>
      </section>

      {tagPickerOpen ? (
        <TagPicker
          tags={boot.tags}
          selectedIds={file.tags.map((tag) => tag.id)}
          fileName={file.name}
          onClose={() => setTagPickerOpen(false)}
          onSave={saveTags}
          onCreated={() => onRefresh()}
        />
      ) : null}

      {qaOpen ? (
        <DocQaModal
          file={file}
          aiEnabled={boot.config.ai.enabled}
          onClose={() => setQaOpen(false)}
          onOpenSettings={() => {
            setQaOpen(false);
            onOpenSettings();
          }}
        />
      ) : null}

      {pending ? (
        <ConfirmDialog
          title={pending === 'soft' ? '排除该项目？' : '移入 Windows 系统回收站？'}
          danger={pending === 'system'}
          busy={busy}
          confirmLabel={pending === 'soft' ? '排除该项目' : '调用系统回收站'}
          description={
            pending === 'soft' ? (
              <p>将从主列表隐藏这份文档的索引，原始文件保持在原路径，可在回收站中恢复。</p>
            ) : (
              <p>将调用 Windows 系统回收站 API 移动原始文件。这是不可由 FilePocket 直接撤销的操作。</p>
            )
          }
          onCancel={() => setPending(null)}
          onConfirm={deleteFile}
        />
      ) : null}
    </div>
  );
}
