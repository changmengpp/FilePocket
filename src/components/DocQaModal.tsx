import { useMemo, useState } from 'react';
import { Bot, CornerDownLeft, FlaskConical, Send, Sparkles, UserRound, WandSparkles } from 'lucide-react';
import type { FileDetail } from '../types';
import { Modal } from './Modal';
import { useToast } from './Toast';
import { errorMessage } from '../lib/format';

interface DocQaModalProps {
  file: FileDetail;
  aiEnabled: boolean;
  onClose: () => void;
  onOpenSettings: () => void;
}

interface QaMessage {
  role: 'user' | 'assistant';
  content: string;
}

const QUICK_PROMPTS = ['提取这份文档的重点', '整理文档中的公式', '生成待办清单', '文档里有没有打卡或订购记录？', '未完成的原因是什么？'];

export function DocQaModal({ file, aiEnabled, onClose, onOpenSettings }: DocQaModalProps) {
  const [messages, setMessages] = useState<QaMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const blocked = !aiEnabled || Boolean(file.anomalyKind) || !file.hasContent;
  const blockedReason = !aiEnabled
    ? '请先在设置中开启全局 AI 功能。'
    : file.anomalyKind
      ? `该文档被识别为${file.anomalyKind === 'empty' ? '空文档' : '疑似乱码'}，已跳过 AI 处理。`
      : !file.hasContent
        ? '该文档没有可分析的正文。'
        : '';

  const history = useMemo(
    () => messages.filter((message) => message.role === 'user' || message.role === 'assistant').slice(-8),
    [messages]
  );

  const pushMessage = (message: QaMessage) => {
    // 只保留当前界面还需要展示的最近对话，避免长时间问答让数组持续增长。
    setMessages((prev) => [...prev, message].slice(-20));
  };

  const ask = async (question: string) => {
    const value = question.trim();
    if (!value || busy) return;
    if (!aiEnabled) {
      toast('AI 功能未开启', { tone: 'error', detail: '请先在设置中配置并开启全局 AI。' });
      onOpenSettings();
      return;
    }
    if (file.anomalyKind) {
      toast('已跳过低质量文档', { tone: 'error', detail: file.anomalyReason });
      return;
    }
    setInput('');
    pushMessage({ role: 'user', content: value });
    setBusy(true);
    try {
      const result = await window.kura.ai.ask({
        fileId: file.id,
        question: value,
        history: history.slice(-6),
      });
      pushMessage({ role: 'assistant', content: result.answer });
    } catch (error) {
      toast('文档问答失败', { tone: 'error', detail: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="文档问答"
      subtitle={`${file.name} · 回答只依据这份文档的原文`}
      onClose={onClose}
      width={760}
      footer={
        <>
          <span className="modal-footer-note">文档正文截断后发送到你的 API，不经过 FilePocket 服务器</span>
          <button type="button" className="button ghost" onClick={onClose}>
            关闭
          </button>
        </>
      }
    >
      <div className="doc-qa">
        <div className="beta-banner qa-beta">
          <FlaskConical size={16} />
          <div>
            <strong>本功能处于测试阶段，容易回答失败</strong>
            <span>回答只依据当前文档原文；失败时会给出简短提示，请重试或换一个提问方式。</span>
          </div>
        </div>
        {blocked ? (
          <div className="qa-blocked">
            <WandSparkles size={24} />
            <strong>{!aiEnabled ? 'AI 尚未开启' : '这份文档暂时不能问答'}</strong>
            <p>{blockedReason}</p>
            {!aiEnabled ? (
              <button type="button" className="button soft small" onClick={onOpenSettings}>
                前往设置
              </button>
            ) : null}
          </div>
        ) : (
          <>
            <div className="qa-messages">
              {!messages.length ? (
                <div className="qa-empty">
                  <span className="qa-avatar ai"><Bot size={18} /></span>
                  <div>
                    <strong>基于原文提问</strong>
                    <p>可以让 AI 提取重点、整理公式、列出待办，或追问文档里的事实。找不到时会明确说明。</p>
                  </div>
                </div>
              ) : null}
              {messages.map((message, index) => (
                <div key={`${message.role}-${index}`} className={`qa-message ${message.role}`}>
                  <span className="qa-avatar">{message.role === 'user' ? <UserRound size={15} /> : <Bot size={15} />}</span>
                  <div className="qa-bubble">{message.content}</div>
                </div>
              ))}
              {busy ? (
                <div className="qa-message assistant">
                  <span className="qa-avatar ai"><Sparkles size={15} /></span>
                  <div className="qa-bubble qa-thinking">AI 正在阅读文档并整理答案…</div>
                </div>
              ) : null}
            </div>

            <div className="qa-quick">
              {QUICK_PROMPTS.map((prompt) => (
                <button key={prompt} type="button" className="qa-quick-chip" onClick={() => ask(prompt)} disabled={busy}>
                  {prompt}
                </button>
              ))}
            </div>

            <div className="qa-composer">
              <textarea
                value={input}
                rows={3}
                placeholder="针对这份文档提问，例如：押金退还条件是什么？"
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    ask(input);
                  }
                }}
              />
              <div className="qa-composer-foot">
                <span><CornerDownLeft size={12} /> Enter 发送 · Shift+Enter 换行</span>
                <button type="button" className="button primary small" onClick={() => ask(input)} disabled={busy || !input.trim()}>
                  <Send size={14} /> 发送
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
