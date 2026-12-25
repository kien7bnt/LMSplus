/**
 * LMSPLUS Phase 3 — Quản lý Workflow đa cấp, Phiên bản học liệu độc lập,
 * Liên kết N:N nhiều bài học & 3 Chế độ chia sẻ (Link Use / Copy / Co-author).
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  AssetKind,
  AssetPermissionRole,
  BankScope,
  DepartmentItem,
  ManagedUserItem,
  QuestionDifficulty,
  QuestionType,
  ResourceAssetDetail,
  ResourceRole,
  ShareMode,
  WorkflowConfigItem,
  masterApi,
  teachingApi,
} from '../../api';
import { LatexInputControl, MathText } from '../../components/LatexSupport';
import { IconArrowLeft } from '../../components/Icons';
import { Badge,
  Btn,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  Tone,
  errMsg,
  fmtBytes,
  fmtDateTime,
  label,
  safeHref,
  useAsync,
  useToast, UiSelect } from '../../ui';
import { IconPlus, IconTrash } from '../../components/Icons';

export interface LeafLessonOption {
  lessonId: string;
  lessonTitle: string;
  topicId?: string;
  topicTitle?: string;
  chapterId?: string;
  chapterTitle: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
}

export interface SimpleCourseOption {
  id: string;
  code: string;
  title: string;
}

const RESOURCE_ROLE_LABELS: Record<ResourceRole, string> = {
  PRIMARY: 'Tài liệu chính của bài',
  LEARNING_MATERIAL: 'Học liệu giảng dạy',
  REFERENCE: 'Tài liệu tham khảo',
  PRACTICE: 'Câu hỏi / Bài luyện tập',
  ASSIGNMENT: 'Bài tập thực hành',
  ASSESSMENT: 'Đánh giá / Khảo thí',
};

const ACTION_LABELS: Record<string, string> = {
  CREATE: 'Khởi tạo bản nháp',
  SUBMIT_REVIEW: 'Gửi thẩm định',
  APPROVE_STEP: 'Phê duyệt bước',
  PUBLISH_OFFICIAL: 'Công bố chính thức',
  RETURN_REVISION: 'Trả lại chỉnh sửa',
  NEW_VERSION: 'Mở phiên bản mới',
  ARCHIVE: 'Lưu trữ',
  LINK_USE: 'Gắn dùng chung',
  INDEPENDENT_COPY: 'Sao chép độc lập',
};

const ASSET_KIND_LABELS: Record<string, string> = {
  RESOURCE: 'Học liệu chung',
  VIDEO: 'Video bài giảng',
  PDF: 'Tài liệu PDF',
  FILE: 'Tệp tài liệu',
  LINK: 'Liên kết ngoài',
  PRACTICE_QUESTION: 'Câu hỏi luyện tập',
  EXAM_QUESTION: 'Câu hỏi thi chuẩn hóa',
  ASSIGNMENT: 'Bài tập thực hành',
  QUIZ: 'Bài kiểm tra',
  EXAM_MATRIX: 'Ma trận đề thi',
  EXAM_PAPER_SET: 'Bộ đề thi',
};

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      resolve(res.includes(',') ? res.split(',').pop() || '' : res);
    };
    reader.onerror = () => reject(new Error('Không đọc được tệp đã chọn.'));
    reader.readAsDataURL(file);
  });
}

// ------------------------------------------------------------------ 1. Chi tiết Asset, Lịch sử Phiên bản & Workflow Engine

export const AssetDetailAndWorkflowModal: React.FC<{
  assetId: string;
  onClose: () => void;
  onBack?: () => void;
  onUpdated: () => void;
}> = ({ assetId, onClose, onBack, onUpdated }) => {
  const toast = useToast();
  const detailReq = useAsync(() => masterApi.getAsset(assetId), [assetId]);
  const [comment, setComment] = useState('');
  const [changeNote, setChangeNote] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const detail = detailReq.data;

  const runWorkflow = async (action: 'SUBMIT_REVIEW' | 'APPROVE_STEP' | 'PUBLISH_OFFICIAL' | 'RETURN_REVISION' | 'ARCHIVE') => {
    if (action === 'RETURN_REVISION' && comment.trim().length < 3) {
      setErr('Vui lòng nhập nhận xét / lý do trả sửa tối thiểu 3 ký tự.');
      return;
    }
    setBusyAction(action);
    setErr(null);
    try {
      const updated = await masterApi.transitionAssetWorkflow(assetId, {
        action,
        comment: comment.trim() || undefined,
      });
      detailReq.setData(updated);
      setComment('');
      toast({
        tone: 'success',
        title: `${ACTION_LABELS[action] || 'Cập nhật quy trình'} thành công`,
        detail: `Trạng thái hiện tại: ${label('assetWorkflow', updated.workflow_status)}`,
      });
      onUpdated();
    } catch (ex) {
      setErr(errMsg(ex));
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateNewVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('NEW_VERSION');
    setErr(null);
    try {
      const updated = await masterApi.createAssetVersion(assetId, {
        change_note: changeNote.trim() || 'Mở phiên bản chỉnh sửa mới',
      });
      detailReq.setData(updated);
      setChangeNote('');
      toast({
        tone: 'success',
        title: `Đã tạo phiên bản v${updated.current_version_number}`,
        detail: 'Phiên bản chính thức trước đó (nếu có) vẫn được giữ nguyên cho tới khi bản mới được duyệt.',
      });
      onUpdated();
    } catch (ex) {
      setErr(errMsg(ex));
    } finally {
      setBusyAction(null);
    }
  };

  const renderContentPreview = (d: ResourceAssetDetail) => {
    const c = d.content || {};
    if (d.asset_kind === 'PRACTICE_QUESTION' || d.asset_kind === 'EXAM_QUESTION') {
      const opts = Array.isArray(c.options) ? (c.options as Array<{ id: string; text: string; is_correct?: boolean }>) : [];
      return (
        <div className="m-semantic-notice" style={{ padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <strong>Nội dung câu hỏi</strong>
            <div className="t-actions">
              {typeof c.question_type === 'string' && <span className="edu-code">{label('questionType', c.question_type)}</span>}
              {d.difficulty && <Badge kind="difficulty" value={d.difficulty} />}
              {c.points !== undefined && <span className="edu-code tabular-nums">{String(c.points)} điểm</span>}
            </div>
          </div>
          <div style={{ marginBottom: opts.length ? 12 : 0 }}>
            <MathText text={String(c.prompt || d.title || '')} />
          </div>
          {opts.length > 0 && (
            <ul style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 4 }}>
              {opts.map((o, idx) => (
                <li key={o.id || idx} style={{ color: o.is_correct ? 'var(--status-success)' : 'var(--text-primary)', fontWeight: o.is_correct ? 600 : 400 }}>
                  <MathText text={o.text} /> {o.is_correct ? '✓' : ''}
                </li>
              ))}
            </ul>
          )}
          {typeof c.explanation === 'string' && c.explanation && (
            <div className="t-small t-muted" style={{ marginTop: 8 }}>
              Giải thích: <MathText text={c.explanation} />
            </div>
          )}
        </div>
      );
    }
    if (d.asset_kind === 'ASSIGNMENT') {
      return (
        <div className="m-semantic-notice" style={{ padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
            <strong>Đề bài & Hướng dẫn</strong>
            <span className="edu-code tabular-nums">{String(c.max_score ?? 10)} điểm</span>
          </div>
          <div style={{ maxWidth: '72ch' }}>
            <MathText text={String(c.instructions || d.description || '')} />
          </div>
        </div>
      );
    }
    if (d.asset_kind === 'QUIZ') {
      return (
        <div className="m-semantic-notice" style={{ padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <strong>Thông tin bài kiểm tra</strong>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {c.time_limit_minutes !== undefined && (
                <span className="edu-code tabular-nums">{String(c.time_limit_minutes)} phút</span>
              )}
              {c.total_questions !== undefined && (
                <span className="edu-code tabular-nums">{String(c.total_questions)} câu</span>
              )}
              {c.pass_score_pct !== undefined && (
                <span className="edu-code tabular-nums">Đạt {String(c.pass_score_pct)}%</span>
              )}
            </div>
          </div>
          {d.description && (
            <div className="t-small t-muted" style={{ maxWidth: '72ch' }}>
              <MathText text={d.description} />
            </div>
          )}
        </div>
      );
    }
    if (d.asset_kind === 'EXAM_PAPER_SET') {
      const qsList = Array.isArray(c.questions) ? (c.questions as Array<{ bank_question_id?: string; prompt?: string; points?: number }>) : [];
      return (
        <div className="m-semantic-notice" style={{ padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <strong>Cấu trúc Bộ đề kiểm tra</strong>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <span className="edu-code tabular-nums">{String(c.total_questions ?? qsList.length)} câu</span>
              <span className="edu-code tabular-nums">{String(c.total_points ?? 0)} điểm</span>
              <span className="edu-code tabular-nums">{String(c.duration_minutes ?? 45)} phút</span>
            </div>
          </div>
          {qsList.length > 0 && (
            <ol style={{ margin: '8px 0 0 0', paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6 }}>
              {qsList.slice(0, 20).map((q, idx) => (
                <li key={q.bank_question_id || idx} className="t-small">
                  <span className="edu-code tabular-nums" style={{ marginRight: 6 }}>{q.points ?? 1}đ</span>
                  <MathText text={String(q.prompt || q.bank_question_id || '')} />
                </li>
              ))}
            </ol>
          )}
        </div>
      );
    }
    const urlStr = typeof c.url === 'string' ? safeHref(c.url) : undefined;
    return (
      <div className="m-semantic-notice" style={{ padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <strong>Thông tin học liệu</strong>
          <span className="edu-code">{ASSET_KIND_LABELS[d.asset_kind] || 'Học liệu'}</span>
        </div>
        {d.description && <p className="t-small t-muted" style={{ marginTop: 8, marginBottom: 4, maxWidth: '72ch' }}>{d.description}</p>}
        {urlStr && (
          <a href={urlStr} target="_blank" rel="noopener noreferrer" className="t-row-link" style={{ display: 'inline-block', marginTop: 8 }}>
            Mở liên kết nguồn
          </a>
        )}
        {typeof c.file_name === 'string' && c.file_name && (
          <div className="t-small" style={{ marginTop: 8 }}>
            Tệp đính kèm: <strong>{c.file_name}</strong>
            {typeof c.file_size_bytes === 'number' ? ` (${fmtBytes(c.file_size_bytes)})` : ''}
          </div>
        )}
      </div>
    );
  };

  return (
    <Modal
      titleBadge={detail?.bank_scope ? <Badge kind="bankScope" value={detail.bank_scope} /> : undefined}
      title={detail ? `${detail.asset_code} · Quy trình & Phiên bản học liệu` : 'Chi tiết học liệu & Quy trình duyệt'}
      onClose={onClose}
      width={780}
      footer={
        <>
          {onBack && (
            <Btn variant="secondary" icon={<IconArrowLeft size={14} />} onClick={onBack}>
              Quay lại
            </Btn>
          )}
          <Btn variant="ghost" onClick={onClose}>
            Đóng
          </Btn>
        </>
      }
    >
      {detailReq.loading && !detail && <Loading rows={4} />}
      {detailReq.error && <ErrorState error={detailReq.error} onRetry={detailReq.reload} />}
      {detail && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Tóm tắt định danh & Workflow Status */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 320px', minWidth: 0 }}>
              <h3 style={{ margin: '0 0 8px 0', fontSize: 18 }}>{detail.title}</h3>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <Badge kind="bankScope" value={detail.bank_scope} />
                <Badge kind="assetWorkflow" value={detail.workflow_status} />
                <span className="edu-code tabular-nums">v{detail.current_version_number}</span>
                <span className="edu-code tabular-nums">{detail.links_count} bài học gắn kết</span>
                {detail.difficulty && <Badge kind="difficulty" value={detail.difficulty} />}
              </div>
              <div className="t-small t-muted" style={{ marginTop: 8 }}>
                {detail.course_code ? `${detail.course_code} — ${detail.course_title}` : 'Học liệu dùng chung độc lập'}
                {detail.owner_name ? ` · Chủ sở hữu: ${detail.owner_name}` : ''}
              </div>
            </div>
            <div
              className="m-semantic-notice tabular-nums"
              data-tone={detail.workflow_status === 'OFFICIAL' ? 'success' : detail.workflow_status === 'APPROVED' ? 'warning' : 'info'}
              style={{ padding: '10px 14px', minWidth: 200 }}
            >
              <div className="t-small" style={{ fontWeight: 600 }}>Tiến độ phê duyệt</div>
              <div style={{ fontSize: 15, fontWeight: 700, marginTop: 4 }}>
                Cấp {detail.current_approval_level} / {detail.required_approval_levels}
              </div>
              <div className="t-small t-muted" style={{ marginTop: 2 }}>{detail.workflow_config?.name}</div>
            </div>
          </div>

          {detail.workflow_status === 'APPROVED' && (
            <div className="m-semantic-notice" data-tone="warning" style={{ padding: 12 }}>
              <strong>Đã qua thẩm định chuyên môn, chờ công bố Chính thức:</strong> Theo cấu hình quy trình, trạng thái Đã duyệt vẫn tách biệt với Chính thức.
              {detail.bank_scope === 'EXAM_BANK'
                ? ' Câu hỏi ở bước này chưa thể dùng để sinh ma trận đề thi chính thức cho tới khi bấm Công bố chính thức.'
                : ' Vui lòng thực hiện bước Công bố chính thức để niêm phong phát hành rộng rãi.'}
            </div>
          )}

          {renderContentPreview(detail)}

          {/* Thao tác chuyển trạng thái Workflow */}
          <div style={{ padding: 16, borderRadius: 'var(--radius-md)', border: '1px solid var(--border-subtle)', background: 'var(--bg-surface-subtle)', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong>Thao tác quy trình duyệt</strong>
              {detail.capabilities.next_approval_label && (
                <span className="t-small t-muted">Bước tiếp theo: {detail.capabilities.next_approval_label}</span>
              )}
            </div>

            {(detail.capabilities.can_submit_review ||
              detail.capabilities.can_approve_step ||
              detail.capabilities.can_return_revision ||
              detail.capabilities.can_publish_official) ? (
              <>
                <Field label="Nhận xét / Lý do (bắt buộc khi trả lại chỉnh sửa)" wide>
                  <textarea
                    className="t-input"
                    rows={2}
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="Ghi chú thẩm định chuyên môn hoặc yêu cầu chỉnh sửa cụ thể…"
                    maxLength={1000}
                  />
                </Field>
                <div className="t-actions" style={{ flexWrap: 'wrap' }}>
                  {detail.capabilities.can_submit_review && (
                    <Btn variant="primary" loading={busyAction === 'SUBMIT_REVIEW'} disabled={Boolean(busyAction)} onClick={() => runWorkflow('SUBMIT_REVIEW')}>
                      Gửi thẩm định
                    </Btn>
                  )}
                  {detail.capabilities.can_approve_step && (
                    <Btn variant="primary" loading={busyAction === 'APPROVE_STEP'} disabled={Boolean(busyAction)} onClick={() => runWorkflow('APPROVE_STEP')}>
                      Phê duyệt cấp {detail.capabilities.next_approval_level}
                    </Btn>
                  )}
                  {detail.capabilities.can_publish_official && (
                    <Btn variant="primary" loading={busyAction === 'PUBLISH_OFFICIAL'} disabled={Boolean(busyAction)} onClick={() => runWorkflow('PUBLISH_OFFICIAL')}>
                      Công bố Chính thức
                    </Btn>
                  )}
                  {detail.capabilities.can_return_revision && (
                    <Btn variant="danger" loading={busyAction === 'RETURN_REVISION'} disabled={Boolean(busyAction)} onClick={() => runWorkflow('RETURN_REVISION')}>
                      Trả lại chỉnh sửa
                    </Btn>
                  )}
                </div>
              </>
            ) : (
              <p className="t-small t-muted" style={{ margin: 0 }}>
                {detail.workflow_status === 'OFFICIAL'
                  ? 'Phiên bản hiện tại đã ở trạng thái Chính thức và được khóa nội dung để đảm bảo tính ổn định.'
                  : detail.workflow_status === 'REVIEW'
                    ? 'Học liệu đang chờ người có thẩm quyền thẩm định. Bạn không thể tự duyệt mục do chính mình biên soạn.'
                    : 'Không có thao tác chuyển trạng thái khả dụng với vai trò hiện tại của bạn.'}
              </p>
            )}

            {detail.capabilities.can_create_version && (
              <form onSubmit={handleCreateNewVersion} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', paddingTop: 8, borderTop: '1px solid var(--border-subtle)' }}>
                <input
                  className="t-input"
                  style={{ flex: '1 1 240px' }}
                  value={changeNote}
                  onChange={(e) => setChangeNote(e.target.value)}
                  placeholder={`Ghi chú thay đổi cho bản v${detail.current_version_number + 1}…`}
                  maxLength={300}
                />
                <Btn type="submit" variant="secondary" loading={busyAction === 'NEW_VERSION'} disabled={Boolean(busyAction)}>
                  Mở phiên bản v{detail.current_version_number + 1} (Nháp)
                </Btn>
              </form>
            )}

            {err && <p className="t-field__error" role="alert" style={{ margin: 0 }}>{err}</p>}
          </div>

          {/* Lịch sử phiên bản */}
          <div>
            <strong style={{ display: 'block', marginBottom: 8 }}>Lịch sử phiên bản ({detail.versions.length})</strong>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {detail.versions.map((v) => (
                <div
                  key={v.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-surface)',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span className="edu-code tabular-nums">{v.version_label}</span>
                      <Badge kind="assetWorkflow" value={v.workflow_status} />
                      {detail.official_version_id === v.id && <Tone tone="success">Đang phát hành chính thức</Tone>}
                    </div>
                    <div className="t-small t-muted" style={{ marginTop: 4 }}>{v.change_note || 'Không có ghi chú'}</div>
                  </div>
                  <div className="t-small t-muted tabular-nums" style={{ textAlign: 'right' }}>
                    <div>{v.created_by_name || 'Hệ thống'}</div>
                    <div>{fmtDateTime(v.created_at)}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Nhật ký phê duyệt */}
          <div>
            <strong style={{ display: 'block', marginBottom: 8 }}>Nhật ký thẩm định & Thay đổi ({detail.workflow_logs.length})</strong>
            {detail.workflow_logs.length === 0 ? (
              <p className="t-small t-muted">Chưa có lịch sử chuyển trạng thái.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {detail.workflow_logs.map((lg) => (
                  <div
                    key={lg.id}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-surface)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <span>
                        <strong>{ACTION_LABELS[lg.action] || 'Cập nhật'}</strong>{' '}
                        <span className="t-small t-muted">
                          ({label('assetWorkflow', lg.from_status)} → {label('assetWorkflow', lg.to_status)})
                        </span>
                      </span>
                      <span className="t-small t-muted tabular-nums">
                        {lg.actor_name || 'Hệ thống'} · {fmtDateTime(lg.created_at)}
                      </span>
                    </div>
                    {lg.comment && <div className="t-small" style={{ marginTop: 4 }}>{lg.comment}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
};

// ------------------------------------------------------------------ 2. Liên kết nhiều bài học & 3 Chế độ chia sẻ (§4.12)

export const AssetShareAndLinksModal: React.FC<{
  assetId: string;
  lessonOptions: LeafLessonOption[];
  onClose: () => void;
  onBack?: () => void;
  onUpdated: () => void;
}> = ({ assetId, lessonOptions, onClose, onBack, onUpdated }) => {
  const toast = useToast();
  const [tab, setTab] = useState<'links' | 'copy' | 'coauthor'>('links');

  const dataReq = useAsync(async () => {
    const [asset, depts] = await Promise.all([
      masterApi.getAsset(assetId),
      teachingApi.listDepartments({ active_only: 1 }),
    ]);
    let users: ManagedUserItem[] = [];
    try {
      const u = await teachingApi.listUsers({ include_inactive: 0 });
      users = u.items || [];
    } catch {
      users = [];
    }
    return { asset, departments: depts.items || [], users };
  }, [assetId]);

  // Tab Links state
  const [linkLessonId, setLinkLessonId] = useState(lessonOptions[0]?.lessonId || '');
  const [linkRole, setLinkRole] = useState<ResourceRole>('LEARNING_MATERIAL');
  const [linkUsage, setLinkUsage] = useState<'MANDATORY' | 'REFERENCE'>('MANDATORY');
  const [linkOrder, setLinkOrder] = useState(10);

  // Tab Independent Copy state
  const [copyTitle, setCopyTitle] = useState('');
  const [copyCourseId, setCopyCourseId] = useState('');
  const [copyLessonId, setCopyLessonId] = useState('');

  // Tab Co-author / Share Permission state
  const [shareType, setShareType] = useState<'CO_AUTHOR' | 'LINK_USE'>('CO_AUTHOR');
  const [subjType, setSubjType] = useState<'USER' | 'DEPARTMENT'>('USER');
  const [subjId, setSubjId] = useState('');
  const [permRole, setPermRole] = useState<AssetPermissionRole>('CO_AUTHOR');

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const asset = dataReq.data?.asset;
  const users: ManagedUserItem[] = dataReq.data?.users || [];
  const departments: DepartmentItem[] = dataReq.data?.departments || [];

  useEffect(() => {
    if (asset && !copyTitle) {
      setCopyTitle(`${asset.title} (Bản sao)`);
    }
  }, [asset, copyTitle]);

  useEffect(() => {
    if (subjType === 'USER' && users.length > 0 && !users.some((u) => u.id === subjId)) {
      const nonOwner = users.find((u) => u.id !== asset?.owner_user_id) || users[0];
      setSubjId(nonOwner?.id || '');
    } else if (subjType === 'DEPARTMENT' && departments.length > 0 && !departments.some((d) => d.id === subjId)) {
      setSubjId(departments[0]?.id || '');
    }
  }, [subjType, users, departments, subjId, asset?.owner_user_id]);

  const uniqueCourses = useMemo(() => {
    const map = new Map<string, SimpleCourseOption>();
    lessonOptions.forEach((o) => {
      if (!map.has(o.courseId)) map.set(o.courseId, { id: o.courseId, code: o.courseCode, title: o.courseTitle });
    });
    return Array.from(map.values());
  }, [lessonOptions]);

  const copyLessonsForCourse = useMemo(
    () => (copyCourseId ? lessonOptions.filter((o) => o.courseId === copyCourseId) : lessonOptions),
    [lessonOptions, copyCourseId]
  );

  const addLessonLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkLessonId) return;
    setBusy(true);
    setErr(null);
    try {
      const updated = await masterApi.linkAssetToLessons(assetId, {
        lesson_id: linkLessonId,
        resource_role: linkRole,
        usage_type: linkUsage,
        sort_order: Number(linkOrder) || 10,
      });
      dataReq.setData((prev) => (prev ? { ...prev, asset: updated } : prev));
      toast({ tone: 'success', title: 'Đã gắn học liệu vào bài học', detail: 'Cùng một tài nguyên gốc đang dùng chung cho các bài học được liên kết.' });
      onUpdated();
    } catch (ex) {
      setErr(errMsg(ex));
    } finally {
      setBusy(false);
    }
  };

  const unlinkLesson = async (linkId: string) => {
    setBusy(true);
    setErr(null);
    try {
      await masterApi.unlinkAssetFromLesson(assetId, linkId);
      dataReq.reload();
      toast({ tone: 'info', title: 'Đã gỡ liên kết khỏi bài học', detail: 'Tài nguyên gốc trong ngân hàng vẫn được giữ nguyên.' });
      onUpdated();
    } catch (ex) {
      setErr(errMsg(ex));
    } finally {
      setBusy(false);
    }
  };

  const createIndependentCopy = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await masterApi.shareAsset(assetId, {
        share_mode: 'INDEPENDENT_COPY',
        title: copyTitle.trim() || undefined,
        target_course_id: copyCourseId || undefined,
        target_lesson_id: copyLessonId || undefined,
      });
      toast({
        tone: 'success',
        title: 'Đã tạo bản sao độc lập',
        detail: `Mã mới: ${res.copied_asset?.asset_code || 'Bản nháp'} (tách riêng hoàn toàn khỏi bản gốc).`,
      });
      onUpdated();
      onClose();
    } catch (ex) {
      setErr(errMsg(ex));
      setBusy(false);
    }
  };

  const invitePermission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subjId.trim()) {
      setErr('Vui lòng chọn hoặc nhập mã người dùng / đơn vị.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const res = await masterApi.shareAsset(assetId, {
        share_mode: shareType,
        target_user_id: subjType === 'USER' ? subjId.trim() : undefined,
        target_department_id: subjType === 'DEPARTMENT' ? subjId.trim() : undefined,
        permission_role: shareType === 'CO_AUTHOR' ? permRole : 'CONSUMER',
      });
      if (res.asset) {
        dataReq.setData((prev) => (prev ? { ...prev, asset: res.asset! } : prev));
      } else {
        dataReq.reload();
      }
      toast({ tone: 'success', title: shareType === 'CO_AUTHOR' ? 'Đã mời đồng biên soạn' : 'Đã chia sẻ quyền sử dụng' });
      onUpdated();
    } catch (ex) {
      setErr(errMsg(ex));
    } finally {
      setBusy(false);
    }
  };

  const revokePermission = async (permId: string) => {
    if (!asset) return;
    setBusy(true);
    setErr(null);
    try {
      const remaining = asset.permissions
        .filter((p) => p.id !== permId)
        .map((p) => ({
          subject_type: p.subject_type,
          subject_id: p.subject_id,
          permission_role: p.permission_role,
          share_mode: p.share_mode,
        }));
      const updated = await masterApi.updateAssetPermissions(assetId, remaining);
      dataReq.setData((prev) => (prev ? { ...prev, asset: updated } : prev));
      toast({ tone: 'info', title: 'Đã thu hồi quyền truy cập' });
      onUpdated();
    } catch (ex) {
      setErr(errMsg(ex));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={asset ? `Liên kết & Chia sẻ · ${asset.title}` : 'Liên kết & Chia sẻ học liệu'}
      onClose={onClose}
      width={780}
      footer={
        <>
          {onBack && (
            <Btn variant="secondary" icon={<IconArrowLeft size={14} />} onClick={onBack} disabled={busy}>
              Quay lại
            </Btn>
          )}
          <Btn variant="ghost" onClick={onClose} disabled={busy}>
            Đóng
          </Btn>
        </>
      }
    >
      {dataReq.loading && !asset && <Loading rows={4} />}
      {dataReq.error && <ErrorState error={dataReq.error} onRetry={dataReq.reload} />}
      {asset && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="bento-segmented" role="tablist" aria-label="Chế độ liên kết và chia sẻ">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'links'}
              className={`bento-seg-btn ${tab === 'links' ? 'is-active' : ''}`}
              onClick={() => { setTab('links'); setErr(null); }}
            >
              Liên kết nhiều Bài học ({asset.lesson_links.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'copy'}
              className={`bento-seg-btn ${tab === 'copy' ? 'is-active' : ''}`}
              onClick={() => { setTab('copy'); setErr(null); }}
            >
              Sao chép độc lập
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'coauthor'}
              className={`bento-seg-btn ${tab === 'coauthor' ? 'is-active' : ''}`}
              onClick={() => { setTab('coauthor'); setErr(null); }}
            >
              Đồng biên soạn & Phân quyền ({asset.permissions.length})
            </button>
          </div>

          {tab === 'links' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="m-semantic-notice" data-tone="info" style={{ padding: 12 }}>
                <strong>Dùng chung qua tham chiếu:</strong> Một học liệu có thể gắn vào nhiều bài học ở các môn khác nhau. Gỡ liên kết khỏi một bài học sẽ không làm mất tài nguyên gốc hay liên kết ở bài khác.
              </div>

              {asset.lesson_links.length === 0 ? (
                <EmptyState title="Học liệu này đang ở chế độ độc lập" text="Chưa gắn vào bài học cụ thể nào. Bạn có thể chọn bài học bên dưới để gắn ngay." />
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th>Môn học & Bài học</th>
                        <th>Vai trò & Mức độ</th>
                        <th>Phiên bản</th>
                        <th className="actions">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {asset.lesson_links.map((lnk) => (
                        <tr key={lnk.id}>
                          <td>
                            <strong>{lnk.course_code}</strong> · {lnk.lesson_title}
                            {lnk.chapter_title && <div className="t-small t-muted">{lnk.chapter_title}</div>}
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <Badge kind="resourceUsage" value={lnk.usage_type} />
                              <span className="t-code-plain tabular-nums">{RESOURCE_ROLE_LABELS[lnk.resource_role] || 'Tài liệu học tập'}</span>
                            </div>
                          </td>
                          <td className="tabular-nums">{lnk.version_label || `v${asset.current_version_number}`}</td>
                          <td className="t-actions-col">
                            <div className="t-course-row-actions">
                              <button
                                type="button"
                                className="t-icon-action t-icon-action--danger"
                                disabled={busy}
                                onClick={() => unlinkLesson(lnk.id)}
                                aria-label={`Gỡ khỏi bài học ${lnk.lesson_title}`}
                                title="Gỡ khỏi bài học"
                              >
                                <IconTrash size={15} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {lessonOptions.length > 0 && (
                <form onSubmit={addLessonLink} className="t-form-grid" style={{ padding: 14, borderRadius: 'var(--radius-md)', border: '1px solid var(--border-subtle)', background: 'var(--bg-surface-subtle)' }}>
                  <Field label="Chọn bài học cần gắn thêm" required wide>
                    <UiSelect className="t-input" value={linkLessonId} onChange={(e) => setLinkLessonId(e.target.value)}>
                      {lessonOptions.map((o) => (
                        <option key={o.lessonId} value={o.lessonId}>
                          {o.courseCode} › {o.chapterTitle} › {o.lessonTitle}
                        </option>
                      ))}
                    </UiSelect>
                  </Field>
                  <Field label="Vai trò trong bài học">
                    <UiSelect className="t-input" value={linkRole} onChange={(e) => setLinkRole(e.target.value as ResourceRole)}>
                      {Object.entries(RESOURCE_ROLE_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>{lbl}</option>
                      ))}
                    </UiSelect>
                  </Field>
                  <Field label="Mức độ yêu cầu">
                    <UiSelect className="t-input" value={linkUsage} onChange={(e) => setLinkUsage(e.target.value as 'MANDATORY' | 'REFERENCE')}>
                      <option value="MANDATORY">Bắt buộc</option>
                      <option value="REFERENCE">Tham khảo</option>
                    </UiSelect>
                  </Field>
                  <Field label="Thứ tự hiển thị">
                    <input type="number" className="t-input tabular-nums" min={1} max={999} value={linkOrder} onChange={(e) => setLinkOrder(Number(e.target.value) || 10)} />
                  </Field>
                  <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                    <Btn type="submit" variant="primary" loading={busy} icon={<IconPlus size={16} />}>
                      Gắn vào bài học
                    </Btn>
                  </div>
                </form>
              )}
            </div>
          )}

          {tab === 'copy' && (
            <form onSubmit={createIndependentCopy} className="t-form-grid">
              <div className="t-field--wide m-semantic-notice" data-tone="info" style={{ padding: 12 }}>
                <strong>Sao chép độc lập:</strong> Tạo một bản sao thuộc quyền sở hữu của bạn ở trạng thái Bản nháp. Thay đổi trên bản gốc sẽ không ảnh hưởng đến bản sao này.
              </div>
              <Field label="Tên bản sao mới" required wide>
                <input className="t-input" value={copyTitle} onChange={(e) => setCopyTitle(e.target.value)} required />
              </Field>
              <Field label="Thuộc môn học (tùy chọn)">
                <UiSelect className="t-input" value={copyCourseId} onChange={(e) => { setCopyCourseId(e.target.value); setCopyLessonId(''); }}>
                  <option value="">Giữ nguyên / Môn gốc</option>
                  {uniqueCourses.map((c) => (
                    <option key={c.id} value={c.id}>{c.code} - {c.title}</option>
                  ))}
                </UiSelect>
              </Field>
              <Field label="Gắn luôn vào bài học (tùy chọn)">
                <UiSelect className="t-input" value={copyLessonId} onChange={(e) => setCopyLessonId(e.target.value)}>
                  <option value="">Không gắn bài học (Lưu kho độc lập)</option>
                  {copyLessonsForCourse.map((o) => (
                    <option key={o.lessonId} value={o.lessonId}>{o.courseCode} › {o.lessonTitle}</option>
                  ))}
                </UiSelect>
              </Field>
              <div className="t-field--wide">
                <Btn type="submit" variant="primary" loading={busy}>
                  Tạo bản sao độc lập
                </Btn>
              </div>
            </form>
          )}

          {tab === 'coauthor' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="m-semantic-notice" data-tone="info" style={{ padding: 12 }}>
                <strong>Đồng biên soạn & Phân quyền:</strong> Chủ sở hữu và Đồng biên soạn có thể tạo phiên bản v2, v3 khi bản gốc đã duyệt. Người sử dụng chỉ được xem và gắn vào bài học, không được sửa nội dung gốc.
              </div>

              <div className="t-table-wrap">
                <table className="t-table">
                  <thead>
                    <tr>
                      <th>Đối tượng</th>
                      <th>Vai trò</th>
                      <th>Chế độ chia sẻ</th>
                      <th className="actions">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {asset.permissions.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <strong>{p.subject_name || 'Đối tượng được chia sẻ'}</strong>
                          <div className="t-small t-muted">{p.subject_type === 'DEPARTMENT' ? 'Đơn vị' : 'Cá nhân'}</div>
                        </td>
                        <td><Badge kind="assetPermissionRole" value={p.permission_role} /></td>
                        <td><Badge kind="shareMode" value={p.share_mode} /></td>
                        <td className="t-actions-col">
                          <div className="t-course-row-actions">
                            {asset.capabilities.can_manage_permissions && p.permission_role !== 'OWNER' ? (
                              <button
                                type="button"
                                className="t-icon-action t-icon-action--danger"
                                disabled={busy}
                                onClick={() => revokePermission(p.id)}
                                aria-label={`Thu hồi quyền của ${p.subject_name || 'đối tượng'}`}
                                title="Thu hồi quyền chia sẻ"
                              >
                                <IconTrash size={15} />
                              </button>
                            ) : (
                              <span className="t-sub">—</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {asset.capabilities.can_manage_permissions && (
                <form onSubmit={invitePermission} className="t-form-grid" style={{ padding: 14, borderRadius: 'var(--radius-md)', border: '1px solid var(--border-subtle)', background: 'var(--bg-surface-subtle)' }}>
                  <Field label="Hình thức chia sẻ">
                    <UiSelect
                      className="t-input"
                      value={shareType}
                      onChange={(e) => {
                        const mode = e.target.value as 'CO_AUTHOR' | 'LINK_USE';
                        setShareType(mode);
                        setPermRole(mode === 'CO_AUTHOR' ? 'CO_AUTHOR' : 'CONSUMER');
                      }}
                    >
                      <option value="CO_AUTHOR">Mời đồng biên soạn / Thẩm định</option>
                      <option value="LINK_USE">Chia sẻ quyền sử dụng (Chỉ xem & gắn bài)</option>
                    </UiSelect>
                  </Field>
                  <Field label="Phạm vi đối tượng">
                    <UiSelect className="t-input" value={subjType} onChange={(e) => setSubjType(e.target.value as 'USER' | 'DEPARTMENT')}>
                      <option value="USER">Giảng viên / Nhân sự</option>
                      <option value="DEPARTMENT">Đơn vị</option>
                    </UiSelect>
                  </Field>
                  <Field label={subjType === 'USER' ? 'Chọn nhân sự' : 'Chọn Đơn vị'} required>
                    {subjType === 'USER' && users.length > 0 ? (
                      <UiSelect className="t-input" value={subjId} onChange={(e) => setSubjId(e.target.value)}>
                        {users.map((u) => (
                          <option key={u.id} value={u.id}>{u.full_name} ({u.code})</option>
                        ))}
                      </UiSelect>
                    ) : subjType === 'DEPARTMENT' && departments.length > 0 ? (
                      <UiSelect className="t-input" value={subjId} onChange={(e) => setSubjId(e.target.value)}>
                        {departments.map((d) => (
                          <option key={d.id} value={d.id}>{d.code} - {d.name}</option>
                        ))}
                      </UiSelect>
                    ) : (
                      <input className="t-input" value={subjId} onChange={(e) => setSubjId(e.target.value)} placeholder="Nhập mã ID người dùng…" required />
                    )}
                  </Field>
                  <Field label="Quyền được cấp">
                    {shareType === 'CO_AUTHOR' ? (
                      <UiSelect className="t-input" value={permRole} onChange={(e) => setPermRole(e.target.value as AssetPermissionRole)}>
                        <option value="CO_AUTHOR">Đồng biên soạn</option>
                        <option value="CONTRIBUTOR">Đóng góp chỉnh sửa</option>
                        <option value="APPROVER">Thẩm định viên</option>
                      </UiSelect>
                    ) : (
                      <input className="t-input" value="Người sử dụng (Chỉ xem & gắn link)" readOnly disabled />
                    )}
                  </Field>
                  <div className="t-field--wide">
                    <Btn type="submit" variant="primary" loading={busy} icon={<IconPlus size={16} />}>
                      Cấp quyền chia sẻ
                    </Btn>
                  </div>
                </form>
              )}
            </div>
          )}

          {err && <p className="t-field__error" role="alert" style={{ margin: 0 }}>{err}</p>}
        </div>
      )}
    </Modal>
  );
};

// ------------------------------------------------------------------ 3. Cấu hình Quy trình duyệt dùng chung

export const WorkflowConfigModal: React.FC<{
  canConfigure: boolean;
  onClose: () => void;
  onSaved: () => void;
}> = ({ canConfigure, onClose, onSaved }) => {
  const toast = useToast();
  const req = useAsync(() => masterApi.listWorkflowConfigs(), []);
  const [drafts, setDrafts] = useState<Record<string, Partial<WorkflowConfigItem>>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const items = req.data?.items || [];

  const getDraft = (cfg: WorkflowConfigItem) => ({
    required_levels: drafts[cfg.id]?.required_levels ?? cfg.required_levels,
    require_official_release: drafts[cfg.id]?.require_official_release ?? cfg.require_official_release,
    enforce_official_for_exam: drafts[cfg.id]?.enforce_official_for_exam ?? cfg.enforce_official_for_exam,
    allow_self_approve: drafts[cfg.id]?.allow_self_approve ?? cfg.allow_self_approve,
  });

  const patchDraft = (id: string, patch: Partial<WorkflowConfigItem>) => {
    setDrafts((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), ...patch } }));
  };

  const saveConfig = async (cfg: WorkflowConfigItem) => {
    const d = getDraft(cfg);
    setSavingId(cfg.id);
    setErr(null);
    try {
      await masterApi.updateWorkflowConfig(cfg.id, {
        required_levels: Number(d.required_levels) || 1,
        require_official_release: Boolean(d.require_official_release),
        enforce_official_for_exam: Boolean(d.enforce_official_for_exam),
        allow_self_approve: Boolean(d.allow_self_approve),
      });
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[cfg.id];
        return next;
      });
      toast({ tone: 'success', title: `Đã lưu cấu hình "${cfg.name}"` });
      req.reload();
      onSaved();
    } catch (ex) {
      setErr(errMsg(ex));
    } finally {
      setSavingId(null);
    }
  };

  return (
    <Modal
      title="Cấu hình Quy trình duyệt Kho giảng dạy & Kho khảo thí"
      onClose={onClose}
      width={720}
      footer={
        <Btn variant="ghost" onClick={onClose}>
          Đóng
        </Btn>
      }
    >
      {req.loading && <Loading rows={3} />}
      {req.error && <ErrorState error={req.error} onRetry={req.reload} />}
      {!req.loading && !req.error && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="m-semantic-notice" data-tone="info" style={{ padding: 12 }}>
            Cùng một Workflow Engine phục vụ cả Kho giảng dạy và Kho khảo thí, cho phép thiết lập số cấp duyệt (1–3 cấp), tách bước Đã duyệt và Công bố Chính thức, cũng như bắt buộc câu hỏi Chính thức khi ra đề thi.
          </div>

          {items.map((cfg) => {
            const d = getDraft(cfg);
            return (
              <div
                key={cfg.id}
                style={{
                  padding: 16,
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-surface-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <Badge kind="bankScope" value={cfg.bank_scope} />
                      <strong>{cfg.name}</strong>
                    </div>
                    <span className="t-small t-muted">Mã cấu hình: {cfg.code}</span>
                  </div>
                  {canConfigure && (
                    <Btn small variant="primary" loading={savingId === cfg.id} onClick={() => saveConfig(cfg)}>
                      Lưu cấu hình
                    </Btn>
                  )}
                </div>

                <div className="t-form-grid">
                  <Field label="Số cấp phê duyệt chuyên môn">
                    <UiSelect
                      className="t-input"
                      disabled={!canConfigure}
                      value={d.required_levels}
                      onChange={(e) => patchDraft(cfg.id, { required_levels: Number(e.target.value) })}
                    >
                      <option value={1}>1 cấp (Trưởng bộ môn / Đào tạo)</option>
                      <option value={2}>2 cấp (Bộ môn → Phòng Đào tạo / Khảo thí)</option>
                      <option value={3}>3 cấp (Bộ môn → Khoa → Đào tạo / Ban Giám hiệu)</option>
                    </UiSelect>
                  </Field>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, justifyContent: 'center' }}>
                    <label style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 32, cursor: canConfigure ? 'pointer' : 'default' }}>
                      <input
                        type="checkbox"
                        disabled={!canConfigure}
                        checked={Boolean(d.require_official_release)}
                        onChange={(e) => patchDraft(cfg.id, { require_official_release: e.target.checked })}
                      />
                      <span>Yêu cầu bước Công bố Chính thức sau khi Đã duyệt</span>
                    </label>
                    <label style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 32, cursor: canConfigure ? 'pointer' : 'default' }}>
                      <input
                        type="checkbox"
                        disabled={!canConfigure}
                        checked={Boolean(d.enforce_official_for_exam)}
                        onChange={(e) => patchDraft(cfg.id, { enforce_official_for_exam: e.target.checked })}
                      />
                      <span>Bắt buộc trạng thái Chính thức khi sinh đề thi</span>
                    </label>
                    <label style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 32, cursor: canConfigure ? 'pointer' : 'default' }}>
                      <input
                        type="checkbox"
                        disabled={!canConfigure}
                        checked={Boolean(d.allow_self_approve)}
                        onChange={(e) => patchDraft(cfg.id, { allow_self_approve: e.target.checked })}
                      />
                      <span>Cho phép tác giả tự duyệt học liệu của mình</span>
                    </label>
                  </div>
                </div>
              </div>
            );
          })}
          {err && <p className="t-field__error" role="alert" style={{ margin: 0 }}>{err}</p>}
        </div>
      )}
    </Modal>
  );
};

