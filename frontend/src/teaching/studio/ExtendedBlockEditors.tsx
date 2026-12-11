import React, { useEffect, useState } from 'react';
import {
  LessonBlock,
  LessonBlockContent,
  Resource,
  SharedContentBlockItem,
  TabBlockItem,
  teachingApi,
} from '../api';
import { LatexInputControl } from '../components/LatexSupport';
import { Btn, Field, Tone, UiSelect, errMsg, useToast } from '../ui';
import { IconCheck, IconPlus, IconTrash, IconUpload } from './StudioIcons';

interface SharedEditorProps {
  block: LessonBlock;
  canEdit: boolean;
  courseId: string;
  classId?: string | null;
  resources: Resource[];
  onResourceCreated?: (res: Resource) => void;
  sharedBlocks: SharedContentBlockItem[];
  onSharedBlocksChanged: () => void;
  onUpdate: (patch: Partial<LessonBlockContent>) => void;
}

export const ExtendedBlockEditor: React.FC<SharedEditorProps> = ({
  block,
  canEdit,
  courseId,
  classId,
  resources,
  onResourceCreated,
  sharedBlocks,
  onSharedBlocksChanged,
  onUpdate,
}) => {
  const c = block.content || {};
  switch (block.block_type) {
    case 'divider':
      return <DividerEditor c={c} canEdit={canEdit} onUpdate={onUpdate} />;
    case 'tabs':
      return <TabsEditor c={c} canEdit={canEdit} onUpdate={onUpdate} />;
    case 'audio':
      return (
        <AudioEditor
          c={c}
          canEdit={canEdit}
          courseId={courseId}
          classId={classId}
          resources={resources}
          onResourceCreated={onResourceCreated}
          onUpdate={onUpdate}
        />
      );
    case 'worked_example':
      return <WorkedExampleEditor c={c} canEdit={canEdit} onUpdate={onUpdate} />;
    case 'shared_block':
      return (
        <SharedBlockInlineEditor
          c={c}
          canEdit={canEdit}
          courseId={courseId}
          sharedBlocks={sharedBlocks}
          onSharedBlocksChanged={onSharedBlocksChanged}
          onUpdate={onUpdate}
        />
      );
    case 'collapsible':
      return <CollapsibleEditor c={c} canEdit={canEdit} onUpdate={onUpdate} />;
    default:
      return null;
  }
};

// 1. Đường phân cách
const DividerEditor: React.FC<{
  c: LessonBlockContent;
  canEdit: boolean;
  onUpdate: (p: Partial<LessonBlockContent>) => void;
}> = ({ c, canEdit, onUpdate }) => {
  const style = (c.style === 'dashed' || c.style === 'dotted' ? c.style : 'solid') as 'solid' | 'dashed' | 'dotted';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="t-form-grid">
        <Field label="Kiểu đường kẻ">
          <UiSelect
            className="t-input"
            disabled={!canEdit}
            value={style}
            onChange={(e) => onUpdate({ style: e.target.value as 'solid' | 'dashed' | 'dotted' })}
          >
            <option value="solid">Nét liền</option>
            <option value="dashed">Nét đứt</option>
            <option value="dotted">Nét chấm</option>
          </UiSelect>
        </Field>
        <Field label="Nhãn giữa đường kẻ (tùy chọn)">
          <input
            className="t-input"
            disabled={!canEdit}
            maxLength={120}
            value={c.label || ''}
            onChange={(e) => onUpdate({ label: e.target.value })}
            placeholder="VD: Phần 2 — Thực hành"
          />
        </Field>
      </div>
      <div className={`ls-divider-block ls-divider-block--${style}`} aria-hidden="true">
        {c.label && <span>{c.label}</span>}
      </div>
    </div>
  );
};

