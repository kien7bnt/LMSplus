/**
 * Learning Intelligence — Khởi tạo dữ liệu chuẩn hệ thống (Idempotent Seed):
 *  1. English Knowledge Taxonomy (`ENG_CORE` v1.0) gồm 6 nhóm:
 *     Grammar (14), Vocabulary (8), Listening (12), Reading (10), Speaking & Writing (mở rộng).
 *  2. TOEIC Listening & Reading System Profile (`TOEIC_LR` v1.0) tham chiếu phạm vi
 *     Grammar/Vocabulary/Listening/Reading từ `ENG_CORE` và định nghĩa Part 1–7 như
 *     một Assessment Dimension động (`exam_part`).
 *
 * Bảo đảm chạy lại nhiều lần không nhân bản và KHÔNG ghi đè cấu hình do người dùng chỉnh sửa.
 */

import { nowIso } from '../http.mjs';
import { safeJson } from '../scope.mjs';
import { appCache } from '../../common/cache.mjs';
import { getOrInitDeploymentKey, resolveTenantKey } from './scopeContext.mjs';
import { DEFAULT_BKT_PARAMS } from './providers/bktProvider.mjs';

export const ENG_TAXONOMY_ID = 'ktx_eng_v1';
export const TOEIC_PROFILE_ID = 'mpr_toeic_lr';
export const TOEIC_PROFILE_VERSION_ID = 'mpv_toeic_lr_v1';

