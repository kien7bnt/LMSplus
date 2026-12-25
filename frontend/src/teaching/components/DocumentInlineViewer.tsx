/**
 * DocumentInlineViewer — Xem trực tiếp tài liệu bài giảng trong trình duyệt (0 dependency mới, 100% React JSX chống XSS).
 * Hỗ trợ:
 *  - PDF (iframe)
 *  - Ảnh (PNG/JPG/GIF/WebP), Audio (MP3/WAV/OGG/M4A), Video (MP4/WebM/M4V/MOV)
 *  - Word (.docx): đoạn văn, tiêu đề, in đậm/nghiêng/gạch chân, bảng và ảnh nhúng (jszip + DOMParser)
 *  - PowerPoint (.pptx): từng slide theo thứ tự, tiêu đề, gạch đầu dòng, bảng, ảnh nhúng và ghi chú
 *  - Excel (.xlsx): nhiều sheet bằng read-excel-file/browser
 *  - Văn bản / dữ liệu (.txt, .md, .csv, .json)
 */
import React, { useEffect, useState } from 'react';
import { Btn, Loading, SegmentedControl } from '../ui';

type DocKind = 'pdf' | 'image' | 'audio' | 'video' | 'docx' | 'pptx' | 'xlsx' | 'csv' | 'json' | 'text' | 'unsupported';

interface DocxRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

type DocxBlock =
  | { kind: 'heading'; level: number; runs: DocxRun[] }
  | { kind: 'paragraph'; runs: DocxRun[]; images: string[] }
  | { kind: 'table'; rows: string[][] };

interface PptxSlide {
  index: number;
  title: string;
  paragraphs: string[];
  tables: string[][][];
  images: string[];
  notes: string;
}

interface ParsedSheet {
  name: string;
  rows: string[][];
  totalRows: number;
  truncated: boolean;
}

type ParsedDoc =
  | { kind: 'docx'; blocks: DocxBlock[]; objectUrls: string[] }
  | { kind: 'pptx'; slides: PptxSlide[]; objectUrls: string[] }
  | { kind: 'xlsx'; sheets: ParsedSheet[] }
  | { kind: 'csv'; rows: string[][]; totalRows: number; truncated: boolean }
  | { kind: 'json'; text: string }
  | { kind: 'text'; text: string; truncated: boolean };

const MAX_TABLE_ROWS = 200;
const MAX_TABLE_COLS = 30;
const MAX_TEXT_CHARS = 120_000;

function localName(el: Element): string {
  return el.localName || el.tagName.split(':').pop() || '';
}

function getAttr(el: Element, name: string): string {
  return (
    el.getAttribute(name) ||
    el.getAttribute(`r:${name}`) ||
    el.getAttribute(`w:${name}`) ||
    el.getAttribute(`a:${name}`) ||
    ''
  );
}

function safeImageMime(pathStr: string): string | null {
  const lower = pathStr.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  return null;
}

function normalizeZipPath(baseDir: string, target: string): string {
  if (target.startsWith('/')) return target.replace(/^\/+/, '');
  const parts = [...baseDir.split('/').filter(Boolean), ...target.split('/')];
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

async function loadRelsMap(zip: import('jszip'), relsPath: string): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const entry = zip.file(relsPath);
  if (!entry) return map;
  try {
    const xml = new DOMParser().parseFromString(await entry.async('text'), 'application/xml');
    for (const rel of Array.from(xml.getElementsByTagName('*')).filter((e) => localName(e) === 'Relationship')) {
      const id = rel.getAttribute('Id') || '';
      const target = rel.getAttribute('Target') || '';
      if (id && target && rel.getAttribute('TargetMode') !== 'External') {
        map.set(id, target);
      }
    }
  } catch {
    // ignore malformed rels
  }
  return map;
}