// 2. Tab nội dung (nhiều phiên bản cùng vị trí: VD Python / Java)
const TabsEditor: React.FC<{
  c: LessonBlockContent;
  canEdit: boolean;
  onUpdate: (p: Partial<LessonBlockContent>) => void;
}> = ({ c, canEdit, onUpdate }) => {
  const tabs: TabBlockItem[] =
    Array.isArray(c.tabs) && c.tabs.length > 0
      ? c.tabs
      : [{ id: 'tab_1', label: 'Tab 1', content_type: 'text', language: '', content: '' }];
  const [activeIdx, setActiveIdx] = useState(0);
  const safeIdx = Math.min(activeIdx, tabs.length - 1);
  const cur = tabs[safeIdx];

  const patchTab = (idx: number, patch: Partial<TabBlockItem>) => {
    const next = tabs.map((t, i) => (i === idx ? { ...t, ...patch } : t));
    onUpdate({ tabs: next });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <Field label="Tiêu đề nhóm Tab (tùy chọn)">
        <input
          className="t-input"
          disabled={!canEdit}
          maxLength={200}
          value={c.title || ''}
          onChange={(e) => onUpdate({ title: e.target.value })}
          placeholder="VD: Minh họa thuật toán theo ngôn ngữ lập trình"
        />
      </Field>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <div className="t-tabs" role="tablist">
          {tabs.map((t, i) => (
            <button
              key={t.id || i}
              type="button"
              role="tab"
              className="t-tab"
              aria-selected={safeIdx === i}
              onClick={() => setActiveIdx(i)}
            >
              {t.label || `Tab ${i + 1}`}
            </button>
          ))}
        </div>
        {canEdit && tabs.length < 10 && (
          <Btn
            small
            variant="quiet"
            onClick={() => {
              const nextIdx = tabs.length;
              onUpdate({
                tabs: [
                  ...tabs,
                  {
                    id: `tab_${Date.now().toString(36)}`,
                    label: `Phiên bản ${nextIdx + 1}`,
                    content_type: cur.content_type || 'text',
                    language: cur.content_type === 'code' ? 'javascript' : '',
                    content: '',
                  },
                ],
              });
              setActiveIdx(nextIdx);
            }}
          >
            <IconPlus size={14} /> Thêm tab
          </Btn>
        )}
      </div>

      {cur && (
        <div className="ls-question-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 140px auto', gap: 8, alignItems: 'end' }}>
            <Field label={`Tên tab #${safeIdx + 1}`} required>
              <input
                className="t-input"
                disabled={!canEdit}
                maxLength={80}
                value={cur.label || ''}
                onChange={(e) => patchTab(safeIdx, { label: e.target.value })}
                placeholder="VD: Python, Java, Cách 1…"
              />
            </Field>
            <Field label="Kiểu nội dung">
              <UiSelect
                className="t-input"
                disabled={!canEdit}
                value={cur.content_type === 'code' ? 'code' : 'text'}
                onChange={(e) =>
                  patchTab(safeIdx, {
                    content_type: e.target.value === 'code' ? 'code' : 'text',
                    language: e.target.value === 'code' ? cur.language || 'python' : '',
                  })
                }
              >
                <option value="text">Văn bản</option>
                <option value="code">Mã nguồn</option>
              </UiSelect>
            </Field>
            {canEdit && tabs.length > 1 && (
              <Btn
                small
                variant="ghost"
                onClick={() => {
                  const next = tabs.filter((_, i) => i !== safeIdx);
                  onUpdate({ tabs: next });
                  setActiveIdx(Math.max(0, safeIdx - 1));
                }}
              >
                <IconTrash size={14} /> Xóa tab
              </Btn>
            )}
          </div>

          {cur.content_type === 'code' && (
            <Field label="Ngôn ngữ lập trình">
              <input
                className="t-input"
                disabled={!canEdit}
                maxLength={30}
                value={cur.language || ''}
                onChange={(e) => patchTab(safeIdx, { language: e.target.value })}
                placeholder="VD: python, java, typescript, sql"
              />
            </Field>
          )}

          <Field label="Nội dung tab">
            <textarea
              className="t-input"
              rows={cur.content_type === 'code' ? 6 : 4}
              disabled={!canEdit}
              style={cur.content_type === 'code' ? { fontFamily: 'var(--font-mono)', fontSize: 13 } : undefined}
              value={cur.content || ''}
              onChange={(e) => patchTab(safeIdx, { content: e.target.value })}
              placeholder={
                cur.content_type === 'code'
                  ? 'Nhập đoạn mã nguồn cho phiên bản này…'
                  : 'Nhập nội dung văn bản cho tab này (hỗ trợ $...$ cho LaTeX)…'
              }
            />
          </Field>
        </div>
      )}
    </div>
  );
};

