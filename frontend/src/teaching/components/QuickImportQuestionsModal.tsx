/**
 * Hộp thoại Import Câu hỏi Nhanh chuẩn EduMate cho cả 2 Kho:
 * - Dán văn bản thô (Câu 1: ... A. B. C. D. Đáp án: A / Lời giải: ...)
 * - Tệp CSV / Dán CSV (hỗ trợ cả định dạng EduMate Question/1/0 lẫn LMSPLUS CSV)
 * - JSON có kiểm tra trùng lặp & xem trước từng câu (chỉnh độ khó 4 mức / điểm trước khi lưu Bản nháp)
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  BankScope,
  BankTreeCourse,
  CourseCloItem,
  QuestionDifficulty,
  QuestionType,
  masterApi,
} from '../api';
import type { LeafLessonOption } from '../pages/banks/BankWorkflowAndSharingPanels';
import { Btn, Field, Modal, errMsg, label, useAsync, UiSelect } from '../ui';

interface ParsedImportItem {
  question_type: QuestionType;
  prompt: string;
  options?: Array<{ id: string; text: string; is_correct?: boolean }>;
  answer_key: Record<string, unknown>;
  points: number;
  difficulty: QuestionDifficulty;
  explanation?: string;
}

const SAMPLE_EDUMATE_TEXT = `Câu 1: Kết quả của phép tính 25 + 15 × 2 bằng bao nhiêu?
A. 80
B. 55
C. 40
D. 65
Đáp án: B
Lời giải: Thực hiện phép nhân trước, phép cộng sau: 25 + 30 = 55.

Câu 2: Số nào dưới đây chia hết cho cả 2 và 5?
A. 105
B. 124
C. 230
D. 315
Đáp án: C
Giải thích: Số chia hết cho cả 2 và 5 có chữ số tận cùng là 0.`;

const SAMPLE_LMS_CSV = [
  'question_type,prompt,options_pipe,answer,points,difficulty,explanation',
  'TRUE_FALSE,"Phân số có mẫu bằng 0 là hợp lệ.","",false,1,EASY,"Mẫu số phải luôn khác 0."',
  'SINGLE_CHOICE,"2 + 3 × 4 bằng bao nhiêu?","20|14|24|10",1,2,MEDIUM,"Nhân chia trước, cộng trừ sau."',
].join('\n');

function parseCsvRow(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQ = !inQ;
      }
    } else if (ch === ',' && !inQ) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseRawVietnameseText(text: string): { items: ParsedImportItem[]; errors: Array<{ row: number; message: string }>; duplicates: number } {
  const chunks = text
    .split(/(?=(?:^|\n)\s*(?:Câu\s*\d+|Question\s*\d+|\d+[\.\)])\s*[:\.\s])/i)
    .map((c) => c.trim())
    .filter(Boolean);

  const items: ParsedImportItem[] = [];
  const errors: Array<{ row: number; message: string }> = [];
  const seen = new Set<string>();
  let duplicates = 0;

  chunks.forEach((chunk, idx) => {
    const lines = chunk.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return;
    const firstLine = lines[0].replace(/^(?:Câu\s*\d+|Question\s*\d+|\d+[\.\)])\s*[:\.\-]?\s*/i, '');
    const stemParts = [firstLine];
    const opts: Array<{ label: string; text: string; is_correct: boolean }> = [];
    let correctLabels: string[] = [];
    let explanation = '';
    let diff: QuestionDifficulty = 'MEDIUM';
    let points = 1;
    let inOpts = false;

    for (const line of lines.slice(1)) {
      const diffMatch = line.match(/^(?:Độ\s*khó|Mức\s*độ|Difficulty)\s*[:\-]\s*(.+)$/i);
      if (diffMatch) {
        const dRaw = diffMatch[1].trim().toUpperCase();
        if (dRaw.includes('RẤT') || dRaw === 'VERY_HARD') diff = 'VERY_HARD';
        else if (dRaw.includes('KHÓ') || dRaw === 'HARD') diff = 'HARD';
        else if (dRaw.includes('DỄ') || dRaw === 'EASY') diff = 'EASY';
        else diff = 'MEDIUM';
        continue;
      }
      const ptsMatch = line.match(/^(?:Điểm|Points)\s*[:\-]\s*([\d.]+)/i);
      if (ptsMatch) {
        const pNum = Number(ptsMatch[1]);
        if (Number.isFinite(pNum) && pNum > 0) points = Math.min(100, pNum);
        continue;
      }
      const ansMatch = line.match(/^(?:Đáp\s*án|Answer|Đ\/A)\s*[:\-]\s*([A-H,\s]+)/i);
      if (ansMatch) {
        const rawAns = ansMatch[1].toUpperCase();
        ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].forEach((ch) => {
          if (rawAns.includes(ch)) correctLabels.push(ch);
        });
        continue;
      }
      const expMatch = line.match(/^(?:Giải\s*thích|Lời\s*giải|Explanation)\s*[:\-]\s*(.+)$/i);
      if (expMatch) {
        explanation = expMatch[1].trim();
        continue;
      }
      const optMatch = line.match(/^([A-H])[\.\)\:\-]\s+(.+)$/i);
      if (optMatch) {
        inOpts = true;
        opts.push({ label: optMatch[1].toUpperCase(), text: optMatch[2].trim(), is_correct: false });
      } else if (inOpts) {
        if (explanation) explanation += ` ${line}`;
        else if (opts.length > 0) opts[opts.length - 1].text += ` ${line}`;
      } else {
        stemParts.push(line);
      }
    }

    const prompt = stemParts.join(' ').trim();
    if (!prompt) {
      errors.push({ row: idx + 1, message: 'Thiếu nội dung câu hỏi.' });
      return;
    }
    const norm = prompt.toLowerCase();
    if (seen.has(norm)) {
      duplicates++;
      return;
    }
    seen.add(norm);

    if (opts.length >= 2) {
      if (correctLabels.length === 0) correctLabels = ['A'];
      const mappedOpts = opts.map((o, oi) => ({
        id: `opt_${oi + 1}`,
        text: o.text,
        is_correct: correctLabels.includes(o.label),
      }));
      if (!mappedOpts.some((o) => o.is_correct)) mappedOpts[0].is_correct = true;
      const correctIds = mappedOpts.filter((o) => o.is_correct).map((o) => o.id);
      const qType: QuestionType = correctIds.length > 1 ? 'MULTIPLE_CHOICE' : 'SINGLE_CHOICE';
      items.push({
        question_type: qType,
        prompt,
        options: mappedOpts,
        answer_key: { correct_option_ids: correctIds },
        points,
        difficulty: diff,
        explanation,
      });
    } else {
      items.push({
        question_type: 'SHORT_ANSWER',
        prompt,
        answer_key: { keywords: [], manual_review: true, sample_answer: explanation },
        points,
        difficulty: diff,
        explanation,
      });
    }
  });

  return { items, errors, duplicates };
}

