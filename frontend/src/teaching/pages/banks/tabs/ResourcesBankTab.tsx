/**
 * Tab Ngân hàng tài liệu (chỉ thuộc Kho giảng dạy — TEACHING_BANK).
 */
import React, { useState } from 'react';
import {
  AssetWorkflowStatus,
  BankResourceItem,
  BankTreeCourse,
  masterApi,
  saveBlob,
  teachingApi,
} from '../../../api';
import { BankTreeSelectedNode } from '../../../components/BankFolderTreeSidebar';
import { IconDownload, IconEdit, IconEye, IconHistory, IconPlus, IconTrash } from '../../../components/Icons';
import {
  Badge,
  Btn,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  Pagination,
  SearchInput,
  SearchableSelect,
  SegmentedControl,
  UiSelect,
  errMsg,
  fmtBytes,
  useAsync,
  useDebounced,
  useToast,
} from '../../../ui';
import { CurriculumLocationCard, LeafLessonOption } from './shared';

const RESOURCE_TYPE_LABELS: Record<string, string> = {
  VIDEO: 'Video',
  DOCUMENT: 'Tài liệu',
  PDF: 'PDF',
  FILE: 'Tệp tài liệu',
  SLIDE: 'Slide bài giảng',
  LINK: 'Liên kết',
  AUDIO: 'Âm thanh',
  IMAGE: 'Hình ảnh',
};

const readFileAsBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      resolve(res.includes(',') ? res.split(',').pop() || '' : res);
    };
    reader.onerror = () => reject(new Error('Không đọc được tệp đã chọn.'));
    reader.readAsDataURL(file);
  });

export interface ResourcesBankTabProps {
  embeddedCourseId?: string;
  selectedNode: BankTreeSelectedNode;
  treeCourses?: BankTreeCourse[];
  editableCourseIds: Set<string>;
  lessonOptions: LeafLessonOption[];
  scopedLessonOptions: LeafLessonOption[];
  defaultLessonId: string;
  canCreateAny: boolean;
  treeLoading: boolean;
  reloadNonce: number;
  onReload: () => void;
  onOpenMobileTree: () => void;
  onOpenWorkflow: (assetId: string) => void;
}