function detectDocKind(url: string, fileName?: string | null, mimeType?: string | null, resourceType?: string | null): DocKind {
  const mime = String(mimeType || '').toLowerCase();
  const cleanName = String(fileName || url.split('?')[0] || '').toLowerCase();
  const extMatch = cleanName.match(/\.([a-z0-9]+)$/);
  const ext = extMatch ? extMatch[1] : '';

  if (resourceType === 'PDF' || mime === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (ext === 'docx' || mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'docx';
  if (ext === 'pptx' || mime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation') return 'pptx';
  if (ext === 'xlsx' || mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') return 'xlsx';
  if (ext === 'csv' || mime.startsWith('text/csv')) return 'csv';
  if (ext === 'json' || mime.startsWith('application/json')) return 'json';
  if (['txt', 'md'].includes(ext) || mime.startsWith('text/plain') || mime.startsWith('text/markdown')) return 'text';
  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)) return 'image';
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a'].includes(ext)) return 'audio';
  if (mime.startsWith('video/') || ['mp4', 'webm', 'm4v', 'mov'].includes(ext)) return 'video';
  if (!mime && !ext && resourceType === 'PDF') return 'pdf';
  return 'unsupported';
}

function extractDocxRuns(node: Element): DocxRun[] {
  const runs: DocxRun[] = [];
  const walk = (el: Element) => {
    const tag = localName(el);
    if (tag === 'r') {
      const rPr = Array.from(el.children).find((c) => localName(c) === 'rPr');
      const bold = rPr ? Array.from(rPr.children).some((c) => localName(c) === 'b' && getAttr(c, 'val') !== '0' && getAttr(c, 'val') !== 'false') : false;
      const italic = rPr ? Array.from(rPr.children).some((c) => localName(c) === 'i' && getAttr(c, 'val') !== '0' && getAttr(c, 'val') !== 'false') : false;
      const underline = rPr ? Array.from(rPr.children).some((c) => localName(c) === 'u' && getAttr(c, 'val') !== 'none') : false;
      let txt = '';
      for (const ch of Array.from(el.children)) {
        const cn = localName(ch);
        if (cn === 't') txt += ch.textContent || '';
        else if (cn === 'tab') txt += '\t';
        else if (cn === 'br') txt += '\n';
      }
      if (txt) runs.push({ text: txt, bold, italic, underline });
      return;
    }
    for (const ch of Array.from(el.children)) walk(ch);
  };
  walk(node);
  return runs;
}

async function parseDocxBuffer(buf: ArrayBuffer): Promise<Extract<ParsedDoc, { kind: 'docx' }>> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buf);
  const docEntry = zip.file('word/document.xml');
  if (!docEntry) throw new Error('Tệp Word (.docx) không có nội dung word/document.xml.');
  const docXml = new DOMParser().parseFromString(await docEntry.async('text'), 'application/xml');
  if (docXml.getElementsByTagName('parsererror').length > 0) {
    throw new Error('Không thể đọc cấu trúc XML bên trong tệp Word.');
  }

  const rels = await loadRelsMap(zip, 'word/_rels/document.xml.rels');
  const mediaCache = new Map<string, string>();
  const objectUrls: string[] = [];
  const resolveRelImage = async (rId: string): Promise<string | null> => {
    const target = rels.get(rId);
    if (!target) return null;
    const fullPath = normalizeZipPath('word', target);
    if (mediaCache.has(fullPath)) return mediaCache.get(fullPath)!;
    const mime = safeImageMime(fullPath);
    if (!mime) return null;
    const mediaEntry = zip.file(fullPath);
    if (!mediaEntry) return null;
    const u = URL.createObjectURL(new Blob([await mediaEntry.async('arraybuffer')], { type: mime }));
    mediaCache.set(fullPath, u);
    objectUrls.push(u);
    return u;
  };

  const body = Array.from(docXml.documentElement.children).find((c) => localName(c) === 'body');
  const blocks: DocxBlock[] = [];
  if (body) {
    for (const child of Array.from(body.children)) {
      const tag = localName(child);
      if (tag === 'p') {
        const pPr = Array.from(child.children).find((c) => localName(c) === 'pPr');
        const pStyle = pPr ? Array.from(pPr.children).find((c) => localName(c) === 'pStyle') : undefined;
        const styleVal = pStyle ? getAttr(pStyle, 'val') : '';
        const runs = extractDocxRuns(child);
        const images: string[] = [];
        for (const el of Array.from(child.getElementsByTagName('*'))) {
          if (localName(el) === 'blip') {
            const embedId = el.getAttribute('r:embed') || el.getAttribute('embed') || '';
            if (embedId) {
              const imgUrl = await resolveRelImage(embedId);
              if (imgUrl) images.push(imgUrl);
            }
          }
        }
        const headingMatch = styleVal.match(/^(?:Heading|Title)(\d*)$/i);
        if (headingMatch && runs.some((r) => r.text.trim())) {
          const level = headingMatch[1] ? Math.max(1, Math.min(4, Number(headingMatch[1]))) : 1;
          blocks.push({ kind: 'heading', level, runs });
        } else if (runs.some((r) => r.text.trim()) || images.length > 0) {
          blocks.push({ kind: 'paragraph', runs, images });
        }
      } else if (tag === 'tbl') {
        const rows: string[][] = [];
        for (const tr of Array.from(child.children).filter((c) => localName(c) === 'tr')) {
          const cells = Array.from(tr.children)
            .filter((c) => localName(c) === 'tc')
            .map((tc) =>
              Array.from(tc.children)
                .filter((c) => localName(c) === 'p')
                .map((p) => extractDocxRuns(p).map((r) => r.text).join(''))
                .join('\n')
                .trim()
            );
          if (cells.length) rows.push(cells);
        }
        if (rows.length) blocks.push({ kind: 'table', rows });
      }
    }
  }
  return { kind: 'docx', blocks, objectUrls };
}