const ENG_GROUPS = [
  {
    id: 'kc_eng_grp_grammar',
    stable_key: 'ENG.GRAM',
    code: 'GRAMMAR',
    name: 'Ngữ pháp',
    display_name: 'Ngữ pháp (Grammar)',
    sort_order: 10,
    is_assessable: 0,
    kc_kind: 'GROUP',
    meta: {},
    children: [
      ['WORD_CLASS', 'Từ loại'],
      ['SENTENCE_STRUCT', 'Cấu trúc câu'],
      ['VERB_TENSE', 'Thì động từ'],
      ['SV_AGREEMENT', 'Sự hòa hợp chủ ngữ và động từ'],
      ['VOICE_PASSIVE', 'Câu chủ động, bị động'],
      ['PRONOUN', 'Đại từ'],
      ['PREPOSITION', 'Giới từ'],
      ['CONJUNCTION', 'Liên từ'],
      ['REL_CLAUSE', 'Mệnh đề quan hệ'],
      ['ADV_CLAUSE', 'Mệnh đề trạng ngữ'],
      ['CONDITIONAL', 'Câu điều kiện'],
      ['COMPARISON', 'So sánh'],
      ['INFINITIVE_GERUND', 'Động từ nguyên mẫu và danh động từ'],
      ['MODAL_VERB', 'Động từ khuyết thiếu'],
    ],
  },
  {
    id: 'kc_eng_grp_vocab',
    stable_key: 'ENG.VOCAB',
    code: 'VOCABULARY',
    name: 'Từ vựng',
    display_name: 'Từ vựng (Vocabulary)',
    sort_order: 20,
    is_assessable: 0,
    kc_kind: 'GROUP',
    meta: {},
    children: [
      ['BASIC', 'Từ vựng cơ bản'],
      ['TOPIC', 'Từ vựng theo chủ đề'],
      ['CONTEXT', 'Từ vựng theo ngữ cảnh'],
      ['COLLOCATION', 'Kết hợp từ (Collocations)'],
      ['WORD_FORM', 'Cấu tạo từ (Word formation)'],
      ['SYNONYM', 'Từ đồng nghĩa'],
      ['ANTONYM', 'Từ trái nghĩa'],
      ['PHRASAL_VERB', 'Cụm động từ'],
    ],
  },
  {
    id: 'kc_eng_grp_listening',
    stable_key: 'ENG.LIST',
    code: 'LISTENING',
    name: 'Nghe hiểu',
    display_name: 'Nghe hiểu (Listening)',
    sort_order: 30,
    is_assessable: 0,
    kc_kind: 'GROUP',
    meta: {},
    children: [
      ['KEYWORD', 'Nhận diện từ khóa'],
      ['PHONETIC_WORD', 'Nhận diện âm và từ'],
      ['MAIN_IDEA', 'Hiểu ý chính'],
      ['DETAIL', 'Hiểu thông tin chi tiết'],
      ['QUESTION_INTENT', 'Hiểu câu hỏi'],
      ['DIRECT_RESPONSE', 'Hiểu phản hồi trực tiếp'],
      ['INDIRECT_RESPONSE', 'Hiểu phản hồi gián tiếp'],
      ['INFERENCE', 'Suy luận khi nghe'],
      ['SPEAKER_PURPOSE', 'Xác định mục đích người nói'],
      ['COMM_CONTEXT', 'Xác định ngữ cảnh giao tiếp'],
      ['MULTI_SPEAKER', 'Hiểu hội thoại nhiều người'],
      ['INFO_LINKING', 'Liên kết thông tin nghe'],
    ],
  },
  {
    id: 'kc_eng_grp_reading',
    stable_key: 'ENG.READ',
    code: 'READING',
    name: 'Đọc hiểu',
    display_name: 'Đọc hiểu (Reading)',
    sort_order: 40,
    is_assessable: 0,
    kc_kind: 'GROUP',
    meta: {},
    children: [
      ['MAIN_IDEA', 'Xác định ý chính'],
      ['DETAIL', 'Tìm thông tin chi tiết'],
      ['SKIMMING', 'Đọc lướt (Skimming)'],
      ['SCANNING', 'Đọc tìm thông tin (Scanning)'],
      ['INFERENCE', 'Suy luận khi đọc'],
      ['VOCAB_IN_CONTEXT', 'Hiểu từ vựng theo ngữ cảnh'],
      ['TEXT_PURPOSE', 'Xác định mục đích văn bản'],
      ['SENTENCE_COHESION', 'Hiểu liên kết câu'],
      ['PARAGRAPH_COHESION', 'Hiểu liên kết đoạn văn'],
      ['CROSS_TEXT', 'Tổng hợp thông tin từ nhiều văn bản'],
    ],
  },
  {
    id: 'kc_eng_grp_speaking',
    stable_key: 'ENG.SPEAK',
    code: 'SPEAKING',
    name: 'Nói (Mở rộng)',
    display_name: 'Nói — Nhóm mở rộng (Speaking)',
    sort_order: 50,
    is_assessable: 0,
    kc_kind: 'GROUP',
    meta: { extension_only: true },
    children: [
      ['PRONUNCIATION', 'Phát âm', false],
      ['FLUENCY', 'Độ trôi chảy', false],
      ['VOCABULARY', 'Từ vựng khi nói', false],
      ['GRAMMAR', 'Ngữ pháp khi nói', false],
      ['RESPONSE_ABILITY', 'Khả năng phản hồi', false],
      ['EXPRESSION', 'Khả năng diễn đạt', false],
    ],
  },
  {
    id: 'kc_eng_grp_writing',
    stable_key: 'ENG.WRITE',
    code: 'WRITING',
    name: 'Viết (Mở rộng)',
    display_name: 'Viết — Nhóm mở rộng (Writing)',
    sort_order: 60,
    is_assessable: 0,
    kc_kind: 'GROUP',
    meta: { extension_only: true },
    children: [
      ['SPELLING', 'Chính tả', false],
      ['SENTENCE_STRUCT', 'Cấu trúc câu viết', false],
      ['GRAMMAR', 'Ngữ pháp viết', false],
      ['VOCABULARY', 'Từ vựng viết', false],
      ['ORGANIZATION', 'Tổ chức nội dung', false],
      ['COHERENCE', 'Tính mạch lạc', false],
    ],
  },
];

