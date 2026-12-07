/**
 * Hộp thoại Import Câu hỏi Chuẩn hóa bằng Excel (.xlsx) & Word (.docx)
 * - Hỗ trợ tải tệp Excel (.xlsx) theo mẫu cột LMSPLUS hoặc mẫu EduMate, có tải file mẫu .xlsx.
 * - Hỗ trợ tải tệp Word (.docx) hoặc dán trực tiếp nội dung từ Word, có tải file mẫu .docx.
 * - Xem trước, chỉnh sửa độ khó / điểm từng câu và loại trùng lặp trước khi lưu Bản nháp.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BankScope,
  BankTreeCourse,
  CourseCloItem,
  QuestionDifficulty,
  masterApi,
} from '../api';
import type { LeafLessonOption } from '../pages/banks/BankWorkflowAndSharingPanels';
import { Btn, Field, Modal, UiSelect, errMsg, label, useAsync } from '../ui';
import { IconDownload, IconUpload } from './Icons';
import {
  ImportParseResult,
  ParsedImportItem,
  SAMPLE_WORD_TEXT,
  downloadDocxTemplate,
  downloadExcelTemplate,
  parseDocxFile,
  parseExcelFile,
  parseWordQuestionText,
} from './questionImportParsers';

interface QuickImportQuestionsModalProps {
  open: boolean;
  bankScope: BankScope;
  courses: BankTreeCourse[];
  lessonOptions: LeafLessonOption[];
  defaultCourseId?: string;
  defaultTopicId?: string;
  defaultChapterId?: string;
  defaultLessonId?: string;
  onClose: () => void;
  onImported: (count: number) => void;
}

type ImportMode = 'EXCEL' | 'DOCX';

export const QuickImportQuestionsModal: React.FC<QuickImportQuestionsModalProps> = ({
  open,
  bankScope,
  courses,
  lessonOptions,
  defaultCourseId = '',
  defaultTopicId = '',
  defaultChapterId = '',
  defaultLessonId = '',
  onClose,
  onImported,
}) => {
  const [mode, setMode] = useState<ImportMode>('EXCEL');
  const [wordText, setWordText] = useState(SAMPLE_WORD_TEXT);
  const [fileParseResult, setFileParseResult] = useState<ImportParseResult | null>(null);
  const [loadedFileName, setLoadedFileName] = useState('');
  const [parsingFile, setParsingFile] = useState(false);

  const [lessonId, setLessonId] = useState(defaultLessonId || lessonOptions[0]?.lessonId || '');
  const [courseId, setCourseId] = useState(defaultCourseId || courses[0]?.id || '');
  const [topicId, setTopicId] = useState(defaultTopicId);
  const [chapterId, setChapterId] = useState(defaultChapterId);
  const [cloId, setCloId] = useState('');
  const [overrides, setOverrides] = useState<
    Record<number, { difficulty?: QuestionDifficulty; points?: number; removed?: boolean }>
  >({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setLessonId(defaultLessonId || lessonOptions[0]?.lessonId || '');
      setCourseId(defaultCourseId || courses[0]?.id || '');
      setTopicId(defaultTopicId || '');
      setChapterId(defaultChapterId || '');
      setCloId('');
      setOverrides({});
      setErr(null);
    }
  }, [open, defaultLessonId, defaultCourseId, defaultTopicId, defaultChapterId, lessonOptions, courses]);

  const closReq = useAsync(
    () => (open && bankScope === 'EXAM_BANK' && courseId ? masterApi.listCourseClos(courseId) : Promise.resolve(null)),
    [open, bankScope, courseId]
  );
  const clos: CourseCloItem[] = closReq.data?.items || [];

  const activeCourseTree = useMemo(() => courses.find((c) => c.id === courseId), [courses, courseId]);
  const availableChapters = useMemo(() => {
    if (!activeCourseTree) return [];
    if (topicId) return activeCourseTree.topics.find((t) => t.id === topicId)?.chapters || [];
    return activeCourseTree.topics.flatMap((t) => t.chapters);
  }, [activeCourseTree, topicId]);

  const parsed = useMemo(() => {
    if (mode === 'EXCEL') {
      if (!fileParseResult) {
        return {
          ok: true as const,
          items: [] as ParsedImportItem[],
          errors: [] as Array<{ row: number; message: string }>,
          duplicates: 0,
          sourceNote: undefined,
        };
      }
      return { ok: true as const, ...fileParseResult };
    }
    if (fileParseResult && !wordText.trim()) {
      return { ok: true as const, ...fileParseResult };
    }
    if (fileParseResult && loadedFileName.toLowerCase().endsWith('.docx') && fileParseResult.sourceNote?.includes('bảng')) {
      return { ok: true as const, ...fileParseResult };
    }
    try {
      const res = parseWordQuestionText(wordText);
      return { ok: true as const, ...res, sourceNote: fileParseResult?.sourceNote };
    } catch (e) {
      return {
        ok: false as const,
        errorMsg: errMsg(e),
        items: [] as ParsedImportItem[],
        errors: [] as Array<{ row: number; message: string }>,
        duplicates: 0,
      };
    }
  }, [mode, wordText, fileParseResult, loadedFileName]);

  const finalItems = useMemo(
    () =>
      parsed.items
        .map((it, idx) => {
          const ov = overrides[idx];
          if (ov?.removed) return null;
          return {
            ...it,
            difficulty: ov?.difficulty || it.difficulty,
            points: ov?.points ?? it.points,
          };
        })
        .filter(Boolean) as ParsedImportItem[],
    [parsed.items, overrides]
  );

  if (!open) return null;

  const switchMode = (next: ImportMode) => {
    setMode(next);
    setOverrides({});
    setFileParseResult(null);
    setLoadedFileName('');
    setErr(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const lower = file.name.toLowerCase();
    setErr(null);
    setOverrides({});

    if (lower.endsWith('.xlsx')) {
      setParsingFile(true);
      try {
        const res = await parseExcelFile(file);
        setMode('EXCEL');
        setLoadedFileName(file.name);
        setFileParseResult(res);
      } catch (ex) {
        setErr(`Không đọc được tệp Excel "${file.name}": ${errMsg(ex)}`);
      } finally {
        setParsingFile(false);
      }
      return;
    }

    if (lower.endsWith('.docx')) {
      setParsingFile(true);
      try {
        const res = await parseDocxFile(file);
        setMode('DOCX');
        setLoadedFileName(file.name);
        if (res.mode === 'TEXT' && res.extractedText !== undefined) {
          setWordText(res.extractedText);
          setFileParseResult(res.result);
        } else {
          setFileParseResult(res.result);
        }
      } catch (ex) {
        setErr(`Không đọc được tệp Word "${file.name}": ${errMsg(ex)}`);
      } finally {
        setParsingFile(false);
      }
      return;
    }

    if (lower.endsWith('.xls') || lower.endsWith('.doc')) {
      setErr('Vui lòng lưu lại tệp theo định dạng chuẩn .xlsx (Excel) hoặc .docx (Word) trước khi tải lên.');
      return;
    }

    setErr('Định dạng không được hỗ trợ. Hệ thống chỉ hỗ trợ nhập danh sách câu hỏi từ Excel (.xlsx) và Word (.docx).');
  };

  const submit = async () => {
    if (!parsed.ok || finalItems.length === 0) return;
    setBusy(true);
    setErr(null);
    try {
      if (bankScope === 'EXAM_BANK') {
        if (!courseId) {
          setErr('Vui lòng chọn Môn học cho Kho Đề thi.');
          setBusy(false);
          return;
        }
        const res = await masterApi.importQuestionBank({
          course_id: courseId,
          topic_id: topicId || undefined,
          chapter_id: chapterId || undefined,
          clo_id: cloId || undefined,
          bank_scope: 'EXAM_BANK',
          items: finalItems as unknown as Array<Record<string, unknown>>,
        });
        onImported(res.imported_count);
      } else {
        const picked = lessonOptions.find((o) => o.lessonId === lessonId) || lessonOptions[0];
        if (!picked) {
          setErr('Chưa có bài học lá nào trong các môn học bạn được phép biên tập.');
          setBusy(false);
          return;
        }
        const res = await masterApi.importQuestionBank({
          course_id: picked.courseId,
          lesson_id: picked.lessonId,
          node_level: 'LESSON',
          bank_scope: 'TEACHING_BANK',
          items: finalItems as unknown as Array<Record<string, unknown>>,
        });
        onImported(res.imported_count);
      }
    } catch (ex) {
      setErr(errMsg(ex));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Import danh sách câu hỏi (${bankScope === 'EXAM_BANK' ? 'Kho Đề thi' : 'Kho Giảng dạy'})`}
      onClose={onClose}
      width={860}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>
            Hủy
          </Btn>
          <Btn variant="primary" loading={busy} disabled={!parsed.ok || finalItems.length === 0 || parsingFile} onClick={submit}>
            Import {finalItems.length} câu (Bản nháp)
          </Btn>
        </>
      }
    >
      <div className="t-form-grid">
        {bankScope === 'TEACHING_BANK' ? (
          <Field label="Bài học đích (nút lá cuối cùng)" required wide>
            <UiSelect className="t-input" value={lessonId} onChange={(e) => setLessonId(e.target.value)}>
              {lessonOptions.map((o) => (
                <option key={o.lessonId} value={o.lessonId}>
                  {o.courseCode} › {o.chapterTitle} › {o.lessonTitle}
                </option>
              ))}
            </UiSelect>
          </Field>
        ) : (
          <>
            <Field label="Môn học" required>
              <UiSelect
                className="t-input"
                value={courseId}
                onChange={(e) => {
                  setCourseId(e.target.value);
                  setTopicId('');
                  setChapterId('');
                  setCloId('');
                }}
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} - {c.title}
                  </option>
                ))}
              </UiSelect>
            </Field>
            <Field label="Chuẩn đầu ra CLO (tùy chọn)">
              <UiSelect className="t-input" value={cloId} onChange={(e) => setCloId(e.target.value)}>
                <option value="">Không gắn CLO</option>
                {clos.map((cl) => (
                  <option key={cl.id} value={cl.id}>
                    {cl.code} - {cl.title}
                  </option>
                ))}
              </UiSelect>
            </Field>
            <Field label="Chủ đề (tùy chọn)">
              <UiSelect
                className="t-input"
                value={topicId}
                onChange={(e) => {
                  setTopicId(e.target.value);
                  setChapterId('');
                }}
              >
                <option value="">Cấp toàn môn học</option>
                {(activeCourseTree?.topics || []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </UiSelect>
            </Field>
            <Field label="Chương (tùy chọn)">
              <UiSelect className="t-input" value={chapterId} onChange={(e) => setChapterId(e.target.value)}>
                <option value="">Không giới hạn chương</option>
                {availableChapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.title}
                  </option>
                ))}
              </UiSelect>
            </Field>
          </>
        )}

        <div
          className="t-field t-field--wide"
          style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}
        >
          <div className="em-seg-pills">
            <button type="button" className={`em-seg-pill ${mode === 'EXCEL' ? 'is-active' : ''}`} onClick={() => switchMode('EXCEL')}>
              Excel (.xlsx)
            </button>
            <button type="button" className={`em-seg-pill ${mode === 'DOCX' ? 'is-active' : ''}`} onClick={() => switchMode('DOCX')}>
              Word (.docx)
            </button>
          </div>

          <div className="t-actions" style={{ gap: 8 }}>
            <Btn
              small
              variant="quiet"
              icon={<IconDownload size={14} />}
              onClick={() => {
                if (mode === 'EXCEL') void downloadExcelTemplate();
                else void downloadDocxTemplate();
              }}
            >
              {mode === 'EXCEL' ? 'Tải file mẫu Excel (.xlsx)' : 'Tải file mẫu Word (.docx)'}
            </Btn>
            <label className="t-btn t-btn--secondary t-btn--small" style={{ cursor: 'pointer' }}>
              <span className="t-btn__icon" aria-hidden="true">
                <IconUpload size={14} />
              </span>
              {parsingFile ? 'Đang đọc tệp…' : mode === 'EXCEL' ? 'Chọn tệp Excel (.xlsx)' : 'Chọn tệp Word (.docx)'}
              <input
                ref={fileInputRef}
                type="file"
                accept={mode === 'EXCEL' ? '.xlsx' : '.docx'}
                onChange={handleUploadFile}
                style={{ display: 'none' }}
              />
            </label>
          </div>
        </div>

        {mode === 'EXCEL' ? (
          <div className="t-field t-field--wide">
            <div className="m-semantic-notice" data-tone="info" style={{ padding: 12, fontSize: 13 }}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>
                {loadedFileName ? `Tệp đang chọn: ${loadedFileName}` : 'Chuẩn cột tệp Excel (.xlsx)'}
              </div>
              <div className="t-muted" style={{ fontSize: 12.5, lineHeight: 1.5 }}>
                Hỗ trợ các cột chuẩn: <strong>Loại câu hỏi</strong> · <strong>Nội dung câu hỏi</strong> ·{' '}
                <strong>Đáp án A / B / C / D</strong> (hoặc cột <em>Các lựa chọn</em> ngăn cách bởi dấu <code>|</code>) ·{' '}
                <strong>Đáp án đúng</strong> (ví dụ: <code>B</code>, <code>A, C</code>, <code>Đúng</code>/<code>Sai</code>) ·{' '}
                <strong>Điểm</strong> · <strong>Độ khó</strong> · <strong>Giải thích</strong>. Nhấn{' '}
                <strong>Tải file mẫu Excel (.xlsx)</strong> để lấy bảng mẫu có sẵn 4 dạng câu hỏi.
              </div>
            </div>
          </div>
        ) : (
          <Field
            label={loadedFileName ? `Nội dung Word (${loadedFileName} — có thể chỉnh nhanh bên dưới)` : 'Nội dung câu hỏi từ Word (.docx) hoặc dán trực tiếp'}
            wide
          >
            <textarea
              className="t-input"
              style={{ fontFamily: 'var(--font-mono)', fontSize: 12, minHeight: 168 }}
              rows={7}
              value={wordText}
              onChange={(e) => {
                setWordText(e.target.value);
                setFileParseResult(null);
                setLoadedFileName('');
                setOverrides({});
              }}
            />
          </Field>
        )}

        {/* Xem trước kết quả phân tích */}
        <div className="t-field t-field--wide" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div
            className="m-semantic-notice"
            data-tone={parsed.ok && finalItems.length > 0 ? 'info' : 'warning'}
            style={{ padding: 10, fontSize: 13 }}
          >
            {parsed.ok ? (
              <span className="tabular-nums">
                {mode === 'EXCEL' && !loadedFileName ? (
                  <>Hãy tải tệp <strong>.xlsx</strong> theo file mẫu để xem trước và kiểm tra dữ liệu trước khi lưu.</>
                ) : (
                  <>
                    {parsed.sourceNote ? `${parsed.sourceNote} ` : ''}
                    Nhận diện <strong>{finalItems.length}</strong> câu hỏi hợp lệ
                    {parsed.duplicates > 0 ? ` · Đã tự loại ${parsed.duplicates} câu trùng` : ''}
                    {parsed.errors.length > 0 ? ` · ${parsed.errors.length} dòng lỗi` : ''}. Mặc định lưu ở trạng thái{' '}
                    <strong>Bản nháp</strong>.
                  </>
                )}
              </span>
            ) : (
              <span>{parsed.errorMsg}</span>
            )}
          </div>

          {parsed.errors.length > 0 && (
            <div className="t-small" style={{ color: 'var(--status-danger)' }}>
              {parsed.errors.slice(0, 5).map((er, i) => (
                <div key={i}>
                  • Dòng {er.row}: {er.message}
                </div>
              ))}
            </div>
          )}

          {parsed.items.length > 0 && (
            <div style={{ maxHeight: 240, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {parsed.items.map((it, idx) => {
                const ov = overrides[idx];
                if (ov?.removed) return null;
                const effDiff = ov?.difficulty || it.difficulty;
                const effPts = ov?.points ?? it.points;
                return (
                  <div
                    key={idx}
                    style={{
                      padding: 10,
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-surface-subtle)',
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                      <div className="t-small">
                        <strong className="tabular-nums">Câu {idx + 1}</strong> · {label('questionType', it.question_type)} (
                        {it.options?.length || 0} lựa chọn)
                      </div>
                      <div className="t-small" style={{ fontWeight: 500, marginTop: 2 }}>
                        {it.prompt.slice(0, 120)}
                        {it.prompt.length > 120 ? '…' : ''}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                      <UiSelect
                        className="t-input"
                        style={{ minHeight: 32, height: 32, padding: '2px 8px', width: 120 }}
                        aria-label={`Độ khó câu ${idx + 1}`}
                        value={effDiff}
                        onChange={(e) =>
                          setOverrides((prev) => ({
                            ...prev,
                            [idx]: { ...prev[idx], difficulty: e.target.value as QuestionDifficulty },
                          }))
                        }
                      >
                        <option value="EASY">Dễ</option>
                        <option value="MEDIUM">Trung bình</option>
                        <option value="HARD">Khó</option>
                        <option value="VERY_HARD">Rất khó</option>
                      </UiSelect>
                      <input
                        type="number"
                        min={0.25}
                        max={20}
                        step={0.25}
                        className="t-input tabular-nums"
                        style={{ minHeight: 32, height: 32, padding: '2px 8px', width: 68 }}
                        aria-label={`Điểm câu ${idx + 1}`}
                        value={effPts}
                        onChange={(e) =>
                          setOverrides((prev) => ({
                            ...prev,
                            [idx]: { ...prev[idx], points: Number(e.target.value) || 1 },
                          }))
                        }
                      />
                      <Btn
                        small
                        variant="ghost"
                        onClick={() => setOverrides((prev) => ({ ...prev, [idx]: { ...prev[idx], removed: true } }))}
                      >
                        Bỏ
                      </Btn>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {err && (
          <p className="t-field__error t-field--wide" role="alert">
            {err}
          </p>
        )}
      </div>
    </Modal>
  );
};
