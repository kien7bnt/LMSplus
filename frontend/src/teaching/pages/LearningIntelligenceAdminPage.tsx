import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  LiEvidenceSource,
  LiKcType,
  LiKnowledgeComponentItem,
  LiLicenseScope,
  LiMasteryProfileVersionItem,
  LiProviderCode,
  masterApi,
} from '../api';
import {
  Badge,
  Btn,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  PageHeader,
  Tabs,
  Tone,
  UiSelect,
  errMsg,
  fmtDateTime,
  label,
  useAsync,
  useToast,
} from '../ui';
import { IconCheck, IconPlus, IconTrash } from '../components/Icons';

type AdminLiTab = 'profiles' | 'taxonomies' | 'models' | 'config_outbox';

const EVIDENCE_SOURCES: LiEvidenceSource[] = ['LESSON_QUIZ', 'VIDEO_QUIZ', 'EXAM', 'ASSIGNMENT'];

export const LearningIntelligenceAdminPage: React.FC = () => {
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const rawTab = sp.get('tab');
  const tab: AdminLiTab =
    rawTab === 'taxonomies' || rawTab === 'models' || rawTab === 'config_outbox' ? rawTab : 'profiles';
  const setTab = (nextTab: AdminLiTab) => {
    const next = new URLSearchParams(sp);
    if (nextTab === 'profiles') next.delete('tab');
    else next.set('tab', nextTab);
    setSp(next, { replace: true });
  };
  const [busy, setBusy] = useState(false);

  // Profiles & Taxonomies lists
  const profilesReq = useAsync(() => masterApi.listLiProfiles({ include_archived: true }), []);
  const taxonomiesReq = useAsync(() => masterApi.listLiTaxonomies({ include_archived: true }), []);
  // Providers & Models
  const providersReq = useAsync(() => masterApi.listLiProviders(), []);
  const modelsReq = useAsync(() => masterApi.listLiModels({ include_archived: false }), []);
  const aiArtifactsReq = useAsync(() => masterApi.listLiAiServiceArtifacts().catch(() => ({ connected: false, items: [] })), []);
  const outboxReq = useAsync(() => masterApi.getLiOutboxSummary(), []);
  const sysConfigReq = useAsync(
    () => masterApi.getEffectiveLiConfig({ scope_type: 'SYSTEM', scope_id: 'GLOBAL' }),
    []
  );

  // Selected Profile & Taxonomy details
  const [selectedProfileId, setSelectedProfileId] = useState<string>('');
  const [selectedTaxonomyId, setSelectedTaxonomyId] = useState<string>('');

  useEffect(() => {
    const first = profilesReq.data?.items?.[0]?.id;
    if (first && !selectedProfileId) setSelectedProfileId(first);
  }, [profilesReq.data, selectedProfileId]);

  useEffect(() => {
    const first = taxonomiesReq.data?.items?.[0]?.id;
    if (first && !selectedTaxonomyId) setSelectedTaxonomyId(first);
  }, [taxonomiesReq.data, selectedTaxonomyId]);

  const profileDetailReq = useAsync(
    () => (selectedProfileId ? masterApi.getLiProfileDetail(selectedProfileId) : Promise.resolve(null)),
    [selectedProfileId]
  );
  const taxonomyDetailReq = useAsync(
    () => (selectedTaxonomyId ? masterApi.getLiTaxonomyDetail(selectedTaxonomyId) : Promise.resolve(null)),
    [selectedTaxonomyId]
  );

  // Create profile modal
  const [createProfileOpen, setCreateProfileOpen] = useState(false);
  const [newProfCode, setNewProfCode] = useState('');
  const [newProfName, setNewProfName] = useState('');
  const [newProfDomain, setNewProfDomain] = useState('ENGLISH');
  const [newProfTaxId, setNewProfTaxId] = useState('');
  const [newProfDesc, setNewProfDesc] = useState('');

  // Edit draft version modal
  const [editingVer, setEditingVer] = useState<LiMasteryProfileVersionItem | null>(null);
  const [verSources, setVerSources] = useState<LiEvidenceSource[]>(['LESSON_QUIZ', 'VIDEO_QUIZ', 'EXAM', 'ASSIGNMENT']);
  const [verThreshold, setVerThreshold] = useState(70);
  const [verMinEvidence, setVerMinEvidence] = useState(3);
  const [verExcludeRetries, setVerExcludeRetries] = useState(false);
  const [verExcludeRevealed, setVerExcludeRevealed] = useState(true);
  const [verOmittedWrong, setVerOmittedWrong] = useState(false);

  // Create taxonomy / KC modal
  const [createTaxOpen, setCreateTaxOpen] = useState(false);
  const [newTaxCode, setNewTaxCode] = useState('');
  const [newTaxName, setNewTaxName] = useState('');
  const [newTaxDomain, setNewTaxDomain] = useState('ENGLISH');
  const [newTaxDesc, setNewTaxDesc] = useState('');

  const [kcModalOpen, setKcModalOpen] = useState(false);
  const [kcEditingId, setKcEditingId] = useState<string | null>(null);
  const [kcCode, setKcCode] = useState('');
  const [kcName, setKcName] = useState('');
  const [kcParentId, setKcParentId] = useState('');
  const [kcType, setKcType] = useState<LiKcType>('SKILL');
  const [kcAssessable, setKcAssessable] = useState(true);

  // System / Tenant Config state
  const [sysEnabled, setSysEnabled] = useState(false);
  const [sysEmergencyDisabled, setSysEmergencyDisabled] = useState(false);
  const [sysProfileId, setSysProfileId] = useState('');
  const [sysStudentVis, setSysStudentVis] = useState(true);

  // Register Model modal (Phase 2 & 3)
  const [createModelOpen, setCreateModelOpen] = useState(false);
  const [newModProfileId, setNewModProfileId] = useState('');
  const [newModProvider, setNewModProvider] = useState<LiProviderCode>('BKT');
  const [newModCode, setNewModCode] = useState('');
  const [newModName, setNewModName] = useState('');
  const [newModLicense, setNewModLicense] = useState<LiLicenseScope>('INTERNAL_PROPRIETARY');
  const [newModAllowProd, setNewModAllowProd] = useState(false);
  const [newModArtifactUri, setNewModArtifactUri] = useState('');
  const [newModSupportedKcs, setNewModSupportedKcs] = useState<string[]>([]);
  const [newModEvalSummary, setNewModEvalSummary] = useState<Record<string, unknown>>({});
  const [newModPInit, setNewModPInit] = useState(0.2);
  const [newModPLearn, setNewModPLearn] = useState(0.06);
  const [newModPGuess, setNewModPGuess] = useState(0.25);
  const [newModPSlip, setNewModPSlip] = useState(0.15);

  // Route preview state (Phase 2)
  const [routeProfileId, setRouteProfileId] = useState('');
  const [routeProviderPref, setRouteProviderPref] = useState('');
  const [routePreviewResult, setRoutePreviewResult] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    if (!sysConfigReq.data) return;
    const sysBinding = sysConfigReq.data.chain?.SYSTEM as
      | {
          li_enabled?: boolean | null;
          enabled?: boolean | null;
          emergency_disabled?: boolean;
          profile_id?: string | null;
          student_visibility_enabled?: boolean | null;
        }
      | null
      | undefined;
    setSysEnabled(Boolean(sysBinding ? (sysBinding.li_enabled ?? sysBinding.enabled) : sysConfigReq.data.enabled));
    setSysEmergencyDisabled(Boolean(sysBinding?.emergency_disabled));
    setSysProfileId(sysBinding?.profile_id || sysConfigReq.data.profile?.id || '');
    setSysStudentVis(sysBinding?.student_visibility_enabled ?? true);
  }, [sysConfigReq.data]);

  const formatRouteReasonVi = (raw?: string | null) => {
    const mapOne = (segment: string) => {
      const val = segment.trim();
      if (!val) return '';
      if (val === 'SELECTED') return 'Được chọn làm mô hình hoạt động';
      if (val === 'NO_MODEL_REGISTERED_FOR_PROVIDER') {
        return 'Chưa có mô hình nào được đăng ký cho thuật toán ưu tiên này';
      }
      if (
        val === 'PROVIDER_UNHEALTHY' ||
        val === 'AI_SERVICE_OFFLINE' ||
        val === 'AI_SERVICE_NOT_CONFIGURED' ||
        val === 'AI_SERVICE_UNREACHABLE' ||
        val === 'AI_SERVICE_TIMEOUT' ||
        val === 'AI_INTERNAL_TOKEN_NOT_CONFIGURED'
      ) {
        return 'Thuật toán tạm ngưng hoặc chưa kết nối dịch vụ AI';
      }
      if (val === 'AI_SERVICE_CIRCUIT_OPEN') {
        return 'Cầu nối dịch vụ AI đang tạm ngắt mạch bảo vệ sau các lỗi kết nối';
      }
      if (val === 'MODEL_WEIGHTS_MISSING') return 'Chưa có tệp trọng số mô hình đã huấn luyện';
      if (val === 'MISSING_ARTIFACT_URI') return 'Mô hình chưa gắn tệp checkpoint đã huấn luyện';
      if (val === 'NO_OVERLAPPING_KC_VOCABULARY') return 'Từ điển kiến thức của mô hình không khớp hồ sơ';
      if (val === 'RESEARCH_NON_COMMERCIAL_BLOCKED_IN_PRODUCTION') {
        return 'Bị chặn ở môi trường đào tạo chính thức do bản quyền nghiên cứu phi thương mại';
      }
      if (val === 'PROVIDER_UNREGISTERED') return 'Thuật toán chưa được đăng ký trong hệ thống';
      if (val === 'NO_COMPATIBLE_PREFERRED_PROVIDER') {
        return 'Thuật toán ưu tiên không khả dụng, hệ thống tự động chuyển về thuật toán dự phòng';
      }
      if (val === 'NO_MATCHING_MODEL') return 'Chưa tìm thấy mô hình tương thích cho hồ sơ này';
      if (val.startsWith('FALLBACK_TO_')) return 'Hệ thống tự động chuyển sang mô hình dự phòng đang sẵn sàng';
      if (val.startsWith('NOT_APPROVED_FOR_PRODUCTION')) return 'Mô hình chưa được phê duyệt chạy chính thức';
      if (val.startsWith('INCOMPATIBLE')) return 'Không tương thích với phiên bản hồ sơ hiện tại';
      return val;
    };
    return String(raw || '')
      .split(' | ')
      .map(mapOne)
      .filter(Boolean)
      .join(' · ');
  };

  const handleRunRoutePreview = async () => {
    const profId = routeProfileId || profilesReq.data?.items?.[0]?.id || '';
    if (!profId) {
      toast({ tone: 'error', title: 'Vui lòng chọn hồ sơ đánh giá để kiểm tra định tuyến' });
      return;
    }
    setBusy(true);
    try {
      const res = await masterApi.previewLiModelRoute({
        profile_id: profId,
        preferred_provider_code: routeProviderPref || undefined,
      });
      setRoutePreviewResult(res);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể kiểm tra định tuyến mô hình', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const reloadAll = () => {
    profilesReq.reload();
    taxonomiesReq.reload();
    providersReq.reload();
    modelsReq.reload();
    aiArtifactsReq.reload();
    profileDetailReq.reload();
    taxonomyDetailReq.reload();
    outboxReq.reload();
    sysConfigReq.reload();
  };

  const handleCreateModel = async (e: React.FormEvent) => {
    e.preventDefault();
    const profId = newModProfileId || profilesReq.data?.items?.[0]?.id || '';
    if (!profId || !newModCode.trim() || !newModName.trim()) {
      toast({ tone: 'error', title: 'Thiếu thông tin bắt buộc', detail: 'Vui lòng chọn hồ sơ, mã và tên mô hình.' });
      return;
    }
    setBusy(true);
    try {
      await masterApi.createLiModel({
        profile_id: profId,
        provider_code: newModProvider,
        model_code: newModCode.trim().toUpperCase(),
        name: newModName.trim(),
        license_scope: newModLicense,
        approval_status: newModAllowProd ? 'APPROVED' : newModLicense === 'RESEARCH_NON_COMMERCIAL' ? 'RESEARCH' : 'DRAFT',
        allow_production: newModAllowProd,
        is_calibrated: newModProvider === 'DKT' && Boolean((newModEvalSummary as Record<string, unknown>)?.dkt),
        artifact_uri: newModProvider === 'DKT' && newModArtifactUri.trim() ? newModArtifactUri.trim() : undefined,
        supported_kc_stable_keys: newModProvider === 'DKT' && newModSupportedKcs.length > 0 ? newModSupportedKcs : undefined,
        evaluation_summary: newModProvider === 'DKT' ? newModEvalSummary : undefined,
        parameters:
          newModProvider === 'BKT'
            ? {
                p_init: Number(newModPInit),
                p_learn: Number(newModPLearn),
                p_guess: Number(newModPGuess),
                p_slip: Number(newModPSlip),
                is_calibrated: false,
              }
            : {},
      });
      toast({ tone: 'success', title: 'Đã đăng ký phiên bản mô hình mới' });
      setCreateModelOpen(false);
      setNewModCode('');
      setNewModName('');
      setNewModArtifactUri('');
      setNewModSupportedKcs([]);
      setNewModEvalSummary({});
      modelsReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể đăng ký mô hình', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const taxId = newProfTaxId || taxonomiesReq.data?.items?.[0]?.id || '';
    if (!newProfCode.trim() || !newProfName.trim() || !taxId) {
      toast({ tone: 'error', title: 'Thiếu thông tin bắt buộc', detail: 'Vui lòng nhập mã, tên hồ sơ và danh mục kiến thức.' });
      return;
    }
    setBusy(true);
    try {
      const created = await masterApi.createLiProfile({
        code: newProfCode.trim().toUpperCase(),
        domain_code: newProfDomain,
        name: newProfName.trim(),
        description: newProfDesc.trim(),
        profile_type: 'CUSTOM',
        taxonomy_id: taxId,
      });
      toast({ tone: 'success', title: 'Đã tạo Hồ sơ đánh giá mới', detail: created.name });
      setCreateProfileOpen(false);
      setNewProfCode('');
      setNewProfName('');
      setNewProfDesc('');
      setSelectedProfileId(created.id);
      profilesReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể tạo hồ sơ', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const openEditVersionModal = (v: LiMasteryProfileVersionItem) => {
    const ep = (v.evidence_policy || {}) as Record<string, unknown>;
    const mp = (v.mastery_policy || {}) as Record<string, unknown>;
    setEditingVer(v);
    setVerSources(
      Array.isArray(ep.accepted_source_types)
        ? (ep.accepted_source_types as LiEvidenceSource[])
        : ['LESSON_QUIZ', 'VIDEO_QUIZ', 'EXAM', 'ASSIGNMENT']
    );
    setVerThreshold(Number(mp.mastery_threshold_pct ?? 70));
    setVerMinEvidence(Number(mp.min_evidence_count ?? 3));
    setVerExcludeRetries(Boolean(ep.exclude_retries));
    setVerExcludeRevealed(ep.exclude_after_answer_revealed !== false);
    setVerOmittedWrong(Boolean(ep.treat_exam_omitted_as_incorrect));
  };

  const saveDraftVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingVer) return;
    setBusy(true);
    try {
      await masterApi.updateLiProfileDraftVersion(editingVer.id, {
        evidence_policy: {
          ...(editingVer.evidence_policy || {}),
          accepted_source_types: verSources,
          exclude_retries: verExcludeRetries,
          exclude_after_answer_revealed: verExcludeRevealed,
          treat_exam_omitted_as_incorrect: verOmittedWrong,
        },
        mastery_policy: {
          ...(editingVer.mastery_policy || {}),
          mastery_threshold_pct: verThreshold,
          min_evidence_count: verMinEvidence,
        },
      });
      toast({ tone: 'success', title: 'Đã cập nhật phiên bản nháp' });
      setEditingVer(null);
      profileDetailReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể lưu phiên bản nháp', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const runVersionAction = async (verId: string, action: 'PUBLISH' | 'DEPRECATE') => {
    setBusy(true);
    try {
      if (action === 'PUBLISH') {
        await masterApi.publishLiProfileVersion(verId);
        toast({ tone: 'success', title: 'Đã phát hành phiên bản hồ sơ (bất biến)' });
      } else {
        await masterApi.deprecateLiProfileVersion(verId);
        toast({ tone: 'success', title: 'Đã ngừng phát hành mới phiên bản này' });
      }
      profileDetailReq.reload();
      profilesReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Thao tác thất bại', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleEntitlement = async (status: 'GRANTED' | 'SUSPENDED' | 'REVOKED', isDefault: boolean) => {
    if (!profileDetailReq.data) return;
    setBusy(true);
    try {
      await masterApi.updateLiProfileEntitlement(profileDetailReq.data.id, { status, is_default: isDefault });
      toast({ tone: 'success', title: 'Đã cập nhật quyền sử dụng hồ sơ' });
      profileDetailReq.reload();
      profilesReq.reload();
      sysConfigReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể cập nhật quyền sử dụng', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTaxonomy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaxCode.trim() || !newTaxName.trim()) return;
    setBusy(true);
    try {
      const created = await masterApi.createLiTaxonomy({
        code: newTaxCode.trim().toUpperCase(),
        domain_code: newTaxDomain,
        name: newTaxName.trim(),
        description: newTaxDesc.trim(),
      });
      toast({ tone: 'success', title: 'Đã tạo danh mục kiến thức', detail: created.name });
      setCreateTaxOpen(false);
      setNewTaxCode('');
      setNewTaxName('');
      setNewTaxDesc('');
      setSelectedTaxonomyId(created.id);
      taxonomiesReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể tạo danh mục', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const openKcModal = (kc?: LiKnowledgeComponentItem) => {
    if (kc) {
      setKcEditingId(kc.id);
      setKcCode(kc.code);
      setKcName(kc.display_name || kc.name);
      setKcParentId(kc.parent_id || '');
      setKcType(kc.kc_type);
      setKcAssessable(Boolean(kc.is_assessable));
    } else {
      setKcEditingId(null);
      setKcCode('');
      setKcName('');
      setKcParentId('');
      setKcType('SKILL');
      setKcAssessable(true);
    }
    setKcModalOpen(true);
  };

  const handleSaveKc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTaxonomyId || !kcCode.trim() || !kcName.trim()) return;
    setBusy(true);
    try {
      if (kcEditingId) {
        await masterApi.updateLiTaxonomyComponent(selectedTaxonomyId, kcEditingId, {
          code: kcCode.trim().toUpperCase(),
          name: kcName.trim(),
          display_name: kcName.trim(),
          parent_id: kcParentId || null,
          kc_type: kcType,
          is_assessable: kcAssessable,
        });
        toast({ tone: 'success', title: 'Đã cập nhật đơn vị kiến thức' });
      } else {
        await masterApi.createLiTaxonomyComponent(selectedTaxonomyId, {
          code: kcCode.trim().toUpperCase(),
          name: kcName.trim(),
          display_name: kcName.trim(),
          parent_id: kcParentId || null,
          kc_type: kcType,
          is_assessable: kcAssessable,
        });
        toast({ tone: 'success', title: 'Đã thêm đơn vị kiến thức mới' });
      }
      setKcModalOpen(false);
      taxonomyDetailReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể lưu đơn vị kiến thức', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteKc = async (kcId: string) => {
    if (!selectedTaxonomyId) return;
    setBusy(true);
    try {
      await masterApi.deleteLiTaxonomyComponent(selectedTaxonomyId, kcId);
      toast({ tone: 'success', title: 'Đã xóa đơn vị kiến thức' });
      taxonomyDetailReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể xóa', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSystemConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await masterApi.saveLiConfigBinding({
        scope_type: 'SYSTEM',
        scope_id: 'GLOBAL',
        li_enabled: sysEnabled,
        inheritance_mode: 'CUSTOM',
        emergency_disabled: sysEmergencyDisabled,
        profile_id: sysProfileId || null,
        student_visibility_enabled: sysStudentVis,
      });
      toast({ tone: 'success', title: 'Đã lưu cấu hình Học tập thông minh toàn hệ thống' });
      sysConfigReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể lưu cấu hình hệ thống', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const handleProcessOutbox = async () => {
    setBusy(true);
    try {
      const r = await masterApi.processLiOutboxBatch(25);
      toast({
        tone: 'success',
        title: 'Đã xử lý hàng đợi tương tác học tập',
        detail: `Hoàn tất ${r.processed_count}/${r.claimed_count} tác vụ${r.failed_count > 0 ? ` (${r.failed_count} chờ thử lại)` : ''}.`,
      });
      outboxReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể chạy hàng đợi', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const handleRetryJob = async (jobId: string) => {
    setBusy(true);
    try {
      await masterApi.retryLiDeadLetterJob(jobId);
      toast({ tone: 'success', title: 'Đã đưa tác vụ trở lại hàng đợi' });
      outboxReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể thử lại tác vụ', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const orderedKcs = useMemo(() => {
    const items = taxonomyDetailReq.data?.components || [];
    const byParent = new Map<string, LiKnowledgeComponentItem[]>();
    for (const kc of items) {
      const key = kc.parent_id || '__ROOT__';
      const arr = byParent.get(key) || [];
      arr.push(kc);
      byParent.set(key, arr);
    }
    const result: Array<{ kc: LiKnowledgeComponentItem; depth: number }> = [];
    const walk = (parentId: string, depth: number) => {
      const list = (byParent.get(parentId) || []).sort((a, b) => a.sort_order - b.sort_order);
      for (const kc of list) {
        result.push({ kc, depth });
        walk(kc.id, depth + 1);
      }
    };
    walk('__ROOT__', 0);
    return result;
  }, [taxonomyDetailReq.data]);

  const activeProfile = profileDetailReq.data;
  const activeTaxonomy = taxonomyDetailReq.data;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <PageHeader
        title="Học tập thông minh & Hồ sơ đánh giá"
        subtitle="Quản trị cấu hình theo mô hình Lõi dùng chung, Danh mục kiến thức đa lĩnh vực, Hồ sơ đánh giá và Hàng đợi thu thập tương tác."
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Btn small onClick={reloadAll}>
              Làm mới
            </Btn>
            {tab === 'profiles' && (
              <Btn small variant="primary" onClick={() => setCreateProfileOpen(true)} icon={<IconPlus size={14} />}>
                Tạo hồ sơ mới
              </Btn>
            )}
            {tab === 'taxonomies' && (
              <Btn small variant="primary" onClick={() => setCreateTaxOpen(true)} icon={<IconPlus size={14} />}>
                Tạo danh mục kiến thức
              </Btn>
            )}
            {tab === 'models' && (
              <Btn small variant="primary" onClick={() => setCreateModelOpen(true)} icon={<IconPlus size={14} />}>
                Đăng ký mô hình mới
              </Btn>
            )}
          </div>
        }
      />

      <Tabs
        active={tab}
        onChange={(v) => setTab(v as AdminLiTab)}
        tabs={[
          { id: 'profiles', label: 'Hồ sơ đánh giá', badge: profilesReq.data?.items.length ?? 0 },
          { id: 'taxonomies', label: 'Danh mục kiến thức', badge: taxonomiesReq.data?.items.length ?? 0 },
          { id: 'models', label: 'Mô hình & Bộ định tuyến', badge: modelsReq.data?.items.length ?? 0 },
          {
            id: 'config_outbox',
            label: 'Cấu hình hệ thống & Hàng đợi',
            badge: (outboxReq.data?.counts.PENDING ?? 0) + (outboxReq.data?.counts.DEAD_LETTER ?? 0),
          },
        ]}
      />

      {tab === 'profiles' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 340px) 1fr', gap: 20, alignItems: 'start' }}>
          <Card title="Danh sách hồ sơ">
            {profilesReq.loading ? (
              <Loading rows={4} />
            ) : profilesReq.error ? (
              <ErrorState error={profilesReq.error} onRetry={profilesReq.reload} />
            ) : !profilesReq.data?.items.length ? (
              <EmptyState title="Chưa có hồ sơ nào" />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {profilesReq.data.items.map((p) => {
                  const active = p.id === selectedProfileId;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedProfileId(p.id)}
                      style={{
                        textAlign: 'left',
                        padding: '12px 14px',
                        borderRadius: 'var(--radius-md)',
                        border: active ? '1.5px solid var(--brand-primary)' : '1px solid var(--border-subtle)',
                        background: active ? 'var(--bg-surface-subtle)' : 'var(--bg-surface)',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <strong style={{ fontSize: 14, color: 'var(--text-primary)' }}>{p.name}</strong>
                        <Badge kind="liProfileType" value={p.profile_type} />
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-muted)' }}>
                        <span>{label('liDomain', p.domain_code)}</span>
                        <span className="tabular-nums">
                          {p.latest_version ? `${p.latest_version.version_label} · ${label('liVersionStatus', p.latest_version.status)}` : 'Chưa có phiên bản'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>

          <div>
            {profileDetailReq.loading && !activeProfile ? (
              <Card><Loading rows={6} /></Card>
            ) : profileDetailReq.error ? (
              <ErrorState error={profileDetailReq.error} onRetry={profileDetailReq.reload} />
            ) : !activeProfile ? (
              <Card><EmptyState title="Chọn một hồ sơ đánh giá để xem chi tiết" /></Card>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <Card
                  title={activeProfile.name}
                  actions={
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <Badge kind="liDomain" value={activeProfile.domain_code} />
                      <Badge
                        kind="liEntitlementStatus"
                        value={activeProfile.entitlement?.status || (activeProfile as unknown as { entitlement_status?: string }).entitlement_status || 'REVOKED'}
                      />
                      <Btn
                        small
                        loading={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            const dup = await masterApi.duplicateLiProfile(activeProfile.id);
                            toast({ tone: 'success', title: 'Đã nhân bản thành hồ sơ tùy chỉnh', detail: dup.name });
                            setSelectedProfileId(dup.id);
                            profilesReq.reload();
                          } catch (ex) {
                            toast({ tone: 'error', title: 'Không thể nhân bản', detail: errMsg(ex) });
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        Nhân bản tùy chỉnh
                      </Btn>
                    </div>
                  }
                >
                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', paddingTop: 4 }}>
                    <span className="t-small t-muted">Quyền sử dụng tại trung tâm:</span>
                    <Btn
                      small
                      variant={(activeProfile.entitlement?.status || (activeProfile as unknown as { entitlement_status?: string }).entitlement_status) === 'GRANTED' ? 'primary' : 'secondary'}
                      disabled={busy}
                      onClick={() => handleToggleEntitlement('GRANTED', Boolean(activeProfile.entitlement?.is_default))}
                    >
                      Cấp quyền sử dụng
                    </Btn>
                    <Btn
                      small
                      disabled={busy}
                      onClick={() => handleToggleEntitlement('SUSPENDED', false)}
                    >
                      Tạm khóa quyền
                    </Btn>
                    <Btn
                      small
                      disabled={busy}
                      onClick={() => handleToggleEntitlement('GRANTED', true)}
                    >
                      Đặt làm mặc định
                    </Btn>
                  </div>
                </Card>

                <Card
                  title="Quản lý phiên bản hồ sơ"
                  actions={
                    <Btn
                      small
                      variant="primary"
                      loading={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await masterApi.createLiProfileDraftVersion(activeProfile.id, {});
                          toast({ tone: 'success', title: 'Đã tạo phiên bản nháp mới từ phiên bản gần nhất' });
                          profileDetailReq.reload();
                        } catch (ex) {
                          toast({ tone: 'error', title: 'Không thể tạo phiên bản nháp', detail: errMsg(ex) });
                        } finally {
                          setBusy(false);
                        }
                      }}
                      icon={<IconPlus size={14} />}
                    >
                      Tạo phiên bản nháp mới
                    </Btn>
                  }
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    {activeProfile.versions.map((ver) => (
                      <div
                        key={ver.id}
                        style={{
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-md)',
                          padding: 16,
                          background: 'var(--bg-surface)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 12,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <strong className="tabular-nums" style={{ fontSize: 15 }}>{ver.version_label}</strong>
                            <Badge kind="liVersionStatus" value={ver.status} />
                            {ver.published_at && (
                              <span className="t-small t-muted">Phát hành: {fmtDateTime(ver.published_at)}</span>
                            )}
                          </div>
                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            {(ver.status === 'DRAFT' || ver.status === 'RESEARCH') && (
                              <>
                                <Btn small onClick={() => openEditVersionModal(ver)}>
                                  Chỉnh sửa chính sách
                                </Btn>
                                <Btn
                                  small
                                  variant="primary"
                                  disabled={busy}
                                  onClick={() => runVersionAction(ver.id, 'PUBLISH')}
                                  icon={<IconCheck size={14} />}
                                >
                                  Phát hành chính thức
                                </Btn>
                              </>
                            )}
                            {ver.status === 'PUBLISHED' && (
                              <Btn small disabled={busy} onClick={() => runVersionAction(ver.id, 'DEPRECATE')}>
                                Ngừng áp dụng cho lớp mới
                              </Btn>
                            )}
                          </div>
                        </div>

                        <div>
                          <div className="t-small" style={{ fontWeight: 600, marginBottom: 6 }}>
                            Chiều phân loại đánh giá động ({ver.dimensions_schema.length})
                          </div>
                          {ver.dimensions_schema.length === 0 ? (
                            <span className="t-small t-muted">Không sử dụng chiều phân loại phụ (chỉ gắn theo kiến thức).</span>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                              {ver.dimensions_schema.map((dim) => (
                                <div key={dim.key} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                  <span className="t-small t-muted">{dim.label} ({(dim.required ?? dim.required_on_mapping) ? 'Bắt buộc' : 'Tùy chọn'}):</span>
                                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                    {(dim.values || dim.options || []).map((opt) => (
                                      <Tone key={opt.code ?? opt.value ?? opt.label} tone="info">{opt.label}</Tone>
                                    ))}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', paddingTop: 8, borderTop: '1px solid var(--border-subtle)', fontSize: 12, color: 'var(--text-secondary)' }}>
                          <span className="tabular-nums">
                            Ngưỡng thành thạo: <strong>{Number(ver.mastery_policy?.mastery_threshold_pct ?? 70)}%</strong>
                          </span>
                          <span className="tabular-nums">
                            Tối thiểu: <strong>{Number(ver.mastery_policy?.min_evidence_count ?? 3)}</strong> minh chứng
                          </span>
                          <span>
                            Nguồn thu thập:{' '}
                            <strong>
                              {(Array.isArray(ver.evidence_policy?.accepted_sources)
                                ? (ver.evidence_policy.accepted_sources as string[])
                                : Array.isArray((ver.evidence_policy as Record<string, unknown>)?.accepted_source_types)
                                  ? ((ver.evidence_policy as Record<string, unknown>).accepted_source_types as string[])
                                  : ['LESSON_QUIZ', 'VIDEO_QUIZ', 'EXAM', 'ASSIGNMENT']
                              )
                                .map((s) => label('liEvidenceSource', s))
                                .join(', ')}
                            </strong>
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'taxonomies' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 340px) 1fr', gap: 20, alignItems: 'start' }}>
          <Card title="Danh mục kiến thức">
            {taxonomiesReq.loading ? (
              <Loading rows={4} />
            ) : !taxonomiesReq.data?.items.length ? (
              <EmptyState title="Chưa có danh mục kiến thức" />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {taxonomiesReq.data.items.map((tx) => {
                  const active = tx.id === selectedTaxonomyId;
                  return (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => setSelectedTaxonomyId(tx.id)}
                      style={{
                        textAlign: 'left',
                        padding: '12px 14px',
                        borderRadius: 'var(--radius-md)',
                        border: active ? '1.5px solid var(--brand-primary)' : '1px solid var(--border-subtle)',
                        background: active ? 'var(--bg-surface-subtle)' : 'var(--bg-surface)',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <strong style={{ fontSize: 14, color: 'var(--text-primary)' }}>{tx.name}</strong>
                        <Badge kind="liVersionStatus" value={tx.status} />
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-muted)' }}>
                        <span>{label('liDomain', tx.domain_code)} · {tx.version_label}</span>
                        <span className="tabular-nums">{tx.components_count ?? 0} mục</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>

          <div>
            {taxonomyDetailReq.loading && !activeTaxonomy ? (
              <Card><Loading rows={6} /></Card>
            ) : !activeTaxonomy ? (
              <Card><EmptyState title="Chọn danh mục kiến thức để xem cây năng lực" /></Card>
            ) : (
              <Card
                title={`${activeTaxonomy.name} (${activeTaxonomy.version_label})`}
                actions={
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Badge kind="liVersionStatus" value={activeTaxonomy.status} />
                    {activeTaxonomy.status === 'DRAFT' ? (
                      <>
                        <Btn small onClick={() => openKcModal()} icon={<IconPlus size={14} />}>
                          Thêm kiến thức
                        </Btn>
                        <Btn
                          small
                          variant="primary"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              await masterApi.publishLiTaxonomy(activeTaxonomy.id);
                              toast({ tone: 'success', title: 'Đã phát hành danh mục kiến thức' });
                              taxonomyDetailReq.reload();
                              taxonomiesReq.reload();
                            } catch (ex) {
                              toast({ tone: 'error', title: 'Không thể phát hành', detail: errMsg(ex) });
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          Phát hành danh mục
                        </Btn>
                      </>
                    ) : (
                      <Btn
                        small
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            const cloned = await masterApi.cloneLiTaxonomyVersion(activeTaxonomy.id, {});
                            toast({ tone: 'success', title: 'Đã mở phiên bản nháp mới', detail: cloned.version_label });
                            setSelectedTaxonomyId(cloned.id);
                            taxonomiesReq.reload();
                          } catch (ex) {
                            toast({ tone: 'error', title: 'Không thể tạo phiên bản mới', detail: errMsg(ex) });
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        Mở phiên bản nháp mới
                      </Btn>
                    )}
                  </div>
                }
              >
                <div className="t-table-wrap">
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th>Tên kiến thức / Kỹ năng</th>
                        <th style={{ width: 150 }}>Loại</th>
                        <th style={{ width: 140 }}>Đánh giá trực tiếp</th>
                        {activeTaxonomy.status === 'DRAFT' && <th style={{ width: 140, textAlign: 'right' }}>Thao tác</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {orderedKcs.map(({ kc, depth }) => (
                        <tr key={kc.id}>
                          <td>
                            <div style={{ paddingLeft: depth * 20, display: 'flex', alignItems: 'center', gap: 8 }}>
                              <strong style={{ color: depth === 0 ? 'var(--text-primary)' : 'var(--text-secondary)', fontWeight: depth === 0 ? 700 : 500 }}>
                                {kc.display_name || kc.name}
                              </strong>
                            </div>
                          </td>
                          <td><Badge kind="liKcType" value={kc.kc_type} /></td>
                          <td>
                            <Tone tone={kc.is_assessable ? 'success' : 'neutral'}>
                              {kc.is_assessable ? 'Đưa vào đánh giá' : 'Nhóm mở rộng'}
                            </Tone>
                          </td>
                          {activeTaxonomy.status === 'DRAFT' && (
                            <td style={{ textAlign: 'right' }}>
                              <div style={{ display: 'inline-flex', gap: 6 }}>
                                <Btn small onClick={() => openKcModal(kc)}>Sửa</Btn>
                                <Btn small onClick={() => handleDeleteKc(kc.id)} icon={<IconTrash size={14} />} aria-label="Xóa" />
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </div>
        </div>
      )}

      {tab === 'models' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <Card title="Các thuật toán đã đăng ký (Provider Registry & Health)">
            {providersReq.loading && !providersReq.data ? (
              <Loading rows={3} />
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14 }}>
                {(providersReq.data?.items || []).map((prov) => (
                  <div
                    key={prov.provider_code}
                    style={{
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 'var(--radius-md)',
                      padding: 14,
                      background: 'var(--bg-surface)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <strong style={{ fontSize: 14, color: 'var(--text-primary)' }}>{prov.name}</strong>
                      <Tone tone={prov.health.healthy ? 'success' : 'neutral'}>
                        {prov.health.healthy ? 'Sẵn sàng' : 'Chưa kết nối dịch vụ AI'}
                      </Tone>
                    </div>
                    <p className="t-small t-muted" style={{ margin: 0 }}>{prov.description}</p>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                      <Badge kind="liMetricType" value={prov.output_metric_type} />
                      <Tone tone="neutral">
                        {prov.runtime === 'IN_PROCESS' || prov.runtime === 'NODE_ESM_LOCAL' ? 'Chạy nội bộ hệ thống' : 'Dịch vụ AI tách rời'}
                      </Tone>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card title="Danh mục Phiên bản Mô hình & Cổng kiểm soát Bản quyền">
            {modelsReq.loading && !modelsReq.data ? (
              <Loading rows={4} />
            ) : !(modelsReq.data?.items || []).length ? (
              <EmptyState title="Chưa có mô hình nào được đăng ký" />
            ) : (
              <div className="t-table-wrap">
                <table className="t-table">
                  <thead>
                    <tr>
                      <th>Mô hình & Hồ sơ</th>
                      <th style={{ width: 140 }}>Thuật toán</th>
                      <th style={{ width: 170 }}>Chỉ số & Hiệu chỉnh</th>
                      <th style={{ width: 170 }}>Thông số & Đánh giá</th>
                      <th style={{ width: 170 }}>Bản quyền & Trạng thái</th>
                      <th style={{ width: 160, textAlign: 'right' }}>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const providerByCode = new Map((providersReq.data?.items || []).map((p) => [p.provider_code, p]));
                      return (modelsReq.data?.items || []).map((m) => {
                        const provInfo = providerByCode.get(m.provider_code);
                        const isProvHealthy = provInfo ? Boolean(provInfo.health?.healthy) : true;
                        const hasFullKc = m.has_full_kc_coverage !== undefined
                          ? m.has_full_kc_coverage
                          : !(m.supported_kc_stable_keys?.length > 0);
                        const blockReasons: string[] = [];
                        if (!isProvHealthy) blockReasons.push('Chưa kết nối dịch vụ AI');
                        if (!hasFullKc) {
                          blockReasons.push(
                            `Phủ ${m.covered_profile_kc_count ?? m.supported_kc_stable_keys?.length ?? 0}/${m.profile_kc_count ?? '?'} KC`
                          );
                        }
                        const isDirectEvidence = m.provider_code === 'EVIDENCE' || m.output_metric_type === 'OBSERVED_SCORE';
                        const evalSum = (m.evaluation_summary || {}) as Record<string, unknown>;
                        const dktObj = (evalSum.dkt && typeof evalSum.dkt === 'object' ? evalSum.dkt : evalSum) as Record<string, unknown>;
                        const aucVal = Number(dktObj.auc);
                        const logLossVal = Number(dktObj.log_loss);
                        const rmseVal = Number(dktObj.rmse);
                        const hasAuc = dktObj.auc !== undefined && dktObj.auc !== null && Number.isFinite(aucVal);
                        const hasLogLoss = dktObj.log_loss !== undefined && dktObj.log_loss !== null && Number.isFinite(logLossVal);
                        const hasRmse = dktObj.rmse !== undefined && dktObj.rmse !== null && Number.isFinite(rmseVal);
                        const metricParts: string[] = [];
                        if (hasAuc) metricParts.push(`AUC ${aucVal.toFixed(3)}`);
                        if (hasLogLoss) metricParts.push(`LogLoss ${logLossVal.toFixed(3)}`);
                        else if (hasRmse) metricParts.push(`RMSE ${rmseVal.toFixed(3)}`);
                        const rawOrigin = String(evalSum.dataset_origin || evalSum.dataset || '').toUpperCase();
                        const originText = rawOrigin.startsWith('SYNTHETIC')
                          ? 'Dữ liệu giả lập'
                          : rawOrigin.startsWith('EDNET')
                            ? 'Tập EdNet KT1'
                            : '';
                        const covText = m.supported_kc_stable_keys?.length
                          ? (m.profile_kc_count
                              ? `Phủ ${m.covered_profile_kc_count ?? m.supported_kc_stable_keys.length}/${m.profile_kc_count} KC`
                              : `Bao phủ ${m.supported_kc_stable_keys.length} đơn vị kiến thức`)
                          : 'Phủ toàn bộ KC hồ sơ';
                        const subText = [originText, covText].filter(Boolean).join(' · ');

                        return (
                          <tr key={m.id}>
                            <td>
                              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                                {m.name} <span className="tabular-nums t-muted">({m.version_label})</span>
                              </div>
                              <div className="t-small t-muted">
                                Hồ sơ: {m.profile_name || 'Hệ thống'} · {m.description}
                              </div>
                            </td>
                            <td>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                                <Badge kind="liProviderCode" value={m.provider_code} />
                                {m.is_default_for_profile && <Tone tone="success">Mặc định</Tone>}
                              </div>
                            </td>
                            <td>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                                <Badge kind="liMetricType" value={m.output_metric_type} />
                                {isDirectEvidence ? (
                                  <Tone tone="neutral">Tính toán trực tiếp (không cần hiệu chỉnh)</Tone>
                                ) : (
                                  <Tone tone={m.is_calibrated ? 'success' : 'warning'}>
                                    {m.is_calibrated ? 'Đã hiệu chỉnh thực nghiệm' : 'Giả định khởi tạo (chưa hiệu chỉnh)'}
                                  </Tone>
                                )}
                              </div>
                            </td>
                            <td className="tabular-nums" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                              {m.provider_code === 'BKT' ? (
                                <div>
                                  Khởi tạo {Number(m.parameters?.p_init ?? 0.25)} · Học {Number(m.parameters?.p_learn ?? 0.15)}
                                  <br />
                                  Đoán {Number(m.parameters?.p_guess ?? 0.2)} · Trượt {Number(m.parameters?.p_slip ?? 0.1)}
                                </div>
                              ) : m.provider_code === 'DKT' ? (
                                <div>
                                  {metricParts.length > 0 ? metricParts.join(' · ') : 'Chưa có báo cáo đánh giá'}
                                  <br />
                                  <span className="t-muted">{subText}</span>
                                </div>
                              ) : (
                                <span className="t-muted">Tính trực tiếp theo điểm</span>
                              )}
                            </td>
                            <td>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                                <Badge kind="liLicenseScope" value={m.license_scope} />
                                <Badge kind="liModelApprovalStatus" value={m.approval_status} />
                              </div>
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <div style={{ display: 'inline-flex', flexDirection: 'column', gap: 4, alignItems: 'flex-end' }}>
                                <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                                  {m.approval_status !== 'APPROVED' && (
                                    <Btn
                                      small
                                      disabled={busy || m.license_scope === 'RESEARCH_NON_COMMERCIAL'}
                                      title={
                                        m.license_scope === 'RESEARCH_NON_COMMERCIAL'
                                          ? 'Bản quyền nghiên cứu phi thương mại không thể bật cho đào tạo chính thức'
                                          : undefined
                                      }
                                      onClick={async () => {
                                        setBusy(true);
                                        try {
                                          await masterApi.updateLiModel(m.id, { approval_status: 'APPROVED', allow_production: true });
                                          toast({ tone: 'success', title: 'Đã phê duyệt mô hình chạy chính thức' });
                                          modelsReq.reload();
                                        } catch (ex) {
                                          toast({ tone: 'error', title: 'Không thể phê duyệt', detail: errMsg(ex) });
                                        } finally {
                                          setBusy(false);
                                        }
                                      }}
                                    >
                                      Phê duyệt
                                    </Btn>
                                  )}
                                  {m.allow_production && !m.is_default_for_profile && (
                                    <Btn
                                      small
                                      disabled={busy || blockReasons.length > 0}
                                      title={blockReasons.length > 0 ? blockReasons.join(' · ') : undefined}
                                      onClick={async () => {
                                        setBusy(true);
                                        try {
                                          await masterApi.updateLiModel(m.id, { is_default_for_profile: true });
                                          toast({ tone: 'success', title: 'Đã đặt làm mô hình mặc định cho hồ sơ' });
                                          modelsReq.reload();
                                        } catch (ex) {
                                          toast({ tone: 'error', title: 'Không thể cập nhật mặc định', detail: errMsg(ex) });
                                        } finally {
                                          setBusy(false);
                                        }
                                      }}
                                    >
                                      Đặt mặc định
                                    </Btn>
                                  )}
                                </div>
                                {m.allow_production && !m.is_default_for_profile && blockReasons.length > 0 && (
                                  <span style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                                    {blockReasons.join(' · ')}
                                  </span>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card
            title="Kiểm tra bộ định tuyến mô hình"
            actions={
              <Btn small variant="primary" loading={busy} onClick={handleRunRoutePreview}>
                Kiểm tra định tuyến
              </Btn>
            }
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="t-form-grid">
                <Field label="Hồ sơ đánh giá">
                  <UiSelect
                    className="t-input"
                    value={routeProfileId || profilesReq.data?.items?.[0]?.id || ''}
                    onChange={(e) => setRouteProfileId(e.target.value)}
                  >
                    {(profilesReq.data?.items || []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({label('liDomain', p.domain_code)})
                      </option>
                    ))}
                  </UiSelect>
                </Field>
                <Field label="Thuật toán ưu tiên kiểm thử">
                  <UiSelect className="t-input" value={routeProviderPref} onChange={(e) => setRouteProviderPref(e.target.value)}>
                    <option value="">Tự động theo cấu hình mặc định</option>
                    <option value="BKT">Bayesian Knowledge Tracing (BKT)</option>
                    <option value="EVIDENCE">Tổng hợp minh chứng trực tiếp</option>
                    <option value="DKT">Deep Knowledge Tracing (AI Service)</option>
                  </UiSelect>
                </Field>
              </div>

              {routePreviewResult && (() => {
                const selected = routePreviewResult.selected as
                  | { provider_code?: string; model_version?: { name?: string; version_label?: string; output_metric_type?: string } }
                  | null
                  | undefined;
                const fallbackUsed = Boolean(routePreviewResult.fallback_used);
                const fallbackReason = typeof routePreviewResult.fallback_reason === 'string' ? routePreviewResult.fallback_reason : '';
                const traces = Array.isArray(routePreviewResult.routing_trace)
                  ? (routePreviewResult.routing_trace as Array<{ provider_code?: string; accepted?: boolean; reason?: string }>)
                  : [];
                return (
                  <div
                    style={{
                      padding: 14,
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-surface-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: 14, color: 'var(--text-primary)' }}>
                          {selected?.model_version?.name
                            ? `${selected.model_version.name} (${selected.model_version.version_label || '1.0'})`
                            : 'Chưa tìm thấy mô hình phù hợp'}
                        </strong>
                        {selected?.provider_code && <Badge kind="liProviderCode" value={selected.provider_code} />}
                        {selected?.model_version?.output_metric_type && (
                          <Badge kind="liMetricType" value={selected.model_version.output_metric_type} />
                        )}
                      </div>
                      <Tone tone={fallbackUsed ? 'warning' : selected ? 'success' : 'danger'}>
                        {fallbackUsed
                          ? 'Đã kích hoạt cơ chế dự phòng tự động'
                          : selected
                            ? 'Khớp mô hình chính'
                            : 'Không khả dụng'}
                      </Tone>
                    </div>
                    {fallbackUsed && (
                      <div className="t-small" style={{ color: 'var(--text-secondary)' }}>
                        Lý do chuyển dự phòng: {formatRouteReasonVi(fallbackReason) || 'Thuật toán ưu tiên hiện chưa sẵn sàng hoặc chưa có mô hình hợp lệ.'}
                      </div>
                    )}
                    {traces.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {traces.map((tr, idx) => (
                          <div
                            key={`${tr.provider_code || 'p'}_${idx}`}
                            className="t-small"
                            style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-secondary)', flexWrap: 'wrap' }}
                          >
                            <Badge kind="liProviderCode" value={String(tr.provider_code || 'BKT')} />
                            <Tone tone={tr.accepted ? 'success' : 'neutral'}>{tr.accepted ? 'Được chọn' : 'Bỏ qua'}</Tone>
                            <span>{formatRouteReasonVi(tr.reason)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </Card>
        </div>
      )}

      {tab === 'config_outbox' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <Card title="Cấu hình mặc định toàn hệ thống & Kiểm soát khẩn cấp">
            <form onSubmit={handleSaveSystemConfig} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="t-form-grid">
                <Field label="Trạng thái mặc định toàn hệ thống">
                  <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', minHeight: 38 }}>
                    <input type="checkbox" checked={sysEnabled} onChange={(e) => setSysEnabled(e.target.checked)} />
                    <span>Cho phép kích hoạt tính năng Học tập thông minh</span>
                  </label>
                </Field>
                <Field label="Hồ sơ đánh giá mặc định">
                  <UiSelect className="t-input" value={sysProfileId} onChange={(e) => setSysProfileId(e.target.value)}>
                    <option value="">-- Chưa chọn mặc định --</option>
                    {(profilesReq.data?.items || []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({label('liDomain', p.domain_code)})
                      </option>
                    ))}
                  </UiSelect>
                </Field>
                <Field label="Hiển thị kết quả năng lực cho học viên">
                  <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', minHeight: 38 }}>
                    <input type="checkbox" checked={sysStudentVis} onChange={(e) => setSysStudentVis(e.target.checked)} />
                    <span>Cho phép học viên xem tổng quan năng lực khi có dữ liệu</span>
                  </label>
                </Field>
                <Field label="Ngắt khẩn cấp toàn hệ thống">
                  <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', minHeight: 38, color: 'var(--status-danger)' }}>
                    <input type="checkbox" checked={sysEmergencyDisabled} onChange={(e) => setSysEmergencyDisabled(e.target.checked)} />
                    <span>Tắt ngay tính năng trên mọi lớp học (kể cả lớp đã khóa phiên bản)</span>
                  </label>
                </Field>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Btn type="submit" variant="primary" loading={busy}>
                  Lưu cấu hình hệ thống
                </Btn>
              </div>
            </form>
          </Card>

          <Card
            title="Hàng đợi thu thập tương tác học tập"
            actions={
              <Btn small variant="primary" loading={busy} onClick={handleProcessOutbox}>
                Chạy xử lý hàng đợi (25 tác vụ)
              </Btn>
            }
          >
            {outboxReq.loading && !outboxReq.data ? (
              <Loading rows={4} />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div className="t-stats">
                  <div className="t-stat">
                    <span className="t-stat__label">Chờ xử lý</span>
                    <strong className="t-stat__value tabular-nums">{outboxReq.data?.counts.PENDING ?? 0}</strong>
                  </div>
                  <div className="t-stat">
                    <span className="t-stat__label">Hoàn thành</span>
                    <strong className="t-stat__value tabular-nums">{outboxReq.data?.counts.COMPLETED ?? outboxReq.data?.counts.DONE ?? 0}</strong>
                  </div>
                  <div className="t-stat">
                    <span className="t-stat__label">Chờ thử lại</span>
                    <strong className="t-stat__value tabular-nums">{outboxReq.data?.counts.RETRY_WAIT ?? outboxReq.data?.counts.FAILED ?? 0}</strong>
                  </div>
                  <div className="t-stat">
                    <span className="t-stat__label">Lỗi ngừng thử</span>
                    <strong className="t-stat__value tabular-nums">{outboxReq.data?.counts.DEAD_LETTER ?? 0}</strong>
                  </div>
                </div>

                {(outboxReq.data?.recent_jobs || []).length > 0 ? (
                  <div className="t-table-wrap">
                    <table className="t-table">
                      <thead>
                        <tr>
                          <th>Tác vụ</th>
                          <th style={{ width: 140 }}>Trạng thái</th>
                          <th style={{ width: 100 }}>Số lần thử</th>
                          <th style={{ width: 170 }}>Thời điểm tạo</th>
                          <th style={{ width: 120, textAlign: 'right' }}>Thao tác</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(outboxReq.data?.recent_jobs || []).map((job) => (
                          <tr key={job.id}>
                            <td>
                              <div style={{ fontWeight: 600 }}>
                                {job.job_type === 'REVISION_INVALIDATION'
                                  ? 'Cập nhật lại điểm (Phúc khảo / Chấm lại)'
                                  : job.job_type === 'BACKFILL_APPLIED'
                                    ? 'Áp dụng ánh xạ hồi tố cho tương tác cũ'
                                    : job.job_type === 'REPLAY_STUDENT'
                                      ? 'Tái dựng trạng thái năng lực học viên'
                                      : job.job_type === 'DKT_SYNC'
                                        ? 'Đồng bộ dự đoán học sâu (AI Service)'
                                        : 'Ghi nhận tương tác học tập mới'}
                              </div>
                              {job.last_error && <div className="t-small" style={{ color: 'var(--status-danger)' }}>{job.last_error}</div>}
                            </td>
                            <td><Badge kind="liOutboxStatus" value={job.status} /></td>
                            <td className="tabular-nums">{job.attempt_count}/{job.max_attempts}</td>
                            <td className="t-small t-muted">{fmtDateTime(job.created_at)}</td>
                            <td style={{ textAlign: 'right' }}>
                              {job.status === 'DEAD_LETTER' && (
                                <Btn small disabled={busy} onClick={() => handleRetryJob(job.id)}>
                                  Thử lại
                                </Btn>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <EmptyState title="Hàng đợi đang trống" text="Tương tác phát sinh từ các môn học bật tính năng sẽ hiển thị tại đây." />
                )}
              </div>
            )}
          </Card>
        </div>
      )}

      {createModelOpen && (
        <Modal title="Đăng ký Phiên bản Mô hình mới" onClose={() => setCreateModelOpen(false)}>
          <form onSubmit={handleCreateModel} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Field label="Hồ sơ đánh giá" required>
              <UiSelect
                className="t-input"
                value={newModProfileId || profilesReq.data?.items?.[0]?.id || ''}
                onChange={(e) => setNewModProfileId(e.target.value)}
              >
                {(profilesReq.data?.items || []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({label('liDomain', p.domain_code)})
                  </option>
                ))}
              </UiSelect>
            </Field>
            <div className="t-form-grid">
              <Field label="Thuật toán" required>
                <UiSelect className="t-input" value={newModProvider} onChange={(e) => setNewModProvider(e.target.value as LiProviderCode)}>
                  <option value="BKT">Bayesian KT (BKT)</option>
                  <option value="EVIDENCE">Tổng hợp minh chứng</option>
                  <option value="DKT">Deep KT (AI Service)</option>
                </UiSelect>
              </Field>
              <Field label="Phạm vi bản quyền" required>
                <UiSelect className="t-input" value={newModLicense} onChange={(e) => setNewModLicense(e.target.value as LiLicenseScope)}>
                  <option value="INTERNAL_PROPRIETARY">Nội bộ LMS+</option>
                  <option value="COMMERCIAL_APPROVED">Đạt chuẩn thương mại</option>
                  <option value="RESEARCH_NON_COMMERCIAL">Nghiên cứu phi thương mại</option>
                </UiSelect>
              </Field>
            </div>
            <Field label="Mã mô hình" required>
              <input className="t-input" value={newModCode} onChange={(e) => setNewModCode(e.target.value)} placeholder="VD: bkt-toeic-nangcao" required />
            </Field>
            <Field label="Tên mô hình" required>
              <input className="t-input" value={newModName} onChange={(e) => setNewModName(e.target.value)} placeholder="VD: BKT hiệu chỉnh TOEIC Listening" required />
            </Field>
            {newModProvider === 'DKT' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <Field label="Chọn nhanh từ Dịch vụ AI (nếu đang bật)">
                  <UiSelect
                    className="t-input"
                    value={newModArtifactUri}
                    onChange={(e) => {
                      const artId = e.target.value;
                      setNewModArtifactUri(artId);
                      const found = (aiArtifactsReq.data?.items || []).find((a) => a.artifact_id === artId);
                      if (found) {
                        setNewModCode(found.model_code);
                        setNewModName(found.name);
                        setNewModLicense(found.license_scope);
                        setNewModAllowProd(false);
                        setNewModSupportedKcs(found.supported_kc_stable_keys || []);
                        setNewModEvalSummary(found.evaluation_summary || {});
                      }
                    }}
                  >
                    <option value="">
                      {aiArtifactsReq.data?.connected
                        ? '-- Chọn artifact đã huấn luyện từ Dịch vụ AI --'
                        : '-- Dịch vụ AI hiện chưa kết nối (nhập mã artifact thủ công) --'}
                    </option>
                    {(aiArtifactsReq.data?.items || []).map((art) => (
                      <option key={art.artifact_id} value={art.artifact_id}>
                        {art.name} ({art.vocab_kc_count} kiến thức · {art.weights_loaded ? 'Có trọng số' : 'Thiếu tệp trọng số'})
                      </option>
                    ))}
                  </UiSelect>
                </Field>
                <Field label="Mã hoặc đường dẫn Artifact Checkpoint" required>
                  <input
                    className="t-input"
                    value={newModArtifactUri}
                    onChange={(e) => setNewModArtifactUri(e.target.value)}
                    placeholder="VD: dkt_toeic_lr_synth_v1"
                    required
                  />
                </Field>
              </div>
            )}
            {newModProvider === 'BKT' && (
              <div className="t-form-grid">
                <Field label="Xác suất biết ban đầu P(L0)">
                  <input className="t-input tabular-nums" type="number" step="0.01" min={0.01} max={0.99} value={newModPInit} onChange={(e) => setNewModPInit(Number(e.target.value))} />
                </Field>
                <Field label="Xác suất tiếp thu P(T)">
                  <input className="t-input tabular-nums" type="number" step="0.01" min={0} max={0.99} value={newModPLearn} onChange={(e) => setNewModPLearn(Number(e.target.value))} />
                </Field>
                <Field label="Xác suất đoán đúng P(G)">
                  <input className="t-input tabular-nums" type="number" step="0.01" min={0.01} max={0.95} value={newModPGuess} onChange={(e) => setNewModPGuess(Number(e.target.value))} />
                </Field>
                <Field label="Xác suất trượt lỗi P(S)">
                  <input className="t-input tabular-nums" type="number" step="0.01" min={0.01} max={0.95} value={newModPSlip} onChange={(e) => setNewModPSlip(Number(e.target.value))} />
                </Field>
              </div>
            )}
            <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={newModAllowProd} onChange={(e) => setNewModAllowProd(e.target.checked)} />
              <span>Phê duyệt & cho phép áp dụng trên môi trường đào tạo chính thức</span>
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Btn type="button" onClick={() => setCreateModelOpen(false)}>Hủy</Btn>
              <Btn type="submit" variant="primary" loading={busy}>Đăng ký mô hình</Btn>
            </div>
          </form>
        </Modal>
      )}

      {createProfileOpen && (
        <Modal title="Tạo Hồ sơ đánh giá mới" onClose={() => setCreateProfileOpen(false)}>
          <form onSubmit={handleCreateProfile} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Field label="Mã hồ sơ" required>
              <input className="t-input" value={newProfCode} onChange={(e) => setNewProfCode(e.target.value)} placeholder="VD: IELTS_CORE" required />
            </Field>
            <Field label="Tên hồ sơ đánh giá" required>
              <input className="t-input" value={newProfName} onChange={(e) => setNewProfName(e.target.value)} placeholder="VD: Đánh giá năng lực IELTS" required />
            </Field>
            <Field label="Lĩnh vực đào tạo">
              <UiSelect className="t-input" value={newProfDomain} onChange={(e) => setNewProfDomain(e.target.value)}>
                <option value="ENGLISH">Tiếng Anh</option>
                <option value="PROGRAMMING">Lập trình & CNTT</option>
                <option value="MATH">Toán học</option>
                <option value="GENERAL">Đa lĩnh vực</option>
              </UiSelect>
            </Field>
            <Field label="Danh mục kiến thức sử dụng" required>
              <UiSelect className="t-input" value={newProfTaxId || taxonomiesReq.data?.items?.[0]?.id || ''} onChange={(e) => setNewProfTaxId(e.target.value)}>
                {(taxonomiesReq.data?.items || []).map((tx) => (
                  <option key={tx.id} value={tx.id}>
                    {tx.name} ({tx.version_label})
                  </option>
                ))}
              </UiSelect>
            </Field>
            <Field label="Mô tả">
              <textarea className="t-input" rows={2} value={newProfDesc} onChange={(e) => setNewProfDesc(e.target.value)} />
            </Field>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Btn type="button" onClick={() => setCreateProfileOpen(false)}>Hủy</Btn>
              <Btn type="submit" variant="primary" loading={busy}>Tạo hồ sơ</Btn>
            </div>
          </form>
        </Modal>
      )}

      {editingVer && (
        <Modal title={`Chỉnh sửa chính sách (${editingVer.version_label})`} onClose={() => setEditingVer(null)}>
          <form onSubmit={saveDraftVersion} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Field label="Nguồn minh chứng được phép thu thập">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {EVIDENCE_SOURCES.map((src) => (
                  <label key={src} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={verSources.includes(src)}
                      onChange={(e) =>
                        setVerSources((prev) => (e.target.checked ? [...prev, src] : prev.filter((x) => x !== src)))
                      }
                    />
                    <span>{label('liEvidenceSource', src)}</span>
                  </label>
                ))}
              </div>
            </Field>
            <div className="t-form-grid">
              <Field label="Ngưỡng đạt thành thạo (%)">
                <input className="t-input tabular-nums" type="number" min={10} max={100} value={verThreshold} onChange={(e) => setVerThreshold(Number(e.target.value))} />
              </Field>
              <Field label="Số minh chứng tối thiểu">
                <input className="t-input tabular-nums" type="number" min={1} max={50} value={verMinEvidence} onChange={(e) => setVerMinEvidence(Number(e.target.value))} />
              </Field>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={verExcludeRevealed} onChange={(e) => setVerExcludeRevealed(e.target.checked)} />
              <span>Loại trừ lượt làm bài sau khi đã xem đáp án khỏi dữ liệu dự đoán chính thức</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={verExcludeRetries} onChange={(e) => setVerExcludeRetries(e.target.checked)} />
              <span>Chỉ lấy kết quả làm bài lần đầu tiên</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={verOmittedWrong} onChange={(e) => setVerOmittedWrong(e.target.checked)} />
              <span>Tính câu bỏ trống trong bài thi là chưa đạt</span>
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Btn type="button" onClick={() => setEditingVer(null)}>Đóng</Btn>
              <Btn type="submit" variant="primary" loading={busy}>Lưu thay đổi</Btn>
            </div>
          </form>
        </Modal>
      )}

      {createTaxOpen && (
        <Modal title="Tạo danh mục kiến thức mới" onClose={() => setCreateTaxOpen(false)}>
          <form onSubmit={handleCreateTaxonomy} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Field label="Mã danh mục" required>
              <input className="t-input" value={newTaxCode} onChange={(e) => setNewTaxCode(e.target.value)} placeholder="VD: PROG_CORE" required />
            </Field>
            <Field label="Tên danh mục" required>
              <input className="t-input" value={newTaxName} onChange={(e) => setNewTaxName(e.target.value)} placeholder="VD: Kiến thức Lập trình nền tảng" required />
            </Field>
            <Field label="Lĩnh vực đào tạo">
              <UiSelect className="t-input" value={newTaxDomain} onChange={(e) => setNewTaxDomain(e.target.value)}>
                <option value="ENGLISH">Tiếng Anh</option>
                <option value="PROGRAMMING">Lập trình & CNTT</option>
                <option value="MATH">Toán học</option>
                <option value="GENERAL">Đa lĩnh vực</option>
              </UiSelect>
            </Field>
            <Field label="Mô tả">
              <textarea className="t-input" rows={2} value={newTaxDesc} onChange={(e) => setNewTaxDesc(e.target.value)} />
            </Field>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Btn type="button" onClick={() => setCreateTaxOpen(false)}>Hủy</Btn>
              <Btn type="submit" variant="primary" loading={busy}>Tạo danh mục</Btn>
            </div>
          </form>
        </Modal>
      )}

      {kcModalOpen && (
        <Modal title={kcEditingId ? 'Cập nhật đơn vị kiến thức' : 'Thêm đơn vị kiến thức'} onClose={() => setKcModalOpen(false)}>
          <form onSubmit={handleSaveKc} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Field label="Mã đơn vị" required>
              <input className="t-input" value={kcCode} onChange={(e) => setKcCode(e.target.value)} placeholder="VD: GRAM_TENSES" required />
            </Field>
            <Field label="Tên hiển thị" required>
              <input className="t-input" value={kcName} onChange={(e) => setKcName(e.target.value)} placeholder="VD: Thì động từ cơ bản" required />
            </Field>
            <Field label="Nhóm kiến thức cha">
              <UiSelect className="t-input" value={kcParentId} onChange={(e) => setKcParentId(e.target.value)}>
                <option value="">-- Nhóm gốc (Cấp 1) --</option>
                {(activeTaxonomy?.components || [])
                  .filter((c) => c.id !== kcEditingId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.display_name || c.name}
                    </option>
                  ))}
              </UiSelect>
            </Field>
            <Field label="Loại kiến thức">
              <UiSelect className="t-input" value={kcType} onChange={(e) => setKcType(e.target.value as LiKcType)}>
                <option value="GROUP">Nhóm kiến thức</option>
                <option value="THEORY">Kiến thức lý thuyết</option>
                <option value="SKILL">Kỹ năng</option>
                <option value="PRACTICAL">Thực hành</option>
                <option value="APPLICATION">Năng lực vận dụng</option>
              </UiSelect>
            </Field>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={kcAssessable} onChange={(e) => setKcAssessable(e.target.checked)} />
              <span>Cho phép gắn câu hỏi và đánh giá trực tiếp trong phiên bản này</span>
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Btn type="button" onClick={() => setKcModalOpen(false)}>Hủy</Btn>
              <Btn type="submit" variant="primary" loading={busy}>Lưu kiến thức</Btn>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