export const TOEIC_LR_INCLUDED_STABLE_KEYS = ENG_GROUPS
  .filter((g) => !g.meta?.extension_only)
  .flatMap((g) => g.children.map(([subCode]) => `${g.stable_key}.${subCode}`));

export const TOEIC_LR_DIMENSIONS_SCHEMA = [
  {
    key: 'exam_part',
    label: 'Phần thi TOEIC',
    required_on_mapping: false,
    values: [
      { code: 'PART_1', label: 'Part 1 · Photographs', group: 'LISTENING', full_test_count: 6 },
      { code: 'PART_2', label: 'Part 2 · Question–Response', group: 'LISTENING', full_test_count: 25 },
      { code: 'PART_3', label: 'Part 3 · Conversations', group: 'LISTENING', full_test_count: 39 },
      { code: 'PART_4', label: 'Part 4 · Talks', group: 'LISTENING', full_test_count: 30 },
      { code: 'PART_5', label: 'Part 5 · Incomplete Sentences', group: 'READING', full_test_count: 30 },
      { code: 'PART_6', label: 'Part 6 · Text Completion', group: 'READING', full_test_count: 16 },
      { code: 'PART_7', label: 'Part 7 · Reading Comprehension', group: 'READING', full_test_count: 54 },
    ],
  },
];

export const TOEIC_LR_EVIDENCE_POLICY = {
  accepted_source_types: ['LESSON_QUIZ', 'VIDEO_QUIZ', 'ASSIGNMENT', 'EXAM', 'DIAGNOSTIC', 'ADAPTIVE_PRACTICE'],
  require_graded_status: true,
  first_attempt_only_for_dkt: true,
  exclude_after_answer_revealed: true,
  exclude_with_hint: true,
  treat_exam_omitted_as_incorrect: false,
};

export const TOEIC_LR_MASTERY_POLICY = {
  min_evidence_preliminary: 1,
  min_evidence_confident: 3,
  levels: [
    { code: 'NOT_MASTERED', label: 'Chưa thành thạo', max_exclusive: 0.4 },
    { code: 'DEVELOPING', label: 'Đang phát triển', max_exclusive: 0.6 },
    { code: 'BASIC', label: 'Đạt cơ bản', max_exclusive: 0.8 },
    { code: 'PROFICIENT', label: 'Thành thạo', max_exclusive: 0.9 },
    { code: 'ADVANCED', label: 'Thành thạo cao', max_exclusive: 1.01 },
  ],
};

export const TOEIC_LR_AGGREGATION_POLICY = {
  rule: 'KC_EQUAL_MEAN',
  ignore_insufficient_data: true,
  allow_cross_metric_merge: false,
  groups: [
    { code: 'LISTENING', label: 'Kỹ năng Nghe (Listening)', dimension_key: 'exam_part', dimension_values: ['PART_1', 'PART_2', 'PART_3', 'PART_4'], stable_key_prefixes: ['ENG.LIST.'] },
    { code: 'READING', label: 'Kỹ năng Đọc (Reading)', dimension_key: 'exam_part', dimension_values: ['PART_5', 'PART_6', 'PART_7'], stable_key_prefixes: ['ENG.READ.', 'ENG.GRAM.', 'ENG.VOCAB.'] },
    { code: 'GRAMMAR', label: 'Ngữ pháp', stable_key_prefixes: ['ENG.GRAM.'] },
    { code: 'VOCABULARY', label: 'Từ vựng', stable_key_prefixes: ['ENG.VOCAB.'] },
  ],
};