// 3. Âm thanh (tải tệp hoặc nhập liên kết + bản ghi lời)
const AudioEditor: React.FC<{
  c: LessonBlockContent;
  canEdit: boolean;
  courseId: string;
  classId?: string | null;
  resources: Resource[];
  onResourceCreated?: (res: Resource) => void;
  onUpdate: (p: Partial<LessonBlockContent>) => void;
}> = ({ c, canEdit, courseId, classId, resources, onResourceCreated, onUpdate }) => {
  const toast = useToast();
  const [uploading, setUploading] = useState(false);
  const sourceType = c.source_type === 'URL' ? 'URL' : 'UPLOAD';
  const audioResources = resources.filter(
    (r) =>
      r.resource_type === 'FILE' &&
      ((r.mime_type || '').startsWith('audio/') || /\.(mp3|wav|ogg|m4a|webm)$/i.test(r.file_name || ''))
  );
  const linkedRes = c.resource_id ? resources.find((r) => r.id === c.resource_id) : null;
  const previewSrc = sourceType === 'UPLOAD' ? linkedRes?.stream_url || '' : c.url || '';

  const handleUpload = async (file: File) => {
    if (!courseId) return;
    setUploading(true);
    try {
      const created = await teachingApi.uploadAudioFile({
        file,
        courseId,
        classId,
        title: c.title?.trim() || file.name.replace(/\.[^.]+$/, ''),
      });
      onResourceCreated?.(created);
      onUpdate({
        source_type: 'UPLOAD',
        resource_id: created.id,
        title: c.title?.trim() || created.title,
      });
      toast({ tone: 'success', title: 'Đã tải tệp âm thanh lên', detail: created.file_name || created.title });
    } catch (ex) {
      toast({ tone: 'error', title: 'Không tải được tệp âm thanh', detail: errMsg(ex) });
    } finally {
      setUploading(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="t-form-grid">
        <Field label="Tiêu đề âm thanh">
          <input
            className="t-input"
            disabled={!canEdit}
            maxLength={200}
            value={c.title || ''}
            onChange={(e) => onUpdate({ title: e.target.value })}
            placeholder="VD: Bài nghe hội thoại — Unit 1"
          />
        </Field>
        <Field label="Nguồn âm thanh">
          <UiSelect
            className="t-input"
            disabled={!canEdit}
            value={sourceType}
            onChange={(e) => onUpdate({ source_type: e.target.value === 'URL' ? 'URL' : 'UPLOAD' })}
          >
            <option value="UPLOAD">Tải tệp âm thanh lên hệ thống</option>
            <option value="URL">Đường dẫn tệp âm thanh (HTTPS)</option>
          </UiSelect>
        </Field>
      </div>

      {sourceType === 'UPLOAD' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {audioResources.length > 0 && (
              <UiSelect
                className="t-input"
                style={{ flex: '1 1 220px' }}
                disabled={!canEdit}
                value={c.resource_id || ''}
                onChange={(e) => onUpdate({ resource_id: e.target.value })}
              >
                <option value="">-- Chọn tệp âm thanh đã tải --</option>
                {audioResources.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title} ({r.file_name})
                  </option>
                ))}
              </UiSelect>
            )}
            {canEdit && (
              <label className="t-btn t-btn--secondary t-btn--small" style={{ cursor: uploading ? 'wait' : 'pointer' }}>
                <IconUpload size={14} /> {uploading ? 'Đang tải…' : 'Tải tệp (.mp3, .wav, .ogg, .m4a)'}
                <input
                  type="file"
                  accept=".mp3,.wav,.ogg,.m4a,.webm,audio/*"
                  style={{ display: 'none' }}
                  disabled={uploading}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUpload(f);
                    e.currentTarget.value = '';
                  }}
                />
              </label>
            )}
          </div>
          {linkedRes && (
            <span className="t-sub" style={{ margin: 0 }}>
              Tệp đã gắn: <strong>{linkedRes.file_name || linkedRes.title}</strong>
            </span>
          )}
        </div>
      ) : (
        <Field label="Đường dẫn âm thanh (URL)" required>
          <input
            className="t-input"
            disabled={!canEdit}
            value={c.url || ''}
            onChange={(e) => onUpdate({ url: e.target.value })}
            placeholder="https://example.com/audio/lecture-01.mp3"
          />
        </Field>
      )}

      {previewSrc && (
        <div className="ls-audio-card">
          <audio controls preload="metadata" src={previewSrc} style={{ width: '100%' }}>
            Trình duyệt không hỗ trợ phát âm thanh.
          </audio>
        </div>
      )}

      <Field label="Chú thích ngắn (tùy chọn)">
        <input
          className="t-input"
          disabled={!canEdit}
          maxLength={500}
          value={c.caption || ''}
          onChange={(e) => onUpdate({ caption: e.target.value })}
          placeholder="VD: Nghe kỹ đoạn 0:15–0:45 và ghi chú ý chính."
        />
      </Field>

      <Field label="Bản ghi lời / Transcript (tùy chọn)">
        <textarea
          className="t-input"
          rows={3}
          disabled={!canEdit}
          value={c.transcript || ''}
          onChange={(e) => onUpdate({ transcript: e.target.value })}
          placeholder="Nhập nội dung lời thoại để học viên mở xem khi cần…"
        />
      </Field>
    </div>
  );
};

