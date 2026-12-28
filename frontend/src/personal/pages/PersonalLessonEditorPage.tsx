import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BlockView } from '../../teaching/BlockRenderer';
import {
  Btn,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  NumberInput,
  PageHeader,
  SegmentedControl,
  errMsg,
  fmtDateTime,
  useAsync,
  useToast,
} from '../../teaching/ui';
import { IconPlay } from '../../teaching/components/Icons';
import { PersonalLessonBlock, personalApi } from '../api';

const BLOCK_TEMPLATES: Array<{ type: string; label: string; make: () => PersonalLessonBlock }> = [
  { type: 'heading', label: 'Tiêu đề', make: () => ({ id: `blk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, block_type: 'heading', content: { text: 'Tiêu đề mục mới', level: 2 } }) },
  { type: 'paragraph', label: 'Đoạn văn', make: () => ({ id: `blk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, block_type: 'paragraph', content: { text: 'Nhập nội dung bài giảng tại đây…' } }) },
  { type: 'callout', label: 'Ghi chú', make: () => ({ id: `blk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, block_type: 'callout', content: { variant: 'remember', title: 'Điểm cần nhớ', body: 'Nội dung ghi nhớ chính…' } }) },
  { type: 'code', label: 'Code', make: () => ({ id: `blk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, block_type: 'code', content: { language: 'javascript', code: '// Ví dụ minh họa\n' } }) },
  {
    type: 'quiz',
    label: 'Câu hỏi Quiz',
    make: () => ({
      id: `blk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      block_type: 'quiz',
      content: {
        title: 'Kiểm tra nhanh',
        questions: [
          {
            id: `q_${Date.now()}`,
            question_type: 'SINGLE_CHOICE',
            prompt: 'Nhập câu hỏi…',
            points: 1,
            options: [
              { id: 'a', text: 'Phương án A', is_correct: true },
              { id: 'b', text: 'Phương án B', is_correct: false },
            ],
          },
        ],
      },
    }),
  },
  { type: 'link', label: 'Link ngoài', make: () => ({ id: `blk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, block_type: 'link', content: { url: 'https://', label: 'Tài liệu tham khảo' } }) },
];

