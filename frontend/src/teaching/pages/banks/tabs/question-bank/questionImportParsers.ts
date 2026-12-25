import { QuestionDifficulty, QuestionType } from '../../../../api';
import { saveBlob } from '../../../../api';

export interface ParsedImportItem {
  question_type: QuestionType;
  prompt: string;
  options?: Array<{ id: string; text: string; is_correct?: boolean }>;
  answer_key: Record<string, unknown>;
  points: number;
  difficulty: QuestionDifficulty;
  explanation?: string;
}

export interface ImportParseResult {
  items: ParsedImportItem[];
  errors: Array<{ row: number; message: string }>;
  duplicates: number;
  sourceNote?: string;
}

export const SAMPLE_WORD_TEXT = `Câu 1: Kết quả của phép tính 25 + 15 × 2 bằng bao nhiêu?
A. 80
B. 55
C. 40
D. 65
Đáp án: B
Độ khó: Dễ
Điểm: 1
Lời giải: Thực hiện phép nhân trước, phép cộng sau: 25 + 30 = 55.

Câu 2: Số nào dưới đây chia hết cho cả 2 và 5?
A. 105
B. 124
C. 230
D. 315
Đáp án: C
Giải thích: Số chia hết cho cả 2 và 5 có chữ số tận cùng là 0.`;

