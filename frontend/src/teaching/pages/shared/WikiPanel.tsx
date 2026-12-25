/**
 * Wiki Môn học (Subject Wiki) — CRUD, lịch sử phiên bản & hiển thị cho học viên.
 */
import React, { useState } from 'react';
import { WikiPageDetail, WikiPageItem, masterApi } from '../../api';
import { LatexInputControl, MathText, normalizeLegacyMathEscapes } from '../../components/LatexSupport';
import { WikiMarkdownView, WikiReaderProvider } from '../../WikiText';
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
  SearchInput,
  UiSelect,
  errMsg,
  fmtDateTime,
  useAsync,
  useDebounced,
  useToast,
} from '../../ui';
import { IconEdit, IconEye, IconFile, IconPlus, IconTrash } from '../../components/Icons';

const WikiLinkedLessonsSection: React.FC<{ detail: WikiPageDetail }> = ({ detail }) => {
  const lessons = detail.linked_lessons || [];
  return (
    <div className="wiki-detail-lessons">
      <strong className="t-small tabular-nums">Bài học gắn kết ({lessons.length})</strong>
      {lessons.length === 0 ? (
        <span className="t-small t-muted">Chưa có bài học nào gắn kết hoặc nhắc tới thuật ngữ này.</span>
      ) : (
        <ul className="wiki-linked-lessons-list">
          {lessons.map((ls) => {
            const pathText = [ls.topic_title, ls.chapter_title].filter(Boolean).join(' › ');
            const sourceText =
              ls.match_source === 'DIRECT'
                ? 'Gắn trực tiếp'
                : ls.match_source === 'EXPLICIT'
                  ? 'Liên kết [[Wiki]]'
                  : 'Nhắc tới trong bài';
            return (
              <li key={ls.id} className="wiki-linked-lesson-row">
                <div className="wiki-linked-lesson-row__main">
                  <span className="wiki-linked-lesson-row__icon" aria-hidden="true">
                    <IconFile size={14} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div className="wiki-linked-lesson-row__title">{ls.title}</div>
                    <div className="wiki-linked-lesson-row__path">
                      {[pathText, sourceText].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                </div>
                {ls.matched_terms.length > 0 && (
                  <div className="wiki-linked-lesson-row__terms">
                    {ls.matched_terms.slice(0, 3).map((term) => (
                      <span key={term} className="wiki-tag-pill">
                        {term}
                      </span>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export const CourseWikiPanel: React.FC<{ courseId: string; lessonIdFilter?: string }> = ({ courseId, lessonIdFilter }) => {
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') =>
    toast({ title, detail: detail || undefined, tone });
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const res = useAsync(
    () => masterApi.listCourseWiki(courseId, { q: dq, lesson_id: lessonIdFilter }),
    [courseId, dq, lessonIdFilter]
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const [editing, setEditing] = useState<WikiPageItem | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Pick<WikiPageItem, 'id' | 'title'> | null>(null);

  const activeDetail = useAsync(() => (activeId ? masterApi.getWikiPage(activeId) : Promise.resolve(null)), [activeId]);

  if (res.loading) return <Loading rows={4} />;
  if (res.error) return <ErrorState error={res.error} onRetry={res.reload} />;
  const data = res.data!;

  return (
    <Card
      title="Wiki & Kiến thức trọng tâm môn học"
      actions={
        data.can_edit ? (
          <Btn small variant="primary" onClick={() => setCreating(true)} icon={<IconPlus size={14} />}>
            Tạo Wiki thuật ngữ
          </Btn>
        ) : undefined
      }
    >
      <div className="t-toolbar" style={{ marginBottom: 12 }}>
        <SearchInput value={q} onChange={setQ} placeholder="Tìm theo từ khóa, nội dung Wiki…" />
      </div>

      {data.items.length === 0 ? (
        <EmptyState
          title="Chưa có trang Wiki nào"
          text="Tạo sổ tay công thức, thuật ngữ và tài liệu hướng dẫn dùng chung cho môn học."
        />
      ) : (
        <div className="wiki-split-layout">
          <div className="wiki-card-list" role="list" aria-label="Danh sách thuật ngữ Wiki">
            {data.items.map((w) => {
              const selected = activeId === w.id;
              return (
                <article
                  key={w.id}
                  role="listitem"
                  className={`wiki-item-card${selected ? ' is-selected' : ''}`}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest('button, a')) return;
                    setActiveId(w.id);
                  }}
                >
                  <div className="wiki-item-card__main">
                    <button
                      type="button"
                      className="wiki-item-card__title"
                      onClick={() => setActiveId(w.id)}
                    >
                      {w.title}
                    </button>

                    {w.tags && w.tags.length > 0 && (
                      <div className="wiki-tag-list">
                        {w.tags.map((tag) => (
                          <span key={tag} className="wiki-tag-pill">
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="wiki-item-card__meta tabular-nums">
                      <Badge kind="course" value={w.status} />
                      <span>Cập nhật {fmtDateTime(w.updated_at)}</span>
                    </div>
                  </div>

                  <div className="wiki-item-card__actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="t-icon-action"
                      onClick={() => setActiveId(w.id)}
                      aria-label={`Xem chi tiết ${w.title}`}
                      title="Xem chi tiết"
                    >
                      <IconEye size={15} />
                    </button>
                    {data.can_edit && (
                      <>
                        <button
                          type="button"
                          className="t-icon-action"
                          onClick={() => setEditing(w)}
                          aria-label={`Chỉnh sửa ${w.title}`}
                          title="Chỉnh sửa"
                        >
                          <IconEdit size={15} />
                        </button>
                        <button
                          type="button"
                          className="t-icon-action t-icon-action--danger"
                          onClick={() => setDeleteTarget(w)}
                          aria-label={`Xóa ${w.title}`}
                          title="Xóa"
                        >
                          <IconTrash size={15} />
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          <div>
            {!activeId ? (
              <EmptyState title="Chọn một thuật ngữ Wiki để xem chi tiết" />
            ) : activeDetail.loading ? (
              <Loading rows={4} />
            ) : activeDetail.error ? (
              <ErrorState error={activeDetail.error} onRetry={activeDetail.reload} />
            ) : activeDetail.data ? (
              <WikiDetailCard
                detail={activeDetail.data}
                allPages={data.items}
                onSelectPage={(p) => setActiveId(p.id)}
                onEdit={() => setEditing(activeDetail.data!)}
                onDelete={() => setDeleteTarget(activeDetail.data!)}
              />
            ) : null}
          </div>
        </div>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={`Xóa trang Wiki "${deleteTarget.title}"?`}
          message="Trang Wiki và lịch sử biên tập liên quan sẽ bị gỡ khỏi môn học."
          confirmLabel="Xóa trang Wiki"
          danger
          onCancel={() => setDeleteTarget(null)}
          onConfirm={async () => {
            try {
              await masterApi.deleteWikiPage(deleteTarget.id);
              if (activeId === deleteTarget.id) setActiveId(null);
              setDeleteTarget(null);
              push('Đã xóa trang Wiki', '', 'info');
              res.reload();
            } catch (ex) {
              push('Không xóa được trang Wiki', errMsg(ex), 'error');
            }
          }}
        />
      )}

      {(creating || editing) && (
        <WikiEditorModal
          courseId={courseId}
          lessonId={lessonIdFilter || editing?.lesson_id || null}
          existing={editing}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
          onSaved={(saved) => {
            const wasEdit = Boolean(editing);
            setCreating(false);
            setEditing(null);
            setActiveId(saved.id);
            push(wasEdit ? 'Đã cập nhật trang Wiki' : 'Đã tạo trang Wiki mới', '', 'success');
            res.reload();
            activeDetail.reload();
          }}
        />
      )}
    </Card>
  );
};

export const StudentWikiPanel: React.FC<{ classId: string; lessonId?: string }> = ({ classId, lessonId }) => {
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const res = useAsync(() => masterApi.listStudentClassWiki(classId, { q: dq, lesson_id: lessonId }), [classId, dq, lessonId]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const detail = useAsync(() => (activeId ? masterApi.getWikiPage(activeId) : Promise.resolve(null)), [activeId]);

  if (res.loading) return <Loading rows={3} />;
  if (res.error) return <ErrorState error={res.error} onRetry={res.reload} />;

  return (
    <Card title="Wiki & Sổ tay môn học">
      <div className="t-toolbar" style={{ marginBottom: 12 }}>
        <SearchInput value={q} onChange={setQ} placeholder="Tra cứu khái niệm, công thức…" />
      </div>
      {res.data!.items.length === 0 ? (
        <EmptyState title="Chưa có trang Wiki công khai" text="Giảng viên chưa đăng trang Wiki nào cho nội dung này." />
      ) : (
        <WikiReaderProvider wikiPages={res.data!.items}>
          <div className="wiki-card-list">
            {res.data!.items.map((w) => {
              const isOpen = activeId === w.id;
              const loadedDetail = isOpen && detail.data && detail.data.id === w.id ? detail.data : null;
              return (
                <article
                  key={w.id}
                  className={`wiki-item-card wiki-item-card--expandable${isOpen ? ' is-selected' : ''}`}
                >
                  <div className="wiki-item-card__row">
                    <div className="wiki-item-card__main">
                      <button
                        type="button"
                        className="wiki-item-card__title"
                        onClick={() => setActiveId(isOpen ? null : w.id)}
                      >
                        {w.title}
                      </button>
                      {w.tags && w.tags.length > 0 && (
                        <div className="wiki-tag-list">
                          {w.tags.map((tag) => (
                            <span key={tag} className="wiki-tag-pill">
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="wiki-item-card__actions">
                      <button
                        type="button"
                        className="t-icon-action"
                        onClick={() => setActiveId(isOpen ? null : w.id)}
                        aria-label={isOpen ? `Thu gọn ${w.title}` : `Xem chi tiết ${w.title}`}
                        title={isOpen ? 'Thu gọn' : 'Xem chi tiết'}
                      >
                        <IconEye size={15} />
                      </button>
                    </div>
                  </div>
                  {isOpen && (
                    <div className="m-measure" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {detail.loading && !loadedDetail && <Loading rows={2} />}
                      {detail.error && <ErrorState error={detail.error} onRetry={detail.reload} />}
                      {loadedDetail && (
                        <>
                          <div className="wiki-detail-card__meta tabular-nums" style={{ marginTop: 0 }}>
                            <span>Cập nhật {fmtDateTime(loadedDetail.updated_at)}</span>
                          </div>
                          {loadedDetail.summary && (
                            <div className="wiki-detail-summary">
                              <MathText text={loadedDetail.summary} />
                            </div>
                          )}
                          <WikiMarkdownView
                            content={loadedDetail.content_markdown}
                            wikiPages={res.data!.items}
                            excludePageId={loadedDetail.id}
                          />
                          <WikiLinkedLessonsSection detail={loadedDetail} />
                        </>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </WikiReaderProvider>
      )}
    </Card>
  );
};

const WikiDetailCard: React.FC<{
  detail: WikiPageDetail;
  allPages?: WikiPageItem[];
  onSelectPage?: (p: WikiPageItem) => void;
  onEdit?: () => void;
  onDelete: () => void | Promise<void>;
}> = ({ detail, allPages = [], onSelectPage, onEdit, onDelete }) => (
  <div className="wiki-detail-card">
    <div className="wiki-detail-card__head">
      <div style={{ minWidth: 0, flex: 1 }}>
        <h3 className="wiki-detail-card__title">{detail.title}</h3>
        <div className="wiki-detail-card__meta tabular-nums">
          <Badge kind="course" value={detail.status} />
          <span>Cập nhật {fmtDateTime(detail.updated_at)}</span>
        </div>
        {detail.tags.length > 0 && (
          <div className="wiki-tag-list" style={{ marginTop: 8 }}>
            {detail.tags.map((tag) => (
              <span key={tag} className="wiki-tag-pill">
                #{tag}
              </span>
            ))}
          </div>
        )}
      </div>
      {detail.can_edit && (
        <div className="wiki-item-card__actions">
          {onEdit && (
            <button
              type="button"
              className="t-icon-action"
              onClick={onEdit}
              aria-label={`Chỉnh sửa ${detail.title}`}
              title="Chỉnh sửa"
            >
              <IconEdit size={15} />
            </button>
          )}
          <button
            type="button"
            className="t-icon-action t-icon-action--danger"
            onClick={onDelete}
            aria-label={`Xóa ${detail.title}`}
            title="Xóa trang"
          >
            <IconTrash size={15} />
          </button>
        </div>
      )}
    </div>

    {detail.summary && (
      <div className="wiki-detail-summary">
        <MathText text={detail.summary} />
      </div>
    )}

    <div className="m-measure">
      <WikiMarkdownView
        content={detail.content_markdown}
        wikiPages={allPages}
        excludePageId={detail.id}
        onOpenWiki={onSelectPage}
      />
    </div>

    <WikiLinkedLessonsSection detail={detail} />

    {detail.revisions.length > 0 && (
      <div className="wiki-detail-revisions">
        <strong className="t-small tabular-nums">Lịch sử chỉnh sửa ({detail.revisions.length} bản)</strong>
        <ul className="wiki-detail-revisions__list">
          {detail.revisions.slice(0, 5).map((r) => (
            <li key={r.id} className="t-small t-muted tabular-nums">
              Bản {r.revision_number} · {r.change_note} — {r.edited_by_name} ({fmtDateTime(r.created_at)})
            </li>
          ))}
        </ul>
      </div>
    )}
  </div>
);

const WikiEditorModal: React.FC<{
  courseId: string;
  lessonId: string | null;
  existing: WikiPageItem | null;
  onClose: () => void;
  onSaved: (w: WikiPageItem) => void;
}> = ({ courseId, lessonId, existing, onClose, onSaved }) => {
  const [title, setTitle] = useState(existing?.title || '');
  const [summary, setSummary] = useState(normalizeLegacyMathEscapes(existing?.summary || ''));
  const [content, setContent] = useState(normalizeLegacyMathEscapes(existing?.content_markdown || ''));
  const [tagsText, setTagsText] = useState((existing?.tags || []).join(', '));
  const [status, setStatus] = useState<'DRAFT' | 'PUBLISHED'>(existing?.status === 'DRAFT' ? 'DRAFT' : 'PUBLISHED');
  const [changeNote, setChangeNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    try {
      const saved = existing
        ? await masterApi.updateWikiPage(existing.id, {
            title: title.trim(),
            summary: summary.trim(),
            content_markdown: content,
            tags,
            status,
            change_note: changeNote.trim() || 'Cập nhật nội dung Wiki',
          })
        : await masterApi.createCourseWiki(courseId, {
            title: title.trim(),
            summary: summary.trim(),
            content_markdown: content,
            tags,
            lesson_id: lessonId,
            status,
          });
      onSaved(saved);
    } catch (ex) {
      setErr(errMsg(ex));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={existing ? 'Chỉnh sửa trang Wiki' : 'Tạo trang Wiki mới'}
      onClose={onClose}
      width={720}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>
            Hủy
          </Btn>
          <Btn variant="primary" type="submit" form="wiki-edit-form" loading={busy}>
            Lưu trang Wiki
          </Btn>
        </>
      }
    >
      <form id="wiki-edit-form" className="t-form-grid" onSubmit={submit}>
        <Field label="Tiêu đề" required wide>
          <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} required />
        </Field>
        <Field label="Trạng thái">
          <UiSelect className="t-input" value={status} onChange={(e) => setStatus(e.target.value as 'DRAFT' | 'PUBLISHED')}>
            <option value="PUBLISHED">Công khai cho học viên</option>
            <option value="DRAFT">Bản nháp</option>
          </UiSelect>
        </Field>
        <Field
          label="Thẻ từ khóa tự động liên kết trong bài học (cách nhau bởi dấu phẩy)"
          hint="Khi bất kỳ từ khóa nào trong thẻ (hoặc tiêu đề trang Wiki) xuất hiện trong bài học, học viên di chuột hoặc chạm vào từ đó sẽ thấy thẻ trích dẫn nội dung kiểu Wikipedia."
          wide
        >
          <input
            className="t-input"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="VD: phân số, công thức, từ đồng nghĩa"
          />
        </Field>
        <Field label="Tóm tắt ngắn" wide>
          <input className="t-input" value={summary} onChange={(e) => setSummary(e.target.value)} />
        </Field>
        <Field label="Nội dung Wiki (hỗ trợ Markdown & công thức LaTeX $...$)" required wide>
          <LatexInputControl
            as="textarea"
            rows={8}
            defaultOpen
            hideDefaultPreview
            value={content}
            onChange={setContent}
            required
            placeholder="Nhập nội dung kiến thức, có thể dùng tiêu đề #, danh sách -, hoặc công thức LaTeX ($...$, $$...$$)…"
            toggleLabel="Công thức LaTeX"
          />
          {content.trim() && (
            <div className="latex-preview-box" style={{ marginTop: 8 }} aria-live="polite">
              <span className="latex-preview-box__label">Xem trước hiển thị Wiki (Markdown &amp; Công thức Toán)</span>
              <div className="latex-preview-box__content">
                <WikiMarkdownView content={content} />
              </div>
            </div>
          )}
        </Field>
        {existing && (
          <Field label="Ghi chú phiên bản chỉnh sửa" wide>
            <input
              className="t-input"
              value={changeNote}
              onChange={(e) => setChangeNote(e.target.value)}
              placeholder="VD: Bổ sung ví dụ minh họa"
            />
          </Field>
        )}
        {err && (
          <p className="t-field__error t-field--wide" role="alert">
            {err}
          </p>
        )}
      </form>
    </Modal>
  );
};
