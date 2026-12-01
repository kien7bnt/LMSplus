/**
 * LMSPLUS Phase 3 — Kho Đề thi & Khảo thí (EXAM_BANK)
 * Quản lý Câu hỏi thi chuẩn hóa (CLO / Độ khó / Workflow OFFICIAL) & Ma trận đề thi.
 */
import React, { useMemo, useState } from 'react';
import {
  AssignmentBankItem,
  AssignmentSubmissionType,
  AssetWorkflowStatus,
  CourseCloItem,
  ExamBlueprintItem,
  ExamBlueprintPreview,
  ExamBlueprintRule,
  ExamPaperSetItem,
  QuestionDifficulty,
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
  const [subTab, setSubTab] = useState<'questions' | 'paper_sets' | 'blueprints' | 'assignments'>('questions');
  const [courseFilter, setCourseFilter] = useState('');
  const [cloFilter, setCloFilter] = useState('');
  const [difficultyFilter, setDifficultyFilter] = useState<QuestionDifficulty | ''>('');
  const [statusFilter, setStatusFilter] = useState<AssetWorkflowStatus | ''>('');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [page, setPage] = useState(1);

  const [createBpOpen, setCreateBpOpen] = useState(false);
  const [createPaperSetOpen, setCreatePaperSetOpen] = useState(false);
  const [createExamAssignmentOpen, setCreateExamAssignmentOpen] = useState(false);
  const [savingPaperSet, setSavingPaperSet] = useState(false);
  const [deletePaperTarget, setDeletePaperTarget] = useState<ExamPaperSetItem | null>(null);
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
            difficulty: difficultyFilter || undefined,
            workflow_status: statusFilter || undefined,
            q: dq || undefined,
            page,
            page_size: 20,
          })
        : Promise.resolve(null),
    [subTab, courseFilter, cloFilter, difficultyFilter, statusFilter, dq, page, reloadNonce]
  );

  const paperSetsReq = useAsync(
    () =>
      subTab === 'paper_sets'
        ? masterApi.listPaperSets({
            course_id: courseFilter || undefined,
            workflow_status: statusFilter || undefined,
          })
        : Promise.resolve(null),
    [subTab, courseFilter, statusFilter, reloadNonce]
  );

  const blueprintsReq = useAsync(
    () => (subTab === 'blueprints' ? masterApi.listExamBlueprints(courseFilter || undefined) : Promise.resolve(null)),
    [subTab, courseFilter, reloadNonce]
  );

  const examAssignmentsReq = useAsync(
    () =>
      subTab === 'assignments'
        ? masterApi.listAssignmentBank({
            bank_scope: 'EXAM_BANK',
            course_id: courseFilter || undefined,
            workflow_status: statusFilter || undefined,
            q: dq || undefined,
            page,
            page_size: 20,
          })
        : Promise.resolve(null),
    [subTab, courseFilter, statusFilter, dq, page, reloadNonce]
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

  const handleCreatePaperSetFromPreview = async () => {
    if (!previewState?.result) return;
    setSavingPaperSet(true);
    try {
      const ps = await masterApi.createPaperSetFromBlueprint(previewState.bp.id, {
        title: `Bộ đề từ ${previewState.bp.title}`,
      });
      toast({
        tone: 'success',
        title: `Đã lưu Bộ đề "${ps.title}"`,
        detail: `${ps.total_questions} câu Chính thức · Trạng thái Nháp (vào Quy trình để duyệt Chính thức trước khi ra đề).`,
      });
      setPreviewState(null);
      setSubTab('paper_sets');
      onReload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không tạo được Bộ đề từ Ma trận', detail: errMsg(ex) });
    } finally {
      setSavingPaperSet(false);
    }
  };

  const canCreateBp = courses.some((c) => editableCourseIds.has(c.id)) || courses.length > 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="m-semantic-notice" data-tone="info" style={{ padding: 14 }}>
        <strong>Kho Đề thi & Khảo thí tách biệt nghiêm ngặt:</strong> Câu hỏi thi, Bộ đề kiểm tra, Ma trận đề và Bài tập đánh giá đi qua quy trình phê duyệt đa cấp (Nháp → Chờ duyệt → Đã duyệt → Chính thức). Chỉ bản <strong>Chính thức</strong> mới được dùng để tạo đề và mở kỳ thi; trạng thái <strong>Đã duyệt (chờ công bố)</strong> vẫn chưa thể mở thi.
      </div>

      <Tabs
        active={subTab}
        onChange={(next) => { setSubTab(next as 'questions' | 'paper_sets' | 'blueprints' | 'assignments'); setPage(1); }}
        tabs={[
          { id: 'questions', label: 'Câu hỏi thi', badge: assetsReq.data?.total },
          { id: 'paper_sets', label: 'Bộ đề kiểm tra', badge: paperSetsReq.data?.items.length },
          { id: 'blueprints', label: 'Ma trận đề thi', badge: blueprintsReq.data?.items.length },
          { id: 'assignments', label: 'Bài tập đánh giá', badge: examAssignmentsReq.data?.total },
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

          {(subTab === 'questions' || subTab === 'assignments') && (
            <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Tìm mã hoặc nội dung…" />
          )}

          {subTab === 'questions' && (
            <>
              {courseFilter && (
                <select className="t-input" aria-label="Lọc theo CLO" value={cloFilter} onChange={(e) => { setCloFilter(e.target.value); setPage(1); }}>
                  <option value="">Mọi chuẩn CLO</option>
                  {clos.map((c) => (
                    <option key={c.id} value={c.id}>{c.code} — {c.title}</option>
                  ))}
                </select>
              )}
              <select className="t-input" aria-label="Lọc theo độ khó" value={difficultyFilter} onChange={(e) => { setDifficultyFilter(e.target.value as QuestionDifficulty | ''); setPage(1); }}>
                <option value="">Mọi độ khó</option>
                <option value="EASY">Dễ</option>
                <option value="MEDIUM">Trung bình</option>
                <option value="HARD">Khó</option>
                <option value="VERY_HARD">Rất khó</option>
              </select>
            </>
          )}

          {subTab !== 'blueprints' && (
            <select className="t-input" aria-label="Lọc theo trạng thái duyệt" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value as AssetWorkflowStatus | ''); setPage(1); }}>
              <option value="">Mọi trạng thái quy trình</option>
              <option value="DRAFT">Bản nháp</option>
              <option value="REVIEW">Chờ duyệt</option>
              <option value="APPROVED">Đã duyệt (chờ công bố)</option>
              <option value="OFFICIAL">Chính thức</option>
            </select>
          )}

          <div className="t-actions" style={{ marginLeft: 'auto' }}>
            {subTab === 'questions' && (
              <Btn variant="primary" onClick={() => onOpenCreateQuestion(courseFilter || undefined)}>
                + Tạo câu hỏi thi
              </Btn>
            )}
            {subTab === 'paper_sets' && canCreateBp && (
              <Btn variant="primary" onClick={() => setCreatePaperSetOpen(true)}>
                + Tạo Bộ đề kiểm tra
              </Btn>
            )}
            {subTab === 'blueprints' && canCreateBp && (
              <Btn variant="primary" onClick={() => setCreateBpOpen(true)}>
                + Tạo Ma trận đề thi
              </Btn>
            )}
            {subTab === 'assignments' && canCreateBp && (
              <Btn variant="primary" onClick={() => setCreateExamAssignmentOpen(true)}>
                + Tạo bài tập đánh giá
              </Btn>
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
                text="Tạo câu hỏi thi mới gắn chuẩn đầu ra CLO và mức độ khó, sau đó gửi thẩm định để công bố Chính thức."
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

        {subTab === 'paper_sets' && (
          <>
            {paperSetsReq.loading && <Loading rows={4} />}
            {paperSetsReq.error && <ErrorState error={paperSetsReq.error} onRetry={paperSetsReq.reload} />}
            {paperSetsReq.data && paperSetsReq.data.items.length === 0 && (
              <EmptyState
                title="Chưa có bộ đề kiểm tra nào"
                text="Tạo Bộ đề kiểm tra từ các câu hỏi Chính thức trong Kho Đề thi, hoặc lưu trực tiếp từ Ma trận đề thi."
              />
            )}
            {paperSetsReq.data && paperSetsReq.data.items.length > 0 && (
              <div className="t-table-wrap">
                <table className="t-table">
                  <thead>
                    <tr>
                      <th>Mã &amp; Tên bộ đề</th>
                      <th>Môn học</th>
                      <th className="num">Quy mô</th>
                      <th>Trạng thái duyệt</th>
                      <th className="actions">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paperSetsReq.data.items.map((ps) => (
                      <tr key={ps.id}>
                        <td style={{ minWidth: 220 }}>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 4 }}>
                            <span className="edu-code tabular-nums">{ps.code}</span>
                          </div>
                          <strong>{ps.title}</strong>
                          {ps.description && <div className="t-small t-muted">{ps.description}</div>}
                        </td>
                        <td className="t-small">{ps.course_code ? `${ps.course_code} — ${ps.course_title}` : '—'}</td>
                        <td className="num tabular-nums t-nowrap">
                          <div><strong>{ps.total_questions}</strong> câu · <strong>{ps.total_points}</strong> điểm</div>
                          <div className="t-small t-muted">{ps.duration_minutes} phút · Đạt ≥ {ps.pass_score_pct}%</div>
                        </td>
                        <td><Badge kind="assetWorkflow" value={ps.workflow_status} /></td>
                        <td className="actions">
                          <div className="t-actions">
                            {ps.asset_id && (
                              <Btn small variant="secondary" onClick={() => onOpenWorkflow(ps.asset_id!)}>
                                Quy trình
                              </Btn>
                            )}
                            <Btn small variant="ghost" onClick={() => setDeletePaperTarget(ps)}>
                              Xóa
                            </Btn>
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

        {subTab === 'assignments' && (
          <>
            {examAssignmentsReq.loading && <Loading rows={4} />}
            {examAssignmentsReq.error && <ErrorState error={examAssignmentsReq.error} onRetry={examAssignmentsReq.reload} />}
            {examAssignmentsReq.data && examAssignmentsReq.data.items.length === 0 && (
              <EmptyState
                title="Chưa có bài tập đánh giá nào trong Kho Đề thi"
                text="Bài tập đánh giá trong Kho Đề thi cần được duyệt Chính thức trước khi giao vào kỳ thi/kiểm tra."
              />
            )}
            {examAssignmentsReq.data && examAssignmentsReq.data.items.length > 0 && (
              <>
                <div className="t-table-wrap">
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th>Bài tập đánh giá</th>
                        <th>Môn học</th>
                        <th>Hình thức nộp</th>
                        <th className="num">Điểm tối đa</th>
                        <th>Trạng thái duyệt</th>
                        <th className="actions">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {examAssignmentsReq.data.items.map((a: AssignmentBankItem) => (
                        <tr key={a.id}>
                          <td style={{ minWidth: 220 }}>
                            <strong>{a.title}</strong>
                            <div className="t-small t-muted">
                              <MathText text={(a.description || a.instructions || '').slice(0, 90)} />
                            </div>
                          </td>
                          <td className="t-small">{a.course_code ? `${a.course_code} — ${a.course_title}` : '—'}</td>
                          <td className="t-nowrap">{label('submissionType', a.submission_type)}</td>
                          <td className="num tabular-nums">{a.max_score}</td>
                          <td><Badge kind="assetWorkflow" value={a.workflow_status || 'DRAFT'} /></td>
                          <td className="actions">
                            <div className="t-actions">
                              {a.asset_id && (
                                <Btn small variant="secondary" onClick={() => onOpenWorkflow(a.asset_id!)}>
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
                <Pagination page={page} pageSize={examAssignmentsReq.data.page_size} total={examAssignmentsReq.data.total} onChange={setPage} />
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
                text="Tạo ma trận đề thi để tự động chọn câu hỏi Chính thức theo phân bổ CLO và độ khó."
              />
            )}
            {blueprintsReq.data && blueprintsReq.data.items.length > 0 && (
              <div className="t-table-wrap">
                <table className="t-table">
                  <thead>
                    <tr>
                      <th>Ma trận đề thi</th>
                      <th>Cấu trúc phân bổ CLO / Độ khó</th>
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
                                {r.clo_code || 'CLO bất kỳ'} · {r.difficulty ? label('difficulty', r.difficulty) : 'Mọi độ khó'} · {r.question_count} câu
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
          footer={
            <>
              <Btn variant="ghost" onClick={() => setPreviewState(null)} disabled={savingPaperSet}>
                Đóng
              </Btn>
              {previewState.result && (
                <Btn variant="primary" loading={savingPaperSet} onClick={handleCreatePaperSetFromPreview}>
                  Lưu thành Bộ đề kiểm tra
                </Btn>
              )}
            </>
          }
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

      {createPaperSetOpen && (
        <CreatePaperSetModal
          courses={courses}
          defaultCourseId={courseFilter || courses[0]?.id || ''}
          onClose={() => setCreatePaperSetOpen(false)}
          onCreated={() => {
            setCreatePaperSetOpen(false);
            toast({ tone: 'success', title: 'Đã tạo Bộ đề kiểm tra mới (Bản nháp)' });
            onReload();
          }}
        />
      )}

      {createExamAssignmentOpen && (
        <CreateExamAssignmentModal
          courses={courses}
          defaultCourseId={courseFilter || courses[0]?.id || ''}
          onClose={() => setCreateExamAssignmentOpen(false)}
          onCreated={() => {
            setCreateExamAssignmentOpen(false);
            toast({ tone: 'success', title: 'Đã tạo Bài tập đánh giá mới trong Kho Đề thi' });
            onReload();
          }}
        />
      )}

      {deletePaperTarget && (
        <ConfirmDialog
          title={`Xóa bộ đề "${deletePaperTarget.title}"?`}
          message="Bộ đề sẽ bị xóa mềm khỏi Kho Đề thi."
          confirmLabel="Xác nhận xóa"
          danger
          onCancel={() => setDeletePaperTarget(null)}
          onConfirm={async () => {
            try {
              await masterApi.deletePaperSet(deletePaperTarget.id);
              setDeletePaperTarget(null);
              toast({ tone: 'info', title: 'Đã xóa bộ đề' });
              onReload();
            } catch (ex) {
              toast({ tone: 'error', title: 'Không xóa được bộ đề', detail: errMsg(ex) });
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
    { clo_id: null, bloom_level: null, difficulty: 'EASY', question_count: 1, points_per_question: 1 },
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
      { clo_id: null, bloom_level: null, difficulty: 'MEDIUM', question_count: 1, points_per_question: 2 },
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
            <span className="t-field__label">Phân bổ tiêu chí (CLO × Độ khó)</span>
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
                <span className="t-small">Độ khó</span>
                <select className="t-input" value={r.difficulty || ''} onChange={(e) => updateRule(idx, { difficulty: (e.target.value as QuestionDifficulty) || null })}>
                  <option value="">Mọi độ khó</option>
                  <option value="EASY">Dễ</option>
                  <option value="MEDIUM">Trung bình</option>
                  <option value="HARD">Khó</option>
                  <option value="VERY_HARD">Rất khó</option>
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

const CreatePaperSetModal: React.FC<{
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
  const [passScorePct, setPassScorePct] = useState(50);
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [selectedPoints, setSelectedPoints] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const officialQsReq = useAsync(
    () =>
      courseId
        ? masterApi.listQuestionBank({
            course_id: courseId,
            bank_scope: 'EXAM_BANK',
            only_official: 1,
            page_size: 100,
          })
        : Promise.resolve(null),
    [courseId]
  );
  const officialQs = officialQsReq.data?.items || [];

  const toggleQuestion = (qId: string, defaultPts: number) => {
    setSelectedPoints((prev) => {
      const next = { ...prev };
      if (next[qId] !== undefined) delete next[qId];
      else next[qId] = defaultPts || 1;
      return next;
    });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const picked = Object.entries(selectedPoints).map(([bank_question_id, points]) => ({
      bank_question_id,
      points: Number(points) || 1,
    }));
    if (!courseId || !title.trim() || picked.length === 0) {
      setErr('Vui lòng chọn môn học, nhập tên bộ đề và chọn ít nhất 1 câu hỏi Chính thức.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await masterApi.createPaperSet({
        course_id: courseId,
        code: code.trim() || undefined,
        title: title.trim(),
        description: description.trim(),
        duration_minutes: Number(durationMinutes) || 45,
        pass_score_pct: Number(passScorePct) || 50,
        shuffle_questions: shuffleQuestions,
        questions: picked,
      });
      onCreated();
    } catch (ex) {
      setErr(errMsg(ex));
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Tạo Bộ đề kiểm tra từ câu hỏi Chính thức"
      onClose={onClose}
      width={780}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="create-paperset-form" loading={busy}>
            Tạo Bộ đề (Bản nháp)
          </Btn>
        </>
      }
    >
      <form id="create-paperset-form" className="t-form-grid" onSubmit={submit}>
        <Field label="Môn học" required>
          <select className="t-input" value={courseId} onChange={(e) => { setCourseId(e.target.value); setSelectedPoints({}); }}>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.code} — {c.title}</option>
            ))}
          </select>
        </Field>
        <Field label="Mã bộ đề">
          <input className="t-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="VD: DE-GK-01" />
        </Field>
        <Field label="Tên bộ đề kiểm tra" required wide>
          <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="VD: Đề kiểm tra Giữa kỳ số 01" required />
        </Field>
        <Field label="Thời lượng (phút)">
          <input type="number" className="t-input tabular-nums" min={1} max={300} value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value) || 45)} />
        </Field>
        <Field label="Điểm đạt (%)">
          <input type="number" className="t-input tabular-nums" min={0} max={100} value={passScorePct} onChange={(e) => setPassScorePct(Number(e.target.value) || 50)} />
        </Field>
        <Field label="Mô tả bộ đề" wide>
          <input className="t-input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ghi chú phạm vi và đối tượng sử dụng…" />
        </Field>
        <div className="t-field t-field--wide">
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 44, cursor: 'pointer' }}>
            <input type="checkbox" checked={shuffleQuestions} onChange={(e) => setShuffleQuestions(e.target.checked)} />
            <span>Trộn thứ tự câu hỏi khi mở thi</span>
          </label>
        </div>

        <div className="t-field t-field--wide" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="t-field__label">Chọn câu hỏi Chính thức trong Kho Đề thi ({Object.keys(selectedPoints).length} câu đã chọn)</span>
          {officialQsReq.loading && <Loading rows={3} />}
          {!officialQsReq.loading && officialQs.length === 0 && (
            <EmptyState title="Môn học chưa có câu hỏi Chính thức trong Kho Đề thi" text="Hãy duyệt và công bố Chính thức ít nhất 1 câu hỏi thi trước khi lập Bộ đề." />
          )}
          {officialQs.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 280, overflowY: 'auto', paddingRight: 4 }}>
              {officialQs.map((item) => {
                const picked = selectedPoints[item.id] !== undefined;
                return (
                  <div
                    key={item.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: 10,
                      borderRadius: 'var(--radius-sm)',
                      border: `1px solid ${picked ? 'var(--accent)' : 'var(--border-subtle)'}`,
                      background: picked ? 'var(--bg-surface-subtle)' : 'var(--bg-surface)',
                    }}
                  >
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minHeight: 44, cursor: 'pointer' }}>
                      <input type="checkbox" checked={picked} onChange={() => toggleQuestion(item.id, Number(item.points ?? 1))} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="t-small" style={{ fontWeight: 600 }}><MathText text={item.prompt} /></div>
                        <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                          <Badge kind="difficulty" value={item.difficulty} />
                          <span className="t-small t-muted">{label('questionType', item.question_type)}</span>
                        </div>
                      </div>
                    </label>
                    {picked && (
                      <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span className="t-small">Điểm:</span>
                        <input
                          type="number"
                          className="t-input tabular-nums"
                          style={{ width: 72 }}
                          min={0.25}
                          max={100}
                          step={0.25}
                          value={selectedPoints[item.id]}
                          onChange={(e) => setSelectedPoints((prev) => ({ ...prev, [item.id]: Number(e.target.value) || 1 }))}
                        />
                      </label>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {err && <p className="t-field__error t-field--wide" role="alert">{err}</p>}
      </form>
    </Modal>
  );
};

const CreateExamAssignmentModal: React.FC<{
  courses: SimpleCourseOption[];
  defaultCourseId: string;
  onClose: () => void;
  onCreated: () => void;
}> = ({ courses, defaultCourseId, onClose, onCreated }) => {
  const [courseId, setCourseId] = useState(defaultCourseId || courses[0]?.id || '');
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [submissionType, setSubmissionType] = useState<AssignmentSubmissionType>('MIXED');
  const [maxScore, setMaxScore] = useState(10);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseId || !title.trim() || !instructions.trim()) {
      setErr('Vui lòng chọn môn học, tiêu đề và yêu cầu bài tập.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await masterApi.createAssignmentBankItem({
        course_id: courseId,
        bank_scope: 'EXAM_BANK',
        title: title.trim(),
        instructions: instructions.trim(),
        submission_type: submissionType,
        max_score: Number(maxScore) || 10,
      });
      onCreated();
    } catch (ex) {
      setErr(errMsg(ex));
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Tạo Bài tập đánh giá (Kho Đề thi)"
      onClose={onClose}
      width={680}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="create-exam-asg-form" loading={busy}>
            Lưu Bản nháp
          </Btn>
        </>
      }
    >
      <form id="create-exam-asg-form" className="t-form-grid" onSubmit={submit}>
        <Field label="Môn học" required wide>
          <select className="t-input" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.code} — {c.title}</option>
            ))}
          </select>
        </Field>
        <Field label="Tên bài tập đánh giá" required wide>
          <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="VD: Tiểu luận cuối kỳ" required />
        </Field>
        <Field label="Hình thức nộp">
          <select className="t-input" value={submissionType} onChange={(e) => setSubmissionType(e.target.value as AssignmentSubmissionType)}>
            <option value="MIXED">Văn bản / Tệp / Liên kết</option>
            <option value="ONLINE_DIRECT">Làm trực tuyến</option>
            <option value="FILE">Nộp tệp đính kèm</option>
            <option value="TEXT">Văn bản trực tuyến</option>
            <option value="LINK">Liên kết ngoài</option>
          </select>
        </Field>
        <Field label="Thang điểm tối đa">
          <input type="number" className="t-input tabular-nums" min={1} max={100} value={maxScore} onChange={(e) => setMaxScore(Number(e.target.value) || 10)} />
        </Field>
        <Field label="Yêu cầu đề bài" required wide>
          <textarea className="t-input" rows={4} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Mô tả chi tiết đề bài đánh giá…" required />
        </Field>
        {err && <p className="t-field__error t-field--wide" role="alert">{err}</p>}
      </form>
    </Modal>
  );
};