function stripAccents(str: string): string {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

function normalizeQuestionType(raw: string, hasOptions: boolean, answerCount: number): QuestionType | null {
  const s = stripAccents(raw).replace(/[^a-z0-9_ ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) {
    if (!hasOptions) return 'SHORT_ANSWER';
    return answerCount > 1 ? 'MULTIPLE_CHOICE' : 'SINGLE_CHOICE';
  }
  if (s === 'single_choice' || s.includes('1 dap an') || s === 'mcq' || s === 'trac nghiem') return 'SINGLE_CHOICE';
  if (s === 'multiple_choice' || s.includes('nhieu dap an') || s.includes('multi')) return 'MULTIPLE_CHOICE';
  if (s === 'true_false' || s.includes('dung sai') || s.includes('dung/sai') || s === 'tf') return 'TRUE_FALSE';
  if (s === 'fill_blank' || s.includes('dien khuyet') || s.includes('dien tu')) return 'FILL_BLANK';
  if (s === 'short_answer' || s.includes('tu luan')) return 'SHORT_ANSWER';
  return null;
}

function normalizeDifficulty(raw: string): QuestionDifficulty {
  const s = stripAccents(raw);
  if (!s) return 'MEDIUM';
  if (s.includes('rat kho') || s === 'very_hard' || s === 'very hard') return 'VERY_HARD';
  if (s.includes('kho') || s === 'hard') return 'HARD';
  if (s.includes('de') || s === 'easy') return 'EASY';
  return 'MEDIUM';
}

function normalizePoints(raw: unknown): number {
  const n = Number(String(raw ?? '').replace(',', '.').trim());
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.min(100, Math.max(0.25, n));
}

/**
 * Phân tích văn bản đề thi chuẩn tiếng Việt (dán từ Word hoặc trích xuất từ `.docx`).
 */
export function parseWordQuestionText(text: string): ImportParseResult {
  const chunks = String(text || '')
    .split(/(?=(?:^|\n)\s*(?:Câu\s*\d+|Question\s*\d+|\d+[\.\)])\s*[:\.\-\s])/i)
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
    let explicitType: QuestionType | null = null;
    let inOpts = false;

    for (const line of lines.slice(1)) {
      const typeMatch = line.match(/^(?:Loại\s*câu\s*hỏi|Loại|Type)\s*[:\-]\s*(.+)$/i);
      if (typeMatch) {
        explicitType = normalizeQuestionType(typeMatch[1], true, 1);
        continue;
      }
      const diffMatch = line.match(/^(?:Độ\s*khó|Mức\s*độ|Difficulty)\s*[:\-]\s*(.+)$/i);
      if (diffMatch) {
        diff = normalizeDifficulty(diffMatch[1]);
        continue;
      }
      const ptsMatch = line.match(/^(?:Điểm|Points)\s*[:\-]\s*([\d.,]+)/i);
      if (ptsMatch) {
        points = normalizePoints(ptsMatch[1]);
        continue;
      }
      const ansMatch = line.match(/^(?:Đáp\s*án(?:\s*đúng)?|Answer|Đ\/A)\s*[:\-]\s*(.+)$/i);
      if (ansMatch) {
        const rawAns = ansMatch[1].trim();
        const letters = rawAns.toUpperCase().match(/\b[A-H]\b/g) || rawAns.toUpperCase().replace(/[^A-H]/g, '').split('');
        if (letters.length > 0 && !/^(đúng|sai|true|false)$/i.test(rawAns)) {
          letters.forEach((ch) => {
            if (!correctLabels.includes(ch)) correctLabels.push(ch);
          });
        } else if (!explanation && /^(đúng|sai|true|false)$/i.test(rawAns)) {
          explicitType = explicitType || 'TRUE_FALSE';
          correctLabels = [stripAccents(rawAns) === 'dung' || rawAns.toLowerCase() === 'true' ? 'TRUE' : 'FALSE'];
        } else {
          explanation = rawAns;
        }
        continue;
      }
      const expMatch = line.match(/^(?:Giải\s*thích|Lời\s*giải|Explanation)\s*[:\-]\s*(.+)$/i);
      if (expMatch) {
        explanation = expMatch[1].trim();
        continue;
      }
      const optMatch = line.match(/^(\*?)\s*([A-H])[\.\)\:\-]\s+(.+)$/i);
      if (optMatch) {
        inOpts = true;
        const markedStar = Boolean(optMatch[1]);
        const lbl = optMatch[2].toUpperCase();
        if (markedStar && !correctLabels.includes(lbl)) correctLabels.push(lbl);
        opts.push({ label: lbl, text: optMatch[3].trim(), is_correct: markedStar });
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

    if (explicitType === 'TRUE_FALSE' && opts.length === 0) {
      items.push({
        question_type: 'TRUE_FALSE',
        prompt,
        answer_key: { boolean_answer: correctLabels[0] !== 'FALSE' },
        points,
        difficulty: diff,
        explanation,
      });
      return;
    }

    if (opts.length >= 2) {
      if (correctLabels.length === 0) correctLabels = ['A'];
      const mappedOpts = opts.map((o, oi) => ({
        id: `opt_${oi + 1}`,
        text: o.text,
        is_correct: correctLabels.includes(o.label),
      }));
      if (!mappedOpts.some((o) => o.is_correct)) mappedOpts[0].is_correct = true;
      const correctIds = mappedOpts.filter((o) => o.is_correct).map((o) => o.id);
      const qType: QuestionType = explicitType || (correctIds.length > 1 ? 'MULTIPLE_CHOICE' : 'SINGLE_CHOICE');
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
        question_type: explicitType === 'FILL_BLANK' ? 'FILL_BLANK' : 'SHORT_ANSWER',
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

/**
 * Chuẩn hóa bảng dữ liệu từ Excel (.xlsx) hoặc bảng Word (.docx).
 * Hỗ trợ:
 *  - Bảng chuẩn LMSPLUS: cột riêng Đáp án A..F hoặc cột gộp `Các lựa chọn (|)` + `Đáp án đúng`
 *  - Dạng EduMate dọc (Cột 1 = `Question` / `Câu hỏi` / `1` / `0`, Cột 2 = nội dung)
 */
export function parseSpreadsheetTableRows(rawRows: unknown[][]): ImportParseResult {
  const rows = rawRows
    .map((r) => r.map((cell) => (cell === null || cell === undefined ? '' : String(cell).trim())))
    .filter((r) => r.some((cell) => cell.length > 0));

  if (!rows.length) {
    return { items: [], errors: [{ row: 1, message: 'Tệp bảng dữ liệu trống.' }], duplicates: 0 };
  }

  const errors: Array<{ row: number; message: string }> = [];
  const items: ParsedImportItem[] = [];
  const seen = new Set<string>();
  let duplicates = 0;

  // Hỗ trợ định dạng hàng dọc kiểu EduMate (Question / 1 / 0)
  const firstMarker = stripAccents(rows[0][0] || '');
  if (firstMarker === 'question' || firstMarker === 'cau hoi') {
    let cur: ParsedImportItem | null = null;
    rows.forEach((cols) => {
      const marker = stripAccents(cols[0] || '');
      const val = (cols[1] || '').trim();
      if (!val) return;
      if (marker === 'question' || marker === 'cau hoi') {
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
          points: normalizePoints(cols[3]),
          difficulty: normalizeDifficulty(cols[4] || ''),
          explanation: (cols[2] || '').trim(),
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

  if (rows.length < 2) {
    return {
      items: [],
      errors: [{ row: 1, message: 'Cần có 1 dòng tiêu đề cột và ít nhất 1 dòng dữ liệu câu hỏi.' }],
      duplicates: 0,
    };
  }

  const headers = rows[0].map(stripAccents);
  const findCol = (aliases: string[], exclude: number[] = []): number => {
    const available = headers.map((h, i) => ({ h, i })).filter((x) => !exclude.includes(x.i));
    for (const a of aliases) {
      const exact = available.find((x) => x.h === a);
      if (exact) return exact.i;
    }
    for (const a of aliases) {
      const prefix = available.find((x) => x.h.startsWith(`${a} `) || x.h.startsWith(`${a}(`) || x.h.startsWith(`${a}:`));
      if (prefix) return prefix.i;
    }
    for (const a of aliases) {
      const sub = available.find((x) => x.h.includes(a));
      if (sub) return sub.i;
    }
    return -1;
  };

  const colType = findCol(['loai cau hoi', 'question_type', 'loai', 'type']);
  const colPrompt = findCol(['noi dung cau hoi', 'noi dung', 'cau hoi', 'prompt'], colType >= 0 ? [colType] : []);
  const claimed = [colType, colPrompt].filter((i) => i >= 0);
  const colOptsPipe = findCol(['cac lua chon', 'lua chon', 'options_pipe', 'options'], claimed);
  if (colOptsPipe >= 0) claimed.push(colOptsPipe);
  const colAns = findCol(['dap an dung', 'dap an', 'answer'], claimed);
  if (colAns >= 0) claimed.push(colAns);
  const colPts = findCol(['diem', 'points', 'score'], claimed);
  if (colPts >= 0) claimed.push(colPts);
  const colDiff = findCol(['do kho', 'muc do', 'difficulty'], claimed);
  if (colDiff >= 0) claimed.push(colDiff);
  const colExp = findCol(['giai thich', 'loi giai', 'explanation'], claimed);

  const letterCols: Array<{ letter: string; idx: number }> = [];
  ['a', 'b', 'c', 'd', 'e', 'f'].forEach((lt) => {
    const idx = headers.findIndex(
      (h) => h === lt || h === `dap an ${lt}` || h === `lua chon ${lt}` || h === `option ${lt}`
    );
    if (idx >= 0) letterCols.push({ letter: lt.toUpperCase(), idx });
  });

  if (colPrompt < 0) {
    return {
      items: [],
      errors: [{ row: 1, message: 'Không tìm thấy cột "Nội dung câu hỏi" (hoặc "prompt"). Hãy dùng file mẫu Excel (.xlsx) chuẩn.' }],
      duplicates: 0,
    };
  }

  for (let r = 1; r < rows.length; r++) {
    const cols = rows[r];
    const rowNum = r + 1;
    const prompt = (cols[colPrompt] || '').trim();
    if (!prompt) {
      errors.push({ row: rowNum, message: 'Thiếu nội dung câu hỏi.' });
      continue;
    }
    const norm = prompt.toLowerCase();
    if (seen.has(norm)) {
      duplicates++;
      continue;
    }
    seen.add(norm);

    const ansRaw = colAns >= 0 ? (cols[colAns] || '').trim() : '';
    const points = colPts >= 0 ? normalizePoints(cols[colPts]) : 1;
    const difficulty = colDiff >= 0 ? normalizeDifficulty(cols[colDiff] || '') : 'MEDIUM';
    const explanation = colExp >= 0 ? (cols[colExp] || '').trim() : '';

    // Gom lựa chọn từ cột A..F hoặc cột gộp `|`
    const separateOpts = letterCols
      .map(({ letter, idx }) => ({ letter, text: (cols[idx] || '').trim() }))
      .filter((o) => o.text.length > 0);
    const pipedOpts =
      colOptsPipe >= 0
        ? (cols[colOptsPipe] || '')
            .split('|')
            .map((s) => s.trim())
            .filter(Boolean)
            .map((text, idx) => ({ letter: String.fromCharCode(65 + idx), text }))
        : [];
    const rawOpts = separateOpts.length > 0 ? separateOpts : pipedOpts;

    const ansTokens = ansRaw
      .split(/[,;|/\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const inferredType = normalizeQuestionType(colType >= 0 ? cols[colType] || '' : '', rawOpts.length > 0, ansTokens.length);
    if (!inferredType) {
      errors.push({ row: rowNum, message: `Loại câu hỏi "${cols[colType]}" không hợp lệ.` });
      continue;
    }

    let options: Array<{ id: string; text: string; is_correct?: boolean }> | undefined;
    let answer_key: Record<string, unknown> = {};

    if (inferredType === 'TRUE_FALSE') {
      const normAns = stripAccents(ansRaw);
      const isTrue = normAns === 'true' || normAns === '1' || normAns === 'dung' || normAns === 'a';
      answer_key = { boolean_answer: isTrue };
    } else if (inferredType === 'SINGLE_CHOICE' || inferredType === 'MULTIPLE_CHOICE') {
      if (rawOpts.length < 2) {
        errors.push({ row: rowNum, message: 'Câu trắc nghiệm cần tối thiểu 2 đáp án (A, B...).' });
        continue;
      }
      const correctLetters = new Set<string>();
      for (const tok of ansTokens) {
        const up = tok.toUpperCase();
        if (/^[A-H]$/.test(up)) {
          correctLetters.add(up);
        } else if (/^\d+$/.test(tok)) {
          const num = Number(tok);
          // Hỗ trợ cả index 0-based (khi dùng options_pipe) hoặc 1-based nếu vượt 0
          const optByZero = rawOpts[num];
          if (optByZero) correctLetters.add(optByZero.letter);
        }
      }
      if (correctLetters.size === 0) {
        // Thử khớp theo nội dung đáp án đúng nếu người dùng gõ nguyên chữ đáp án
        const matched = rawOpts.find((o) => o.text.toLowerCase() === ansRaw.toLowerCase());
        correctLetters.add(matched ? matched.letter : rawOpts[0].letter);
      }

      options = rawOpts.map((o, oi) => ({
        id: `opt_${oi + 1}`,
        text: o.text,
        is_correct: correctLetters.has(o.letter),
      }));
      if (!options.some((o) => o.is_correct)) options[0].is_correct = true;
      const correctIds = options.filter((o) => o.is_correct).map((o) => o.id);
      const effectiveType: QuestionType = correctIds.length > 1 ? 'MULTIPLE_CHOICE' : inferredType;
      items.push({
        question_type: effectiveType,
        prompt,
        options,
        answer_key: { correct_option_ids: correctIds },
        points,
        difficulty,
        explanation,
      });
      continue;
    } else {
      const accepted = ansRaw
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean);
      answer_key =
        inferredType === 'FILL_BLANK'
          ? { accepted_texts: accepted }
          : { accepted_texts: accepted, manual_review: true, sample_answer: ansRaw || explanation };
    }

    items.push({
      question_type: inferredType,
      prompt,
      options,
      answer_key,
      points,
      difficulty,
      explanation,
    });
  }

  return { items, errors, duplicates };
}

export async function parseExcelFile(file: File): Promise<ImportParseResult> {
  const mod = await import('read-excel-file/browser');
  const rows = await mod.readSheet(file);
  const result = parseSpreadsheetTableRows(rows as unknown[][]);
  return {
    ...result,
    sourceNote: `Đã đọc tệp Excel "${file.name}" (${Math.max(0, rows.length - 1)} dòng dữ liệu).`,
  };
}

function getLocalName(el: Element): string {
  return el.localName || el.nodeName.replace(/^.*:/, '');
}

function extractParagraphWithFormatting(p: Element): { text: string; hasMarkedRun: boolean } {
  const parts: string[] = [];
  let hasMarkedRun = false;

  const walk = (node: Element) => {
    const name = getLocalName(node);
    if (name === 'r') {
      const rPr = Array.from(node.children).find((ch) => getLocalName(ch) === 'rPr');
      const isMarked = rPr
        ? Array.from(rPr.children).some((prop) => {
            const pname = getLocalName(prop);
            if (pname === 'u' && prop.getAttribute('w:val') !== 'none' && prop.getAttribute('val') !== 'none') return true;
            if (pname === 'highlight' && prop.getAttribute('w:val') !== 'none') return true;
            if (pname === 'color') {
              const c = (prop.getAttribute('w:val') || prop.getAttribute('val') || '').toLowerCase();
              return c && c !== '000000' && c !== 'auto';
            }
            return false;
          })
        : false;
      let runText = '';
      for (const child of Array.from(node.children)) {
        const cname = getLocalName(child);
        if (cname === 't' || cname === 'delText' || cname === 'instrText') runText += child.textContent || '';
        else if (cname === 'tab') runText += ' ';
        else if (cname === 'br') runText += '\n';
      }
      if (isMarked && runText.trim()) hasMarkedRun = true;
      parts.push(runText);
      return;
    }
    for (const child of Array.from(node.children)) walk(child);
  };

  walk(p);
  return { text: parts.join('').replace(/\u00a0/g, ' ').trim(), hasMarkedRun };
}

export async function parseDocxFile(file: File): Promise<{
  mode: 'TEXT' | 'TABLE';
  extractedText?: string;
  result: ImportParseResult;
}> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const docEntry = zip.file('word/document.xml');
  if (!docEntry) {
    throw new Error('Tệp .docx không hợp lệ (không tìm thấy word/document.xml).');
  }
  const xmlStr = await docEntry.async('text');
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlStr, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('Không thể đọc cấu trúc XML bên trong tệp Word (.docx).');
  }

  const body = Array.from(doc.documentElement.children).find((c) => getLocalName(c) === 'body');
  if (!body) {
    return {
      mode: 'TEXT',
      extractedText: '',
      result: { items: [], errors: [{ row: 1, message: 'Tệp Word không có nội dung.' }], duplicates: 0 },
    };
  }

  // Thu thập đoạn văn và bảng bên trong w:body
  const lines: string[] = [];
  const tableMatrices: string[][][] = [];

  for (const child of Array.from(body.children)) {
    const tag = getLocalName(child);
    if (tag === 'p') {
      const { text, hasMarkedRun } = extractParagraphWithFormatting(child);
      if (!text) continue;
      // Nếu dòng đáp án A./B./C./D. được gạch chân hoặc tô màu trong Word và chưa có dấu *, tự gắn * để parser nhận biết
      if (hasMarkedRun && /^[A-H][\.\)\:\-]\s+/i.test(text)) {
        lines.push(`*${text}`);
      } else {
        lines.push(text);
      }
    } else if (tag === 'tbl') {
      const tableRows: string[][] = [];
      for (const tr of Array.from(child.children).filter((x) => getLocalName(x) === 'tr')) {
        const rowCells: string[] = [];
        for (const tc of Array.from(tr.children).filter((x) => getLocalName(x) === 'tc')) {
          const cellTexts = Array.from(tc.children)
            .filter((x) => getLocalName(x) === 'p')
            .map((p) => extractParagraphWithFormatting(p).text)
            .filter(Boolean);
          rowCells.push(cellTexts.join(' '));
        }
        if (rowCells.some(Boolean)) tableRows.push(rowCells);
      }
      if (tableRows.length >= 2) tableMatrices.push(tableRows);
    }
  }

  // Nếu Word chứa bảng chuẩn và ít đoạn rời bên ngoài -> ưu tiên phân tích dạng bảng
  const combinedText = lines.join('\n');
  const textParsed = combinedText.trim() ? parseWordQuestionText(combinedText) : null;
  if (tableMatrices.length > 0 && (!textParsed || textParsed.items.length === 0)) {
    const firstTableResult = parseSpreadsheetTableRows(tableMatrices[0]);
    if (firstTableResult.items.length > 0) {
      return {
        mode: 'TABLE',
        result: {
          ...firstTableResult,
          sourceNote: `Đã đọc bảng câu hỏi từ tệp Word "${file.name}" (${firstTableResult.items.length} câu).`,
        },
      };
    }
  }

  const parsed = parseWordQuestionText(combinedText);
  return {
    mode: 'TEXT',
    extractedText: combinedText,
    result: {
      ...parsed,
      sourceNote: `Đã trích xuất nội dung từ tệp Word "${file.name}". Bạn có thể chỉnh sửa nhanh bên trên trước khi lưu.`,
    },
  };
}

export async function downloadExcelTemplate(): Promise<void> {
  const writeXlsxFile = (await import('write-excel-file/browser')).default;
  // Excel styling requires literal HEX values (cannot read CSS variables).
  const headerStyle = { fontWeight: 'bold' as const, backgroundColor: '#E0EDFF', color: '#0057C2' };
  const rows = [
    [
      { value: 'Loại câu hỏi', ...headerStyle },
      { value: 'Nội dung câu hỏi', ...headerStyle },
      { value: 'Đáp án A', ...headerStyle },
      { value: 'Đáp án B', ...headerStyle },
      { value: 'Đáp án C', ...headerStyle },
      { value: 'Đáp án D', ...headerStyle },
      { value: 'Đáp án đúng', ...headerStyle },
      { value: 'Điểm', ...headerStyle },
      { value: 'Độ khó', ...headerStyle },
      { value: 'Giải thích', ...headerStyle },
    ],
    [
      { value: 'Trắc nghiệm 1 đáp án' },
      { value: '2 + 3 × 4 bằng bao nhiêu?' },
      { value: '20' },
      { value: '14' },
      { value: '24' },
      { value: '10' },
      { value: 'B' },
      { value: 1 },
      { value: 'Dễ' },
      { value: 'Thực hiện phép nhân trước, phép cộng sau: 2 + 12 = 14.' },
    ],
    [
      { value: 'Nhiều đáp án' },
      { value: 'Những số nào sau đây chia hết cho 2?' },
      { value: '12' },
      { value: '15' },
      { value: '24' },
      { value: '31' },
      { value: 'A, C' },
      { value: 2 },
      { value: 'Trung bình' },
      { value: 'Số chẵn có tận cùng là 0, 2, 4, 6, 8 chia hết cho 2.' },
    ],
    [
      { value: 'Đúng / Sai' },
      { value: 'Phân số có mẫu số bằng 0 là phân số hợp lệ.' },
      { value: '' },
      { value: '' },
      { value: '' },
      { value: '' },
      { value: 'Sai' },
      { value: 1 },
      { value: 'Dễ' },
      { value: 'Mẫu số của phân số luôn phải khác 0.' },
    ],
    [
      { value: 'Tự luận' },
      { value: 'Trình bày quy tắc quy đồng mẫu số hai phân số.' },
      { value: '' },
      { value: '' },
      { value: '' },
      { value: '' },
      { value: 'Tìm mẫu số chung rồi nhân cả tử và mẫu với thừa số phụ tương ứng.' },
      { value: 2 },
      { value: 'Khó' },
      { value: 'Đảm bảo cùng mẫu số dương trước khi cộng hoặc trừ.' },
    ],
  ];

  const blob = await writeXlsxFile(rows, {
    sheet: 'DanhSachCauHoi',
    columns: [
      { width: 22 },
      { width: 42 },
      { width: 16 },
      { width: 16 },
      { width: 16 },
      { width: 16 },
      { width: 14 },
      { width: 8 },
      { width: 14 },
      { width: 40 },
    ],
  }).toBlob();

  saveBlob({ blob, filename: 'mau-import-cau-hoi-lmsplus.xlsx' });
}

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function downloadDocxTemplate(): Promise<void> {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();

  const sampleParagraphs = [
    'MẪU DANH SÁCH CÂU HỎI WORD (.DOCX) — LMSPLUS',
    'Câu 1: Kết quả của phép tính 25 + 15 × 2 bằng bao nhiêu?',
    'A. 80',
    'B. 55',
    'C. 40',
    'D. 65',
    'Đáp án: B',
    'Độ khó: Dễ',
    'Điểm: 1',
    'Lời giải: Thực hiện phép nhân trước, phép cộng sau: 25 + 30 = 55.',
    '',
    'Câu 2: Những số nào dưới đây chia hết cho cả 2 và 5?',
    'A. 105',
    'B. 230',
    'C. 450',
    'D. 315',
    'Đáp án: B, C',
    'Độ khó: Trung bình',
    'Điểm: 2',
    'Giải thích: Số chia hết cho cả 2 và 5 có chữ số tận cùng là 0.',
    '',
    'Câu 3: Nêu quy tắc rút gọn phân số về phân số tối giản.',
    'Độ khó: Khó',
    'Điểm: 2',
    'Lời giải: Chia cả tử số và mẫu số cho ước chung lớn nhất khác 1 của chúng.',
  ];

  const paragraphsXml = sampleParagraphs
    .map((line, idx) => {
      if (!line) return '<w:p/>';
      const boldTag = idx === 0 ? '<w:rPr><w:b/></w:rPr>' : '';
      return `<w:p><w:r>${boldTag}<w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>`;
    })
    .join('');

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );

  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${paragraphsXml}<w:sectPr/></w:body>
</w:document>`
  );

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  saveBlob({ blob, filename: 'mau-import-cau-hoi-lmsplus.docx' });
}
