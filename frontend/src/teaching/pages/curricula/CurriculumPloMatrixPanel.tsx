import React, { useEffect, useMemo, useState } from 'react';
import {
  CourseCloItem,
  CurriculumPloItem,
  PloCloMappingItem,
  PloMappingLevel,
  masterApi,
} from '../../api';
import { Badge,
  Btn,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  StatCard,
  errMsg,
  useAsync,
  useToast, UiSelect } from '../../ui';
import { IconPlus } from '../../components/Icons';

const LEVEL_LABELS: Record<PloMappingLevel, string> = {
  I: 'I — Giới thiệu (Introduced)',
  R: 'R — Củng cố (Reinforced)',
  M: 'M — Thành thạo (Mastered)',
};

export const CurriculumPloMatrixPanel: React.FC<{
  curriculumId: string;
  onChanged?: () => void;
}> = ({ curriculumId, onChanged }) => {
  const toast = useToast();
  const [versionId, setVersionId] = useState<string>('');
  const [ploModal, setPloModal] = useState<null | 'new' | CurriculumPloItem>(null);
  const [ploCode, setPloCode] = useState('');
  const [ploTitle, setPloTitle] = useState('');
  const [ploDesc, setPloDesc] = useState('');
  const [ploLevel, setPloLevel] = useState('');
  const [ploEvidence, setPloEvidence] = useState('');
  const [ploBusy, setPloBusy] = useState(false);

  const [draftMappings, setDraftMappings] = useState<PloCloMappingItem[]>([]);
  const [dirty, setDirty] = useState(false);
  const [savingMatrix, setSavingMatrix] = useState(false);
  const [detailTarget, setDetailTarget] = useState<{ plo: CurriculumPloItem; clo: CourseCloItem; courseId: string; courseVersionId: string | null } | null>(null);
  const [dLevel, setDLevel] = useState<PloMappingLevel>('I');
  const [dWeight, setDWeight] = useState<string>('');
  const [dMethod, setDMethod] = useState('');
  const [dEvidence, setDEvidence] = useState('');

  const matrixReq = useAsync(
    () => masterApi.getCurriculumPloCloMatrix(curriculumId, versionId || undefined),
    [curriculumId, versionId]
  );
  const coverageReq = useAsync(
    () => masterApi.getCurriculumPloCloCoverage(curriculumId, versionId || undefined),
    [curriculumId, versionId]
  );

  useEffect(() => {
    if (matrixReq.data) {
      setDraftMappings(matrixReq.data.mappings || []);
      setDirty(false);
    }
  }, [matrixReq.data]);

  const reloadAll = () => {
    matrixReq.reload();
    coverageReq.reload();
    onChanged?.();
  };

  const mapByKey = useMemo(() => {
    const out = new Map<string, PloCloMappingItem>();
    for (const m of draftMappings) {
      out.set(`${m.plo_id}:${m.clo_id}`, m);
    }
    return out;
  }, [draftMappings]);

  if (matrixReq.loading && !matrixReq.data) return <Loading rows={5} />;
  if (matrixReq.error || !matrixReq.data) {
    return <ErrorState error={matrixReq.error} onRetry={matrixReq.reload} />;
  }

  const { curriculum, is_editable, plos, subjects, versions } = matrixReq.data;
  const cov = coverageReq.data;

  const openNewPlo = () => {
    setPloCode(`PLO${plos.length + 1}`);
    setPloTitle('');
    setPloDesc('');
    setPloLevel('Mastered');
    setPloEvidence('');
    setPloModal('new');
  };

  const openEditPlo = (p: CurriculumPloItem) => {
    setPloCode(p.code);
    setPloTitle(p.title || '');
    setPloDesc(p.description);
    setPloLevel(p.assessment_level || '');
    setPloEvidence(p.evidence || '');
    setPloModal(p);
  };

  const submitPlo = async (e: React.FormEvent) => {
    e.preventDefault();
    setPloBusy(true);
    try {
      if (ploModal === 'new') {
        await masterApi.createCurriculumPlo(curriculumId, {
          code: ploCode.trim(),
          title: ploTitle.trim() || undefined,
          description: ploDesc.trim(),
          assessment_level: ploLevel.trim(),
          evidence: ploEvidence.trim(),
        });
        toast({ tone: 'success', title: `Đã thêm chuẩn đầu ra ${ploCode.trim().toUpperCase()}` });
      } else if (ploModal) {
        await masterApi.updateCurriculumPlo(ploModal.id, {
          code: ploCode.trim(),
          title: ploTitle.trim() || undefined,
          description: ploDesc.trim(),
          assessment_level: ploLevel.trim(),
          evidence: ploEvidence.trim(),
        });
        toast({ tone: 'success', title: `Đã cập nhật ${ploCode.trim().toUpperCase()}` });
      }
      setPloModal(null);
      reloadAll();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể lưu chuẩn đầu ra PLO', detail: errMsg(ex) });
    } finally {
      setPloBusy(false);
    }
  };

  const removePlo = async (p: CurriculumPloItem) => {
    try {
      await masterApi.deleteCurriculumPlo(p.id);
      toast({ tone: 'info', title: `Đã xóa ${p.code}` });
      reloadAll();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể xóa PLO', detail: errMsg(ex) });
    }
  };

  const setCellLevel = (
    ploId: string,
    cloId: string,
    courseId: string,
    courseVersionId: string | null,
    nextLevel: '' | PloMappingLevel
  ) => {
    setDraftMappings((prev) => {
      const rest = prev.filter((m) => !(m.plo_id === ploId && m.clo_id === cloId));
      if (!nextLevel) return rest;
      const old = prev.find((m) => m.plo_id === ploId && m.clo_id === cloId);
      return [
        ...rest,
        {
          plo_id: ploId,
          clo_id: cloId,
          course_id: courseId,
          course_version_id: courseVersionId,
          mapping_level: nextLevel,
          contribution_weight: old?.contribution_weight ?? null,
          evidence: old?.evidence || '',
          assessment_method: old?.assessment_method || '',
        },
      ];
    });
    setDirty(true);
  };

  const openCellDetail = (plo: CurriculumPloItem, clo: CourseCloItem, courseId: string, courseVersionId: string | null) => {
    const cur = mapByKey.get(`${plo.id}:${clo.id}`);
    setDLevel(cur?.mapping_level || 'I');
    setDWeight(cur?.contribution_weight !== null && cur?.contribution_weight !== undefined ? String(cur.contribution_weight) : '');
    setDMethod(cur?.assessment_method || '');
    setDEvidence(cur?.evidence || '');
    setDetailTarget({ plo, clo, courseId, courseVersionId });
  };

  const applyCellDetail = (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailTarget) return;
    const wNum = dWeight.trim() === '' ? null : Number(dWeight);
    setDraftMappings((prev) => {
      const rest = prev.filter((m) => !(m.plo_id === detailTarget.plo.id && m.clo_id === detailTarget.clo.id));
      return [
        ...rest,
        {
          plo_id: detailTarget.plo.id,
          clo_id: detailTarget.clo.id,
          course_id: detailTarget.courseId,
          course_version_id: detailTarget.courseVersionId,
          mapping_level: dLevel,
          contribution_weight: wNum !== null && Number.isFinite(wNum) ? wNum : null,
          assessment_method: dMethod.trim(),
          evidence: dEvidence.trim(),
        },
      ];
    });
    setDirty(true);
    setDetailTarget(null);
  };

  const saveMatrix = async () => {
    setSavingMatrix(true);
    try {
      await masterApi.saveCurriculumPloCloMatrix(curriculumId, draftMappings);
      toast({ tone: 'success', title: 'Đã lưu ma trận PLO–CLO thành công' });
      reloadAll();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể lưu ma trận PLO–CLO', detail: errMsg(ex) });
    } finally {
      setSavingMatrix(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Bộ chọn phiên bản & trạng thái khóa */}
      <Card
        title="Phiên bản Ma trận Chuẩn đầu ra (PLO – CLO)"
        actions={
          <div className="t-actions" style={{ alignItems: 'center' }}>
            <Badge kind="curriculumLifecycleStatus" value={curriculum.lifecycle_status} />
            <UiSelect
              className="t-select"
              aria-label="Chọn phiên bản xem ma trận PLO-CLO"
              value={versionId}
              onChange={(e) => setVersionId(e.target.value)}
            >
              <option value="">Bản nháp làm việc ({curriculum.version})</option>
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  Snapshot {v.version_label} (v{v.version_number})
                </option>
              ))}
            </UiSelect>
          </div>
        }
      >
        {!is_editable && (
          <div className="m-semantic-notice" data-tone={versionId || curriculum.lifecycle_status === 'PUBLISHED' ? 'info' : 'warning'}>
            <div>
              <strong>
                {versionId
                  ? 'Đang xem Snapshot ma trận PLO–CLO đã ban hành (chỉ đọc).'
                  : 'Ma trận PLO–CLO đang khóa chỉnh sửa vì khung chương trình không ở trạng thái Bản nháp.'}
              </strong>{' '}
              Mỗi ánh xạ lưu chính xác ID PLO, ID CLO và phiên bản môn học tại thời điểm ban hành.
            </div>
          </div>
        )}

        {cov && (
          <div className="t-stats" style={{ marginTop: 12 }}>
            <StatCard label="Tổng PLO" value={cov.summary.total_plos} />
            <StatCard
              label="Tỷ lệ bao phủ PLO"
              value={`${cov.summary.coverage_pct}%`}
              hint={`${cov.summary.covered_plos}/${cov.summary.total_plos} PLO đã có môn đáp ứng`}
              tone={cov.summary.uncovered_plos > 0 ? 'warning' : 'success'}
            />
            <StatCard
              label="PLO chưa có môn đáp ứng"
              value={cov.summary.uncovered_plos}
              tone={cov.summary.uncovered_plos > 0 ? 'danger' : 'success'}
            />
            <StatCard
              label="CLO chưa liên kết PLO"
              value={cov.summary.unlinked_clos}
              hint={`Tổng ${cov.summary.total_mappings} liên kết (I:${cov.summary.level_counts.I} · R:${cov.summary.level_counts.R} · M:${cov.summary.level_counts.M})`}
              tone={cov.summary.unlinked_clos > 0 ? 'warning' : 'default'}
            />
          </div>
        )}
      </Card>

      {/* Báo cáo cảnh báo thiếu hụt chuẩn đầu ra */}
      {cov && (cov.uncovered_plos.length > 0 || cov.unlinked_clos.length > 0) && (
        <div className="m-semantic-notice" data-tone="warning" role="status">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <strong>Phát hiện khoảng trống bao phủ chuẩn đầu ra:</strong>
            {cov.uncovered_plos.length > 0 && (
              <span>
                • <strong>{cov.uncovered_plos.length} PLO chưa được môn học nào đáp ứng:</strong>{' '}
                {cov.uncovered_plos.map((p) => p.code).join(', ')}
              </span>
            )}
            {cov.unlinked_clos.length > 0 && (
              <span>
                • <strong>{cov.unlinked_clos.length} CLO chưa liên kết tới PLO nào:</strong>{' '}
                {cov.unlinked_clos.map((c) => `${c.course_code}:${c.code}`).join(', ')}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Danh sách PLO thuộc phiên bản khung */}
      <Card
        title="1. Chuẩn đầu ra Chương trình (PLO)"
        actions={
          is_editable ? (
            <Btn variant="primary" small onClick={openNewPlo} icon={<IconPlus size={14} />}>
              Thêm PLO
            </Btn>
          ) : undefined
        }
      >
        {plos.length === 0 ? (
          <EmptyState
            title="Chưa khai báo chuẩn đầu ra PLO"
            text="Thêm danh sách PLO cho khung chương trình để thiết lập ma trận đóng góp PLO–CLO."
            action={is_editable ? <Btn variant="primary" onClick={openNewPlo} icon={<IconPlus size={16} />}>Thêm PLO đầu tiên</Btn> : undefined}
          />
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>Mã PLO</th>
                  <th>Tên / Mô tả chuẩn đầu ra</th>
                  <th>Mức đánh giá</th>
                  <th>Minh chứng kỳ vọng</th>
                  <th className="num">CLO đóng góp</th>
                  {is_editable && <th className="actions">Thao tác</th>}
                </tr>
              </thead>
              <tbody>
                {plos.map((p) => {
                  const stat = cov?.plo_report.find((x) => x.plo_id === p.id);
                  return (
                    <tr key={p.id}>
                      <td><span className="t-code-plain tabular-nums">{p.code}</span></td>
                      <td>
                        <strong>{p.title || p.code}</strong>
                        <div className="t-small t-muted">{p.description}</div>
                      </td>
                      <td className="t-small">{p.assessment_level || '—'}</td>
                      <td className="t-small">{p.evidence || '—'}</td>
                      <td className="num tabular-nums">
                        {stat ? (
                          <span className={`t-badge ${stat.is_covered ? 't-badge--success' : 't-badge--warning'}`}>
                            {stat.mapped_clos_count} CLO ({stat.courses_count} môn)
                          </span>
                        ) : '—'}
                      </td>
                      {is_editable && (
                        <td className="actions">
                          <div className="t-actions">
                            <Btn small onClick={() => openEditPlo(p)}>Sửa</Btn>
                            <Btn small variant="danger" onClick={() => removePlo(p)}>Xóa</Btn>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Ma trận PLO-CLO */}
      <Card
        title="2. Ma trận Ánh xạ PLO – CLO (theo đúng phiên bản môn học)"
        actions={
          is_editable && plos.length > 0 && subjects.length > 0 ? (
            <Btn variant="primary" small loading={savingMatrix} disabled={!dirty} onClick={saveMatrix}>
              {dirty ? 'Lưu ma trận PLO–CLO' : 'Đã đồng bộ ma trận'}
            </Btn>
          ) : undefined
        }
      >
        {plos.length === 0 || subjects.length === 0 ? (
          <EmptyState
            title="Cần có PLO và Môn học trong khung"
            text="Hãy thêm ít nhất 1 PLO và 1 môn học có CLO để thiết lập ma trận PLO–CLO."
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {subjects.map((sub) => (
              <div
                key={sub.course_id}
                style={{
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-md)',
                  padding: 16,
                  backgroundColor: 'var(--bg-surface)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="edu-code">{sub.course_code}</span>
                    <strong>{sub.course_title}</strong>
                  </div>
                  <span className="edu-code">
                    {sub.course_version_id
                      ? `Phiên bản: ${sub.course_version_label || `v${sub.course_version_number}`}`
                      : 'CLO bản nháp hiện hành'}
                  </span>
                </div>

                {sub.clos.length === 0 ? (
                  <p className="t-small t-muted" style={{ margin: 0 }}>
                    Môn học này chưa khai báo CLO ở phiên bản tương ứng.
                  </p>
                ) : (
                  <div className="t-table-wrap">
                    <table className="t-table">
                      <thead>
                        <tr>
                          <th>CLO môn học</th>
                          {plos.map((p) => (
                            <th key={p.id} className="num" title={p.description}>
                              <span className="edu-code">{p.code}</span>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {sub.clos.map((clo) => (
                          <tr key={clo.id}>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <span className="t-code-plain tabular-nums">{clo.code}</span>
                                <strong>{clo.title || clo.code}</strong>
                              </div>
                              <div className="t-small t-muted">{clo.description}</div>
                            </td>
                            {plos.map((p) => {
                              const cell = mapByKey.get(`${p.id}:${clo.id}`);
                              return (
                                <td key={p.id} className="num">
                                  {is_editable ? (
                                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                      <UiSelect
                                        className="t-select"
                                        style={{ minHeight: 38, padding: '4px 8px' }}
                                        aria-label={`${sub.course_code} ${clo.code} -> ${p.code}`}
                                        value={cell?.mapping_level || ''}
                                        onChange={(e) =>
                                          setCellLevel(
                                            p.id,
                                            clo.id,
                                            sub.course_id,
                                            sub.course_version_id,
                                            e.target.value as '' | PloMappingLevel
                                          )
                                        }
                                      >
                                        <option value="">—</option>
                                        <option value="I">I</option>
                                        <option value="R">R</option>
                                        <option value="M">M</option>
                                      </UiSelect>
                                      {cell && (
                                        <Btn
                                          small
                                          variant="ghost"
                                          title="Ghi trọng số, phương pháp & minh chứng"
                                          onClick={() => openCellDetail(p, clo, sub.course_id, sub.course_version_id)}
                                        >
                                          Chi tiết
                                        </Btn>
                                      )}
                                    </div>
                                  ) : cell ? (
                                    <span className="t-code-plain tabular-nums" title={`${LEVEL_LABELS[cell.mapping_level]}${cell.contribution_weight ? ` · ${cell.contribution_weight}%` : ''}`}>
                                      {cell.mapping_level}
                                      {cell.contribution_weight ? ` (${cell.contribution_weight}%)` : ''}
                                    </span>
                                  ) : (
                                    <span className="t-muted">—</span>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Báo cáo mức độ đóng góp */}
      {cov && cov.course_report.length > 0 && (
        <Card title="3. Báo cáo Mức độ Đóng góp theo Môn học">
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>Môn học</th>
                  <th>Phiên bản sử dụng</th>
                  <th className="num">Tổng CLO</th>
                  <th className="num">CLO đã ánh xạ</th>
                  <th className="num">Số ánh xạ</th>
                  <th>CLO chưa liên kết</th>
                </tr>
              </thead>
              <tbody>
                {cov.course_report.map((cr) => (
                  <tr key={cr.course_id}>
                    <td>
                      <span className="t-code-plain tabular-nums">{cr.course_code}</span> <strong>{cr.course_title}</strong>
                    </td>
                    <td><span className="t-code-plain tabular-nums">{cr.course_version_label || 'Bản nháp'}</span></td>
                    <td className="num tabular-nums">{cr.total_clos}</td>
                    <td className="num tabular-nums">{cr.mapped_clos}</td>
                    <td className="num tabular-nums">{cr.mappings_count}</td>
                    <td className="t-small">
                      {cr.unlinked_clo_items.length === 0
                        ? <span className="t-badge t-badge--success">Đầy đủ 100%</span>
                        : cr.unlinked_clo_items.map((u) => u.code).join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {ploModal && (
        <Modal
          title={ploModal === 'new' ? 'Thêm Chuẩn đầu ra Chương trình (PLO)' : `Chỉnh sửa ${ploModal.code}`}
          onClose={() => setPloModal(null)}
          width={560}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setPloModal(null)} disabled={ploBusy}>Hủy</Btn>
              <Btn variant="primary" type="submit" form="plo-form" loading={ploBusy}>Lưu PLO</Btn>
            </>
          }
        >
          <form id="plo-form" className="t-form-grid" onSubmit={submitPlo}>
            <Field label="Mã PLO" required>
              <input className="t-input" value={ploCode} onChange={(e) => setPloCode(e.target.value)} required maxLength={32} placeholder="VD: PLO1" />
            </Field>
            <Field label="Mức độ đánh giá">
              <input className="t-input" value={ploLevel} onChange={(e) => setPloLevel(e.target.value)} maxLength={120} placeholder="VD: Mastered / >= 70%" />
            </Field>
            <Field label="Tên ngắn gọn" wide>
              <input className="t-input" value={ploTitle} onChange={(e) => setPloTitle(e.target.value)} maxLength={160} placeholder="VD: Tư duy phân tích và giải quyết vấn đề" />
            </Field>
            <Field label="Mô tả chuẩn đầu ra PLO" required wide>
              <textarea className="t-input" rows={3} value={ploDesc} onChange={(e) => setPloDesc(e.target.value)} required maxLength={1500} />
            </Field>
            <Field label="Minh chứng đánh giá" wide>
              <input className="t-input" value={ploEvidence} onChange={(e) => setPloEvidence(e.target.value)} maxLength={500} placeholder="VD: Đồ án tốt nghiệp & bài thi tổng hợp cuối khóa" />
            </Field>
          </form>
        </Modal>
      )}

      {detailTarget && (
        <Modal
          title={`Chi tiết ánh xạ ${detailTarget.clo.code} → ${detailTarget.plo.code}`}
          onClose={() => setDetailTarget(null)}
          width={520}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setDetailTarget(null)}>Hủy</Btn>
              <Btn variant="primary" type="submit" form="plo-clo-cell-form">Áp dụng</Btn>
            </>
          }
        >
          <form id="plo-clo-cell-form" className="t-form-grid" onSubmit={applyCellDetail}>
            <Field label="Mức độ đóng góp">
              <UiSelect className="t-input" value={dLevel} onChange={(e) => setDLevel(e.target.value as PloMappingLevel)}>
                <option value="I">{LEVEL_LABELS.I}</option>
                <option value="R">{LEVEL_LABELS.R}</option>
                <option value="M">{LEVEL_LABELS.M}</option>
              </UiSelect>
            </Field>
            <Field label="Trọng số đóng góp (%)">
              <input className="t-input tabular-nums" type="number" min={0} max={100} step="0.5" value={dWeight} onChange={(e) => setDWeight(e.target.value)} placeholder="Tùy chọn (0–100)" />
            </Field>
            <Field label="Phương pháp đánh giá" wide>
              <input className="t-input" value={dMethod} onChange={(e) => setDMethod(e.target.value)} maxLength={200} placeholder="VD: Thi viết, Rubric đồ án, Vấn đáp..." />
            </Field>
            <Field label="Minh chứng cụ thể" wide>
              <input className="t-input" value={dEvidence} onChange={(e) => setDEvidence(e.target.value)} maxLength={500} placeholder="VD: Bài tập tuần 5 + Đề thi cuối kỳ" />
            </Field>
          </form>
        </Modal>
      )}
    </div>
  );
};