export const TOEIC_LR_DISPLAY_CONFIG = {
  show_prediction_vs_score_disclaimer: true,
  sections: [
    { code: 'SUMMARY_SKILLS', label: 'Tổng hợp Listening & Reading', source: 'AGGREGATION_GROUPS', group_codes: ['LISTENING', 'READING'] },
    { code: 'EXAM_PARTS', label: 'Phân tích theo Part 1–7', source: 'DIMENSION', dimension_key: 'exam_part' },
    { code: 'KNOWLEDGE_GROUPS', label: 'Ngữ pháp, Từ vựng & Kỹ năng thành phần', source: 'TAXONOMY_GROUPS', group_stable_keys: ['ENG.GRAM', 'ENG.VOCAB', 'ENG.LIST', 'ENG.READ'] },
  ],
};

export const TOEIC_LR_RECOMMENDATION_POLICY = {
  max_recommended_lessons: 5,
  default_practice_size: 10,
  difficulty_strategy: 'TARGET_ZONE',
  allow_exam_bank: false,
};

export async function ensureLearningIntelligenceSystemSeed(db) {
  const deploymentKey = await getOrInitDeploymentKey(db);
  const tenantKey = resolveTenantKey(null);
  const ts = nowIso();

  // Align fixed global system seed PKs if LMSPLUS_DEPLOYMENT_KEY changed after initial auto-seed
  await db
    .prepare('UPDATE knowledge_taxonomies SET deployment_key = ? WHERE id = ? AND deployment_key <> ?')
    .run(deploymentKey, ENG_TAXONOMY_ID, deploymentKey);
  await db
    .prepare('UPDATE mastery_profiles SET deployment_key = ? WHERE id = ? AND deployment_key <> ?')
    .run(deploymentKey, TOEIC_PROFILE_ID, deploymentKey);
  await db
    .prepare("UPDATE mastery_model_versions SET deployment_key = ? WHERE id IN ('mmv_toeic_lr_bkt_v1', 'mmv_toeic_lr_evidence_v1') AND deployment_key <> ?")
    .run(deploymentKey, deploymentKey);

  // 1. Seed English Knowledge Taxonomy v1.0
  await db
    .prepare(
      `INSERT INTO knowledge_taxonomies (
         id, deployment_key, tenant_key, code, version_number, version_label, domain_code,
         name, description, taxonomy_kind, status, metadata_json, published_at, created_at, updated_at
       ) VALUES (?, ?, ?, 'ENG_CORE', 1, '1.0', 'ENGLISH',
         'Danh mục Kiến thức Tiếng Anh Chuẩn LMS+',
         'Thư viện kiến thức & kỹ năng tiếng Anh tái sử dụng cho các chương trình TOEIC, IELTS, Giao tiếp và Nền tảng.',
         'SYSTEM', 'PUBLISHED', '{"supported_domains":["ENGLISH"]}', ?, ?, ?
       ) ON CONFLICT DO NOTHING`
    )
    .run(ENG_TAXONOMY_ID, deploymentKey, tenantKey, ts, ts, ts);

  for (const grp of ENG_GROUPS) {
    await db
      .prepare(
        `INSERT INTO knowledge_components (
           id, taxonomy_id, stable_key, code, name, display_name, description,
           parent_id, kc_kind, level_depth, sort_order, is_assessable, status, metadata_json, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, 1, ?, ?, 'ACTIVE', ?, ?, ?)
         ON CONFLICT DO NOTHING`
      )
      .run(
        grp.id,
        ENG_TAXONOMY_ID,
        grp.stable_key,
        grp.code,
        grp.name,
        grp.display_name,
        `Nhóm kiến thức ${grp.name}`,
        grp.kc_kind,
        grp.sort_order,
        grp.is_assessable,
        JSON.stringify(grp.meta || {}),
        ts,
        ts
      );

    for (let i = 0; i < grp.children.length; i += 1) {
      const [subCode, subName, explicitAssessable] = grp.children[i];
      const stableKey = `${grp.stable_key}.${subCode}`;
      const childId = `kc_eng_${grp.code.toLowerCase()}_${subCode.toLowerCase()}`;
      const assessable = explicitAssessable === false ? 0 : 1;
      const kcKind = ['GRAMMAR', 'VOCABULARY'].includes(grp.code) ? 'THEORY' : 'SKILL';
      const meta = grp.meta?.extension_only ? { extension_only: true } : {};
      await db
        .prepare(
          `INSERT INTO knowledge_components (
             id, taxonomy_id, stable_key, code, name, display_name, description,
             parent_id, kc_kind, level_depth, sort_order, is_assessable, status, metadata_json, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, 2, ?, ?, 'ACTIVE', ?, ?, ?)
           ON CONFLICT DO NOTHING`
        )
        .run(
          childId,
          ENG_TAXONOMY_ID,
          stableKey,
          `${grp.code}_${subCode}`,
          subName,
          subName,
          grp.id,
          kcKind,
          (i + 1) * 10,
          assessable,
          JSON.stringify(meta),
          ts,
          ts
        );
    }
  }

  // Seed default prerequisite / related edges inside ENG_CORE
  const sampleRelations = [
    ['krel_eng_struct_rel', 'kc_eng_grammar_sentence_struct', 'PREREQUISITE', 'kc_eng_grammar_rel_clause'],
    ['krel_eng_struct_adv', 'kc_eng_grammar_sentence_struct', 'PREREQUISITE', 'kc_eng_grammar_adv_clause'],
    ['krel_eng_tense_cond', 'kc_eng_grammar_verb_tense', 'PREREQUISITE', 'kc_eng_grammar_conditional'],
    ['krel_eng_vocab_readctx', 'kc_eng_vocabulary_context', 'RELATED', 'kc_eng_reading_vocab_in_context'],
    ['krel_eng_list_readinf', 'kc_eng_listening_inference', 'RELATED', 'kc_eng_reading_inference'],
  ];
  for (const [relId, fromId, relType, toId] of sampleRelations) {
    await db
      .prepare(
        `INSERT INTO knowledge_relations (id, taxonomy_id, from_kc_id, relation_type, to_kc_id, target_outcome_id, weight, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, 1, '{}', ?)
         ON CONFLICT DO NOTHING`
      )
      .run(relId, ENG_TAXONOMY_ID, fromId, relType, toId, ts);
  }

  // 2. Seed TOEIC Listening & Reading Profile v1.0
  await db
    .prepare(
      `INSERT INTO mastery_profiles (
         id, deployment_key, owner_tenant_key, code, name, domain_code, description,
         profile_kind, distribution_scope, status, latest_version_id, published_version_id,
         created_at, updated_at
       ) VALUES (?, ?, ?, 'TOEIC_LR', 'TOEIC Listening & Reading', 'ENGLISH',
         'Hồ sơ đánh giá năng lực chuẩn TOEIC Nghe & Đọc (tham chiếu danh mục ENG_CORE, phân loại theo Part 1–7).',
         'SYSTEM', 'ALL_TENANTS', 'PUBLISHED', ?, ?, ?, ?
       ) ON CONFLICT DO NOTHING`
    )
    .run(TOEIC_PROFILE_ID, deploymentKey, tenantKey, TOEIC_PROFILE_VERSION_ID, TOEIC_PROFILE_VERSION_ID, ts, ts);

  await db
    .prepare(
      `INSERT INTO mastery_profile_versions (
         id, profile_id, version_number, version_label, status,
         taxonomy_id, taxonomy_version_label, included_kc_stable_keys_json,
         dimensions_schema_json, evidence_policy_json, mastery_policy_json,
         aggregation_policy_json, recommendation_policy_json, display_config_json,
         compatible_providers_json, default_provider_code, changelog_note,
         published_at, created_at, updated_at
       ) VALUES (?, ?, 1, '1.0', 'PUBLISHED',
         ?, '1.0', ?, ?, ?, ?, ?, ?, ?,
         '["EVIDENCE","BKT","DKT"]', 'BKT', 'Phiên bản khởi tạo TOEIC Listening & Reading v1.0',
         ?, ?, ?
       ) ON CONFLICT DO NOTHING`
    )
    .run(
      TOEIC_PROFILE_VERSION_ID,
      TOEIC_PROFILE_ID,
      ENG_TAXONOMY_ID,
      JSON.stringify(TOEIC_LR_INCLUDED_STABLE_KEYS),
      JSON.stringify(TOEIC_LR_DIMENSIONS_SCHEMA),
      JSON.stringify(TOEIC_LR_EVIDENCE_POLICY),
      JSON.stringify(TOEIC_LR_MASTERY_POLICY),
      JSON.stringify(TOEIC_LR_AGGREGATION_POLICY),
      JSON.stringify(TOEIC_LR_RECOMMENDATION_POLICY),
      JSON.stringify(TOEIC_LR_DISPLAY_CONFIG),
      ts,
      ts,
      ts
    );

  // Idempotent upgrade: enable DKT compatibility on existing TOEIC_LR v1.0 seed without overriding custom edits
  await db
    .prepare(
      `UPDATE mastery_profile_versions
       SET compatible_providers_json = '["EVIDENCE","BKT","DKT"]'
       WHERE id = ? AND compatible_providers_json = '["EVIDENCE","BKT"]'`
    )
    .run(TOEIC_PROFILE_VERSION_ID);

  // 3. Grant default tenant entitlement to TOEIC_LR System Profile
  await db
    .prepare(
      `INSERT INTO mastery_profile_entitlements (
         id, deployment_key, tenant_key, profile_id, entitlement_status, allow_custom_policy_override, notes, created_at, updated_at
       ) VALUES (?, ?, ?, ?, 'GRANTED', 1, 'Cấp mặc định cho hồ sơ hệ thống TOEIC Listening & Reading', ?, ?)
       ON CONFLICT DO NOTHING`
    )
    .run(`mpe_default_${deploymentKey.slice(0, 12)}_toeic_lr`, deploymentKey, tenantKey, TOEIC_PROFILE_ID, ts, ts);

  // 4. Seed baseline BKT & Evidence-based models for TOEIC_LR (Phase 2 Cold-Start)
  const bktDefaultParams = {
    ...DEFAULT_BKT_PARAMS,
    is_calibrated: false,
    parameter_origin: 'RECALIBRATED_MCQ4_DEFAULT',
    calibration_note:
      'Tham số BKT khởi tạo hiệu chỉnh cho trắc nghiệm 4 lựa chọn (P(G)=0.25, P(S)=0.15, P(T)=0.06, suy giảm 3%, trần tiên nghiệm 95%; chưa hiệu chỉnh thực nghiệm trên dữ liệu thật).',
  };
  await db
    .prepare(
      `INSERT INTO mastery_model_versions (
         id, deployment_key, owner_tenant_key, provider_code, model_code, version_number, version_label,
         name, description, profile_id, compatible_profile_version_ids_json, taxonomy_id,
         supported_kc_stable_keys_json, supported_evidence_types_json, output_metric_type, parameters_json,
         is_calibrated, approval_status, license_scope, allow_production, is_default_for_profile,
         evaluation_summary_json, approved_at, created_at, updated_at
       ) VALUES (?, ?, ?, 'BKT', 'BKT_BASELINE', 1, '1.0',
         'Bayesian Knowledge Tracing — Chuẩn khởi tạo TOEIC L&R',
         'Mô hình BKT hiệu chỉnh cho trắc nghiệm 4 lựa chọn chạy trên Node.js ESM (chống bão hòa trần & giảm tốc ở câu sai).',
         ?, '[]', ?, '[]', '["BINARY"]', 'MASTERY_PROBABILITY', ?,
         0, 'APPROVED', 'INTERNAL_PROPRIETARY', 1, 1, '{}', ?, ?, ?
       ) ON CONFLICT DO NOTHING`
    )
    .run('mmv_toeic_lr_bkt_v1', deploymentKey, tenantKey, TOEIC_PROFILE_ID, ENG_TAXONOMY_ID, JSON.stringify(bktDefaultParams), ts, ts, ts);

  // Idempotent upgrade: nâng cấp quy tắc tổng hợp mặc định & tham số BKT cũ chưa chỉnh sửa sang bộ hiệu chỉnh mới
  const toeicVerRow = await db
    .prepare('SELECT id, aggregation_policy_json FROM mastery_profile_versions WHERE id = ?')
    .get(TOEIC_PROFILE_VERSION_ID);
  if (toeicVerRow) {
    const aggPolicy = safeJson(toeicVerRow.aggregation_policy_json, {});
    if (String(aggPolicy?.rule || '').toUpperCase() === 'EVIDENCE_WEIGHTED_MEAN') {
      aggPolicy.rule = 'KC_EQUAL_MEAN';
      await db
        .prepare('UPDATE mastery_profile_versions SET aggregation_policy_json = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(aggPolicy), ts, TOEIC_PROFILE_VERSION_ID);
      appCache.invalidatePrefix(db, 'li_cfg');
    }
  }

  const baselineBktRows = await db
    .prepare(
      `SELECT id, parameters_json
       FROM mastery_model_versions
       WHERE deployment_key = ? AND provider_code = 'BKT' AND model_code = 'BKT_BASELINE'`
    )
    .all(deploymentKey);
  for (const bRow of baselineBktRows) {
    const p = safeJson(bRow.parameters_json, {});
    const isUntouchedLegacy =
      p?.parameter_origin === 'ASSUMED_DEFAULT' &&
      Number(p?.p_init) === 0.25 &&
      Number(p?.p_learn) === 0.15 &&
      Number(p?.p_guess) === 0.2 &&
      Number(p?.p_slip) === 0.1 &&
      p?.p_forget === undefined &&
      p?.max_prior === undefined;
    if (isUntouchedLegacy) {
      await db
        .prepare(
          `UPDATE mastery_model_versions
           SET parameters_json = ?,
               description = 'Mô hình BKT hiệu chỉnh cho trắc nghiệm 4 lựa chọn chạy trên Node.js ESM (chống bão hòa trần & giảm tốc ở câu sai).',
               updated_at = ?
           WHERE id = ?`
        )
        .run(JSON.stringify(bktDefaultParams), ts, bRow.id);
      await db
        .prepare('UPDATE student_model_states SET needs_replay = 1, updated_at = ? WHERE deployment_key = ? AND model_version_id = ?')
        .run(ts, deploymentKey, bRow.id);
    }
  }

  await db
    .prepare(
      `INSERT INTO mastery_model_versions (
         id, deployment_key, owner_tenant_key, provider_code, model_code, version_number, version_label,
         name, description, profile_id, compatible_profile_version_ids_json, taxonomy_id,
         supported_kc_stable_keys_json, supported_evidence_types_json, output_metric_type, parameters_json,
         is_calibrated, approval_status, license_scope, allow_production, is_default_for_profile,
         evaluation_summary_json, approved_at, created_at, updated_at
       ) VALUES (?, ?, ?, 'EVIDENCE', 'EVIDENCE_BASELINE', 1, '1.0',
         'Tổng hợp minh chứng trực tiếp — Chuẩn khởi tạo TOEIC L&R',
         'Tính điểm quan sát theo tổng điểm đạt được trên tổng điểm tối đa từ các nguồn hợp lệ.',
         ?, '[]', ?, '[]', '["BINARY","SCORE"]', 'OBSERVED_SCORE', '{}',
         1, 'APPROVED', 'INTERNAL_PROPRIETARY', 1, 0, '{}', ?, ?, ?
       ) ON CONFLICT DO NOTHING`
    )
    .run('mmv_toeic_lr_evidence_v1', deploymentKey, tenantKey, TOEIC_PROFILE_ID, ENG_TAXONOMY_ID, ts, ts, ts);
}