function extractDrawingTextParagraphs(container: Element): string[] {
  const out: string[] = [];
  for (const p of Array.from(container.getElementsByTagName('*')).filter((e) => localName(e) === 'p')) {
    const line = Array.from(p.getElementsByTagName('*'))
      .filter((e) => localName(e) === 't' || localName(e) === 'br')
      .map((e) => (localName(e) === 'br' ? '\n' : e.textContent || ''))
      .join('')
      .trim();
    if (line) out.push(line);
  }
  return out;
}

async function parsePptxBuffer(buf: ArrayBuffer): Promise<Extract<ParsedDoc, { kind: 'pptx' }>> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buf);
  const slideEntries = Object.keys(zip.files)
    .map((name) => {
      const m = name.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
      return m ? { name, num: Number(m[1]) } : null;
    })
    .filter((x): x is { name: string; num: number } => Boolean(x))
    .sort((a, b) => a.num - b.num);

  if (slideEntries.length === 0) throw new Error('Tệp PowerPoint (.pptx) không có slide hợp lệ.');

  const objectUrls: string[] = [];
  const mediaCache = new Map<string, string>();
  const slides: PptxSlide[] = [];

  for (const entry of slideEntries) {
    const xmlStr = await zip.file(entry.name)!.async('text');
    const docXml = new DOMParser().parseFromString(xmlStr, 'application/xml');
    const rels = await loadRelsMap(zip, `ppt/slides/_rels/slide${entry.num}.xml.rels`);

    const allShapes = Array.from(docXml.getElementsByTagName('*')).filter((e) => localName(e) === 'sp');
    let title = '';
    const paragraphs: string[] = [];
    for (const sp of allShapes) {
      const phEl = Array.from(sp.getElementsByTagName('*')).find((e) => localName(e) === 'ph');
      const phType = phEl ? phEl.getAttribute('type') || '' : '';
      const lines = extractDrawingTextParagraphs(sp);
      if (!lines.length) continue;
      if (!title && (phType === 'title' || phType === 'ctrTitle')) {
        title = lines.join(' ');
      } else {
        paragraphs.push(...lines);
      }
    }

    const tables: string[][][] = [];
    for (const tbl of Array.from(docXml.getElementsByTagName('*')).filter((e) => localName(e) === 'tbl')) {
      const rows: string[][] = [];
      for (const tr of Array.from(tbl.children).filter((c) => localName(c) === 'tr')) {
        const cells = Array.from(tr.children)
          .filter((c) => localName(c) === 'tc')
          .map((tc) => extractDrawingTextParagraphs(tc).join('\n'));
        if (cells.length) rows.push(cells);
      }
      if (rows.length) tables.push(rows);
    }

    const images: string[] = [];
    for (const el of Array.from(docXml.getElementsByTagName('*')).filter((e) => localName(e) === 'blip')) {
      const embedId = el.getAttribute('r:embed') || el.getAttribute('embed') || '';
      const target = embedId ? rels.get(embedId) : undefined;
      if (!target) continue;
      const fullPath = normalizeZipPath('ppt/slides', target);
      if (mediaCache.has(fullPath)) {
        images.push(mediaCache.get(fullPath)!);
        continue;
      }
      const mime = safeImageMime(fullPath);
      const mediaFile = mime ? zip.file(fullPath) : null;
      if (!mime || !mediaFile) continue;
      const u = URL.createObjectURL(new Blob([await mediaFile.async('arraybuffer')], { type: mime }));
      mediaCache.set(fullPath, u);
      objectUrls.push(u);
      images.push(u);
    }

    let notes = '';
    for (const target of rels.values()) {
      if (/notesSlide/i.test(target)) {
        const notePath = normalizeZipPath('ppt/slides', target);
        const noteFile = zip.file(notePath);
        if (noteFile) {
          const noteXml = new DOMParser().parseFromString(await noteFile.async('text'), 'application/xml');
          notes = extractDrawingTextParagraphs(noteXml.documentElement).join('\n').trim();
        }
        break;
      }
    }

    slides.push({ index: entry.num, title, paragraphs, tables, images, notes });
  }

  return { kind: 'pptx', slides, objectUrls };
}