// 4. Ví dụ có lời giải (Đề → nút "Xem lời giải" → lời giải từng bước)
const WorkedExampleEditor: React.FC<{
  c: LessonBlockContent;
  canEdit: boolean;
  onUpdate: (p: Partial<LessonBlockContent>) => void;
}> = ({ c, canEdit, onUpdate }) => {
  const steps = Array.isArray(c.steps) ? c.steps : [];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="t-form-grid">
        <Field label="Tiêu đề ví dụ">
          <input
            className="t-input"
            disabled={!canEdit}
            maxLength={200}
            value={c.title || ''}
            onChange={(e) => onUpdate({ title: e.target.value })}
            placeholder="VD: Ví dụ 1 — Tính đạo hàm hàm hợp"
          />
        </Field>
        <Field label="Nhãn nút mở lời giải">
          <input
            className="t-input"
            disabled={!canEdit}
            maxLength={80}
            value={c.button_label || 'Xem lời giải'}
            onChange={(e) => onUpdate({ button_label: e.target.value })}
            placeholder="Xem lời giải"
          />
        </Field>
      </div>

      <Field label="Đề bài / Yêu cầu ví dụ" required wide>
        <LatexInputControl
          as="textarea"
          rows={3}
          disabled={!canEdit}
          value={c.problem || ''}
          onChange={(next) => onUpdate({ problem: next })}
          placeholder="Nhập đề bài… (hỗ trợ $...$ cho công thức LaTeX)"
          ariaLabel="Đề bài ví dụ có lời giải"
        />
      </Field>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ fontSize: 13 }}>Lời giải từng bước (hiện khi bấm “{c.button_label || 'Xem lời giải'}”)</strong>
          {canEdit && steps.length < 20 && (
            <Btn
              small
              variant="quiet"
              onClick={() => onUpdate({ steps: [...steps, { title: `Bước ${steps.length + 1}`, explanation: '' }] })}
            >
              <IconPlus size={14} /> Thêm bước
            </Btn>
          )}
        </div>
        {steps.map((st, si) => (
          <div key={si} className="ls-question-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                className="t-input"
                style={{ flex: 1 }}
                disabled={!canEdit}
                value={st.title || ''}
                placeholder={`Bước ${si + 1}`}
                onChange={(e) => {
                  const arr = [...steps];
                  arr[si] = { ...arr[si], title: e.target.value };
                  onUpdate({ steps: arr });
                }}
              />
              {canEdit && (
                <Btn small variant="ghost" onClick={() => onUpdate({ steps: steps.filter((_, i) => i !== si) })}>
                  Xóa bước
                </Btn>
              )}
            </div>
            <LatexInputControl
              as="textarea"
              rows={2}
              disabled={!canEdit}
              value={st.explanation || ''}
              placeholder="Giải thích chi tiết bước thực hiện… (hỗ trợ $...$)"
              ariaLabel={`Giải thích bước ${si + 1}`}
              onChange={(next) => {
                const arr = [...steps];
                arr[si] = { ...arr[si], explanation: next };
                onUpdate({ steps: arr });
              }}
            />
          </div>
        ))}
      </div>

      <Field label="Đáp án / Kết luận cuối (tùy chọn)">
        <LatexInputControl
          as="input"
          disabled={!canEdit}
          value={c.final_answer || ''}
          onChange={(next) => onUpdate({ final_answer: next })}
          placeholder="VD: Vậy nghiệm của phương trình là $x = 2$ hoặc $x = 3$."
          ariaLabel="Đáp án cuối"
        />
      </Field>
    </div>
  );
};

