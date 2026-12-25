/**
 * Bộ dựng & Xem Ma trận Đề thi chuẩn Khảo thí EduMate — Wizard 4 Bước:
 *  Bước 1: Chọn Môn học, Thời lượng, Tổng điểm, Loại ma trận & Quy định tài liệu
 *  Bước 2: Cấu trúc các Mục / Phần thi & Phân bổ tổng điểm
 *  Bước 3: Thêm Chương & Lát cắt (Loại câu hỏi × 4 Mức độ khó × Mức điểm) + Chọn số câu / Tồn kho Chính thức
 *  Bước 4: Đối soát Bảng tổng kết & Kiểm tra tồn kho từ server -> Lưu Ma trận Đề thi
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AvailableChapterSlice,
  BankScope,
  ExamBlueprintItem,
  ExamBlueprintValidationResult,
  QuestionDifficulty,
  WizardChapterConfig,
  WizardSectionConfig,
  WizardSliceConfig,
  masterApi,
} from '../api';
import type { SimpleCourseOption } from '../pages/banks/BankWorkflowAndSharingPanels';
import { CurriculumLocationCard } from '../pages/banks/tabs/shared';
import { Badge, Btn, Field, Loading, Modal, Tone, errMsg, label, useAsync, useToast, UiSelect } from '../ui';
import { IconPlus } from './Icons';

const DIFF_ORDER: Record<QuestionDifficulty, number> = {
  EASY: 1,
  MEDIUM: 2,
  HARD: 3,
  VERY_HARD: 4,
};

function isEssayFormat(questionType: string, format?: string): boolean {
  if (format === 'ESSAY') return true;
  const t = String(questionType || '').toUpperCase();
  return t === 'SHORT_ANSWER' || t === 'ESSAY';
}

function makeDefaultSections(
  matrixType: 'mixed' | 'mcq' | 'essay',
  totalPoints: number,
  autoMcq: boolean,
  chaptersPool: AvailableChapterSlice[]
): WizardSectionConfig[] {
  const buildChapters = (): WizardChapterConfig[] =>
    chaptersPool
      .filter((ch) => ch.slices.length > 0)
      .map((ch, idx) => ({
        id: `wch_${Date.now()}_${idx}_${ch.chapter_id}`,
        chapter_id: ch.chapter_id,
        chapter_name: ch.chapter_name,
        topic_id: ch.topic_id,
        slices: ch.slices.map((sl) => ({ ...sl, selected_count: 0 })),
      }));

  if (matrixType === 'mcq') {
    return [
      {
        id: 'sec_1',
        name: 'Phần I: Trắc nghiệm',
        target_points: totalPoints,
        auto_distribute_mcq: autoMcq,
        chapters: buildChapters(),
      },
    ];
  }
  if (matrixType === 'essay') {
    return [
      {
        id: 'sec_1',
        name: 'Phần I: Tự luận',
        target_points: totalPoints,
        auto_distribute_mcq: autoMcq,
        chapters: buildChapters(),
      },
    ];
  }
  const p1 = Math.round(totalPoints * 0.7 * 100) / 100;
  const p2 = Math.round((totalPoints - p1) * 100) / 100;
  return [
    {
      id: 'sec_1',
      name: 'Phần I: Trắc nghiệm',
      target_points: p1,
      auto_distribute_mcq: autoMcq,
      chapters: buildChapters(),
    },
    {
      id: 'sec_2',
      name: 'Phần II: Tự luận',
      target_points: p2,
      auto_distribute_mcq: autoMcq,
      chapters: [],
    },
  ];
}

export const ExamMatrix2DBuilderModal: React.FC<{
  open: boolean;
  bankScope?: BankScope;
  courses: SimpleCourseOption[];
  lockedCourseId?: string;
  defaultCourseId: string;
  existing?: ExamBlueprintItem | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ open, bankScope = 'EXAM_BANK', courses, lockedCourseId = '', defaultCourseId, existing = null, onClose, onSaved }) => {
  const isExamVault = bankScope === 'EXAM_BANK';
  const vaultLabel = isExamVault ? 'Kho khảo thí' : 'Kho giảng dạy';
  const matrixLabel = isExamVault ? 'Ma trận đề thi' : 'Ma trận kiểm tra';
  const toast = useToast();
  const hydratedRef = useRef<string | null>(null);

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [courseId, setCourseId] = useState(existing?.course_id || defaultCourseId || courses[0]?.id || '');
  const [code, setCode] = useState(existing?.code || '');
  const [title, setTitle] = useState(existing?.title || '');
  const [durationMinutes, setDurationMinutes] = useState<number>(existing?.duration_minutes || 60);
  const [totalExamPoints, setTotalExamPoints] = useState<number>(
    existing?.matrix_config?.scale_points || existing?.total_points || 10
  );
  const [matrixType, setMatrixType] = useState<'mixed' | 'mcq' | 'essay'>(
    existing?.matrix_config?.matrix_type || 'mixed'
  );
  const [materialPolicy, setMaterialPolicy] = useState<string>(
    existing?.matrix_config?.material_policy || 'Sinh viên không được sử dụng tài liệu'
  );
  const [notes, setNotes] = useState<string>(existing?.matrix_config?.notes || existing?.description || '');
  const [autoDistributeMcq, setAutoDistributeMcq] = useState<boolean>(
    existing?.matrix_config?.auto_distribute_mcq !== false
  );
  const [sections, setSections] = useState<WizardSectionConfig[]>(() =>
    existing?.matrix_config?.sections && existing.matrix_config.sections.length > 0
      ? existing.matrix_config.sections
      : [
          { id: 'sec_1', name: 'Phần I: Trắc nghiệm', target_points: 7, auto_distribute_mcq: true, chapters: [] },
          { id: 'sec_2', name: 'Phần II: Tự luận', target_points: 3, auto_distribute_mcq: true, chapters: [] },
        ]
  );

  // Dropdown chọn nhiều chương trong Bước 3
  const [pickerSecId, setPickerSecId] = useState<string | null>(null);
  const [pendingChapterIds, setPendingChapterIds] = useState<Record<string, string[]>>({});
  const [validation, setValidation] = useState<ExamBlueprintValidationResult | null>(null);
  const [validating, setValidating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const inventoryReq = useAsync(
    () => (open && courseId ? masterApi.getExamBankInventory(courseId, bankScope) : Promise.resolve(null)),
    [open, courseId, bankScope]
  );
  const inventory = inventoryReq.data;
  const availableChapters: AvailableChapterSlice[] = inventory?.chapter_slices || [];

  const selectedCourseObj = useMemo(
    () => courses.find((c) => c.id === courseId) || null,
    [courses, courseId]
  );

  // Đồng bộ tên mặc định khi mới mở
  useEffect(() => {
    if (!open) {
      hydratedRef.current = null;
      return;
    }
    setStep(1);
    setErr(null);
    setValidation(null);
    if (!existing) {
      const targetCid = defaultCourseId || courseId || courses[0]?.id || '';
      if (targetCid !== courseId) setCourseId(targetCid);
      const crs = courses.find((c) => c.id === targetCid);
      if (crs && !title.trim()) {
        setTitle(`Ma trận đề thi - ${crs.title}`);
      }
    }
  }, [open]);

  // Nạp lát cắt kho tồn kho vào Bước 3 (hoặc hợp nhất vào ma trận đang sửa)
  useEffect(() => {
    if (!open || !inventory) return;
    if (existing) {
      if (hydratedRef.current === existing.id) return;
      hydratedRef.current = existing.id;
      const savedSections = existing.matrix_config?.sections;
      if (Array.isArray(savedSections) && savedSections.length > 0) {
        const merged = savedSections.map((sec, sIdx) => ({
          ...sec,
          chapters: (sec.chapters || []).map((ch, cIdx) => {
            const availCh = availableChapters.find((ac) => ac.chapter_id === ch.chapter_id);
            const availSlices = availCh?.slices || [];
            const combined: WizardSliceConfig[] = availSlices.map((asl) => {
              const matched = (ch.slices || []).find((s) => s.slice_key === asl.slice_key);
              return { ...asl, selected_count: matched?.selected_count || 0 };
            });
            for (const sl of ch.slices || []) {
              if (!combined.some((c) => c.slice_key === sl.slice_key)) {
                combined.push({ ...sl, available_count: Math.max(sl.available_count || 0, sl.selected_count || 0) });
              }
            }
            return {
              ...ch,
              id: ch.id || `wch_${sIdx}_${cIdx}`,
              slices: combined,
            };
          }),
        }));
        setSections(merged);
      }
      return;
    }

    if (hydratedRef.current === `new_${courseId}`) return;
    hydratedRef.current = `new_${courseId}`;
    setSections((prev) => {
      const hasChapters = prev.some((s) => s.chapters.length > 0);
      if (hasChapters) return prev;
      return makeDefaultSections(matrixType, totalExamPoints, autoDistributeMcq, availableChapters);
    });
  }, [open, inventory, existing, courseId]);

  const handleCourseChange = (newCid: string) => {
    setCourseId(newCid);
    hydratedRef.current = null;
    const crs = courses.find((c) => c.id === newCid);
    if (crs && !existing) {
      setTitle(`Ma trận đề thi - ${crs.title}`);
    }
    setSections((prev) => prev.map((s) => ({ ...s, chapters: [] })));
    setValidation(null);
  };

  const handleMatrixTypeChange = (nextType: 'mixed' | 'mcq' | 'essay') => {
    setMatrixType(nextType);
    const hasSelected = sections.some((s) => s.chapters.some((c) => c.slices.some((sl) => sl.selected_count > 0)));
    if (!hasSelected) {
      setSections(makeDefaultSections(nextType, totalExamPoints, autoDistributeMcq, availableChapters));
    }
  };

  // Tính toán điểm từng Phần & Toàn Ma trận
  const sectionStats = useMemo(() => {
    return sections.map((sec) => {
      let totalQuestions = 0;
      let essayCount = 0;
      let mcqCount = 0;
      let essayFixedPoints = 0;
      let mcqDefaultPoints = 0;

      for (const ch of sec.chapters) {
        for (const sl of ch.slices) {
          const cnt = sl.selected_count || 0;
          if (cnt <= 0) continue;
          totalQuestions += cnt;
          if (isEssayFormat(sl.question_type, sl.question_format)) {
            essayCount += cnt;
            essayFixedPoints += cnt * (sl.default_score || 1);
          } else {
            mcqCount += cnt;
            mcqDefaultPoints += cnt * (sl.default_score || 0.25);
          }
        }
      }

      essayFixedPoints = Math.round(essayFixedPoints * 100) / 100;
      mcqDefaultPoints = Math.round(mcqDefaultPoints * 100) / 100;

      const remainingForMcq = Math.max(0, Math.round((sec.target_points - essayFixedPoints) * 100) / 100);
      const exactMcqPoint = mcqCount > 0 ? remainingForMcq / mcqCount : 0;
      const roundedMcqPoint = Math.round(exactMcqPoint * 100) / 100;
      const mode2McqPoints = Math.round(roundedMcqPoint * mcqCount * 100) / 100;
      const calculatedTotalPoints = sec.auto_distribute_mcq
        ? Math.round((essayFixedPoints + mode2McqPoints) * 100) / 100
        : Math.round((essayFixedPoints + mcqDefaultPoints) * 100) / 100;
      const calculatedMcqPointPerQ = sec.auto_distribute_mcq
        ? roundedMcqPoint
        : mcqCount > 0
          ? Math.round((mcqDefaultPoints / mcqCount) * 100) / 100
          : 0;
      const isSectionPointsBalanced = Math.abs(calculatedTotalPoints - sec.target_points) < 0.02;

      return {
        secId: sec.id,
        name: sec.name,
        targetPoints: sec.target_points,
        totalQuestions,
        essayCount,
        mcqCount,
        essayFixedPoints,
        mcqPoints: sec.auto_distribute_mcq ? mode2McqPoints : mcqDefaultPoints,
        calculatedTotalPoints,
        calculatedMcqPointPerQ,
        remainingForMcq,
        isSectionPointsBalanced,
      };
    });
  }, [sections]);

  const totalAllocatedTargetPoints = Math.round(sections.reduce((s, sec) => s + (sec.target_points || 0), 0) * 100) / 100;
  const grandTotalQuestions = sectionStats.reduce((s, st) => s + st.totalQuestions, 0);
  const grandTotalCalculatedPoints = Math.round(sectionStats.reduce((s, st) => s + st.calculatedTotalPoints, 0) * 100) / 100;

  const isStep2TargetBalanced = Math.abs(totalAllocatedTargetPoints - totalExamPoints) < 0.02;
  const isGrandPointsBalanced = Math.abs(grandTotalCalculatedPoints - totalExamPoints) < 0.02;
  const isAllSectionsBalanced = sectionStats.every((st) => st.isSectionPointsBalanced);
  const isStep3ReadyForStep4 = isGrandPointsBalanced && isAllSectionsBalanced && grandTotalQuestions > 0;

  const handleAddSection = (presetName?: string, presetPoints?: number) => {
    const idx = sections.length + 1;
    setSections((prev) => [
      ...prev,
      {
        id: `sec_${Date.now()}_${idx}`,
        name: presetName || `Phần ${idx}: Nội dung bổ sung`,
        target_points: presetPoints ?? 2,
        auto_distribute_mcq: autoDistributeMcq,
        chapters: [],
      },
    ]);
  };

  const togglePendingChapter = (secId: string, chId: string) => {
    setPendingChapterIds((prev) => {
      const cur = prev[secId] || [];
      return {
        ...prev,
        [secId]: cur.includes(chId) ? cur.filter((id) => id !== chId) : [...cur, chId],
      };
    });
  };

  const addSelectedChaptersToSection = (secId: string) => {
    const ids = pendingChapterIds[secId] || [];
    if (ids.length === 0) return;
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.id !== secId) return sec;
        const toAdd: WizardChapterConfig[] = [];
        for (const chId of ids) {
          if (sec.chapters.some((c) => c.chapter_id === chId)) continue;
          const avail = availableChapters.find((c) => c.chapter_id === chId);
          if (!avail) continue;
          toAdd.push({
            id: `wch_${Date.now()}_${chId}`,
            chapter_id: avail.chapter_id,
            chapter_name: avail.chapter_name,
            topic_id: avail.topic_id,
            slices: avail.slices.map((sl) => ({ ...sl, selected_count: 0 })),
          });
        }
        return { ...sec, chapters: [...sec.chapters, ...toAdd] };
      })
    );
    setPendingChapterIds((prev) => ({ ...prev, [secId]: [] }));
    setPickerSecId(null);
  };

  const removeChapterFromSection = (secId: string, wchId: string) => {
    setSections((prev) =>
      prev.map((sec) => (sec.id === secId ? { ...sec, chapters: sec.chapters.filter((c) => c.id !== wchId) } : sec))
    );
  };

  const updateSliceCount = (secId: string, wchId: string, sliceKey: string, count: number) => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.id !== secId) return sec;
        return {
          ...sec,
          chapters: sec.chapters.map((ch) => {
            if (ch.id !== wchId) return ch;
            return {
              ...ch,
              slices: ch.slices.map((sl) =>
                sl.slice_key === sliceKey
                  ? { ...sl, selected_count: Math.max(0, Math.min(count, sl.available_count)) }
                  : sl
              ),
            };
          }),
        };
      })
    );
    setValidation(null);
  };

  const buildMatrixConfigPayload = () => ({
    mode: 'SECTIONS_SLICES' as const,
    scale_points: totalExamPoints,
    matrix_type: matrixType,
    material_policy: materialPolicy,
    notes: notes.trim(),
    auto_distribute_mcq: autoDistributeMcq,
    sections: sections.map((sec) => ({
      ...sec,
      chapters: sec.chapters.map((ch) => ({
        ...ch,
        slices: ch.slices.filter((sl) => sl.selected_count > 0),
      })).filter((ch) => ch.slices.length > 0),
    })),
  });

  const runServerValidate = async () => {
    if (!courseId) return null;
    setValidating(true);
    setErr(null);
    try {
      const res = await masterApi.validateExamBlueprint({
        course_id: courseId,
        bank_scope: bankScope,
        title: title.trim() || matrixLabel,
        duration_minutes: durationMinutes,
        matrix_config: buildMatrixConfigPayload(),
      });
      setValidation(res);
      return res;
    } catch (e) {
      setErr(errMsg(e));
      return null;
    } finally {
      setValidating(false);
    }
  };

  const handleSave = async (submitReview: boolean) => {
    setErr(null);
    if (!courseId || !title.trim()) {
      setErr('Vui lòng chọn môn học và nhập tên ma trận đề thi.');
      return;
    }
    if (grandTotalQuestions === 0) {
      setErr('Vui lòng chọn ít nhất 1 câu hỏi trong Bước 3.');
      return;
    }
    setSaving(true);
    try {
      const val = await runServerValidate();
      if (val && !val.is_valid) {
        setErr(
          val.errors[0] ||
            `${vaultLabel} chưa đủ câu hỏi${isExamVault ? ' Chính thức' : ''} theo các lát cắt đã chọn.`
        );
        setSaving(false);
        return;
      }

      const matrixConfig = buildMatrixConfigPayload();
      let savedBp: ExamBlueprintItem;
      if (existing) {
        savedBp = await masterApi.updateExamBlueprint(existing.id, {
          title: title.trim(),
          description: notes.trim(),
          duration_minutes: durationMinutes,
          matrix_config: matrixConfig,
        });
      } else {
        savedBp = await masterApi.createExamBlueprint({
          course_id: courseId,
          bank_scope: bankScope,
          code: code.trim() || undefined,
          title: title.trim(),
          description: notes.trim(),
          duration_minutes: durationMinutes,
          matrix_config: matrixConfig,
        });
      }

      if (submitReview && savedBp.asset_id) {
        await masterApi.transitionAssetWorkflow(savedBp.asset_id, {
          action: 'SUBMIT_REVIEW',
          comment: `Gửi thẩm định ${matrixLabel.toLowerCase()} từ Wizard`,
        });
      }

      toast({
        title: submitReview
          ? 'Đã lưu Ma trận & Gửi thẩm định thành công'
          : existing
            ? `Đã cập nhật ${matrixLabel}`
            : `Đã lưu bản nháp ${matrixLabel}`,
        tone: 'success',
      });
      onSaved();
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const goStep = (targetStep: 1 | 2 | 3 | 4) => {
    setErr(null);
    if (targetStep === 3 && !isStep2TargetBalanced) {
      setErr(`Tổng điểm phân bổ các mục (${totalAllocatedTargetPoints}đ) phải khớp ${totalExamPoints}đ trước khi sang Bước 3.`);
      return;
    }
    if (targetStep === 4 && !isStep3ReadyForStep4) {
      setErr('Tổng điểm thực tính phải khớp tổng điểm đề và các mục đều cân bằng điểm trước khi xác nhận.');
      return;
    }
    setStep(targetStep);
    if (targetStep === 4) {
      void runServerValidate();
    }
  };

  if (!open) return null;

  return (
    <Modal
      onClose={onClose}
      width={1080}
      titleBadge={<Badge kind="bankScope" value={bankScope} />}
      title={existing ? `Chỉnh sửa ${matrixLabel}` : `Khởi tạo ${matrixLabel}`}
      footer={
        <div className="em-wizard-modal-footer">
          {step > 1 ? (
            <Btn variant="secondary" onClick={() => setStep((step - 1) as 1 | 2 | 3)}>
              ← Quay lại Bước {step - 1}
            </Btn>
          ) : (
            <Btn variant="ghost" onClick={onClose}>Đóng</Btn>
          )}

          <div className="t-actions" style={{ flexWrap: 'wrap' }}>
            {step === 1 && (
              <Btn variant="primary" onClick={() => goStep(2)}>
                Tiếp tục: Cấu trúc mục (Bước 2) →
              </Btn>
            )}
            {step === 2 && (
              <Btn variant="primary" disabled={!isStep2TargetBalanced} onClick={() => goStep(3)}>
                Tiếp tục: Thêm chương &amp; Lát cắt (Bước 3) →
              </Btn>
            )}
            {step === 3 && (
              <Btn variant="primary" disabled={!isStep3ReadyForStep4} onClick={() => goStep(4)}>
                Tiếp tục: Tính điểm &amp; Xác nhận (Bước 4) →
              </Btn>
            )}
            {step === 4 && (
              <>
                <Btn variant="secondary" loading={validating} onClick={() => void runServerValidate()}>
                  Kiểm tra tồn kho
                </Btn>
                <Btn variant="secondary" loading={saving} disabled={grandTotalQuestions === 0} onClick={() => void handleSave(false)}>
                  {existing ? 'Lưu thay đổi' : 'Lưu bản nháp'}
                </Btn>
                {(!existing || existing.workflow_status === 'DRAFT') && (
                  <Btn variant="primary" loading={saving} disabled={grandTotalQuestions === 0} onClick={() => void handleSave(true)}>
                    Lưu &amp; Gửi thẩm định
                  </Btn>
                )}
              </>
            )}
          </div>
        </div>
      }
    >
      <div className="t-stack" style={{ gap: 16 }}>
        {/* Sticky 4-step stepper + realtime progress line */}
        <div className="em-wizard-top-sticky">
          <div className="em-wizard-stepper" role="tablist" aria-label="Các bước khởi tạo ma trận đề thi">
            {[
              { id: 1 as const, label: '1. Chọn môn & Điểm' },
              { id: 2 as const, label: '2. Cấu trúc mục' },
              { id: 3 as const, label: '3. Thêm chương & Lát cắt' },
              { id: 4 as const, label: '4. Tính điểm & Xác nhận' },
            ].map((st) => {
              const isActive = step === st.id;
              const isCompleted = step > st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`em-wizard-step-btn ${isActive ? 'is-active' : ''} ${isCompleted ? 'is-done' : ''}`}
                  onClick={() => goStep(st.id)}
                >
                  <span>{isCompleted ? '✓ ' : ''}{st.label}</span>
                </button>
              );
            })}
          </div>

          <div className="em-wizard-meta-bar">
            <span>
              Môn: <strong>{selectedCourseObj ? `${selectedCourseObj.code} · ${selectedCourseObj.title}` : 'Chưa chọn'}</strong>
              {' • '}Thời gian: <strong className="tabular-nums">{durationMinutes} phút</strong>
            </span>
            <span className="tabular-nums">
              Tổng câu: <strong>{grandTotalQuestions}</strong>
              {' • '}Điểm tích lũy:{' '}
              <strong className={isGrandPointsBalanced ? 'em-text-ok' : 'em-text-warn'}>
                {grandTotalCalculatedPoints} / {totalExamPoints}đ
              </strong>
            </span>
          </div>
        </div>

        {err && (
          <div className="m-semantic-notice" data-tone="danger">
            {err}
          </div>
        )}

        {/* BƯỚC 1: CHỌN MÔN HỌC & THIẾT LẬP CHUNG */}
        {step === 1 && (
          <div className="t-stack" style={{ gap: 14 }}>
            <CurriculumLocationCard
              courses={courses}
              courseId={courseId}
              hideCourseSelect={Boolean(lockedCourseId || existing)}
              courseOnly
              onChange={(next) => handleCourseChange(next.courseId)}
            />
            <div className="t-form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
              <Field label="Thời lượng làm bài (phút) *">
                <input
                  type="number"
                  className="t-input tabular-nums"
                  min={5}
                  max={300}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Math.max(5, Math.min(300, Number(e.target.value) || 60)))}
                />
              </Field>
              <Field label="Tổng điểm toàn bài *">
                <input
                  type="number"
                  step="0.5"
                  min={1}
                  max={100}
                  className="t-input tabular-nums"
                  value={totalExamPoints}
                  onChange={(e) => setTotalExamPoints(Math.max(1, Number(e.target.value) || 10))}
                />
              </Field>
            </div>

            <div className="t-form-grid">
              <Field label={`Tên ${matrixLabel} *`}>
                <input
                  className="t-input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={`VD: ${matrixLabel} Giữa kỳ`}
                />
              </Field>
              <Field label="Mã Ma trận (tùy chọn)">
                <input
                  className="t-input"
                  value={code}
                  disabled={Boolean(existing)}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Tự sinh nếu để trống (VD: MT-GK-01)"
                />
              </Field>
            </div>

            <div className="em-wizard-box">
              <div className="t-small" style={{ fontWeight: 700, marginBottom: 8 }}>
                Loại ma trận đề thi
              </div>
              <div className="em-wizard-radio-grid">
                {[
                  { value: 'mixed' as const, title: 'Hỗn hợp (Mặc định)', desc: 'Kết hợp Phần I Trắc nghiệm & Phần II Tự luận' },
                  { value: 'mcq' as const, title: 'Trắc nghiệm', desc: '100% câu hỏi trắc nghiệm khách quan' },
                  { value: 'essay' as const, title: 'Tự luận', desc: 'Đề thi tự luận 100%' },
                ].map((opt) => (
                  <label key={opt.value} className={`em-wizard-radio-card ${matrixType === opt.value ? 'is-selected' : ''}`}>
                    <input
                      type="radio"
                      name="em_matrix_type"
                      checked={matrixType === opt.value}
                      onChange={() => handleMatrixTypeChange(opt.value)}
                    />
                    <div>
                      <div className="t-small" style={{ fontWeight: 700 }}>{opt.title}</div>
                      <div className="t-small t-muted">{opt.desc}</div>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            <div className="em-wizard-box">
              <div className="t-small" style={{ fontWeight: 700, marginBottom: 8 }}>
                Quy định sử dụng tài liệu &amp; Ghi chú
              </div>
              <div className="em-wizard-radio-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
                {['Sinh viên không được sử dụng tài liệu', 'Sinh viên được sử dụng tài liệu'].map((policy) => (
                  <label key={policy} className={`em-wizard-radio-card ${materialPolicy === policy ? 'is-selected' : ''}`}>
                    <input
                      type="radio"
                      name="em_material_policy"
                      checked={materialPolicy === policy}
                      onChange={() => setMaterialPolicy(policy)}
                    />
                    <span className="t-small" style={{ fontWeight: 600 }}>{policy}</span>
                  </label>
                ))}
              </div>
              <div style={{ marginTop: 10 }}>
                <textarea
                  className="t-input"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ghi chú hướng dẫn giám thị / sinh viên (nếu có)…"
                />
              </div>
            </div>

            <div className="em-wizard-box">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
                <span className="t-small" style={{ fontWeight: 700 }}>
                  {isExamVault
                    ? `Tồn kho câu hỏi Chính thức trong ${vaultLabel}`
                    : `Tồn kho câu hỏi khả dụng trong ${vaultLabel}`}
                </span>
                {inventory && (
                  <span className="t-small t-muted tabular-nums">
                    {isExamVault
                      ? `${inventory.total_official} câu Chính thức / ${inventory.total_all} tổng câu`
                      : `${inventory.total_all} câu hỏi trong kho`}
                  </span>
                )}
              </div>
              {inventoryReq.loading && <Loading rows={2} />}
              {!inventoryReq.loading && inventory && (
                <>
                  {isExamVault && Number(inventory.total_unofficial || 0) > 0 && (
                    <div className="m-semantic-notice" data-tone="info" style={{ padding: 10, marginBottom: 8 }}>
                      Có <strong>{inventory.total_unofficial}</strong> câu hỏi trong {vaultLabel} chưa đạt trạng thái <strong>Chính thức</strong> nên không được tính vào tồn kho sinh đề.
                    </div>
                  )}
                  <div className="em-wizard-ch-preview-grid">
                    {availableChapters.map((ch) => (
                      <div key={ch.chapter_id} className="em-wizard-ch-preview">
                        <div className="t-small" style={{ fontWeight: 700 }}>{ch.chapter_name}</div>
                        <div className="t-small t-muted tabular-nums">
                          {ch.total_questions} câu {isExamVault ? 'Chính thức' : 'khả dụng'} · {ch.slices.length} lát cắt
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* BƯỚC 2: CẤU TRÚC MỤC & RÀNG BUỘC TỔNG ĐIỂM */}
        {step === 2 && (
          <div className="t-stack" style={{ gap: 14 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="t-small t-muted" style={{ fontWeight: 600 }}>Thêm nhanh mục:</span>
              <Btn small variant="secondary" onClick={() => handleAddSection('Phần I: Trắc nghiệm', 7)} icon={<IconPlus size={14} />}>Trắc nghiệm (7đ)</Btn>
              <Btn small variant="secondary" onClick={() => handleAddSection('Phần II: Tự luận', 3)} icon={<IconPlus size={14} />}>Tự luận (3đ)</Btn>
              <Btn small variant="secondary" onClick={() => handleAddSection('Phần: Tổng hợp', 5)} icon={<IconPlus size={14} />}>Tổng hợp (5đ)</Btn>
              <div style={{ marginLeft: 'auto' }}>
                <Btn small variant="primary" onClick={() => handleAddSection()} icon={<IconPlus size={14} />}>Thêm mục mới</Btn>
              </div>
            </div>

            <div className="t-stack" style={{ gap: 10 }}>
              {sections.map((sec, idx) => (
                <div key={sec.id} className="em-wizard-box" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className="edu-code tabular-nums">Mục {idx + 1}</span>
                  <input
                    className="t-input"
                    style={{ flex: '1 1 220px' }}
                    value={sec.name}
                    onChange={(e) =>
                      setSections((prev) => prev.map((s) => (s.id === sec.id ? { ...s, name: e.target.value } : s)))
                    }
                    placeholder="Tên phần thi (VD: Phần I: Trắc nghiệm)"
                  />
                  <label className="em-check-label">
                    <span className="t-small">Điểm phân bổ:</span>
                    <input
                      type="number"
                      step="0.25"
                      min={0}
                      max={100}
                      className="t-input tabular-nums"
                      style={{ width: 90 }}
                      value={sec.target_points}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        setSections((prev) => prev.map((s) => (s.id === sec.id ? { ...s, target_points: val } : s)));
                      }}
                    />
                  </label>
                  <Btn
                    small
                    variant="ghost"
                    disabled={sections.length <= 1}
                    onClick={() => setSections((prev) => prev.filter((s) => s.id !== sec.id))}
                  >
                    Xóa
                  </Btn>
                </div>
              ))}
            </div>

            <div className="m-semantic-notice" data-tone={isStep2TargetBalanced ? 'success' : 'warning'}>
              Tổng điểm phân bổ các mục: <strong className="tabular-nums">{totalAllocatedTargetPoints} / {totalExamPoints} điểm</strong>
              {isStep2TargetBalanced
                ? ' — Đã khớp hoàn toàn (Sẵn sàng sang Bước 3).'
                : ` — Lệch ${Math.round((totalAllocatedTargetPoints - totalExamPoints) * 100) / 100}đ, vui lòng điều chỉnh khớp tổng điểm đề.`}
            </div>
          </div>
        )}

        {/* BƯỚC 3: THÊM CHƯƠNG & LÁT CẮT (KHỚP 100% ẢNH MẪU) */}
        {step === 3 && (
          <div className="t-stack" style={{ gap: 14 }}>
            <div className="em-wizard-autodist">
              <label className="em-check-label">
                <input
                  type="checkbox"
                  checked={autoDistributeMcq}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setAutoDistributeMcq(checked);
                    setSections((prev) => prev.map((s) => ({ ...s, auto_distribute_mcq: checked })));
                  }}
                />
                <strong>Tự động chia đều điểm trắc nghiệm (Ghi đè điểm mặc định trong kho)</strong>
              </label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {sectionStats
                  .filter((st) => st.mcqCount > 0)
                  .map((st) => (
                    <span key={st.secId} className="em-stat-pill tabular-nums" data-tone="neutral">
                      {st.name}: <strong>{st.calculatedMcqPointPerQ}đ/câu TN</strong>
                    </span>
                  ))}
              </div>
            </div>

            {sections.map((sec, sIdx) => {
              const st = sectionStats.find((x) => x.secId === sec.id);
              const unadded = availableChapters.filter(
                (ac) => !sec.chapters.some((c) => c.chapter_id === ac.chapter_id)
              );
              const pendingForSec = pendingChapterIds[sec.id] || [];
              const isPickerOpen = pickerSecId === sec.id;

              return (
                <div key={sec.id} className="em-wizard-section-card">
                  <div className="em-wizard-section-head">
                    <div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <span className="edu-code tabular-nums">Mục {sIdx + 1}</span>
                        <strong>{sec.name}</strong>
                      </div>
                      <div className="t-small t-muted tabular-nums" style={{ marginTop: 2 }}>
                        Điểm mục tiêu: <strong>{sec.target_points}đ</strong> · Đã chọn:{' '}
                        <strong>{st?.totalQuestions || 0} câu</strong> ({st?.calculatedTotalPoints || 0}đ)
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', position: 'relative' }}>
                      <Btn
                        small
                        variant="secondary"
                        disabled={unadded.length === 0}
                        onClick={() => setPickerSecId(isPickerOpen ? null : sec.id)}
                      >
                        {unadded.length === 0
                          ? 'Đã thêm hết chương'
                          : pendingForSec.length > 0
                            ? `Đã chọn ${pendingForSec.length} chương`
                            : '-- Chọn Chương để thêm --'}
                      </Btn>
                      {pendingForSec.length > 0 && (
                        <Btn small variant="primary" onClick={() => addSelectedChaptersToSection(sec.id)} icon={<IconPlus size={14} />}>
                          Thêm ({pendingForSec.length})
                        </Btn>
                      )}

                      {isPickerOpen && (
                        <div className="em-wizard-ch-popover">
                          <label className="em-wizard-ch-pop-all">
                            <input
                              type="checkbox"
                              checked={unadded.length > 0 && unadded.every((c) => pendingForSec.includes(c.chapter_id))}
                              onChange={() => {
                                const allChecked = unadded.every((c) => pendingForSec.includes(c.chapter_id));
                                setPendingChapterIds((prev) => ({
                                  ...prev,
                                  [sec.id]: allChecked ? [] : unadded.map((c) => c.chapter_id),
                                }));
                              }}
                            />
                            <span>Chọn tất cả ({unadded.length} chương)</span>
                          </label>
                          <div className="em-wizard-ch-pop-list">
                            {unadded.map((ac) => (
                              <label key={ac.chapter_id} className="em-wizard-ch-pop-item">
                                <input
                                  type="checkbox"
                                  checked={pendingForSec.includes(ac.chapter_id)}
                                  onChange={() => togglePendingChapter(sec.id, ac.chapter_id)}
                                />
                                <span style={{ flex: 1 }}>
                                  <strong>{ac.chapter_name}</strong>
                                  <span className="t-small t-muted"> ({ac.total_questions} câu Chính thức)</span>
                                </span>
                              </label>
                            ))}
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 8 }}>
                            <Btn small variant="ghost" onClick={() => setPickerSecId(null)}>Đóng</Btn>
                            <Btn small variant="primary" disabled={pendingForSec.length === 0} onClick={() => addSelectedChaptersToSection(sec.id)}>
                              Thêm chương
                            </Btn>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {sec.chapters.length === 0 ? (
                    <div className="t-small t-muted" style={{ padding: 20, textAlign: 'center' }}>
                      Chưa có chương nào trong mục này. Nhấn "-- Chọn Chương để thêm --" ở góc phải để thêm chương &amp; lát cắt.
                    </div>
                  ) : (
                    <div className="em-wizard-table-wrap">
                      <table className="em-wizard-table">
                        <thead>
                          <tr>
                            <th style={{ width: 52, textAlign: 'right' }}>STT</th>
                            <th>Nội dung / Chương</th>
                            <th style={{ width: 170 }}>Loại câu hỏi</th>
                            <th style={{ width: 110, textAlign: 'left' }}>Độ khó</th>
                            <th style={{ width: 96, textAlign: 'right' }}>Mức điểm</th>
                            <th style={{ width: 150, textAlign: 'right' }}>Số câu chọn / Kho</th>
                            <th style={{ width: 70, textAlign: 'left' }}>Đơn vị</th>
                            <th style={{ width: 56, textAlign: 'right' }}>Xóa</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sec.chapters.map((chSec, chIdx) => {
                            const chTotalSelected = chSec.slices.reduce((s, sl) => s + (sl.selected_count || 0), 0);
                            return (
                              <React.Fragment key={chSec.id}>
                                <tr className="em-wizard-ch-row">
                                  <td className="tabular-nums" style={{ textAlign: 'right' }}>{chIdx + 1}</td>
                                  <td colSpan={4}>
                                    <span className="em-wizard-ch-title">
                                      {sec.name} --- {chSec.chapter_name}
                                    </span>
                                  </td>
                                  <td className="tabular-nums" style={{ textAlign: 'right', fontWeight: 700 }}>
                                    {chTotalSelected}
                                  </td>
                                  <td style={{ textAlign: 'left' }}>Câu</td>
                                  <td style={{ textAlign: 'right' }}>
                                    <button
                                      type="button"
                                      className="em-qact-icon em-qact-icon--danger"
                                      onClick={() => removeChapterFromSection(sec.id, chSec.id)}
                                      title="Xóa chương này khỏi mục"
                                      aria-label="Xóa chương"
                                    >
                                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                                        <path d="M3 6h18" />
                                        <path d="M8 6V4h8v2" />
                                        <path d="M19 6l-1 14H6L5 6" />
                                      </svg>
                                    </button>
                                  </td>
                                </tr>

                                {chSec.slices.length === 0 ? (
                                  <tr>
                                    <td />
                                    <td colSpan={7} className="t-small t-muted" style={{ fontStyle: 'italic' }}>
                                      Chương này chưa có câu hỏi{isExamVault ? ' Chính thức' : ''} nào trong {vaultLabel}.
                                    </td>
                                  </tr>
                                ) : (
                                  chSec.slices
                                    .slice()
                                    .sort((a, b) => (DIFF_ORDER[a.difficulty] || 9) - (DIFF_ORDER[b.difficulty] || 9))
                                    .map((sl) => {
                                      const effPoint =
                                        sec.auto_distribute_mcq && !isEssayFormat(sl.question_type, sl.question_format) && st && st.mcqCount > 0
                                          ? st.calculatedMcqPointPerQ
                                          : sl.default_score;
                                      return (
                                        <tr key={sl.slice_key} className="em-wizard-slice-row">
                                          <td />
                                          <td />
                                          <td>
                                            <span className="em-slice-chip">{sl.type_label || label('questionType', sl.question_type)}</span>
                                          </td>
                                          <td style={{ textAlign: 'left' }}>
                                            <span className="em-diff-dot" data-level={sl.difficulty}>
                                              {sl.difficulty_label || label('difficulty', sl.difficulty)}
                                            </span>
                                          </td>
                                          <td style={{ textAlign: 'right' }}>
                                            <span className="em-slice-score tabular-nums">
                                              {Number(effPoint).toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </span>
                                          </td>
                                          <td style={{ textAlign: 'right' }}>
                                            <div className="em-slice-picker" style={{ justifyContent: 'flex-end' }}>
                                              <UiSelect
                                                className="em-slice-select tabular-nums"
                                                aria-label={`Chọn số câu ${sl.type_label} mức ${sl.difficulty_label}`}
                                                value={sl.selected_count || 0}
                                                onChange={(e) =>
                                                  updateSliceCount(sec.id, chSec.id, sl.slice_key, Number(e.target.value) || 0)
                                                }
                                              >
                                                {Array.from({ length: sl.available_count + 1 }, (_, n) => (
                                                  <option key={n} value={n}>{n}</option>
                                                ))}
                                              </UiSelect>
                                              <span className="t-small tabular-nums">/ {sl.available_count}</span>
                                            </div>
                                          </td>
                                          <td style={{ textAlign: 'left' }}>{sl.unit_label || 'Câu'}</td>
                                          <td />
                                        </tr>
                                      );
                                    })
                                )}
                              </React.Fragment>
                            );
                          })}
                          <tr className="em-wizard-sec-total-row">
                            <td colSpan={5}>
                              Tổng cộng ({sec.name}) — Điểm mục tiêu: <span className="tabular-nums">{sec.target_points}đ</span> · Thực tính:{' '}
                              <span className="tabular-nums">{st?.calculatedTotalPoints || 0}đ</span>
                            </td>
                            <td className="tabular-nums" style={{ textAlign: 'right' }}>
                              {st?.totalQuestions || 0}
                            </td>
                            <td style={{ textAlign: 'left' }}>Câu</td>
                            <td />
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Thanh Tiến độ Điểm Lũy Kế Toàn Ma Trận ghim dưới */}
            <div className={`em-wizard-sticky-footer ${isStep3ReadyForStep4 ? 'is-ready' : 'is-pending'}`}>
              <div className="em-wizard-sticky-footer__top">
                <strong className="tabular-nums">
                  TIẾN ĐỘ ĐIỂM LŨY KẾ TOÀN MA TRẬN: {grandTotalCalculatedPoints} / {totalExamPoints} ĐIỂM ({grandTotalQuestions} CÂU)
                </strong>
                <span className="t-small tabular-nums" style={{ fontWeight: 700 }}>
                  {isStep3ReadyForStep4
                    ? '✓ Đã khớp chuẩn xác toàn bộ các mục và toàn bài'
                    : `Chưa cân bằng điểm (Lệch ${Math.round((grandTotalCalculatedPoints - totalExamPoints) * 100) / 100}đ) hoặc có mục chưa khớp điểm!`}
                </span>
              </div>
              <div className="em-wizard-sticky-footer__chips">
                {sectionStats.map((st) => {
                  const delta = Math.round((st.calculatedTotalPoints - st.targetPoints) * 100) / 100;
                  return (
                    <div key={st.secId} className={`em-wizard-sec-chip ${st.isSectionPointsBalanced ? 'is-ok' : 'is-warn'}`}>
                      <span>{st.name}</span>
                      <strong className="tabular-nums">
                        {st.calculatedTotalPoints} / {st.targetPoints}đ
                        {st.isSectionPointsBalanced ? ' ✓' : ` (${delta > 0 ? '+' : ''}${delta}đ)`}
                      </strong>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* BƯỚC 4: BẢNG TỔNG KẾT & ĐỐI SOÁT */}
        {step === 4 && (
          <div className="t-stack" style={{ gap: 14 }}>
            <div className="em-wizard-box">
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                <strong className="t-small" style={{ textTransform: 'uppercase' }}>
                  Bảng Tổng kết và Đối soát toàn Ma trận
                </strong>
                <span className="t-code-plain tabular-nums">{materialPolicy}</span>
              </div>

              <div className="t-table-wrap">
                <table className="t-table">
                  <thead>
                    <tr>
                      <th>Phần thi</th>
                      <th className="num">Câu tự luận</th>
                      <th className="num">Câu trắc nghiệm</th>
                      <th className="num">Tổng câu</th>
                      <th className="num">Điểm mục tiêu</th>
                      <th className="num">Điểm thực tính</th>
                      <th>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sectionStats.map((st) => (
                      <tr key={st.secId}>
                        <td><strong>{st.name}</strong></td>
                        <td className="num tabular-nums">{st.essayCount}</td>
                        <td className="num tabular-nums">{st.mcqCount}</td>
                        <td className="num tabular-nums"><strong>{st.totalQuestions}</strong></td>
                        <td className="num tabular-nums">{Number(st.targetPoints).toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td className="num tabular-nums"><strong>{Number(st.calculatedTotalPoints).toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></td>
                        <td>
                          {st.isSectionPointsBalanced ? (
                            <Tone tone="success">Khớp</Tone>
                          ) : (
                            <Tone tone="warning">Lệch điểm</Tone>
                          )}
                        </td>
                      </tr>
                    ))}
                    <tr>
                      <td><strong>Toàn bài thi ({durationMinutes} phút)</strong></td>
                      <td className="num tabular-nums">{sectionStats.reduce((s, x) => s + x.essayCount, 0)}</td>
                      <td className="num tabular-nums">{sectionStats.reduce((s, x) => s + x.mcqCount, 0)}</td>
                      <td className="num tabular-nums"><strong>{grandTotalQuestions}</strong></td>
                      <td className="num tabular-nums"><strong>{Number(totalExamPoints).toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></td>
                      <td className="num tabular-nums"><strong>{Number(grandTotalCalculatedPoints).toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></td>
                      <td>
                        <Tone tone={isGrandPointsBalanced ? 'success' : 'warning'}>
                          {isGrandPointsBalanced ? 'Chuẩn' : 'Cần cân bằng'}
                        </Tone>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {validation && (
              <div className="m-semantic-notice" data-tone={validation.is_valid ? 'success' : 'danger'}>
                {validation.is_valid ? (
                  <div>
                    <strong>{vaultLabel} đạt 100% điều kiện sinh đề!</strong> ({validation.total_questions} câu{isExamVault ? ' Chính thức' : ''} · {validation.total_points}đ)
                  </div>
                ) : (
                  <div>
                    <strong>Phát hiện lát cắt chưa đủ câu hỏi Chính thức:</strong>
                    <ul style={{ margin: '6px 0 0 18px' }}>
                      {validation.errors.map((e, i) => <li key={i}>{e}</li>)}
                    </ul>
                  </div>
                )}
                {validation.warnings.length > 0 && (
                  <ul style={{ margin: '6px 0 0 18px' }}>
                    {validation.warnings.map((w, i) => <li key={i}>{w}</li>)}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};

export const ExamMatrixDetailModal: React.FC<{
  blueprint: ExamBlueprintItem | null;
  onClose: () => void;
  onPreview?: (bp: ExamBlueprintItem) => void;
  onEdit?: (bp: ExamBlueprintItem) => void;
}> = ({ blueprint, onClose, onPreview, onEdit }) => {
  if (!blueprint) return null;

  const sections = blueprint.matrix_config?.sections || [];

  return (
    <Modal
      onClose={onClose}
      width={920}
      titleBadge={<Badge kind="bankScope" value={blueprint.bank_scope || 'EXAM_BANK'} />}
      title={`${blueprint.code} — ${blueprint.title}`}
      footer={
        <div className="t-actions" style={{ justifyContent: 'space-between', width: '100%' }}>
          <Btn variant="ghost" onClick={onClose}>Đóng</Btn>
          <div className="t-actions">
            {onEdit && blueprint.workflow_status === 'DRAFT' && (
              <Btn variant="secondary" onClick={() => { onClose(); onEdit(blueprint); }}>Chỉnh sửa ma trận</Btn>
            )}
            {onPreview && (
              <Btn variant="primary" onClick={() => onPreview(blueprint)}>Sinh thử đề từ ma trận</Btn>
            )}
          </div>
        </div>
      }
    >
      <div className="t-stack">
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <Badge kind="assetWorkflow" value={blueprint.workflow_status} />
          {blueprint.matrix_config?.material_policy && (
            <span className="edu-code">{blueprint.matrix_config.material_policy}</span>
          )}
          {blueprint.description && <span className="t-small t-muted">{blueprint.description}</span>}
        </div>

        {sections.length > 0 ? (
          sections.map((sec) => (
            <div key={sec.id} className="em-wizard-section-card">
              <div className="em-wizard-section-head">
                <strong>{sec.name}</strong>
                <span className="t-small tabular-nums">Điểm mục tiêu: <strong>{sec.target_points}đ</strong></span>
              </div>
              <div className="em-wizard-table-wrap">
                <table className="em-wizard-table">
                  <thead>
                    <tr>
                      <th>Chương / Nội dung</th>
                      <th>Loại câu hỏi</th>
                      <th>Độ khó</th>
                      <th style={{ textAlign: 'right' }}>Điểm cơ sở</th>
                      <th style={{ textAlign: 'right' }}>Số câu chọn</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sec.chapters.map((ch) =>
                      ch.slices.map((sl) => (
                        <tr key={`${ch.id}_${sl.slice_key}`} className="em-wizard-slice-row">
                          <td>{ch.chapter_name}</td>
                          <td>{sl.type_label || label('questionType', sl.question_type)}</td>
                          <td>
                            <span className="em-diff-dot" data-level={sl.difficulty}>
                              {sl.difficulty_label || label('difficulty', sl.difficulty)}
                            </span>
                          </td>
                          <td className="tabular-nums" style={{ textAlign: 'right' }}>{Number(sl.default_score).toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                          <td className="tabular-nums" style={{ textAlign: 'right', fontWeight: 700 }}>{sl.selected_count}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ))
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>Nội dung / Đơn vị kiến thức</th>
                  <th>Dạng</th>
                  <th>Độ khó</th>
                  <th className="num">Số câu</th>
                  <th className="num">Điểm / câu</th>
                </tr>
              </thead>
              <tbody>
                {blueprint.rules.map((r, idx) => (
                  <tr key={idx}>
                    <td><strong>{r.row_label || r.chapter_title || r.topic_title || 'Mọi nội dung'}</strong></td>
                    <td>{r.question_format === 'ESSAY' ? 'Tự luận' : r.question_format === 'OBJECTIVE' ? 'Khách quan' : 'Mọi dạng'}</td>
                    <td>{r.difficulty ? <span className="em-diff-dot" data-level={r.difficulty}>{label('difficulty', r.difficulty)}</span> : 'Tất cả'}</td>
                    <td className="num tabular-nums"><strong>{r.question_count}</strong></td>
                    <td className="num tabular-nums">{r.points_per_question}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
};