function parseCsvRows(text: string): { rows: string[][]; totalRows: number; truncated: boolean } {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  const nonEmpty = rows.filter((r) => r.some((c) => c.trim() !== ''));
  return {
    rows: nonEmpty.slice(0, MAX_TABLE_ROWS).map((r) => r.slice(0, MAX_TABLE_COLS)),
    totalRows: nonEmpty.length,
    truncated: nonEmpty.length > MAX_TABLE_ROWS,
  };
}

function renderRuns(runs: DocxRun[]) {
  return runs.map((r, i) => {
    const style: React.CSSProperties = {
      fontWeight: r.bold ? 600 : undefined,
      fontStyle: r.italic ? 'italic' : undefined,
      textDecoration: r.underline ? 'underline' : undefined,
    };
    return (
      <span key={i} style={style}>
        {r.text}
      </span>
    );
  });
}

export interface DocumentInlineViewerProps {
  url: string;
  fileName?: string | null;
  mimeType?: string | null;
  resourceType?: string | null;
  title?: string;
  allowDownload?: boolean;
}

export const DocumentInlineViewer: React.FC<DocumentInlineViewerProps> = ({
  url,
  fileName,
  mimeType,
  resourceType,
  title = 'Tài liệu',
  allowDownload = true,
}) => {
  const kind = detectDocKind(url, fileName, mimeType, resourceType);
  const needsClientParse = ['docx', 'pptx', 'xlsx', 'csv', 'json', 'text'].includes(kind);

  const [loading, setLoading] = useState(needsClientParse);
  const [error, setError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedDoc | null>(null);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!needsClientParse || !url) {
      setLoading(false);
      setError(null);
      setParsed(null);
      return;
    }

    const ctrl = new AbortController();
    let urlsToRevoke: string[] = [];
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      setError(null);
      setParsed(null);
      setActiveSheetIdx(0);
      try {
        const res = await fetch(url, { signal: ctrl.signal, credentials: 'include' });
        if (!res.ok) {
          throw new Error(`Không tải được tệp để xem trước (HTTP ${res.status}).`);
        }
        let next: ParsedDoc;
        if (kind === 'docx') {
          const buf = await res.arrayBuffer();
          next = await parseDocxBuffer(buf);
          urlsToRevoke = next.objectUrls;
        } else if (kind === 'pptx') {
          const buf = await res.arrayBuffer();
          next = await parsePptxBuffer(buf);
          urlsToRevoke = next.objectUrls;
        } else if (kind === 'xlsx') {
          const buf = await res.arrayBuffer();
          const mod = await import('read-excel-file/browser');
          const readXlsx = mod.default;
          const rawSheets = await readXlsx(new Blob([buf]));
          const sheets: ParsedSheet[] = rawSheets.map((sh) => {
            const totalRows = sh.data.length;
            const rows = sh.data.slice(0, MAX_TABLE_ROWS).map((r) =>
              r.slice(0, MAX_TABLE_COLS).map((cell) => {
                if (cell === null || cell === undefined) return '';
                if (cell instanceof Date) return cell.toLocaleDateString('vi-VN');
                return String(cell);
              })
            );
            return { name: sh.sheet || 'Trang tính', rows, totalRows, truncated: totalRows > MAX_TABLE_ROWS };
          });
          next = { kind: 'xlsx', sheets };
        } else if (kind === 'csv') {
          const txt = await res.text();
          next = { kind: 'csv', ...parseCsvRows(txt) };
        } else if (kind === 'json') {
          const txt = await res.text();
          let formatted = txt;
          try {
            formatted = JSON.stringify(JSON.parse(txt), null, 2);
          } catch {
            // show raw json if malformed
          }
          next = { kind: 'json', text: formatted.slice(0, MAX_TEXT_CHARS) };
        } else {
          const txt = await res.text();
          next = { kind: 'text', text: txt.slice(0, MAX_TEXT_CHARS), truncated: txt.length > MAX_TEXT_CHARS };
        }

        if (!cancelled) {
          setParsed(next);
          setLoading(false);
        } else {
          urlsToRevoke.forEach((u) => URL.revokeObjectURL(u));
        }
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return;
        setError(err instanceof Error ? err.message : 'Không thể đọc nội dung tệp để xem trước.');
        setLoading(false);
      }
    };

    void load();

    return () => {
      cancelled = true;
      ctrl.abort();
      urlsToRevoke.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [url, kind, needsClientParse, reloadTick]);

  if (kind === 'pdf') {
    const iframeSrc = !allowDownload && !url.includes('#') ? `${url}#toolbar=0` : url;
    return <iframe src={iframeSrc} title={title} className="ls-pdf-frame" />;
  }

  if (kind === 'image') {
    return (
      <div style={{ padding: 12 }}>
        <img src={url} alt={title} loading="lazy" decoding="async" className="qd-media-img" />
      </div>
    );
  }

  if (kind === 'audio') {
    return (
      <div style={{ padding: 12 }}>
        <audio controls preload="metadata" src={url} className="qd-media-audio" />
      </div>
    );
  }

  if (kind === 'video') {
    return (
      <div style={{ padding: 12 }}>
        <video controls preload="metadata" src={url} className="qd-media-video" />
      </div>
    );
  }

  if (kind === 'unsupported') {
    const isLegacyOffice = /\.(doc|ppt|xls)$/i.test(String(fileName || ''));
    return (
      <div className="t-sub" style={{ padding: 16 }}>
        {isLegacyOffice
          ? 'Định dạng Office cũ (.doc / .ppt / .xls) chưa hỗ trợ đọc trực tiếp trên trình duyệt. Hãy chuyển sang .docx / .pptx / .xlsx hoặc nhấn "Tải xuống" để mở trên thiết bị.'
          : allowDownload
            ? 'Định dạng tệp nén / nhị phân này không xem trực tiếp được trong trình duyệt. Vui lòng nhấn "Tải xuống" để mở trên thiết bị.'
            : 'Tệp tài liệu đã sẵn sàng trong kho học liệu khóa học.'}
      </div>
    );
  }

  if (loading) {
    return (
      <div style={{ padding: 16 }}>
        <Loading rows={4} />
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'flex-start' }}>
        <span className="t-sub" role="alert">{error}</span>
        <Btn small variant="secondary" onClick={() => setReloadTick((v) => v + 1)}>Thử tải lại</Btn>
      </div>
    );
  }

  if (!parsed) return null;

  const containerStyle: React.CSSProperties = {
    maxHeight: 560,
    overflowY: 'auto',
    padding: 20,
    background: 'var(--bg-surface)',
    color: 'var(--text-primary)',
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
  };

  if (parsed.kind === 'docx') {
    if (parsed.blocks.length === 0) {
      return <div className="t-sub" style={{ padding: 16 }}>Tài liệu Word không có nội dung văn bản để hiển thị.</div>;
    }
    return (
      <div style={containerStyle}>
        <div style={{ maxWidth: '72ch', width: '100%', display: 'flex', flexDirection: 'column', gap: 10, lineHeight: 1.65 }}>
          {parsed.blocks.map((blk, i) => {
            if (blk.kind === 'heading') {
              const fontSize = blk.level === 1 ? 20 : blk.level === 2 ? 17 : 15;
              return (
                <div key={i} style={{ fontSize, fontWeight: 700, marginTop: i > 0 ? 8 : 0, color: 'var(--text-primary)' }}>
                  {renderRuns(blk.runs)}
                </div>
              );
            }
            if (blk.kind === 'table') {
              return (
                <div key={i} className="t-table-wrap">
                  <table className="t-table">
                    <tbody>
                      {blk.rows.map((row, ri) => (
                        <tr key={ri}>
                          {row.map((cell, ci) => (
                            <td key={ci} style={{ whiteSpace: 'pre-wrap', fontWeight: ri === 0 ? 600 : undefined }}>
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            }
            return (
              <React.Fragment key={i}>
                {blk.runs.some((r) => r.text.trim()) && (
                  <p style={{ margin: 0, whiteSpace: 'pre-wrap', fontSize: 14 }}>
                    {renderRuns(blk.runs)}
                  </p>
                )}
                {blk.images.map((imgUrl, ii) => (
                  <img
                    key={ii}
                    src={imgUrl}
                    alt={`${title} - Hình ${ii + 1}`}
                    loading="lazy"
                    decoding="async"
                    style={{ maxWidth: '100%', height: 'auto', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-subtle)' }}
                  />
                ))}
              </React.Fragment>
            );
          })}
        </div>
      </div>
    );
  }

  if (parsed.kind === 'pptx') {
    return (
      <div style={containerStyle}>
        {parsed.slides.map((sl) => (
          <section
            key={sl.index}
            style={{
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-md)',
              padding: 16,
              background: 'var(--bg-surface)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, borderBottom: '1px solid var(--border-subtle)', paddingBottom: 8 }}>
              <strong style={{ fontSize: 15, color: 'var(--text-primary)' }}>
                {sl.title || `Slide ${sl.index}`}
              </strong>
              <span className="t-small t-muted tabular-nums">
                {sl.index} / {parsed.slides.length}
              </span>
            </div>
            {sl.paragraphs.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 14, lineHeight: 1.55 }}>
                {sl.paragraphs.map((line, li) => (
                  <p key={li} style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{line}</p>
                ))}
              </div>
            )}
            {sl.images.map((imgUrl, ii) => (
              <img
                key={ii}
                src={imgUrl}
                alt={`Slide ${sl.index} - Hình ${ii + 1}`}
                loading="lazy"
                decoding="async"
                style={{ maxWidth: '100%', height: 'auto', borderRadius: 'var(--radius-sm)' }}
              />
            ))}
            {sl.tables.map((rows, ti) => (
              <div key={ti} className="t-table-wrap">
                <table className="t-table">
                  <tbody>
                    {rows.map((row, ri) => (
                      <tr key={ri}>
                        {row.map((cell, ci) => (
                          <td key={ci} style={{ whiteSpace: 'pre-wrap', fontWeight: ri === 0 ? 600 : undefined }}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
            {sl.notes && (
              <details style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                <summary style={{ cursor: 'pointer' }}>Ghi chú trình bày</summary>
                <p style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap' }}>{sl.notes}</p>
              </details>
            )}
          </section>
        ))}
      </div>
    );
  }

  if (parsed.kind === 'xlsx') {
    const sheet = parsed.sheets[activeSheetIdx] || parsed.sheets[0];
    if (!sheet) return <div className="t-sub" style={{ padding: 16 }}>Tệp Excel chưa có dữ liệu.</div>;
    return (
      <div style={containerStyle}>
        {parsed.sheets.length > 1 && (
          <SegmentedControl
            ariaLabel="Chọn trang tính Excel"
            value={String(activeSheetIdx)}
            onChange={(val) => setActiveSheetIdx(Number(val))}
            options={parsed.sheets.map((sh, i) => ({ value: String(i), label: sh.name }))}
          />
        )}
        <div className="t-table-wrap">
          <table className="t-table">
            <tbody>
              {sheet.rows.map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => (
                    <td key={ci} style={{ whiteSpace: 'nowrap', fontWeight: ri === 0 ? 600 : undefined }}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {sheet.truncated && (
          <span className="t-small t-muted">
            Đang hiển thị {MAX_TABLE_ROWS} / {sheet.totalRows} dòng đầu tiên. Nhấn &quot;Tải xuống&quot; để xem đầy đủ.
          </span>
        )}
      </div>
    );
  }

  if (parsed.kind === 'csv') {
    return (
      <div style={containerStyle}>
        <div className="t-table-wrap">
          <table className="t-table">
            <tbody>
              {parsed.rows.map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => (
                    <td key={ci} style={{ whiteSpace: 'nowrap', fontWeight: ri === 0 ? 600 : undefined }}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {parsed.truncated && (
          <span className="t-small t-muted">
            Đang hiển thị {MAX_TABLE_ROWS} / {parsed.totalRows} dòng đầu tiên. Nhấn &quot;Tải xuống&quot; để xem đầy đủ.
          </span>
        )}
      </div>
    );
  }

  return (
    <div style={containerStyle}>
      <pre
        style={{
          margin: 0,
          padding: 16,
          background: 'var(--bg-shell-canvas)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 'var(--radius-md)',
          fontSize: 13,
          lineHeight: 1.55,
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
        }}
      >
        {parsed.text}
      </pre>
      {'truncated' in parsed && parsed.truncated && (
        <span className="t-small t-muted">Nội dung dài đã được rút gọn khi xem trước. Nhấn &quot;Tải xuống&quot; để xem toàn bộ.</span>
      )}
    </div>
  );
};
