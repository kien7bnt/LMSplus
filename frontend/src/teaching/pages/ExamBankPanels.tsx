/**
 * LMSPLUS Phase 3 — Kho Đề thi & Khảo thí (EXAM_BANK)
 * Quản lý Câu hỏi thi chuẩn hóa (CLO / Bloom / Workflow OFFICIAL) & Ma trận đề thi.
 */
import React, { useMemo, useState } from 'react';
import {
  AssetWorkflowStatus,
  BloomLevel,
  CourseCloItem,
  ExamBlueprintItem,
  ExamBlueprintPreview,
  ExamBlueprintRule,
  ResourceAssetItem,
  masterApi,
} from '../api';
import { MathText } from '../components/LatexSupport';
import {
  Badge,
  Btn,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  Pagination,
  SearchInput,
  Tabs,
  errMsg,
  fmtDateTime,
  label,
  useAsync,
  useDebounced,
  useToast,
} from '../ui';
import type { SimpleCourseOption } from './BankWorkflowAndSharingPanels';

export const ExamBankWorkspace: React.FC<{
  courses: SimpleCourseOption[];
  editableCourseIds: Set<string>;
  reloadNonce: number;
  onReload: () => void;
  onOpenWorkflow: (assetId: string) => void;
  onOpenShare: (assetId: string) => void;
  onOpenCreateQuestion: (courseId?: string) => void;
}> = ({
  courses,
  editableCourseIds,
  reloadNonce,
  onReload,
  onOpenWorkflow,
  onOpenShare,
  onOpenCreateQuestion,
}) => {
  const toast = useToast();
  const [subTab, setSubTab] = useState<'questions' | 'blueprints'>('questions');
  const [courseFilter, setCourseFilter] = useState('');
  const [cloFilter, setCloFilter] = useState('');
  const [bloomFilter, setBloomFilter] = useState<BloomLevel | ''>('');
  const [difficultyFilter, setDifficultyFilter] = useState<'EASY' | 'MEDIUM' | 'HARD' | ''>('');
  const [statusFilter, setStatusFilter] = useState<AssetWorkflowStatus | ''>('');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [page, setPage] = useState(1);

  const [createBpOpen, setCreateBpOpen] = useState(false);
  const [previewState, setPreviewState] = useState<{
    bp: ExamBlueprintItem;
    loading: boolean;
    result: ExamBlueprintPreview | null;
    errorText: string | null;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ResourceAssetItem | null>(null);

  const closReq = useAsync(
    () => (courseFilter ? masterApi.listCourseClos(courseFilter) : Promise.resolve(null)),
    [courseFilter]
  );
  const clos: CourseCloItem[] = closReq.data?.items || [];

  const assetsReq = useAsync(
    () =>
      subTab === 'questions'
        ? masterApi.listAssets({
            bank_scope: 'EXAM_BANK',
            asset_kind: 'EXAM_QUESTION',
            course_id: courseFilter || undefined,
            clo_id: cloFilter || undefined,
            bloom_level: bloomFilter || undefined,
            difficulty: difficultyFilter || undefined,
            workflow_status: statusFilter || undefined,
            q: dq || undefined,
            page,
            page_size: 20,
          })
        : Promise.resolve(null),
    [subTab, courseFilter, cloFilter, bloomFilter, difficultyFilter, statusFilter, dq, page, reloadNonce]
  );

  const blueprintsReq = useAsync(
    () => (subTab === 'blueprints' ? masterApi.listExamBlueprints(courseFilter || undefined) : Promise.resolve(null)),
    [subTab, courseFilter, reloadNonce]
  );

  const runPreviewGenerate = async (bp: ExamBlueprintItem) => {
    setPreviewState({ bp, loading: true, result: null, errorText: null });
    try {
      const res = await masterApi.previewGenerateExamBlueprint(bp.id);
      setPreviewState({ bp, loading: false, result: res, errorText: null });
    } catch (ex) {
      setPreviewState({ bp, loading: false, result: null, errorText: errMsg(ex) });
    }
  };

  const canCreateBp = courses.some((c) => editableCourseIds.has(c.id)) || courses.length > 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="m-semantic-notice" data-tone="info" style={{ padding: 14 }}>
        <strong>Kho Đề thi & Khảo thí tách biệt nghiêm ngặt:</strong> Câu hỏi thi gắn chuẩn đầu ra và thang nhận thức Bloom, đi qua quy trình thẩm định đa cấp. Chỉ câu hỏi đạt trạng thái <strong>Chính thức</strong> mới đủ điều kiện sinh đề theo ma trận và đưa vào kỳ thi thật; trạng thái <strong>Đã duyệt (chờ công bố)</strong> vẫn chưa thể dùng để ra đề.
      </div>

      <Tabs
        active={subTab}
        onChange={(next) => { setSubTab(next as 'questions' | 'blueprints'); setPage(1); }}
        tabs={[
          { id: 'questions', label: 'Câu hỏi thi', badge: assetsReq.data?.total },
          { id: 'blueprints', label: 'Ma trận đề thi', badge: blueprintsReq.data?.items.length },
        ]}
      />

      <Card>
        <div className="t-toolbar" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
          <select
            className="t-input"
            aria-label="Lọc theo môn học"
            value={courseFilter}
            onChange={(e) => { setCourseFilter(e.target.value); setCloFilter(''); setPage(1); }}
          >
            <option value="">Tất cả môn học</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.code} — {c.title}</option>
            ))}
          </select>

          {subTab === 'questions' && (
            <>
              <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Tìm mã câu hỏi hoặc nội dung…" />
              {courseFilter && (
                <select className="t-input" aria-label="Lọc theo CLO" value={cloFilter} onChange={(e) => { setCloFilter(e.target.value); setPage(1); }}>
                  <option value="">Mọi chuẩn CLO</option>
                  {clos.map((c) => (
                    <option key={c.id} value={c.id}>{c.code} — {c.title}</option>
                  ))}
                </select>
              )}
              <select className="t-input" aria-label="Lọc theo Bloom" value={bloomFilter} onChange={(e) => { setBloomFilter(e.target.value as BloomLevel | ''); setPage(1); }}>
                <option value="">Mọi cấp Bloom</option>
                <option value="REMEMBER">Ghi nhớ</option>
                <option value="UNDERSTAND">Hiểu</option>
                <option value="APPLY">Vận dụng</option>
                <option value="ANALYZE">Phân tích</option>
                <option value="EVALUATE">Đánh giá</option>
                <option value="CREATE">Sáng tạo</option>
              </select>
              <select className="t-input" aria-label="Lọc theo độ khó" value={difficultyFilter} onChange={(e) => { setDifficultyFilter(e.target.value as 'EASY' | 'MEDIUM' | 'HARD' | ''); setPage(1); }}>
                <option value="">Mọi độ khó</option>
                <option value="EASY">Dễ</option>
                <option value="MEDIUM">Trung bình</option>
                <option value="HARD">Khó</option>
              </select>
              <select className="t-input" aria-label="Lọc theo trạng thái duyệt" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value as AssetWorkflowStatus | ''); setPage(1); }}>
                <option value="">Mọi trạng thái quy trình</option>
                <option value="DRAFT">Bản nháp</option>
                <option value="REVIEW">Chờ duyệt</option>
                <option value="APPROVED">Đã duyệt (chờ công bố)</option>
                <option value="OFFICIAL">Chính thức</option>
              </select>
            </>
          )}

          <div className="t-actions" style={{ marginLeft: 'auto' }}>
            {subTab === 'questions' ? (
              <Btn variant="primary" onClick={() => onOpenCreateQuestion(courseFilter || undefined)}>
                + Tạo câu hỏi thi
              </Btn>
            ) : (
              canCreateBp && (
                <Btn variant="primary" onClick={() => setCreateBpOpen(true)}>
                  + Tạo Ma trận đề thi
                </Btn>
              )
            )}
          </div>
        </div>

        {subTab === 'questions' && (
          <>
            {assetsReq.loading && <Loading rows={4} />}
            {assetsReq.error && <ErrorState error={assetsReq.error} onRetry={assetsReq.reload} />}
            {assetsReq.data && assetsReq.data.items.length === 0 && (
              <EmptyState
                title="Chưa có câu hỏi thi nào khớp bộ lọc"
                text="Tạo câu hỏi thi mới gắn chuẩn đầu ra CLO và mức Bloom, sau đó gửi thẩm định để công bố Chính thức."
              />
            )}
            {assetsReq.data && assetsReq.data.items.length > 0 && (
              <>
                <div className="t-table-wrap">
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th>Câu hỏi thi</th>
                        <th>Môn học & Chuẩn CLO</th>
                        <th>Mức độ</th>
                        <th>Quy trình & Phiên bản</th>
                        <th>Cập nhật</th>
                        <th className="actions">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {assetsReq.data.items.map((item) => (
                        <tr key={item.id}>
                          <td style={{ minWidth: 240 }}>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
                              <span className="edu-code">{item.asset_code}</span>
                              <span className="edu-code tabular-nums">v{item.current_version_number}</span>
                            </div>
                            <strong><MathText text={item.title} /></strong>
                            {item.description && <div className="t-small t-muted">{item.description}</div>}
                          </td>
                          <td>
                            <div className="t-small"><strong>{item.course_code || 'Dùng chung'}</strong></div>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                              {item.clo_code ? <span className="edu-code">{item.clo_code}</span> : <span className="t-small t-muted">Chưa gắn CLO</span>}
                            </div>
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              {item.difficulty && <Badge kind="difficulty" value={item.difficulty} />}
                              {item.bloom_level && <Badge kind="bloomLevel" value={item.bloom_level} />}
                            </div>
                          </td>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                              <Badge kind="assetWorkflow" value={item.workflow_status} />
                              <span className="t-small t-muted tabular-nums">
                                Thẩm định: {item.current_approval_level}/{item.required_approval_levels} cấp
                              </span>
                            </div>
                          </td>
                          <td className="tabular-nums t-nowrap">{fmtDateTime(item.updated_at)}</td>
                          <td className="actions">
                            <div className="t-actions">
                              <Btn small variant="primary" onClick={() => onOpenWorkflow(item.id)}>
                                Quy trình
                              </Btn>
                              <Btn small variant="secondary" onClick={() => onOpenShare(item.id)}>
                                Chia sẻ
                              </Btn>
                              {item.capabilities.can_delete && (
                                <Btn small variant="ghost" onClick={() => setDeleteTarget(item)}>
                                  Xóa
                                </Btn>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination page={page} pageSize={assetsReq.data.page_size} total={assetsReq.data.total} onChange={setPage} />
              </>
            )}
          </>
        )}

        {subTab === 'blueprints' && (
          <>
            {blueprintsReq.loading && <Loading rows={4} />}
            {blueprintsReq.error && <ErrorState error={blueprintsReq.error} onRetry={blueprintsReq.reload} />}
            {blueprintsReq.data && blueprintsReq.data.items.length === 0 && (
              <EmptyState
                title="Chưa có ma trận đề thi nào"
                text="Tạo ma trận đề thi để tự động chọn câu hỏi Chính thức theo phân bổ CLO, Bloom và độ khó."
              />
            )}
            {blueprintsReq.data && blueprintsReq.data.items.length > 0 && (
              <div className="t-table-wrap">
                <table className="t-table">
                  <thead>
                    <tr>
                      <th>Ma trận đề thi</th>
                      <th>Cấu trúc phân bổ CLO / Bloom</th>
                      <th className="num">Quy mô đề</th>
                      <th>Trạng thái duyệt</th>
                      <th className="actions">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {blueprintsReq.data.items.map((bp) => (
                      <tr key={bp.id}>
                        <td style={{ minWidth: 220 }}>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 4 }}>
                            <span className="edu-code">{bp.code}</span>
                            <span className="t-small t-muted">{bp.course_code}</span>
                          </div>
                          <strong>{bp.title}</strong>
                          {bp.description && <div className="t-small t-muted">{bp.description}</div>}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {bp.rules.map((r, idx) => (
                              <span key={idx} className="edu-code tabular-nums">
                                {r.clo_code || 'CLO bất kỳ'} · {r.bloom_level ? label('bloomLevel', r.bloom_level) : 'Mọi Bloom'} · {r.difficulty ? label('difficulty', r.difficulty) : 'Mọi độ khó'} · {r.question_count} câu
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="num tabular-nums t-nowrap">
                          <div><strong>{bp.total_questions}</strong> câu · <strong>{bp.total_points}</strong> điểm</div>
                          <div className="t-small t-muted">{bp.duration_minutes} phút</div>
                        </td>
                        <td>
                          <Badge kind="assetWorkflow" value={bp.workflow_status} />
                        </td>
                        <td className="actions">
                          <div className="t-actions">
                            <Btn small variant="primary" onClick={() => runPreviewGenerate(bp)}>
                              Sinh thử từ kho Chính thức
                            </Btn>
                            {bp.asset_id && (
                              <Btn small variant="secondary" onClick={() => onOpenWorkflow(bp.asset_id!)}>
                                Quy trình
                              </Btn>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </Card>

      {createBpOpen && (
        <CreateExamBlueprintModal
          courses={courses}
          defaultCourseId={courseFilter || courses[0]?.id || ''}
          onClose={() => setCreateBpOpen(false)}
          onCreated={() => {
            setCreateBpOpen(false);
            toast({ tone: 'success', title: 'Đã tạo ma trận đề thi mới' });
            onReload();
          }}
        />
      )}

      {previewState && (
        <Modal
          title={`Sinh thử đề theo ma trận · ${previewState.bp.title}`}
          onClose={() => setPreviewState(null)}
          width={760}
          footer={<Btn variant="ghost" onClick={() => setPreviewState(null)}>Đóng</Btn>}
        >
          {previewState.loading && <Loading rows={3} />}
          {!previewState.loading && previewState.errorText && (
            <div className="m-semantic-notice" data-tone="danger" style={{ padding: 16 }}>
              <strong>Không đủ câu hỏi Chính thức đạt chuẩn ma trận</strong>
              <p style={{ margin: '8px 0 0 0', maxWidth: '72ch' }}>{previewState.errorText}</p>
            </div>
          )}
          {!previewState.loading && previewState.result && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="m-semantic-notice" data-tone="success" style={{ padding: 12 }}>
                Đã rút trích thành công <strong className="tabular-nums">{previewState.result.total_selected}</strong> câu hỏi Chính thức (tổng <strong className="tabular-nums">{previewState.result.total_points}</strong> điểm).
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {previewState.result.questions.map((pq, idx) => (
                  <div
                    key={pq.id}
                    style={{
                      padding: 12,
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-surface)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                      <span className="tabular-nums"><strong>Câu {idx + 1}</strong> · {pq.points} điểm</span>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <Badge kind="assetWorkflow" value={pq.workflow_status} />
                        <Badge kind="difficulty" value={pq.difficulty} />
                        {pq.bloom_level && <Badge kind="bloomLevel" value={pq.bloom_level} />}
                      </div>
                    </div>
                    <MathText text={pq.prompt} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </Modal>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={`Xóa câu hỏi thi "${deleteTarget.asset_code}"?`}
          message="Câu hỏi sẽ bị xóa mềm khỏi Kho Đề thi. Hành động này chỉ khả dụng khi bạn là chủ sở hữu hoặc quản trị viên."
          confirmLabel="Xác nhận xóa"
          danger
          onCancel={() => setDeleteTarget(null)}
          onConfirm={async () => {
            try {
              await masterApi.deleteAsset(deleteTarget.id);
              setDeleteTarget(null);
              toast({ tone: 'info', title: 'Đã xóa câu hỏi khỏi Kho Đề thi' });
              onReload();
            } catch (ex) {
              toast({ tone: 'error', title: 'Không xóa được câu hỏi', detail: errMsg(ex) });
            }
          }}
        />
      )}
    </div>
  );
};

const CreateExamBlueprintModal: React.FC<{
  courses: SimpleCourseOption[];
  defaultCourseId: string;
  onClose: () => void;
  onCreated: () => void;
}> = ({ courses, defaultCourseId, onClose, onCreated }) => {
  const [courseId, setCourseId] = useState(defaultCourseId || courses[0]?.id || '');
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [rules, setRules] = useState<ExamBlueprintRule[]>([
    { clo_id: null, bloom_level: 'UNDERSTAND', difficulty: 'EASY', question_count: 1, points_per_question: 1 },
  ]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const closReq = useAsync(
    () => (courseId ? masterApi.listCourseClos(courseId) : Promise.resolve(null)),
    [courseId]
  );
  const clos: CourseCloItem[] = closReq.data?.items || [];

  const totals = useMemo(() => {
    const qCount = rules.reduce((s, r) => s + Math.max(1, Number(r.question_count) || 1), 0);
    const pts = Math.round(rules.reduce((s, r) => s + (Number(r.question_count) || 1) * (Number(r.points_per_question) || 1), 0) * 100) / 100;
    return { qCount, pts };
  }, [rules]);

  const updateRule = (idx: number, patch: Partial<ExamBlueprintRule>) => {
    setRules((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const addRule = () => {
    setRules((prev) => [
      ...prev,
      { clo_id: null, bloom_level: 'APPLY', difficulty: 'MEDIUM', question_count: 1, points_per_question: 2 },
    ]);
  };

  const removeRule = (idx: number) => {
    setRules((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseId || !title.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      await masterApi.createExamBlueprint({
        course_id: courseId,
        code: code.trim() || undefined,
        title: title.trim(),
        description: description.trim(),
        duration_minutes: Number(durationMinutes) || 45,
        rules,
      });
      onCreated();
    } catch (ex) {
      setErr(errMsg(ex));
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Tạo Ma trận đề thi chuẩn hóa"
      onClose={onClose}
      width={780}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="bp-create-form" loading={busy}>
            Lưu ma trận ({totals.qCount} câu · {totals.pts} điểm)
          </Btn>
        </>
      }
    >
      <form id="bp-create-form" className="t-form-grid" onSubmit={submit}>
        <Field label="Môn học" required>
          <select className="t-input" value={courseId} onChange={(e) => { setCourseId(e.target.value); setRules((prev) => prev.map((r) => ({ ...r, clo_id: null }))); }}>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.code} — {c.title}</option>
            ))}
          </select>
        </Field>
        <Field label="Mã ma trận (tùy chọn)">
          <input className="t-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="VD: MT-TOAN5-CK" />
        </Field>
        <Field label="Tên ma trận đề thi" required wide>
          <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="VD: Ma trận Đề thi Cuối kỳ" required />
        </Field>
        <Field label="Thời lượng làm bài (phút)">
          <input type="number" className="t-input tabular-nums" min={5} max={300} value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value) || 45)} />
        </Field>
        <Field label="Mô tả ma trận">
          <input className="t-input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Phạm vi kiến thức & mục tiêu đánh giá…" />
        </Field>

        <div className="t-field t-field--wide" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span className="t-field__label">Phân bổ tiêu chí (CLO × Bloom × Độ khó)</span>
            <Btn small variant="secondary" onClick={addRule}>+ Thêm dòng tiêu chí</Btn>
          </div>
          {rules.map((r, idx) => (
            <div
              key={idx}
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
                gap: 8,
                padding: 10,
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-surface-subtle)',
                alignItems: 'end',
              }}
            >
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span className="t-small">Chuẩn CLO</span>
                <select className="t-input" value={r.clo_id || ''} onChange={(e) => updateRule(idx, { clo_id: e.target.value || null })}>
                  <option value="">Mọi CLO</option>
                  {clos.map((c) => (
                    <option key={c.id} value={c.id}>{c.code}</option>
                  ))}
                </select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span className="t-small">Bloom</span>
                <select className="t-input" value={r.bloom_level || ''} onChange={(e) => updateRule(idx, { bloom_level: (e.target.value as BloomLevel) || null })}>
                  <option value="">Mọi mức</option>
                  <option value="REMEMBER">Ghi nhớ</option>
                  <option value="UNDERSTAND">Hiểu</option>
                  <option value="APPLY">Vận dụng</option>
                  <option value="ANALYZE">Phân tích</option>
                  <option value="EVALUATE">Đánh giá</option>
                  <option value="CREATE">Sáng tạo</option>
                </select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span className="t-small">Độ khó</span>
                <select className="t-input" value={r.difficulty || ''} onChange={(e) => updateRule(idx, { difficulty: (e.target.value as 'EASY' | 'MEDIUM' | 'HARD') || null })}>
                  <option value="">Mọi độ khó</option>
                  <option value="EASY">Dễ</option>
                  <option value="MEDIUM">Trung bình</option>
                  <option value="HARD">Khó</option>
                </select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span className="t-small">Số câu</span>
                <input type="number" min={1} max={100} className="t-input tabular-nums" value={r.question_count} onChange={(e) => updateRule(idx, { question_count: Number(e.target.value) || 1 })} />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span className="t-small">Điểm / câu</span>
                <input type="number" min={0.25} max={100} step={0.25} className="t-input tabular-nums" value={r.points_per_question} onChange={(e) => updateRule(idx, { points_per_question: Number(e.target.value) || 1 })} />
              </label>
              <div>
                <Btn small variant="ghost" disabled={rules.length <= 1} onClick={() => removeRule(idx)}>
                  Xóa dòng
                </Btn>
              </div>
            </div>
          ))}
        </div>

        {err && <p className="t-field__error t-field--wide" role="alert">{err}</p>}
      </form>
    </Modal>
  );
};