export const ResourcesBankTab: React.FC<ResourcesBankTabProps> = ({
  embeddedCourseId,
  selectedNode,
  treeCourses = [],
  editableCourseIds,
  lessonOptions,
  scopedLessonOptions,
  defaultLessonId,
  canCreateAny,
  treeLoading,
  reloadNonce,
  onReload,
  onOpenMobileTree,
  onOpenWorkflow,
}) => {
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') =>
    toast({ title, detail: detail || undefined, tone });

  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [workflowFilter, setWorkflowFilter] = useState<AssetWorkflowStatus | ''>('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingResource, setEditingResource] = useState<BankResourceItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BankResourceItem | null>(null);

  const filterParams: Record<string, string | number | undefined> = {
    q: dq,
    page,
    page_size: pageSize,
    ...(workflowFilter ? { workflow_status: workflowFilter } : {}),
  };
  if (selectedNode.level === 'ALL' && embeddedCourseId) filterParams.course_id = embeddedCourseId;
  if (selectedNode.level === 'COURSE') filterParams.course_id = selectedNode.courseId;
  if (selectedNode.level === 'TOPIC') {
    filterParams.course_id = selectedNode.courseId;
    filterParams.topic_id = selectedNode.topicId;
  }
  if (selectedNode.level === 'CHAPTER') {
    filterParams.course_id = selectedNode.courseId;
    filterParams.chapter_id = selectedNode.chapterId;
  }
  if (selectedNode.level === 'LESSON') {
    filterParams.course_id = selectedNode.courseId;
    filterParams.lesson_id = selectedNode.lessonId;
  }

  const resourcesRes = useAsync(
    () => masterApi.listResourceBank(filterParams),
    [embeddedCourseId, selectedNode, dq, workflowFilter, page, pageSize, reloadNonce]
  );

  const handleDownload = async (id: string, fallbackName: string) => {
    try {
      const result = await teachingApi.downloadResource(id);
      if ('url' in result && result.url) {
        window.open(result.url, '_blank', 'noopener,noreferrer');
      } else if ('blob' in result) {
        saveBlob({ blob: result.blob, filename: result.filename || fallbackName || 'tai-nguyen' });
      }
    } catch (ex) {
      push('Không tải được tài liệu', errMsg(ex), 'error');
    }
  };

  const heading =
    selectedNode.level === 'ALL'
      ? 'Tất cả tài liệu Kho giảng dạy'
      : selectedNode.level === 'COURSE'
        ? `Tất cả tài liệu môn ${selectedNode.title}`
        : selectedNode.title;

  return (
    <div className="em-qb-main-card">
      <div className="em-qb-header">
        <div className="em-qb-header__title-wrap">
          <Btn small variant="secondary" className="em-mobile-tree-btn" onClick={onOpenMobileTree}>
            Đề cương ({selectedNode.level === 'ALL' ? 'Tất cả' : selectedNode.title})
          </Btn>
          <div style={{ minWidth: 0 }}>
            <h2 className="em-qb-heading">{heading}</h2>
            <p className="em-qb-subheading tabular-nums">
              {resourcesRes.loading && !resourcesRes.data
                ? 'Đang tải…'
                : `Tổng ${resourcesRes.data?.total ?? 0} tài liệu`}
            </p>
          </div>
        </div>

        <div className="em-qb-toolbar-actions">
          <Btn small variant="primary" disabled={!canCreateAny} onClick={() => setCreateOpen(true)} icon={<IconPlus size={14} />}>
            Đẩy / Thêm tài liệu
          </Btn>
        </div>
      </div>

      {!treeLoading && !canCreateAny && (
        <div className="m-semantic-notice" data-tone="warning">
          Chưa có bài học nào trong các môn học bạn phụ trách. Hãy tạo ít nhất 1 Chương và 1 Bài học trong{' '}
          <strong>Môn học &amp; Giáo trình</strong> để gắn học liệu.
        </div>
      )}

      <div className="t-toolbar" style={{ justifyContent: 'space-between' }}>
        <div style={{ flex: '1 1 260px', minWidth: 0 }}>
          <SearchInput
            value={q}
            onChange={(v) => {
              setQ(v);
              setPage(1);
            }}
            placeholder="Tìm tên tài liệu, thẻ…"
            label="Tìm kiếm tài liệu"
          />
        </div>
        <SearchableSelect
          searchable={false}
          ariaLabel="Lọc theo trạng thái quy trình"
          value={workflowFilter}
          onChange={(v) => {
            setWorkflowFilter(v as AssetWorkflowStatus | '');
            setPage(1);
          }}
          options={[
            { value: '', label: 'Tất cả trạng thái' },
            { value: 'OFFICIAL', label: 'Chính thức' },
            { value: 'APPROVED', label: 'Đã duyệt' },
            { value: 'REVIEW', label: 'Chờ thẩm định' },
            { value: 'DRAFT', label: 'Bản nháp' },
          ]}
        />
      </div>

      {resourcesRes.loading && !resourcesRes.data && <Loading rows={4} />}
      {resourcesRes.error && <ErrorState error={resourcesRes.error} onRetry={resourcesRes.reload} />}
      {!resourcesRes.loading && resourcesRes.data && resourcesRes.data.items.length === 0 && (
        <EmptyState title="Chưa có tài liệu nào ở nút này" />
      )}
      {resourcesRes.data && resourcesRes.data.items.length > 0 && (
        <>
          <div className={`t-table-card t-table-wrap${resourcesRes.loading ? ' em-refreshing' : ''}`}>
            <table className="t-table" style={{ tableLayout: 'fixed', width: '100%', minWidth: 960 }}>
              <colgroup>
                <col />
                <col style={{ width: 136 }} />
                <col style={{ width: 92 }} />
                <col style={{ width: 136 }} />
                <col style={{ width: 168 }} />
                <col style={{ width: 156 }} />
              </colgroup>
              <thead>
                <tr>
                  <th>Tài liệu</th>
                  <th className="t-nowrap">Phân loại tài liệu</th>
                  <th className="center t-nowrap">Phiên bản</th>
                  <th className="t-nowrap">Trạng thái</th>
                  <th>Loại &amp; Liên kết</th>
                  <th className="t-actions-col t-nowrap">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {resourcesRes.data.items.map((r) => {
                  const usageLabel = r.usage_type === 'REFERENCE' ? 'Tham khảo' : 'Bắt buộc';
                  const typeLabel = RESOURCE_TYPE_LABELS[r.resource_type] ?? r.resource_type;
                  return (
                    <tr key={r.id}>
                      <td style={{ fontSize: 13 }}>
                        <strong style={{ fontSize: 13 }}>{r.title}</strong>
                        {Array.isArray(r.tags) && r.tags.length > 0 && (
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                            {r.tags.map((tg) => (
                              <span key={tg} className="wiki-tag-pill">
                                {tg}
                              </span>
                            ))}
                          </div>
                        )}
                        {r.description && (
                          <div className="t-muted" style={{ fontSize: 11, marginTop: 2 }}>
                            {r.description}
                          </div>
                        )}
                      </td>
                      <td style={{ fontSize: 13 }}>{usageLabel}</td>
                      <td className="center">
                        <span className="t-version-pill tabular-nums">{`v${r.current_version || 1}`}</span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                          <Badge kind="assetWorkflow" value={r.workflow_status || 'OFFICIAL'} />
                          {Boolean(r.links_count && r.links_count > 1) && (
                            <span className="t-muted tabular-nums" style={{ fontSize: 11 }}>
                              {r.links_count} bài học gắn kết
                            </span>
                          )}
                        </div>
                      </td>
                      <td style={{ fontSize: 13 }}>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 3 }}>
                          <span>{typeLabel}</span>
                          {r.url ? (
                            <a href={r.url} target="_blank" rel="noopener noreferrer" className="t-row-link t-nowrap" style={{ fontSize: 11 }}>
                              Mở liên kết
                            </a>
                          ) : (
                            <button
                              type="button"
                              className="t-link-inline"
                              title={r.file_name || r.title}
                              style={{ maxWidth: 152, overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 11 }}
                              onClick={() => void handleDownload(r.id, r.file_name || r.title)}
                            >
                              <IconDownload size={13} />
                              <span>Tải về{r.file_size_bytes ? ` (${fmtBytes(r.file_size_bytes)})` : ''}</span>
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="t-actions-col">
                        <div className="t-course-row-actions">
                          {r.url ? (
                            <a
                              href={r.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="t-icon-action"
                              aria-label={`Xem tài liệu ${r.title}`}
                              title="Mở xem tài liệu"
                            >
                              <IconEye size={15} />
                            </a>
                          ) : r.asset_id ? (
                            <button
                              type="button"
                              className="t-icon-action"
                              onClick={() => onOpenWorkflow(r.asset_id!)}
                              aria-label={`Xem chi tiết tài liệu ${r.title}`}
                              title="Xem chi tiết tài liệu"
                            >
                              <IconEye size={15} />
                            </button>
                          ) : null}
                          {r.asset_id && (
                            <button
                              type="button"
                              className="t-icon-action"
                              onClick={() => onOpenWorkflow(r.asset_id!)}
                              aria-label={`Quy trình & phiên bản: ${r.title}`}
                              title="Quy trình duyệt & phiên bản"
                            >
                              <IconHistory size={15} />
                            </button>
                          )}
                          {editableCourseIds.has(r.course_id) && (
                            <>
                              <button
                                type="button"
                                className="t-icon-action"
                                onClick={() => setEditingResource(r)}
                                aria-label={`Chỉnh sửa tài liệu ${r.title}`}
                                title="Chỉnh sửa tài liệu"
                              >
                                <IconEdit size={15} />
                              </button>
                              <button
                                type="button"
                                className="t-icon-action t-icon-action--danger"
                                onClick={() => setDeleteTarget(r)}
                                aria-label={`Xóa tài liệu ${r.title}`}
                                title="Xóa tài liệu"
                              >
                                <IconTrash size={15} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination
            page={page}
            pageSize={resourcesRes.data.page_size}
            total={resourcesRes.data.total}
            itemLabel="tài liệu"
            alwaysShow
            onChange={setPage}
            onPageSizeChange={(nextSize) => {
              setPageSize(nextSize);
              setPage(1);
            }}
          />
        </>
      )}

      {(createOpen || editingResource) && canCreateAny && (
        <CreateBankResourceModal
          options={
            editingResource
              ? lessonOptions.filter((o) => o.courseId === editingResource.course_id)
              : lessonOptions
          }
          treeCourses={treeCourses}
          lockedCourseId={editingResource?.course_id || embeddedCourseId}
          defaultLessonId={editingResource?.lesson_id || defaultLessonId}
          existing={editingResource}
          onClose={() => {
            setCreateOpen(false);
            setEditingResource(null);
          }}
          onSaved={() => {
            const wasEdit = Boolean(editingResource);
            setCreateOpen(false);
            setEditingResource(null);
            push(wasEdit ? 'Đã cập nhật tài liệu' : 'Đã thêm tài liệu vào Kho giảng dạy', '', 'success');
            onReload();
          }}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={`Xóa tài liệu "${deleteTarget.title}"?`}
          message="Tài liệu sẽ bị gỡ khỏi danh mục Kho giảng dạy."
          confirmLabel="Xác nhận xóa"
          danger
          onCancel={() => setDeleteTarget(null)}
          onConfirm={async () => {
            try {
              await masterApi.deleteResourceBankItem(deleteTarget.id);
              setDeleteTarget(null);
              push('Đã xóa tài liệu', '', 'info');
              onReload();
            } catch (ex) {
              push('Không xóa được tài liệu', errMsg(ex), 'error');
            }
          }}
        />
      )}
    </div>
  );
};

const CreateBankResourceModal: React.FC<{
  options: LeafLessonOption[];
  treeCourses?: BankTreeCourse[];
  lockedCourseId?: string;
  defaultLessonId: string;
  existing?: BankResourceItem | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ options, treeCourses = [], lockedCourseId = '', defaultLessonId, existing, onClose, onSaved }) => {
  const isEditing = Boolean(existing);
  const isExternalExisting = Boolean(existing?.url);
  const [lessonId, setLessonId] = useState(existing?.lesson_id || defaultLessonId || options[0]?.lessonId || '');
  const picked = options.find((o) => o.lessonId === lessonId) || options[0];
  const courseList = React.useMemo(() => {
    const map = new Map<string, { id: string; code: string; title: string }>();
    for (const o of options) {
      if (!map.has(o.courseId)) map.set(o.courseId, { id: o.courseId, code: o.courseCode, title: o.courseTitle });
    }
    return Array.from(map.values());
  }, [options]);
  const [mode, setMode] = useState<'UPLOAD' | 'LINK'>(isExternalExisting ? 'LINK' : 'UPLOAD');
  const [title, setTitle] = useState(existing?.title || '');
  const [resourceType, setResourceType] = useState<'LINK' | 'VIDEO' | 'PDF' | 'FILE'>(
    (existing?.resource_type as 'LINK' | 'VIDEO' | 'PDF' | 'FILE') || 'PDF'
  );
  const [url, setUrl] = useState(existing?.url || '');
  const [file, setFile] = useState<File | null>(null);
  const [usageType, setUsageType] = useState<'MANDATORY' | 'REFERENCE'>(existing?.usage_type || 'MANDATORY');
  const [tagInput, setTagInput] = useState((existing?.tags || []).join(', '));
  const [description, setDescription] = useState(existing?.description || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleFilePick = (f: File | null) => {
    setErr(null);
    setFile(f);
    if (!f) return;
    if (f.size > 25 * 1024 * 1024) {
      setErr('Tệp vượt quá giới hạn 25 MB.');
      return;
    }
    const baseName = f.name.replace(/\.[^.]+$/, '');
    if (!title.trim()) setTitle(baseName);
    const ext = f.name.split('.').pop()?.toLowerCase() || '';
    if (ext === 'pdf') setResourceType('PDF');
    else if (ext === 'mp4' || ext === 'webm') setResourceType('VIDEO');
    else setResourceType('FILE');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!picked) return;
    setErr(null);
    if (!isEditing && mode === 'UPLOAD') {
      if (!file) {
        setErr('Vui lòng chọn tệp tài liệu từ máy.');
        return;
      }
      if (file.size > 25 * 1024 * 1024) {
        setErr('Tệp vượt quá giới hạn 25 MB.');
        return;
      }
    }
    setBusy(true);
    try {
      const parsedTags = tagInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      if (existing) {
        const patch: Record<string, unknown> = {
          lesson_id: picked.lessonId,
          node_level: 'LESSON',
          title: title.trim(),
          usage_type: usageType,
          tags: parsedTags,
          description: description.trim(),
        };
        if (isExternalExisting) {
          patch.resource_type = resourceType;
          patch.url = url.trim();
        }
        await masterApi.updateResourceBankItem(existing.id, patch);
      } else if (mode === 'UPLOAD' && file) {
        const data_base64 = await readFileAsBase64(file);
        await masterApi.createResourceBankItem({
          course_id: picked.courseId,
          lesson_id: picked.lessonId,
          node_level: 'LESSON',
          title: title.trim() || file.name,
          resource_type: resourceType === 'LINK' ? 'FILE' : resourceType,
          file_name: file.name,
          data_base64,
          usage_type: usageType,
          tags: parsedTags,
          description: description.trim(),
        });
      } else {
        await masterApi.createResourceBankItem({
          course_id: picked.courseId,
          lesson_id: picked.lessonId,
          node_level: 'LESSON',
          title: title.trim(),
          resource_type: resourceType,
          url: url.trim(),
          usage_type: usageType,
          tags: parsedTags,
          description: description.trim(),
        });
      }
      onSaved();
    } catch (ex) {
      setErr(errMsg(ex));
      setBusy(false);
    }
  };

  return (
    <Modal
      titleBadge={<Badge kind="bankScope" value="TEACHING_BANK" />}
      title={existing ? 'Chỉnh sửa tài liệu' : 'Đẩy / Thêm tài liệu vào Kho giảng dạy'}
      onClose={onClose}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose} disabled={busy}>
            Hủy
          </Btn>
          <Btn variant="primary" type="submit" form="rb-create-form" loading={busy}>
            {existing ? 'Cập nhật tài liệu' : mode === 'UPLOAD' ? 'Tải lên tài liệu' : 'Lưu tài liệu'}
          </Btn>
        </>
      }
    >
      <form id="rb-create-form" className="t-form-grid" onSubmit={submit}>
        <CurriculumLocationCard
          courses={courseList}
          treeCourses={treeCourses}
          lessonOptions={options}
          courseId={picked?.courseId || lockedCourseId || ''}
          topicId={picked?.topicId || ''}
          chapterId={picked?.chapterId || ''}
          lessonId={picked?.lessonId || lessonId}
          hideCourseSelect={Boolean(lockedCourseId || isEditing)}
          requireLesson
          onChange={(next) => {
            if (next.lessonId) setLessonId(next.lessonId);
          }}
        />

        {!isEditing && (
          <div className="t-field t-field--wide" style={{ gap: 8 }}>
            <span className="t-field__label">Nguồn tài liệu</span>
            <SegmentedControl<'UPLOAD' | 'LINK'>
              ariaLabel="Chọn nguồn tài liệu"
              value={mode}
              onChange={(nextMode) => {
                setMode(nextMode);
                if (nextMode === 'UPLOAD' && resourceType === 'LINK') setResourceType('PDF');
                if (nextMode === 'LINK') setResourceType('LINK');
              }}
              options={[
                { value: 'UPLOAD', label: 'Tải tệp từ máy' },
                { value: 'LINK', label: 'Gắn liên kết URL' },
              ]}
            />
          </div>
        )}

        <Field label="Tên tài liệu" required wide>
          <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} required />
        </Field>
        <Field label="Phân loại tài liệu">
          <UiSelect className="t-input" value={usageType} onChange={(e) => setUsageType(e.target.value as 'MANDATORY' | 'REFERENCE')}>
            <option value="MANDATORY">Bắt buộc (Học tập chính quy)</option>
            <option value="REFERENCE">Tham khảo (Đọc thêm)</option>
          </UiSelect>
        </Field>
        <Field label="Tag tùy chọn (phân tách bằng dấu phẩy)">
          <input
            className="t-input"
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            placeholder="VD: Slide, Đề cương, Đọc thêm"
          />
        </Field>

        {isEditing ? (
          isExternalExisting ? (
            <>
              <Field label="Loại tài liệu">
                <UiSelect className="t-input" value={resourceType} onChange={(e) => setResourceType(e.target.value as 'LINK' | 'VIDEO' | 'PDF' | 'FILE')}>
                  <option value="LINK">Liên kết web</option>
                  <option value="PDF">Tài liệu PDF</option>
                  <option value="VIDEO">Video</option>
                  <option value="FILE">Tài liệu khác</option>
                </UiSelect>
              </Field>
              <Field label="Đường dẫn URL (https://...)" required>
                <input type="url" className="t-input" value={url} onChange={(e) => setUrl(e.target.value)} required />
              </Field>
            </>
          ) : (
            <Field label="Tệp đã tải lên" wide>
              <input
                className="t-input"
                readOnly
                disabled
                value={
                  existing?.file_name
                    ? `${existing.file_name}${existing.file_size_bytes ? ` (${fmtBytes(existing.file_size_bytes)})` : ''}`
                    : existing?.resource_type || 'Tệp đính kèm'
                }
              />
            </Field>
          )
        ) : mode === 'UPLOAD' ? (
          <Field label="Chọn tệp tài liệu (PDF, Word, Excel, Slide, Ảnh, MP4 — tối đa 25 MB)" required wide>
            <input
              type="file"
              className="t-input"
              accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.csv,.zip,.png,.jpg,.jpeg,.mp4,.webm"
              onChange={(e) => handleFilePick(e.target.files?.[0] || null)}
              required
            />
            {file && (
              <span className="t-field__hint tabular-nums">
                Đã chọn: {file.name} ({fmtBytes(file.size)})
              </span>
            )}
          </Field>
        ) : (
          <>
            <Field label="Loại tài liệu">
              <UiSelect className="t-input" value={resourceType} onChange={(e) => setResourceType(e.target.value as 'LINK' | 'VIDEO' | 'PDF' | 'FILE')}>
                <option value="LINK">Liên kết web</option>
                <option value="PDF">Tài liệu PDF</option>
                <option value="VIDEO">Video</option>
                <option value="FILE">Tài liệu khác</option>
              </UiSelect>
            </Field>
            <Field label="Đường dẫn URL (https://...)" required>
              <input type="url" className="t-input" value={url} onChange={(e) => setUrl(e.target.value)} required />
            </Field>
          </>
        )}

        <Field label="Mô tả" wide>
          <textarea className="t-input" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        {err && (
          <p className="t-field__error t-field--wide" role="alert">
            {err}
          </p>
        )}
      </form>
    </Modal>
  );
};