// ------------------------------------------------------------------ 4. Tạo Học liệu / Câu hỏi Độc lập (Không ép lesson_id)

export const CreateIndependentAssetModal: React.FC<{
  defaultScope?: BankScope;
  defaultCourseId?: string;
  courses: SimpleCourseOption[];
  lessonOptions: LeafLessonOption[];
  onClose: () => void;
  onCreated: (detail: ResourceAssetDetail) => void;
}> = ({ defaultScope = 'TEACHING_BANK', defaultCourseId = '', courses, lessonOptions, onClose, onCreated }) => {
  const [bankScope, setBankScope] = useState<BankScope>(defaultScope);
  const [assetKind, setAssetKind] = useState<AssetKind>(defaultScope === 'EXAM_BANK' ? 'EXAM_QUESTION' : 'RESOURCE');
  const [courseId, setCourseId] = useState(defaultCourseId || courses[0]?.id || '');
  const [lessonId, setLessonId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');

  // Resource fields
  const [resMode, setResMode] = useState<'LINK' | 'UPLOAD'>('LINK');
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);

  // Question fields
  const [qType, setQType] = useState<QuestionType>('SINGLE_CHOICE');
  const [prompt, setPrompt] = useState('');
  const [optA, setOptA] = useState('');
  const [optB, setOptB] = useState('');
  const [optC, setOptC] = useState('');
  const [optD, setOptD] = useState('');
  const [correctIdx, setCorrectIdx] = useState(0);
  const [boolAns, setBoolAns] = useState(true);
  const [acceptedTexts, setAcceptedTexts] = useState('');
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>('MEDIUM');
  const [points, setPoints] = useState(1);
  const [explanation, setExplanation] = useState('');

  // Assignment fields
  const [instructions, setInstructions] = useState('');
  const [maxScore, setMaxScore] = useState(10);

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const filteredLessons = useMemo(
    () => (courseId ? lessonOptions.filter((l) => l.courseId === courseId) : lessonOptions),
    [lessonOptions, courseId]
  );

  const switchScope = (next: BankScope) => {
    setBankScope(next);
    if (next === 'EXAM_BANK') {
      setAssetKind('EXAM_QUESTION');
    } else if (assetKind === 'EXAM_QUESTION') {
      setAssetKind('RESOURCE');
    }
  };

  const isQuestion = assetKind === 'PRACTICE_QUESTION' || assetKind === 'EXAM_QUESTION';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const payload: Record<string, unknown> = {
        bank_scope: bankScope,
        asset_kind: assetKind,
        course_id: courseId || undefined,
        lesson_id: lessonId || undefined,
        description: description.trim(),
        difficulty,
      };

      if (isQuestion) {
        if (!prompt.trim()) {
          setErr('Vui lòng nhập nội dung câu hỏi.');
          setBusy(false);
          return;
        }
        payload.title = title.trim() || prompt.trim().slice(0, 120);
        payload.question_type = qType;
        payload.prompt = prompt.trim();
        payload.points = Number(points) || 1;
        payload.explanation = explanation.trim();
        if (qType === 'SINGLE_CHOICE' || qType === 'MULTIPLE_CHOICE') {
          const opts = [optA, optB, optC, optD]
            .map((t, i) => ({ id: `opt_${i + 1}`, text: t.trim(), is_correct: i === correctIdx }))
            .filter((o) => o.text);
          if (opts.length < 2) {
            setErr('Câu hỏi trắc nghiệm cần ít nhất 2 phương án trả lời.');
            setBusy(false);
            return;
          }
          const correctIds = opts.filter((o) => o.is_correct).map((o) => o.id);
          payload.options = opts;
          payload.answer_key = { correct_option_ids: correctIds.length ? correctIds : [opts[0].id] };
        } else if (qType === 'TRUE_FALSE') {
          payload.answer_key = { boolean_answer: boolAns };
        } else if (qType === 'FILL_BLANK') {
          payload.answer_key = { accepted_texts: acceptedTexts.split(',').map((s) => s.trim()).filter(Boolean) };
        } else {
          payload.answer_key = { manual_review: true, keywords: acceptedTexts.split(',').map((s) => s.trim()).filter(Boolean) };
        }
      } else if (assetKind === 'ASSIGNMENT') {
        payload.title = title.trim();
        payload.instructions = instructions.trim();
        payload.submission_type = 'ONLINE_DIRECT';
        payload.max_score = Number(maxScore) || 10;
      } else {
        payload.title = title.trim() || file?.name || 'Tài liệu học tập mới';
        if (resMode === 'UPLOAD') {
          if (!file) {
            setErr('Vui lòng chọn tệp tài liệu.');
            setBusy(false);
            return;
          }
          payload.file_name = file.name;
          payload.data_base64 = await readFileAsBase64(file);
        } else {
          payload.url = url.trim();
        }
      }

      const created = await masterApi.createAsset(payload);
      onCreated(created);
    } catch (ex) {
      setErr(errMsg(ex));
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Tạo học liệu / câu hỏi độc lập (Khởi tạo Bản nháp)"
      onClose={onClose}
      width={760}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="indep-asset-form" loading={busy}>
            Lưu bản nháp v1
          </Btn>
        </>
      }
    >
      <form id="indep-asset-form" className="t-form-grid" onSubmit={submit}>
        <div className="t-field t-field--wide">
          <span className="t-field__label">Kho đích lưu trữ</span>
          <div className="bento-segmented" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={bankScope === 'TEACHING_BANK'}
              className={`bento-seg-btn ${bankScope === 'TEACHING_BANK' ? 'is-active' : ''}`}
              onClick={() => switchScope('TEACHING_BANK')}
            >
              Ngân hàng Giảng dạy
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={bankScope === 'EXAM_BANK'}
              className={`bento-seg-btn ${bankScope === 'EXAM_BANK' ? 'is-active' : ''}`}
              onClick={() => switchScope('EXAM_BANK')}
            >
              Kho khảo thí
            </button>
          </div>
        </div>

        <Field label="Loại học liệu">
          <UiSelect className="t-input" value={assetKind} onChange={(e) => setAssetKind(e.target.value as AssetKind)}>
            {bankScope === 'EXAM_BANK' ? (
              <>
                <option value="EXAM_QUESTION">Câu hỏi thi chuẩn hóa</option>
                <option value="ASSIGNMENT">Bài tập đánh giá (Kho Thi)</option>
              </>
            ) : (
              <>
                <option value="RESOURCE">Tài liệu / Liên kết / Video</option>
                <option value="PRACTICE_QUESTION">Câu hỏi luyện tập</option>
                <option value="ASSIGNMENT">Bài tập thực hành</option>
              </>
            )}
          </UiSelect>
        </Field>

        <Field label="Môn học liên quan (tùy chọn)">
          <UiSelect className="t-input" value={courseId} onChange={(e) => { setCourseId(e.target.value); setLessonId(''); }}>
            <option value="">Kho dùng chung toàn trường / đơn vị</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.code} - {c.title}</option>
            ))}
          </UiSelect>
        </Field>

        {bankScope === 'TEACHING_BANK' && (
          <Field label="Gắn luôn vào Bài học (không bắt buộc)" wide>
            <UiSelect className="t-input" value={lessonId} onChange={(e) => setLessonId(e.target.value)}>
              <option value="">Lưu độc lập trong kho (gắn vào bài học sau)</option>
              {filteredLessons.map((l) => (
                <option key={l.lessonId} value={l.lessonId}>
                  {l.courseCode} › {l.chapterTitle} › {l.lessonTitle}
                </option>
              ))}
            </UiSelect>
          </Field>
        )}

        {!isQuestion && (
          <Field label="Tiêu đề học liệu" required wide>
            <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="VD: Đề cương ôn tập Học kỳ I…" required />
          </Field>
        )}

        {isQuestion && (
          <>
            <Field label="Loại câu hỏi">
              <UiSelect className="t-input" value={qType} onChange={(e) => setQType(e.target.value as QuestionType)}>
                <option value="SINGLE_CHOICE">Trắc nghiệm 1 đáp án</option>
                <option value="MULTIPLE_CHOICE">Trắc nghiệm nhiều đáp án</option>
                <option value="TRUE_FALSE">Đúng / Sai</option>
                <option value="FILL_BLANK">Điền khuyết</option>
                <option value="SHORT_ANSWER">Tự luận ngắn</option>
              </UiSelect>
            </Field>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Field label="Độ khó">
                <UiSelect className="t-input" value={difficulty} onChange={(e) => setDifficulty(e.target.value as QuestionDifficulty)}>
                  <option value="EASY">Dễ</option>
                  <option value="MEDIUM">Trung bình</option>
                  <option value="HARD">Khó</option>
                  <option value="VERY_HARD">Rất khó</option>
                </UiSelect>
              </Field>
              <Field label="Điểm">
                <input type="number" className="t-input tabular-nums" min={1} max={100} value={points} onChange={(e) => setPoints(Number(e.target.value) || 1)} />
              </Field>
            </div>

            <Field label="Nội dung câu hỏi" required wide>
              <LatexInputControl
                as="textarea"
                rows={3}
                value={prompt}
                onChange={setPrompt}
                placeholder="Nhập câu hỏi (hỗ trợ $...$ cho công thức LaTeX)…"
                required
              />
            </Field>

            {(qType === 'SINGLE_CHOICE' || qType === 'MULTIPLE_CHOICE') && (
              <div className="t-field t-field--wide" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <span className="t-field__label">Phương án trả lời (chọn đáp án đúng)</span>
                {[
                  { k: 'A', v: optA, set: setOptA, idx: 0 },
                  { k: 'B', v: optB, set: setOptB, idx: 1 },
                  { k: 'C', v: optC, set: setOptC, idx: 2 },
                  { k: 'D', v: optD, set: setOptD, idx: 3 },
                ].map((o) => (
                  <div key={o.k} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input type="radio" name="indepCorrect" checked={correctIdx === o.idx} onChange={() => setCorrectIdx(o.idx)} aria-label={`Đáp án ${o.k} đúng`} />
                    <strong style={{ width: 20 }}>{o.k}</strong>
                    <input
                      className="t-input"
                      value={o.v}
                      onChange={(e) => o.set(e.target.value)}
                      placeholder={`Đáp án ${o.k}${o.idx < 2 ? ' (bắt buộc)' : ''}`}
                      required={o.idx < 2}
                    />
                  </div>
                ))}
              </div>
            )}

            {qType === 'TRUE_FALSE' && (
              <Field label="Đáp án đúng" wide>
                <UiSelect className="t-input" value={boolAns ? 'true' : 'false'} onChange={(e) => setBoolAns(e.target.value === 'true')}>
                  <option value="true">Đúng</option>
                  <option value="false">Sai</option>
                </UiSelect>
              </Field>
            )}

            {(qType === 'FILL_BLANK' || qType === 'SHORT_ANSWER') && (
              <Field label={qType === 'FILL_BLANK' ? 'Đáp án chấp nhận (cách nhau dấu phẩy)' : 'Từ khóa chấm gợi ý'} wide>
                <input className="t-input" value={acceptedTexts} onChange={(e) => setAcceptedTexts(e.target.value)} required={qType === 'FILL_BLANK'} />
              </Field>
            )}

            <Field label="Giải thích đáp án" wide>
              <input className="t-input" value={explanation} onChange={(e) => setExplanation(e.target.value)} placeholder="Giải thích ngắn gọn sau khi thi…" />
            </Field>
          </>
        )}

        {assetKind === 'ASSIGNMENT' && (
          <>
            <Field label="Thang điểm">
              <input type="number" className="t-input tabular-nums" min={1} max={1000} value={maxScore} onChange={(e) => setMaxScore(Number(e.target.value) || 10)} />
            </Field>
            <Field label="Hướng dẫn làm bài" required wide>
              <LatexInputControl as="textarea" rows={3} value={instructions} onChange={setInstructions} placeholder="Nhập yêu cầu bài tập…" required />
            </Field>
          </>
        )}

        {!isQuestion && assetKind !== 'ASSIGNMENT' && (
          <>
            <div className="t-field t-field--wide">
              <span className="t-field__label">Nguồn tài liệu</span>
              <div className="bento-segmented" role="tablist">
                <button type="button" role="tab" aria-selected={resMode === 'LINK'} className={`bento-seg-btn ${resMode === 'LINK' ? 'is-active' : ''}`} onClick={() => setResMode('LINK')}>
                  Đường dẫn URL
                </button>
                <button type="button" role="tab" aria-selected={resMode === 'UPLOAD'} className={`bento-seg-btn ${resMode === 'UPLOAD' ? 'is-active' : ''}`} onClick={() => setResMode('UPLOAD')}>
                  Tải tệp từ máy
                </button>
              </div>
            </div>
            {resMode === 'LINK' ? (
              <Field label="Liên kết nguồn (https://…)" required wide>
                <input type="url" className="t-input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" required />
              </Field>
            ) : (
              <Field label="Chọn tệp tài liệu (tối đa 15 MB)" required wide>
                <input
                  type="file"
                  className="t-input"
                  accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.csv,.zip,.png,.jpg,.jpeg,.mp4,.webm"
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                  required
                />
              </Field>
            )}
          </>
        )}

        <Field label="Mô tả thêm" wide>
          <input className="t-input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ghi chú ngắn về mục tiêu sử dụng hoặc đối tượng áp dụng…" />
        </Field>
        {err && <p className="t-field__error t-field--wide" role="alert">{err}</p>}
      </form>
    </Modal>
  );
};
