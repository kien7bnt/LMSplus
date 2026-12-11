import React, { useEffect, useId, useRef, useState } from 'react';
import { IconMessageSquare, IconSend, IconX } from '../teaching/components/Icons';
import { Tone } from '../teaching/ui';

export interface AiAssistantMessage {
  id: string;
  sender: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
}

export interface AiAssistantWidgetProps {
  /** Điều khiển trạng thái đóng mở từ TopHeader để không che nút hành động góc dưới. */
  open?: boolean;
  onOpenChange?: (next: boolean) => void;
  /** Điểm mở rộng để kết nối khả năng xử lý AI thật ở các bước sau. */
  onSendMessage?: (text: string) => Promise<string | null>;
}

const fmtNowTime = () =>
  new Date().toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
  });

export const AiAssistantWidget: React.FC<AiAssistantWidgetProps> = ({
  open: controlledOpen,
  onOpenChange,
  onSendMessage,
}) => {
  const popupId = useId();
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(open) : next;
    if (controlledOpen === undefined) setInternalOpen(resolved);
    onOpenChange?.(resolved);
  };
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<AiAssistantMessage[]>([]);

  const inputRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const raf = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.cancelAnimationFrame(raf);
    };
  }, [open]);

  useEffect(() => {
    if (open && bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
    }
  }, [messages, open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = draft.trim();
    if (!content || busy) return;

    const userMsg: AiAssistantMessage = {
      id: `msg-u-${Date.now()}`,
      sender: 'user',
      content,
      createdAt: fmtNowTime(),
    };
    setDraft('');
    setMessages((prev) => [...prev, userMsg]);

    if (!onSendMessage) {
      const noticeMsg: AiAssistantMessage = {
        id: `msg-s-${Date.now() + 1}`,
        sender: 'system',
        content: 'Trợ lý AI hiện chưa được khởi tạo khả năng xử lý. Tính năng phản hồi sẽ được bổ sung sau.',
        createdAt: fmtNowTime(),
      };
      setMessages((prev) => [...prev, noticeMsg]);
      return;
    }

    setBusy(true);
    try {
      const reply = await onSendMessage(content);
      if (reply) {
        setMessages((prev) => [
          ...prev,
          {
            id: `msg-a-${Date.now()}`,
            sender: 'assistant',
            content: reply,
            createdAt: fmtNowTime(),
          },
        ]);
      }
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  return (
    <div className="ai-assistant-root ai-assistant-root--docked">
      <section
        id={popupId}
        role="dialog"
        aria-label="Cửa sổ Trợ lý AI"
        className="ai-assistant-popup"
      >
          <header className="ai-assistant-popup__head">
            <div className="ai-assistant-popup__title-wrap">
              <span className="ai-assistant-popup__avatar" aria-hidden="true">
                <IconMessageSquare size={16} />
              </span>
              <div style={{ minWidth: 0 }}>
                <div className="ai-assistant-popup__title-row">
                  <strong className="ai-assistant-popup__title">Trợ lý AI</strong>
                  <Tone tone="neutral">Chờ tích hợp</Tone>
                </div>
                <span className="ai-assistant-popup__subtitle">
                  Khung trò chuyện cơ bản
                </span>
              </div>
            </div>

            <div className="ai-assistant-popup__head-actions">
              {messages.length > 0 && (
                <button
                  type="button"
                  className="ai-assistant-clear-btn"
                  onClick={() => setMessages([])}
                >
                  Xóa
                </button>
              )}
              <button
                type="button"
                className="ai-assistant-icon-btn"
                aria-label="Đóng trợ lý AI"
                onClick={() => setOpen(false)}
              >
                <IconX size={18} />
              </button>
            </div>
          </header>

          <div
            ref={bodyRef}
            className="ai-assistant-popup__body"
            role="log"
            aria-live="polite"
          >
            {messages.length === 0 ? (
              <div className="ai-assistant-empty">
                <div className="ai-assistant-empty__icon" aria-hidden="true">
                  <IconMessageSquare size={22} />
                </div>
                <strong className="ai-assistant-empty__title">Trợ lý AI LMSPLUS</strong>
                <p className="ai-assistant-empty__desc">
                  Trợ lý hiện ở dạng khung giao diện thô và chưa khởi tạo khả năng xử lý.
                  Các chức năng hỗ trợ giảng dạy và học tập sẽ được tích hợp ở bước tiếp theo.
                </p>
              </div>
            ) : (
              <div className="ai-assistant-messages">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`ai-assistant-bubble ai-assistant-bubble--${msg.sender}`}
                  >
                    <p className="ai-assistant-bubble__text">{msg.content}</p>
                    <span className="ai-assistant-bubble__time tabular-nums">
                      {msg.createdAt}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <form className="ai-assistant-popup__footer" onSubmit={handleSubmit}>
            <input
              ref={inputRef}
              type="text"
              className="ai-assistant-input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Nhập tin nhắn…"
              aria-label="Nhập nội dung gửi trợ lý AI"
              disabled={busy}
            />
            <button
              type="submit"
              className="ai-assistant-send-btn"
              aria-label="Gửi tin nhắn"
              disabled={busy || !draft.trim()}
            >
              <IconSend size={16} />
            </button>
          </form>
      </section>
    </div>
  );
};