export const PersonalLessonEditorPage: React.FC = () => {
  const { lessonId = '' } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const [tab, setTab] = useState<'edit' | 'preview' | 'history'>('edit');
  const [blocks, setBlocks] = useState<PersonalLessonBlock[]>([]);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [topic, setTopic] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [duration, setDuration] = useState('45');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  const req = useAsync(() => personalApi.getLesson(lessonId), [lessonId]);

  useEffect(() => {
    if (!req.data) return;
    const l = req.data.lesson;
    setTitle(l.title);
    setSubject(l.subject_label || '');
    setTopic(l.topic_label || '');
    setSkillsText((l.skills || []).join(', '));
    setDuration(String(l.duration_minutes || 45));
    setNotes(l.instructor_notes || '');
    setBlocks(req.data.blocks || []);
    setDirty(false);
  }, [req.data]);

  const saveAll = async (publish = false) => {
    setSaving(true);
    try {
      await personalApi.updateLesson(lessonId, {
        title: title.trim() || 'Bài giảng',
        subject_label: subject.trim(),
        topic_label: topic.trim(),
        duration_minutes: Number(duration) || 45,
        instructor_notes: notes,
        skills: skillsText.split(',').map((s) => s.trim()).filter(Boolean),
      });
      await personalApi.saveLessonBlocks(lessonId, blocks);
      if (publish) {
        const pub = await personalApi.publishLesson(lessonId, 'Xuất bản từ trình soạn cá nhân');
        toast({ tone: 'success', title: `Đã lưu & xuất bản phiên bản v${pub.version.version_number}` });
      } else {
        toast({ tone: 'success', title: 'Đã lưu bản nháp bài giảng' });
      }
      setDirty(false);
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không lưu được bài giảng', detail: errMsg(ex) });
    } finally {
      setSaving(false);
    }
  };

  const teachNow = async () => {
    try {
      const res = await personalApi.instantSession({ lesson_id: lessonId, title: title || 'Buổi học' });
      nav(`/personal/sessions/${res.session.session_id}/room`);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không mở được buổi học', detail: errMsg(ex) });
    }
  };

  const moveBlock = (idx: number, delta: number) => {
    const next = [...blocks];
    const target = idx + delta;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    setBlocks(next);
    setDirty(true);
  };

  const updateBlockContent = (idx: number, patch: Record<string, unknown>) => {
    setBlocks((prev) => prev.map((b, i) => (i === idx ? { ...b, content: { ...b.content, ...patch } } : b)));
    setDirty(true);
  };

  if (req.loading && !req.data) return <div className="t-page"><Loading rows={6} /></div>;
  if (req.error) return <div className="t-page"><ErrorState error={req.error} onRetry={req.reload} /></div>;
  const lesson = req.data!.lesson;

  return (
    <div className="t-page">
      <PageHeader
        title={title || lesson.title}
        subtitle={`Phiên bản xuất bản: ${lesson.published_version > 0 ? `v${lesson.published_version}` : 'Chưa xuất bản'} · Dùng ${lesson.usage_count} lần${dirty ? ' · Có thay đổi chưa lưu' : ''}`}
        actions={
          <div className="t-actions">
            <Link className="t-btn t-btn--ghost" to="/personal/lessons">← Thư viện</Link>
            <Btn variant="secondary" loading={saving} onClick={() => void saveAll(false)}>Lưu nháp</Btn>
            <Btn variant="secondary" loading={saving} onClick={() => void saveAll(true)}>Xuất bản phiên bản</Btn>
            <Btn variant="primary" icon={<IconPlay size={15} />} onClick={() => void teachNow()}>Dạy ngay</Btn>
          </div>
        }
      />

      <SegmentedControl
        size="md"
        ariaLabel="Chế độ xem bài giảng"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'edit', label: 'Soạn nội dung', count: blocks.length },
          { value: 'preview', label: 'Xem trước' },
          { value: 'history', label: 'Phiên bản & Lịch sử', count: req.data!.versions.length },
        ]}
      />

      {tab === 'edit' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Card title="Thông tin bài giảng">
            <div className="t-form-grid">
              <Field label="Tên bài giảng" required wide>
                <input className="t-input" value={title} onChange={(e) => { setTitle(e.target.value); setDirty(true); }} />
              </Field>
              <Field label="Môn học">
                <input className="t-input" value={subject} onChange={(e) => { setSubject(e.target.value); setDirty(true); }} />
              </Field>
              <Field label="Chủ đề">
                <input className="t-input" value={topic} onChange={(e) => { setTopic(e.target.value); setDirty(true); }} />
              </Field>
              <Field label="Kỹ năng">
                <input className="t-input" value={skillsText} onChange={(e) => { setSkillsText(e.target.value); setDirty(true); }} placeholder="Cách nhau dấu phẩy" />
              </Field>
              <Field label="Thời lượng (phút)">
                <NumberInput className="t-input tabular-nums" value={duration} onChange={(e) => { setDuration(e.target.value); setDirty(true); }} />
              </Field>
              <Field label="Ghi chú riêng của giáo viên" wide>
                <textarea className="t-input" rows={2} value={notes} onChange={(e) => { setNotes(e.target.value); setDirty(true); }} placeholder="Chỉ hiển thị cho giáo viên, không lộ khi trình chiếu." />
              </Field>
            </div>
          </Card>

          <Card
            title="Khối nội dung bài giảng"
            actions={
              <div className="t-actions" style={{ flexWrap: 'wrap' }}>
                {BLOCK_TEMPLATES.map((tpl) => (
                  <Btn key={tpl.type} small variant="secondary" onClick={() => { setBlocks((prev) => [...prev, tpl.make()]); setDirty(true); }}>
                    + {tpl.label}
                  </Btn>
                ))}
              </div>
            }
          >
            {blocks.length === 0 ? (
              <EmptyState title="Chưa có nội dung" text="Chọn loại khối ở góc phải trên để bắt đầu soạn bài giảng." />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {blocks.map((b, idx) => (
                  <div
                    key={b.id}
                    style={{
                      padding: 14,
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--bg-surface)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: 13 }}>#{idx + 1} · {b.block_type.toUpperCase()}</strong>
                      <div className="t-actions">
                        <Btn small variant="ghost" disabled={idx === 0} onClick={() => moveBlock(idx, -1)}>↑</Btn>
                        <Btn small variant="ghost" disabled={idx === blocks.length - 1} onClick={() => moveBlock(idx, 1)}>↓</Btn>
                        <Btn small variant="ghost" onClick={() => { setBlocks((p) => p.filter((_, i) => i !== idx)); setDirty(true); }}>Xóa</Btn>
                      </div>
                    </div>

                    {b.block_type === 'heading' && (
                      <input className="t-input" value={String(b.content.text || '')} onChange={(e) => updateBlockContent(idx, { text: e.target.value })} />
                    )}
                    {b.block_type === 'paragraph' && (
                      <textarea className="t-input" rows={3} value={String(b.content.text || '')} onChange={(e) => updateBlockContent(idx, { text: e.target.value })} />
                    )}
                    {b.block_type === 'callout' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <input className="t-input" value={String(b.content.title || '')} onChange={(e) => updateBlockContent(idx, { title: e.target.value })} placeholder="Tiêu đề ghi chú" />
                        <textarea className="t-input" rows={2} value={String(b.content.body || '')} onChange={(e) => updateBlockContent(idx, { body: e.target.value })} />
                      </div>
                    )}
                    {b.block_type === 'code' && (
                      <textarea className="t-input" rows={4} style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }} value={String(b.content.code || '')} onChange={(e) => updateBlockContent(idx, { code: e.target.value })} />
                    )}
                    {b.block_type === 'link' && (
                      <div className="t-form-grid">
                        <input className="t-input" value={String(b.content.label || '')} onChange={(e) => updateBlockContent(idx, { label: e.target.value })} placeholder="Tên liên kết" />
                        <input className="t-input" value={String(b.content.url || '')} onChange={(e) => updateBlockContent(idx, { url: e.target.value })} placeholder="https://..." />
                      </div>
                    )}
                    {b.block_type === 'quiz' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {Array.isArray(b.content.questions) && (b.content.questions as Array<Record<string, unknown>>).map((q, qi) => (
                          <div key={String(q.id || qi)} style={{ padding: 10, border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)' }}>
                            <input
                              className="t-input"
                              value={String(q.prompt || '')}
                              placeholder="Nội dung câu hỏi…"
                              onChange={(e) => {
                                const qs = [...(b.content.questions as Array<Record<string, unknown>>)];
                                qs[qi] = { ...qs[qi], prompt: e.target.value };
                                updateBlockContent(idx, { questions: qs });
                              }}
                            />
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
                              {Array.isArray(q.options) && (q.options as Array<{ id: string; text: string; is_correct?: boolean }>).map((opt, oi) => (
                                <div key={opt.id || oi} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                                  <input
                                    type="radio"
                                    checked={Boolean(opt.is_correct)}
                                    onChange={() => {
                                      const qs = [...(b.content.questions as Array<Record<string, unknown>>)];
                                      const opts = (q.options as Array<{ id: string; text: string; is_correct?: boolean }>).map((o, k) => ({ ...o, is_correct: k === oi }));
                                      qs[qi] = { ...qs[qi], options: opts };
                                      updateBlockContent(idx, { questions: qs });
                                    }}
                                  />
                                  <input
                                    className="t-input"
                                    value={opt.text || ''}
                                    onChange={(e) => {
                                      const qs = [...(b.content.questions as Array<Record<string, unknown>>)];
                                      const opts = [...(q.options as Array<{ id: string; text: string; is_correct?: boolean }>)];
                                      opts[oi] = { ...opts[oi], text: e.target.value };
                                      qs[qi] = { ...qs[qi], options: opts };
                                      updateBlockContent(idx, { questions: qs });
                                    }}
                                  />
                                </div>
                              ))}
                              <Btn
                                small
                                variant="ghost"
                                onClick={() => {
                                  const qs = [...(b.content.questions as Array<Record<string, unknown>>)];
                                  const opts = [...((q.options as Array<{ id: string; text: string; is_correct?: boolean }>) || []), { id: String.fromCharCode(97 + ((q.options as unknown[]) || []).length), text: 'Phương án mới', is_correct: false }];
                                  qs[qi] = { ...qs[qi], options: opts };
                                  updateBlockContent(idx, { questions: qs });
                                }}
                              >
                                + Thêm phương án
                              </Btn>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'preview' && (
        <Card title="Xem trước giao diện học viên">
          {blocks.length === 0 ? (
            <EmptyState title="Chưa có nội dung xem trước" text="Hãy thêm ít nhất một khối nội dung ở tab Soạn nội dung." />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 820 }}>
              {blocks.map((b) => (
                <BlockView key={b.id} block={b as unknown as Parameters<typeof BlockView>[0]['block']} />
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === 'history' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
          <Card title="Lịch sử phiên bản">
            {req.data!.versions.length === 0 ? (
              <EmptyState title="Chưa xuất bản phiên bản nào" text="Nhấn Xuất bản phiên bản để lưu mốc nội dung cố định cho các buổi học." />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {req.data!.versions.map((v) => (
                  <div key={v.id} style={{ padding: 10, borderBottom: '1px solid var(--border-subtle)' }}>
                    <strong>Phiên bản v{v.version_number}</strong>
                    <div className="t-sub t-small">{fmtDateTime(v.published_at)} · {v.change_note}</div>
                  </div>
                ))}
              </div>
            )}
          </Card>
          <Card title="Lịch sử sử dụng trong buổi học">
            {req.data!.usage_history.length === 0 ? (
              <EmptyState title="Chưa được sử dụng" text="Dùng nút Dạy ngay để gắn bài giảng này vào một buổi học." />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {req.data!.usage_history.map((u) => (
                  <div key={u.content_item_id} style={{ padding: 10, borderBottom: '1px solid var(--border-subtle)' }}>
                    <Link to={`/personal/sessions/${u.session_id}/room`}><strong>{u.session_title}</strong></Link>
                    <div className="t-sub t-small tabular-nums">
                      {u.lesson_version_number ? `Bản v${u.lesson_version_number}` : 'Bản nháp'} · {u.learners_count} lượt học · {u.lifecycle_status}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
};