// 5. Block dùng chung (soạn 1 lần, chèn nhiều bài; sửa gốc → mọi nơi tự động cập nhật)
const SharedBlockInlineEditor: React.FC<{
  c: LessonBlockContent;
  canEdit: boolean;
  courseId: string;
  sharedBlocks: SharedContentBlockItem[];
  onSharedBlocksChanged: () => void;
  onUpdate: (p: Partial<LessonBlockContent>) => void;
}> = ({ c, canEdit, courseId, sharedBlocks, onSharedBlocksChanged, onUpdate }) => {
  const toast = useToast();
  const selectedMaster = sharedBlocks.find((s) => s.id === c.shared_block_id) || null;
  const [creating, setCreating] = useState(!c.shared_block_id && sharedBlocks.length === 0);
  const [draftTitle, setDraftTitle] = useState(selectedMaster?.title || c.resolved?.title || '');
  const [draftFormat, setDraftFormat] = useState<'TEXT' | 'CALLOUT' | 'CODE'>(
    selectedMaster?.content_format || c.resolved?.content_format || 'TEXT'
  );
  const [draftLang, setDraftLang] = useState(selectedMaster?.code_language || c.resolved?.code_language || 'python');
  const [draftBody, setDraftBody] = useState(selectedMaster?.body || c.resolved?.body || '');
  const [savingMaster, setSavingMaster] = useState(false);

  useEffect(() => {
    if (!creating && selectedMaster) {
      setDraftTitle(selectedMaster.title);
      setDraftFormat(selectedMaster.content_format || 'TEXT');
      setDraftLang(selectedMaster.code_language || 'text');
      setDraftBody(selectedMaster.body || '');
    }
  }, [selectedMaster?.id, selectedMaster?.version, creating]);

  const handleSaveMaster = async () => {
    if (!courseId || !draftTitle.trim()) {
      toast({ tone: 'error', title: 'Vui lòng nhập tiêu đề block dùng chung' });
      return;
    }
    setSavingMaster(true);
    try {
      if (creating || !selectedMaster) {
        const created = await teachingApi.createSharedBlock(courseId, {
          title: draftTitle.trim(),
          body: draftBody,
          content_format: draftFormat,
          code_language: draftFormat === 'CODE' ? draftLang.trim() || 'text' : 'text',
        });
        onUpdate({
          shared_block_id: created.id,
          title: created.title,
          resolved: {
            id: created.id,
            title: created.title,
            summary: created.summary,
            body: created.body,
            content_format: created.content_format,
            callout_variant: created.callout_variant,
            code_language: created.code_language,
            version: created.version,
            updated_at: created.updated_at,
            missing: false,
          },
        });
        setCreating(false);
        onSharedBlocksChanged();
        toast({ tone: 'success', title: 'Đã tạo & gắn block dùng chung', detail: created.title });
      } else {
        const updated = await teachingApi.updateSharedBlock(selectedMaster.id, {
          title: draftTitle.trim(),
          body: draftBody,
          content_format: draftFormat,
          code_language: draftFormat === 'CODE' ? draftLang.trim() || 'text' : 'text',
        });
        onUpdate({
          shared_block_id: updated.id,
          title: updated.title,
          resolved: {
            id: updated.id,
            title: updated.title,
            summary: updated.summary,
            body: updated.body,
            content_format: updated.content_format,
            callout_variant: updated.callout_variant,
            code_language: updated.code_language,
            version: updated.version,
            updated_at: updated.updated_at,
            missing: false,
          },
        });
        onSharedBlocksChanged();
        toast({
          tone: 'success',
          title: `Đã cập nhật block gốc (v${updated.version})`,
          detail: 'Mọi bài học đang chèn block này đều tự động nhận nội dung mới.',
        });
      }
    } catch (ex) {
      toast({ tone: 'error', title: 'Không lưu được block dùng chung', detail: errMsg(ex) });
    } finally {
      setSavingMaster(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 240px' }}>
          <Field label="Chọn block dùng chung trong môn học">
            <UiSelect
              className="t-input"
              disabled={!canEdit}
              value={creating ? '__NEW__' : c.shared_block_id || ''}
              onChange={(e) => {
                const val = e.target.value;
                if (val === '__NEW__') {
                  setCreating(true);
                  setDraftTitle('');
                  setDraftFormat('TEXT');
                  setDraftBody('');
                  return;
                }
                setCreating(false);
                const found = sharedBlocks.find((s) => s.id === val);
                if (found) {
                  onUpdate({
                    shared_block_id: found.id,
                    title: found.title,
                    resolved: {
                      id: found.id,
                      title: found.title,
                      summary: found.summary,
                      body: found.body,
                      content_format: found.content_format,
                      callout_variant: found.callout_variant,
                      code_language: found.code_language,
                      version: found.version,
                      updated_at: found.updated_at,
                      missing: false,
                    },
                  });
                } else {
                  onUpdate({ shared_block_id: '', title: '' });
                }
              }}
            >
              <option value="">-- Chọn block dùng chung có sẵn --</option>
              {sharedBlocks.map((sb) => (
                <option key={sb.id} value={sb.id}>
                  {sb.title} (v{sb.version} · {sb.usage_count} bài)
                </option>
              ))}
              {canEdit && <option value="__NEW__">+ Tạo block dùng chung mới…</option>}
            </UiSelect>
          </Field>
        </div>
        {selectedMaster && !creating && (
          <Tone tone="info">
            <span className="tabular-nums">v{selectedMaster.version} · Dùng ở {selectedMaster.usage_count} bài</span>
          </Tone>
        )}
      </div>

      {(creating || selectedMaster) && (
        <div className="ls-question-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 13 }}>
              {creating ? 'Tạo block dùng chung mới' : 'Nội dung gốc (sửa tại đây sẽ đồng bộ mọi bài học đang dùng)'}
            </strong>
            {canEdit && (
              <Btn small variant="primary" loading={savingMaster} onClick={handleSaveMaster}>
                <IconCheck size={14} /> {creating ? 'Tạo & Gắn block' : 'Lưu thay đổi gốc'}
              </Btn>
            )}
          </div>
          <div className="t-form-grid">
            <Field label="Tên block dùng chung" required>
              <input
                className="t-input"
                disabled={!canEdit}
                maxLength={200}
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder="VD: Quy định đặt tên biến chuẩn môn học"
              />
            </Field>
            <Field label="Định dạng hiển thị">
              <UiSelect
                className="t-input"
                disabled={!canEdit}
                value={draftFormat}
                onChange={(e) => setDraftFormat(e.target.value as 'TEXT' | 'CALLOUT' | 'CODE')}
              >
                <option value="TEXT">Văn bản thường</option>
                <option value="CALLOUT">Hộp ghi chú nổi bật</option>
                <option value="CODE">Khối mã nguồn</option>
              </UiSelect>
            </Field>
          </div>
          {draftFormat === 'CODE' && (
            <Field label="Ngôn ngữ mã">
              <input
                className="t-input"
                disabled={!canEdit}
                maxLength={30}
                value={draftLang}
                onChange={(e) => setDraftLang(e.target.value)}
                placeholder="VD: python, javascript"
              />
            </Field>
          )}
          <Field label="Nội dung dùng chung">
            <textarea
              className="t-input"
              rows={4}
              disabled={!canEdit}
              style={draftFormat === 'CODE' ? { fontFamily: 'var(--font-mono)', fontSize: 13 } : undefined}
              value={draftBody}
              onChange={(e) => setDraftBody(e.target.value)}
              placeholder="Soạn nội dung một lần để tái sử dụng trong nhiều bài học…"
            />
          </Field>
        </div>
      )}
    </div>
  );
};

// 6. Thu gọn / mở rộng (nội dung đọc thêm, ẩn mặc định)
const CollapsibleEditor: React.FC<{
  c: LessonBlockContent;
  canEdit: boolean;
  onUpdate: (p: Partial<LessonBlockContent>) => void;
}> = ({ c, canEdit, onUpdate }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
    <Field label="Tiêu đề mục thu gọn / mở rộng" required>
      <input
        className="t-input"
        disabled={!canEdit}
        maxLength={200}
        value={c.title || ''}
        onChange={(e) => onUpdate({ title: e.target.value })}
        placeholder="VD: Đọc thêm — Lịch sử phát triển và tài liệu tham khảo sâu"
      />
    </Field>
    <Field label="Nội dung đọc thêm (ẩn mặc định khi học viên mở bài)">
      <LatexInputControl
        as="textarea"
        rows={4}
        disabled={!canEdit}
        value={c.body || ''}
        onChange={(next) => onUpdate({ body: next })}
        placeholder="Nhập phần kiến thức đọc thêm, gợi ý hoặc giải thích mở rộng…"
        ariaLabel="Nội dung đọc thêm"
      />
    </Field>
    <label className="ls-check-row" style={{ justifyContent: 'flex-end', flexDirection: 'row', gap: 8 }}>
      <input
        type="checkbox"
        disabled={!canEdit}
        checked={Boolean(c.default_open)}
        onChange={(e) => onUpdate({ default_open: e.target.checked })}
      />
      <span>Mở sẵn khi vào bài (mặc định đang ẩn thu gọn)</span>
    </label>
  </div>
);