function parseImportContent(
  mode: 'TEXT' | 'CSV' | 'JSON',
  raw: string
): { items: ParsedImportItem[]; errors: Array<{ row: number; message: string }>; duplicates: number } {
  if (mode === 'TEXT') return parseRawVietnameseText(raw);

  const errors: Array<{ row: number; message: string }> = [];
  const items: ParsedImportItem[] = [];
  const seen = new Set<string>();
  let duplicates = 0;

  if (mode === 'JSON') {
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : parsed?.items;
    if (!Array.isArray(list)) throw new Error('JSON cần là một mảng các đối tượng câu hỏi.');
    list.forEach((entry, idx) => {
      const prompt = String(entry?.prompt || '').trim();
      if (!prompt) {
        errors.push({ row: idx + 1, message: 'Thiếu nội dung câu hỏi (prompt).' });
        return;
      }
      const norm = prompt.toLowerCase();
      if (seen.has(norm)) {
        duplicates++;
        return;
      }
      seen.add(norm);
      const d = String(entry?.difficulty || 'MEDIUM').toUpperCase();
      items.push({
        ...entry,
        question_type: (String(entry?.question_type || 'SINGLE_CHOICE').toUpperCase() as QuestionType),
        prompt,
        points: Number(entry?.points || 1) || 1,
        difficulty: (['EASY', 'MEDIUM', 'HARD', 'VERY_HARD'].includes(d) ? d : 'MEDIUM') as QuestionDifficulty,
      });
    });
    return { items, errors, duplicates };
  }

  // Hỗ trợ cả CSV kiểu EduMate (Question / 1 / 0) và CSV kiểu LMSPLUS
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (!lines.length) return { items: [], errors: [{ row: 1, message: 'Nội dung CSV trống.' }], duplicates: 0 };

  if (/^\s*(?:Question|Câu hỏi)\s*[,\t]/i.test(lines[0])) {
    let cur: ParsedImportItem | null = null;
    lines.forEach((line) => {
      const cols = parseCsvRow(line.replace(/\t/g, ','));
      const marker = String(cols[0] || '').trim().toLowerCase();
      const val = String(cols[1] || '').trim();
      if (!val) return;
      if (marker === 'question' || marker === 'câu hỏi') {
        const norm = val.toLowerCase();
        if (seen.has(norm)) {
          duplicates++;
          cur = null;
          return;
        }
        seen.add(norm);
        cur = {
          question_type: 'SINGLE_CHOICE',
          prompt: val,
          options: [],
          answer_key: {},
          points: 1,
          difficulty: 'MEDIUM',
          explanation: cols[2] || '',
        };
        items.push(cur);
      } else if ((marker === '1' || marker === '0') && cur) {
        const opts = cur.options || [];
        const oid = `opt_${opts.length + 1}`;
        opts.push({ id: oid, text: val, is_correct: marker === '1' });
        cur.options = opts;
        const corrIds = opts.filter((o) => o.is_correct).map((o) => o.id);
        cur.question_type = corrIds.length > 1 ? 'MULTIPLE_CHOICE' : 'SINGLE_CHOICE';
        cur.answer_key = { correct_option_ids: corrIds.length ? corrIds : [opts[0].id] };
      }
    });
    return { items, errors, duplicates };
  }

  if (lines.length < 2) {
    return { items: [], errors: [{ row: 1, message: 'CSV cần có dòng tiêu đề và ít nhất 1 dòng câu hỏi.' }], duplicates: 0 };
  }
  const headers = parseCsvRow(lines[0]).map((h) => h.toLowerCase());
  const idxOf = (name: string) => headers.indexOf(name);
  for (let r = 1; r < lines.length; r++) {
    const cols = parseCsvRow(lines[r]);
    const rowNum = r + 1;
    const qType = String(cols[idxOf('question_type')] || 'SINGLE_CHOICE').toUpperCase() as QuestionType;
    const prompt = String(cols[idxOf('prompt')] || '').trim();
    if (!prompt) {
      errors.push({ row: rowNum, message: 'Thiếu cột prompt.' });
      continue;
    }
    const norm = prompt.toLowerCase();
    if (seen.has(norm)) {
      duplicates++;
      continue;
    }
    seen.add(norm);
    const optsPipe = String(cols[idxOf('options_pipe')] || '').trim();
    const ansRaw = String(cols[idxOf('answer')] || '').trim();
    const points = Number(cols[idxOf('points')] || 1) || 1;
    const diffRaw = String(cols[idxOf('difficulty')] || 'MEDIUM').toUpperCase();
    const difficulty = (['EASY', 'MEDIUM', 'HARD', 'VERY_HARD'].includes(diffRaw) ? diffRaw : 'MEDIUM') as QuestionDifficulty;
    const explanation = String(cols[idxOf('explanation')] || '').trim();

    let options: Array<{ id: string; text: string; is_correct?: boolean }> | undefined;
    let answer_key: Record<string, unknown> = {};
    if (qType === 'TRUE_FALSE') {
      answer_key = { boolean_answer: ansRaw.toLowerCase() === 'true' || ansRaw === '1' || ansRaw.toLowerCase() === 'đúng' };
    } else if (qType === 'SINGLE_CHOICE' || qType === 'MULTIPLE_CHOICE') {
      const labels = optsPipe.split('|').map((s) => s.trim()).filter(Boolean);
      if (labels.length < 2) {
        errors.push({ row: rowNum, message: 'Câu trắc nghiệm cần tối thiểu 2 lựa chọn (ngăn bởi "|").' });
        continue;
      }
      options = labels.map((t, oi) => ({ id: `opt_${oi}`, text: t, is_correct: false }));
      if (qType === 'SINGLE_CHOICE') {
        const pickIdx = Number(ansRaw);
        const selId = Number.isInteger(pickIdx) && options[pickIdx] ? options[pickIdx].id : options[0].id;
        options = options.map((o) => ({ ...o, is_correct: o.id === selId }));
        answer_key = { correct_option_ids: [selId] };
      } else {
        const picks = ansRaw.split('|').map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && options![n]);
        const corrSet = new Set(picks.map((p) => options![p].id));
        options = options.map((o) => ({ ...o, is_correct: corrSet.has(o.id) }));
        answer_key = { correct_option_ids: Array.from(corrSet) };
      }
    } else if (qType === 'FILL_BLANK' || qType === 'SHORT_ANSWER') {
      answer_key = { accepted_texts: ansRaw.split('|').map((s) => s.trim()).filter(Boolean) };
    } else {
      errors.push({ row: rowNum, message: `Loại câu hỏi "${qType}" không hợp lệ.` });
      continue;
    }
    items.push({ question_type: qType, prompt, options, answer_key, points, difficulty, explanation });
  }
  return { items, errors, duplicates };
}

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
  const [mode, setMode] = useState<'TEXT' | 'CSV' | 'JSON'>('TEXT');
  const [rawInput, setRawInput] = useState(SAMPLE_EDUMATE_TEXT);
  const [lessonId, setLessonId] = useState(defaultLessonId || lessonOptions[0]?.lessonId || '');
  const [courseId, setCourseId] = useState(defaultCourseId || courses[0]?.id || '');
  const [topicId, setTopicId] = useState(defaultTopicId);
  const [chapterId, setChapterId] = useState(defaultChapterId);
  const [cloId, setCloId] = useState('');
  const [overrides, setOverrides] = useState<Record<number, { difficulty?: QuestionDifficulty; points?: number; removed?: boolean }>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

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
    try {
      return { ok: true as const, ...parseImportContent(mode, rawInput) };
    } catch (e) {
      return { ok: false as const, errorMsg: errMsg(e), items: [] as ParsedImportItem[], errors: [] as Array<{ row: number; message: string }>, duplicates: 0 };
    }
  }, [mode, rawInput]);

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

  const switchMode = (next: 'TEXT' | 'CSV' | 'JSON') => {
    setMode(next);
    setOverrides({});
    if (next === 'TEXT') setRawInput(SAMPLE_EDUMATE_TEXT);
    else if (next === 'CSV') setRawInput(SAMPLE_LMS_CSV);
    else {
      setRawInput(
        '[\n  {\n    "question_type": "SINGLE_CHOICE",\n    "prompt": "Giá trị của 3 × (4 + 5) là bao nhiêu?",\n    "options": [{"id":"a","text":"27","is_correct":true},{"id":"b","text":"17","is_correct":false}],\n    "points": 1,\n    "difficulty": "EASY"\n  }\n]'
      );
    }
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setRawInput(content);
      setOverrides({});
      if (file.name.toLowerCase().endsWith('.json')) setMode('JSON');
      else if (file.name.toLowerCase().endsWith('.csv')) setMode('CSV');
    } catch (ex) {
      setErr(errMsg(ex));
    }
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
      title={`Import câu hỏi nhanh (${bankScope === 'EXAM_BANK' ? 'Kho Đề thi' : 'Kho Giảng dạy'})`}
      onClose={onClose}
      width={860}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>
            Hủy
          </Btn>
          <Btn variant="primary" loading={busy} disabled={!parsed.ok || finalItems.length === 0} onClick={submit}>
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

        <div className="t-field t-field--wide" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <div className="em-seg-pills">
            <button type="button" className={`em-seg-pill ${mode === 'TEXT' ? 'is-active' : ''}`} onClick={() => switchMode('TEXT')}>
              Dán văn bản (Chuẩn EduMate)
            </button>
            <button type="button" className={`em-seg-pill ${mode === 'CSV' ? 'is-active' : ''}`} onClick={() => switchMode('CSV')}>
              CSV / Bảng tính
            </button>
            <button type="button" className={`em-seg-pill ${mode === 'JSON' ? 'is-active' : ''}`} onClick={() => switchMode('JSON')}>
              JSON
            </button>
          </div>
          <label className="t-btn t-btn--secondary t-btn--small" style={{ cursor: 'pointer' }}>
            Tải tệp (.txt/.csv/.json)
            <input type="file" accept=".txt,.csv,.json" onChange={handleUploadFile} style={{ display: 'none' }} />
          </label>
        </div>

        <Field label="Nội dung câu hỏi cần nhập" wide>
          <textarea
            className="t-input"
            style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}
            rows={8}
            value={rawInput}
            onChange={(e) => {
              setRawInput(e.target.value);
              setOverrides({});
            }}
          />
        </Field>

        {/* Xem trước kết quả phân tích */}
        <div className="t-field t-field--wide" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="m-semantic-notice" data-tone={parsed.ok && finalItems.length > 0 ? 'info' : 'warning'} style={{ padding: 12 }}>
            {parsed.ok ? (
              <span className="tabular-nums">
                Nhận diện <strong>{finalItems.length}</strong> câu hỏi hợp lệ
                {parsed.duplicates > 0 ? ` · Đã tự loại ${parsed.duplicates} câu trùng` : ''}
                {parsed.errors.length > 0 ? ` · ${parsed.errors.length} dòng lỗi` : ''}.
                Câu hỏi sau khi import mặc định ở trạng thái <strong>Bản nháp</strong>.
              </span>
            ) : (
              <span>{parsed.errorMsg}</span>
            )}
          </div>

          {parsed.errors.length > 0 && (
            <div className="t-small" style={{ color: 'var(--status-danger)' }}>
              {parsed.errors.slice(0, 4).map((er, i) => (
                <div key={i}>• Dòng {er.row}: {er.message}</div>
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
                    <div style={{ flex: '1 1 300px', minWidth: 0 }}>
                      <div className="t-small">
                        <strong className="tabular-nums">Câu {idx + 1}</strong> · {label('questionType', it.question_type)} ({it.options?.length || 0} lựa chọn)
                      </div>
                      <div className="t-small" style={{ fontWeight: 500, marginTop: 2 }}>
                        {it.prompt.slice(0, 120)}
                        {it.prompt.length > 120 ? '…' : ''}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <UiSelect
                        className="t-input"
                        style={{ minHeight: 36, padding: '4px 8px', width: 120 }}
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
                        style={{ minHeight: 36, padding: '4px 8px', width: 68 }}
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
