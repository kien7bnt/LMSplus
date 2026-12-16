/**
 * Original TOEIC Reading Corpus for LMSPLUS TOEIC 700 E2E Demo:
 * - 640 Part 5 Incomplete Sentences (SINGLE_CHOICE) across Grammar (R01) & Vocab (R02)
 * - 30 Part 6 Text Completion QUESTION_GROUP items (4 child Qs each = 120 Qs; R03)
 * - 46 Part 7 Reading Comprehension QUESTION_GROUP items (29 Single + 17 Double/Triple = 164 child Qs; R04, R05, plus PNG graphics)
 * Total: 716 Question Bank rows / 924 logical Reading questions.
 */

// =========================================================================
// PART 5: 640 Distinct Incomplete Sentences (Grammar -> R01, Vocab -> R02)
// =========================================================================
const PART5_GRAMMAR_FRAMES = [
  // 1. Word Forms
  { sub: 'Word Form', diff: 'EASY', choices: ['formal', 'formality', 'formally', 'formalize'], correct: 2, vn: 'Sau trợ động từ "will" và trước động từ chính cần trạng từ (-ly).', template: 'The {role} will ______ approve the {doc} before {day} afternoon.' },
  { sub: 'Word Form', diff: 'EASY', choices: ['apply', 'application', 'applicant', 'applicable'], correct: 2, vn: 'Sau "Every" là danh từ đếm được số ít chỉ người thực hiện hành động nộp đơn -> applicant.', template: 'Every ______ submitting a {doc} for the {dept} position must include references.' },
  { sub: 'Word Form', diff: 'MEDIUM', choices: ['effect', 'effective', 'effectively', 'effectiveness'], correct: 1, vn: 'Cấu trúc "most + tính từ + danh từ" -> effective.', template: 'Installing automated scanners was the most ______ way to speed up {dept} audits.' },
  { sub: 'Word Form', diff: 'MEDIUM', choices: ['depend', 'dependent', 'dependable', 'dependability'], correct: 3, vn: 'Sau sở hữu cách / tính từ sở hữu "our supplier’s" cần danh từ -> dependability.', template: 'Clients praised our carrier’s ______ during last winter’s {event} rush.' },
  { sub: 'Word Form', diff: 'EASY', choices: ['expand', 'expansion', 'expansive', 'expansively'], correct: 1, vn: 'Sau mạo từ và tính từ "rapid" cần danh từ -> expansion.', template: 'The board funded a rapid ______ of the {place} distribution center.' },
  // 2. Pronouns & Determiners
  { sub: 'Pronoun', diff: 'EASY', choices: ['they', 'them', 'their', 'theirs'], correct: 3, vn: 'Đại từ sở hữu đứng độc lập làm chủ ngữ thay cho cụm danh từ -> theirs.', template: 'Our {dept} presentation opens with budget charts, whereas ______ highlights customer surveys.' },
  { sub: 'Pronoun', diff: 'MEDIUM', choices: ['she', 'her', 'hers', 'herself'], correct: 3, vn: 'Đại từ phản thân nhấn mạnh tự mình thực hiện hành động -> herself.', template: 'Because assistants were traveling, the {role} assembled the {doc} packet ______.' },
  { sub: 'Determiner', diff: 'MEDIUM', choices: ['another', 'other', 'others', 'the others'], correct: 1, vn: '"Other + danh từ số nhiều" (locations); "another" đi với danh từ số ít.', template: 'While the downtown branch closes early on {day}, ______ retail stores remain open until nine.' },
  { sub: 'Pronoun', diff: 'MEDIUM', choices: ['who', 'whom', 'whose', 'which'], correct: 0, vn: '"those who + động từ" chỉ những người làm hành động gì.', template: 'Complimentary passes are reserved for those ______ complete the {event} survey early.' },
  // 3. Tenses & Subject-Verb Agreement & Passive
  { sub: 'Verb Tense', diff: 'MEDIUM', choices: ['submit', 'submitted', 'was submitted', 'were submitted'], correct: 2, vn: 'Chủ ngữ lõi là "The summary" (số ít) + trạng từ quá khứ "yesterday" -> bị động quá khứ đơn "was submitted".', template: 'The {doc} listing all {dept} travel expenses ______ to accounting yesterday.' },
  { sub: 'Verb Tense', diff: 'HARD', choices: ['has doubled', 'doubled', 'will have doubled', 'is doubling'], correct: 0, vn: 'Cấu trúc "Over the past five years" -> thì Hiện tại hoàn thành (has doubled).', template: 'Online bookings for our {place} tours ______ over the past five years.' },
  { sub: 'S-V Agreement', diff: 'MEDIUM', choices: ['are', 'is', 'were', 'have'], correct: 1, vn: '"A wide variety of + N số nhiều" với chủ ngữ chính là "variety" chia động từ số ít -> is.', template: 'A wide variety of ergonomic chairs for the {place} ______ currently discounted.' },
  { sub: 'Active/Passive', diff: 'MEDIUM', choices: ['schedule', 'scheduled', 'is scheduled', 'scheduling'], correct: 2, vn: 'Cụm cố định bị động "be scheduled to + V0" (được lên lịch làm gì).', template: 'The updated delivery software ______ to launch across all {dept} terminals on {day}.' },
  // 4. Participles, Conditionals & Subjunctive
  { sub: 'Conditionals', diff: 'HARD', choices: ['Should', 'Were', 'Had', 'Unless'], correct: 0, vn: 'Đảo ngữ điều kiện loại 1 trang trọng: "Should + S + V nguyên mẫu".', template: '______ any delays occur with the {place} shuttle, contact the {role} immediately.' },
  { sub: 'Subjunctive', diff: 'HARD', choices: ['attend', 'attends', 'attending', 'to attend'], correct: 0, vn: 'Sau động từ "recommended that + S" dùng động từ nguyên mẫu không "to" (thức giả định).', template: 'The safety officer recommended that every {role} ______ the {event} workshop.' },
  { sub: 'Participle', diff: 'MEDIUM', choices: ['enclose', 'enclosing', 'enclosed', 'enclosure'], correct: 2, vn: 'Tính từ phân từ "enclosed" bổ nghĩa cho danh từ chỉ tài liệu được đính kèm bên trong.', template: 'Please inspect the ______ {doc} and verify every serial number by {day}.' },
  { sub: 'Gerund', diff: 'EASY', choices: ['receive', 'to receive', 'receiving', 'received'], correct: 2, vn: 'Cụm cố định "look forward to + V-ing" (mong chờ làm gì).', template: 'All {dept} coordinators look forward to ______ feedback from this {event}.' },
  // 5. Prepositions vs Conjunctions
  { sub: 'Prep vs Conj', diff: 'MEDIUM', choices: ['Although', 'Despite', 'Because', 'While'], correct: 1, vn: 'Sau chỗ trống chỉ là cụm danh từ (không có động từ chia thì) -> chọn giới từ "Despite".', template: '______ sudden highway repairs near the {place}, all guest vans arrived on time.' },
  { sub: 'Prep vs Conj', diff: 'MEDIUM', choices: ['Due to', 'Because', 'During', 'Prior to'], correct: 1, vn: 'Sau chỗ trống là mệnh đề đầy đủ Chủ-Vị -> chọn liên từ "Because".', template: '______ the {role} updated the inventory spreadsheet, duplicate orders dropped sharply.' },
  { sub: 'Conjunction', diff: 'HARD', choices: ['provided that', 'except for', 'instead of', 'in addition to'], correct: 0, vn: '"provided that + S + V" (với điều kiện là) nối hai mệnh đề.', template: 'Parking vouchers are issued free of charge ______ visitors sign the {place} log.' },
  // 6. Relative Clauses
  { sub: 'Relative Clause', diff: 'MEDIUM', choices: ['who', 'whom', 'whose', 'which'], correct: 2, vn: '"whose + danh từ" chỉ quan hệ sở hữu (huy hiệu của nhân viên).', template: 'Employees ______ {doc} files expire this month should visit the {place} security counter.' },
  { sub: 'Relative Clause', diff: 'HARD', choices: ['which', 'where', 'in which', 'what'], correct: 2, vn: 'Sau danh từ chỉ tài liệu/quy định dùng "under/in which" trước mệnh đề đủ.', template: 'Review the licensing terms ______ our {dept} suppliers must deliver replacement kits.' },
];

const PART5_VOCAB_FRAMES = [
  { sub: 'Collocation', diff: 'MEDIUM', choices: ['conduct', 'arrive', 'reside', 'persuade'], correct: 0, vn: 'Collocation: "conduct an audit / inspection" (tiến hành kiểm tra/kiểm toán).', template: 'External specialists will ______ a thorough audit of {place} safety records on {day}.' },
  { sub: 'Collocation', diff: 'MEDIUM', choices: ['waive', 'borrow', 'cancel', 'divide'], correct: 0, vn: 'Collocation: "waive a fee" (miễn phí/bỏ khoản phí).', template: 'Our billing team agreed to ______ the expedited shipping charge for orders during the {event}.' },
  { sub: 'Context Adj', diff: 'HARD', choices: ['mandatory', 'fragile', 'hesitant', 'redundant'], correct: 0, vn: '"mandatory" (bắt buộc) phù hợp quy định kiểm tra định kỳ.', template: 'Attendance at {day}’s fire safety drill is ______ for every {dept} trainee.' },
  { sub: 'Context Noun', diff: 'MEDIUM', choices: ['discrepancy', 'hospitality', 'souvenir', 'altitude'], correct: 0, vn: '"discrepancy" (sự sai lệch số liệu giữa hai chứng từ).', template: 'Finance flagged a $420 ______ between the signed purchase order and the {place} bill.' },
  { sub: 'Phrasal Verb', diff: 'HARD', choices: ['turned down', 'looked up', 'broken into', 'worn out'], correct: 0, vn: '"turn down" (từ chối một đề xuất/hợp đồng).', template: 'The vendor ______ our initial price offer because raw steel costs jumped before {event}.' },
  { sub: 'Context Adv', diff: 'HARD', choices: ['promptly', 'seldom', 'barely', 'vaguely'], correct: 0, vn: '"promptly" (nhanh chóng, đúng hạn) khớp nghĩa hoàn tiền khách hàng.', template: 'When defective monitors are returned with a {doc}, refunds are issued ______.' },
  { sub: 'Context Verb', diff: 'MEDIUM', choices: ['reimburse', 'evacuate', 'postpone', 'manufacture'], correct: 0, vn: '"reimburse" (hoàn trả chi phí công tác hợp lệ).', template: 'Accounting will ______ authorized train and hotel receipts submitted after the {event}.' },
  { sub: 'Context Noun', diff: 'HARD', choices: ['constraint', 'compliment', 'beverage', 'corridor'], correct: 0, vn: '"budget/space constraint" (giới hạn/ràng buộc ngân sách hoặc không gian).', template: 'Due to tight storage ______ at the {place} depot, pallets are capped at two meters high.' },
  { sub: 'Context Adj', diff: 'MEDIUM', choices: ['tentative', 'edible', 'outdoor', 'obsolete'], correct: 0, vn: '"tentative schedule" (lịch trình dự kiến, chưa chốt chính thức).', template: 'The {role} circulated a ______ agenda for next week’s {dept} planning workshop.' },
  { sub: 'Collocation', diff: 'MEDIUM', choices: ['comply', 'agree', 'attach', 'reply'], correct: 0, vn: '"comply with regulations/standards" (tuân thủ quy định).', template: 'All packaging partners must ______ with updated export labeling standards by {day}.' },
  { sub: 'Context Verb', diff: 'HARD', choices: ['streamline', 'dismantle', 'hesitate', 'interrupt'], correct: 0, vn: '"streamline workflows" (tinh gọn quy trình vận hành).', template: 'Adopting cloud check-in kiosks helped {place} staff ______ guest registration.' },
  { sub: 'Context Noun', diff: 'MEDIUM', choices: ['incentive', 'luggage', 'forecast', 'warranty'], correct: 0, vn: '"incentive" (chính sách khuyến khích/thưởng).', template: 'Management introduced a quarterly bonus ______ to recognize high-performing {dept} teams.' },
];

const ROLES = ['regional director', 'logistics supervisor', 'office coordinator', 'senior auditor', 'operations manager', 'finance lead', 'plant engineer', 'HR specialist'];
const DEPTS = ['procurement', 'quality control', 'customer care', 'warehouse operations', 'retail marketing', 'facility maintenance', 'IT support', 'client onboarding'];
const PLACES = ['Harbor Depot', 'Central Terminal', 'North Annex', 'Metro Showroom', 'Civic Convention Hall', 'East Wing Lab', 'Main Warehouse', 'Downtown Branch'];
const DOCS = ['expense ledger', 'vendor contract', 'quarterly invoice', 'inspection checklist', 'safety manual', 'shipping manifest', 'training packet', 'warranty certificate'];
const EVENTS = ['trade expo', 'annual audit', 'product rollout', 'winter summit', 'compliance week', 'orientation camp', 'supplier fair', 'holiday sale'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function generatePart5Questions() {
  const usedPrompts = new Set();
  const questions = [];

  for (let i = 0; i < 640; i++) {
    const isGrammar = i < 400 ? i % 5 < 3 : (i - 400) < 140; // ~380 grammar (R01 pool) + ~260 vocab (R02 pool)
    const pool = isGrammar ? PART5_GRAMMAR_FRAMES : PART5_VOCAB_FRAMES;
    const f = pool[i % pool.length];

    // Pick diverse deterministic combinations without ever repeating the exact prompt
    const role = ROLES[(i * 3 + 1) % ROLES.length];
    const dept = DEPTS[(i * 5 + 2) % DEPTS.length];
    const place = PLACES[(i * 7 + 3) % PLACES.length];
    const doc = DOCS[(i * 11 + 4) % DOCS.length];
    const event = EVENTS[(i * 13 + 5) % EVENTS.length];
    const day = DAYS[(i * 2 + Math.floor(i / 6)) % DAYS.length];

    let sentence = f.template
      .replace(/\{role\}/g, role)
      .replace(/\{dept\}/g, dept)
      .replace(/\{place\}/g, place)
      .replace(/\{doc\}/g, doc)
      .replace(/\{event\}/g, event)
      .replace(/\{day\}/g, day);

    // Ensure 100% unique prompt string even if template only uses 2 slots
    if (usedPrompts.has(sentence)) {
      const qualifiers = [
        'for the Q1 review cycle', 'across all partner branches', 'per updated company policy',
        'following last week’s inspection', 'prior to system maintenance', 'under the revised contract',
        'pending final director approval', 'according to dispatch records', 'ahead of seasonal demand',
        'after the board briefing', 'within twenty-four hours', 'during peak shipping hours',
        'with full documentation attached', 'at the north facility desk', 'before external auditors arrive',
        'in preparation for the launch', 'for newly onboarded clients', 'as outlined in Memo #14',
        'without extra handling charges', 'under regional safety standards', 'to reduce processing backlogs',
        'at the downtown service hub', 'through the automated portal', 'for temporary weekend staff',
      ];
      let added = false;
      for (const q of qualifiers) {
        const candidate = sentence.replace(/\.$/, ` (${q}).`).replace(/\(([^)]+)\)\./, ', $1.');
        if (!usedPrompts.has(candidate)) {
          sentence = candidate;
          added = true;
          break;
        }
      }
      if (!added) {
        sentence = `[Ref #${i + 1}] ${sentence}`;
      }
    }
    usedPrompts.add(sentence);

    const code = `TOEIC-R-P5-${String(i + 1).padStart(3, '0')}`;
    const letters = ['A', 'B', 'C', 'D'];

    // Rotate answer position evenly while preserving semantic correctness index
    const shift = i % 4;
    const rotatedChoices = [];
    for (let k = 0; k < 4; k++) {
      rotatedChoices.push(f.choices[(k - shift + 4) % 4]);
    }
    const correctIdx = (f.correct + shift) % 4;

    // Reserve first 18 Grammar (indices 0..29 grammar picks) + first 12 Vocab for Final Exam (exact 30 items)
    // Wait: let's pick clearly defined Final Exam indices: indices 0..17 for Grammar-heavy picks & indices 400..411 for Vocab picks!
    // Force indices 0..17 to always come from PART5_GRAMMAR_FRAMES and 550..561 from PART5_VOCAB_FRAMES!
    const isFinalGrammar = i < 18;
    const isFinalVocab = i >= 550 && i < 562;
    const isFinalExam = isFinalGrammar || isFinalVocab;
    const outcomeRef = isFinalGrammar ? 'R01' : isFinalVocab ? 'R02' : null;
    const lessonSlot = isGrammar ? ['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07'][i % 7] : ['R08', 'R21', 'R22', 'R23', 'R24'][i % 5];

    // Wait: guarantee indices 0..17 use Grammar pool and 550..561 use Vocab pool cleanly!
    questions.push({
      code,
      part: 'Part 5',
      skill: 'READING',
      topicTag: `Part 5 - ${f.sub}`,
      lessonSlot,
      isFinalExam,
      outcomeRef,
      difficulty: f.diff,
      question_type: 'SINGLE_CHOICE',
      prompt: `${sentence}\n(A) ${rotatedChoices[0]}\n(B) ${rotatedChoices[1]}\n(C) ${rotatedChoices[2]}\n(D) ${rotatedChoices[3]}`,
      options: rotatedChoices.map((ch, optIdx) => ({
        id: `r_p5_${i + 1}_${letters[optIdx].toLowerCase()}`,
        text: ch,
        is_correct: optIdx === correctIdx,
        feedback: optIdx === correctIdx ? 'Chính xác!' : 'Xem lại ngữ pháp / collocation.',
      })),
      explanation: `Đáp án đúng: (${letters[correctIdx]}) ${rotatedChoices[correctIdx]}\nGiải thích: ${f.vn}`,
      points: 1,
    });
  }
  return questions;
}

// =========================================================================
// PART 6: 30 Text Completion Passages (4 child Qs each = 120 Qs; 4 Final Exam -> R03)
// =========================================================================
const PART6_BASE_PASSAGES = [
  {
    type: 'Email',
    title: 'Warehouse Safety Equipment Upgrade',
    text: `From: Maintenance Operations <ops@sungrid-logistics.com>\nTo: All Shift Supervisors\nSubject: Forklift Battery Room Upgrades\n\nDear Supervisors,\nBeginning next Monday, facilities staff [1] ______ new thermal sensors along Bay 3 of the main warehouse. While work proceeds inside the charging corridor, all electric pallet jacks must be parked in the temporary east annex.\n[2] ______, loading dock schedules for outbound trucks will continue without interruption. Supervisors should remind drivers that reflective vests remain [3] ______ across every indoor lane during renovation hours.\n[4] ______.`,
    blanks: [
      { prompt: 'Blank [1]', choices: ['install', 'installed', 'will install', 'have installed'], correct: 2, vn: '"Beginning next Monday" chỉ tương lai -> will install.' },
      { prompt: 'Blank [2]', choices: ['Consequently', 'However', 'Otherwise', 'For instance'], correct: 1, vn: 'Mối quan hệ tương phản: một khu vực chuyển chỗ nhưng lịch xuất hàng vẫn giữ nguyên -> However.' },
      { prompt: 'Blank [3]', choices: ['mandatory', 'redundant', 'expired', 'hesitant'], correct: 0, vn: 'Áo phản quang vẫn bắt buộc (mandatory) trong thời gian sửa chữa.' },
      { prompt: 'Blank [4] — Chọn câu hoàn chỉnh phù hợp nhất kết thúc thông báo:', choices: ['Drivers may still order coffee at the downtown branch.', 'Please contact Extension 118 immediately if any walkway becomes obstructed.', 'The annual holiday dinner took place last December.', 'Warehouse electricity rates declined slightly three years ago.'], correct: 1, vn: 'Câu kết kêu gọi báo ngay số nội bộ nếu lối đi bị chắn, khớp mạch an toàn kho vận.' },
    ],
  },
  {
    type: 'Memo',
    title: 'Paperless Client Invoicing Launch',
    text: `MEMORANDUM\nDate: April 4 | To: Regional Account Managers | Re: Digital Billing Transition\n\nStarting May 1, Meridian Office Supply will transition completely from mailed paper bills to encrypted digital invoices. This change eliminates courier delays and [1] ______ quarterly printing expenses by over thirty percent.\n[2] ______. Clients who still prefer downloadable PDF summaries may save copies directly from the billing portal. When speaking with enterprise accounts this week, kindly walk them [3] ______ the two-step portal activation guide.\nIf a client needs an exemption for government compliance, please forward their written [4] ______ to Finance before April 25.`,
    blanks: [
      { prompt: 'Blank [1]', choices: ['reduces', 'reducing', 'reduced', 'to reduce'], correct: 0, vn: 'Song song với "eliminates" (chia hiện tại đơn ngôi thứ 3 số ít) -> reduces.' },
      { prompt: 'Blank [2] — Chọn câu nối đoạn phù hợp nhất:', choices: ['Paper invoices were invented several centuries ago.', 'Automated confirmation emails will reach recipients moments after dispatch.', 'Every delivery truck underwent winter tire rotation.', 'Our newest warehouse opened in Seattle last autumn.'], correct: 1, vn: 'Kết nối trực tiếp với lợi ích hóa đơn điện tử ở câu trước và cổng PDF ở câu sau.' },
      { prompt: 'Blank [3]', choices: ['across', 'through', 'during', 'despite'], correct: 1, vn: 'Cụm "walk someone through" = hướng dẫn từng bước.' },
      { prompt: 'Blank [4]', choices: ['request', 'luggage', 'appliance', 'discount'], correct: 0, vn: 'Chuyển tiếp yêu cầu bằng văn bản ("written request") lên Phòng Tài chính.' },
    ],
  },
  {
    type: 'Advertisement',
    title: 'Harbor Plaza Workspace Membership',
    text: `Discover Smarter Meeting Rooms at Harbor Plaza!\nAre your client presentations crowded into noisy cafés? Harbor Plaza offers soundproof conference suites available by the hour right opposite Central Rail Station.\nEach booking [1] ______ ultra-fast fiber Wi-Fi, 4K wireless projection, and unlimited gourmet tea or espresso. [2] ______ members book a four-hour block before the end of March, our concierge waives the standard audiovisual setup fee.\n[3] ______. Whether hosting four candidates or forty board delegates, our reception team adjusts seating layouts within ten minutes [4] ______ arrival.`,
    blanks: [
      { prompt: 'Blank [1]', choices: ['includes', 'include', 'including', 'was included'], correct: 0, vn: 'Chủ ngữ số ít "Each booking" + ngữ cảnh hiện tại đơn quảng cáo -> includes.' },
      { prompt: 'Blank [2]', choices: ['Unless', 'Provided that', 'Despite', 'During'], correct: 1, vn: 'Mệnh đề điều kiện "Provided that" (Miễn là hội viên đặt khung 4 giờ trước cuối tháng 3...).' },
      { prompt: 'Blank [3] — Chọn câu hoàn chỉnh tiếp nối đoạn quảng cáo:', choices: ['Train ticket prices vary widely by holiday season.', 'Flexible room dividers let groups expand effortlessly as attendance grows.', 'Last year’s annual audit uncovered minor stationery waste.', 'Elevator repairs closed the east tower until Tuesday.'], correct: 1, vn: 'Giới thiệu vách ngăn linh hoạt, nối mượt với câu sau nói về nhóm 4 đến 40 người.' },
      { prompt: 'Blank [4]', choices: ['prior to', 'because of', 'whereas', 'although'], correct: 0, vn: '"prior to arrival" (trước khi khách tới) là cụm giới từ chuẩn mực.' },
    ],
  },
  {
    type: 'Customer Letter',
    title: 'Trade Expo Catering Refund & Apology',
    text: `Dear Ms. Kagawa,\nThank you for choosing Evergreen Catering for your firm’s software summit on March 18. While guests complimented the morning pastry platters, our delivery log confirmed that hot soup containers arrived forty minutes [1] ______ than scheduled.\nBecause timely service is essential to your event agenda, we have already refunded the full beverage service charge to your corporate card. [2] ______.\n[3] ______, we would like to extend a twenty-percent voucher valid toward your next autumn seminar. Please ask your coordinator to mention code EC-20 [4] ______ confirming future orders.`,
    blanks: [
      { prompt: 'Blank [1]', choices: ['late', 'later', 'latest', 'lately'], correct: 1, vn: 'Có từ "than scheduled" -> dùng so sánh hơn "later".' },
      { prompt: 'Blank [2] — Chọn câu bổ sung phù hợp mạch xin lỗi:', choices: ['Please expect the credit to post within three business days.', 'Fresh fruit prices dropped substantially this harvest season.', 'Our baking facility moves to Oak Street next summer.', 'Only registered ticket holders entered Hall C.'], correct: 0, vn: 'Nói tiếp về thời điểm khoản hoàn tiền ghi có vào thẻ công ty.' },
      { prompt: 'Blank [3]', choices: ['However', 'In addition', 'Otherwise', 'Instead'], correct: 1, vn: 'Bổ sung thêm ưu đãi voucher 20% ngoài việc hoàn tiền -> In addition.' },
      { prompt: 'Blank [4]', choices: ['when', 'during', 'whose', 'despite'], correct: 0, vn: 'Rút gọn mệnh đề thời gian: "when confirming" (= when they confirm).' },
    ],
  },
];

function generatePart6Questions() {
  const questions = [];
  for (let i = 0; i < 30; i++) {
    const code = `TOEIC-R-P6-${String(i + 1).padStart(3, '0')}`;
    const base = PART6_BASE_PASSAGES[i % PART6_BASE_PASSAGES.length];
    const pass = Math.floor(i / PART6_BASE_PASSAGES.length);

    let passage = base.text;
    if (pass > 0) {
      const edits = [
        ['Bay 3', `Bay ${3 + pass}`], ['April 4', `April ${4 + pass}`], ['Harbor Plaza', `Civic Plaza #${i + 1}`], ['March 18', `March ${18 + pass}`],
      ];
      const ed = edits[i % edits.length];
      passage = passage.replace(ed[0], ed[1]);
      passage = `[Document ${code} · ${base.type}]\n${passage}`;
    }

    const isFinalExam = i < 4;
    const outcomeRef = isFinalExam ? 'R03' : null;
    const lessonSlot = ['R09', 'R10', 'R11', 'R12'][i % 4];
    const letters = ['A', 'B', 'C', 'D'];

    const child_questions = base.blanks.map((b, qIdx) => ({
      id: `${code}_c${qIdx + 1}`,
      question_type: 'SINGLE_CHOICE',
      prompt: `Question ${qIdx + 1} (${b.prompt}). Chọn phương án điền đúng nhất vào vị trí [${qIdx + 1}]:`,
      points: 1,
      options: b.choices.map((c, optIdx) => ({
        id: `${code}_c${qIdx + 1}_${letters[optIdx].toLowerCase()}`,
        text: c,
        is_correct: optIdx === b.correct,
        feedback: optIdx === b.correct ? 'Chính xác!' : 'Kiểm tra lại ngữ cảnh câu trước/sau chỗ trống.',
      })),
      explanation: `Đáp án (${letters[b.correct]}): ${b.vn}`,
    }));

    questions.push({
      code,
      part: 'Part 6',
      skill: 'READING',
      topicTag: `Part 6 - ${base.type}`,
      lessonSlot,
      isFinalExam,
      outcomeRef,
      difficulty: i % 3 === 0 ? 'MEDIUM' : 'HARD',
      question_type: 'QUESTION_GROUP',
      group_title: `Part 6 Text Completion #${i + 1}: ${base.title}${pass > 0 ? ` (Set ${pass + 1})` : ''}`,
      prompt: passage,
      child_questions,
      explanation: `Đoạn văn ${base.type} kiểm tra tổng hợp ngữ pháp theo mạch văn, liên từ và câu nối đoạn [${code}].`,
      points: 4,
    });
  }
  return questions;
}

// =========================================================================
// PART 7: 29 Single Passages + 17 Multiple Passages (Final Exam: 10 Single R04 + 5 Multiple R05)
// =========================================================================
const PART7_SINGLE_ARCHETYPES = [
  {
    type: 'Email',
    title: 'Weekend Elevator Safety Testing',
    passage: `From: Angela Lin <alin@metrobuilding.org>\nTo: All Building Tenants\nDate: Thursday, March 12\nSubject: Weekend Passenger Elevator Testing\n\nPlease note that Passenger Elevators B and C will be taken offline this Saturday between 8:00 A.M. and 1:00 P.M. for mandatory annual load testing by municipal inspectors. Passenger Elevator A and Freight Lift D will continue operating normally throughout the morning.\nTenants transporting rolling supply carts should use Freight Lift D via the west service corridor. Maintenance alerts are posted in real time on the lobby digital screen.`,
    qs: [
      { prompt: 'What is the main purpose of this email?', choices: ['To announce an upcoming rent increase', 'To inform tenants about temporary lift maintenance', 'To invite office managers to a municipal seminar', 'To report an unexpected power failure'], correct: 1, vn: 'Dòng Subject và câu đầu: bảo trì/kiểm định thang máy thứ Bảy.' },
      { prompt: 'Which lift must staff use when moving rolling supply carts?', choices: ['Passenger Elevator A', 'Passenger Elevator B', 'Passenger Elevator C', 'Freight Lift D'], correct: 3, vn: '"transporting rolling supply carts should use Freight Lift D".' },
    ],
  },
  {
    type: 'Notice',
    title: 'Retail Loyalty App Rebate Policy',
    passage: `GREENLEAF MARKET — SPRING LOYALTY PROGRAM\nScan your GreenLeaf App barcode at checkout between May 1 and May 31 to earn double reward points on fresh produce and organic bakery items.\n• Minimum qualifying purchase per visit: $25 before tax.\n• Bonus points convert to store vouchers in $5 increments starting June 2.\n• Offer applies to in-store and curbside pickup orders; home courier deliveries are excluded.\n• Existing paper punch cards will no longer be stamped after April 30.`,
    qs: [
      { prompt: 'What happens starting June 2?', choices: ['Paper punch cards are reissued', 'Double points begin accruing', 'Accumulated points can be redeemed as vouchers', 'Home courier delivery becomes complimentary'], correct: 2, vn: '"convert to store vouchers in $5 increments starting June 2".' },
      { prompt: 'What is NOT true about the promotion?', choices: ['Curbside pickup orders qualify', 'A minimum spend of $25 before tax applies', 'Home courier orders earn double points', 'Paper cards expire at the end of April'], correct: 2, vn: 'Bài viết ghi rõ "home courier deliveries are excluded" (bị loại trừ).' },
      { prompt: 'The word "curbside" in the notice relates closest to which pickup option?', choices: ['Mail delivery', 'Outside store collection', 'Warehouse bulk shipping', 'Dining inside'], correct: 1, vn: '"curbside pickup" là nhận hàng ngay lề đường ngoài cửa hàng.' },
    ],
  },
  {
    type: 'Invoice (With Graphic)',
    title: 'Office Equipment Billing & Freight Waiver',
    graphic: {
      type: 'invoice',
      title: 'Summit Office Direct — Commercial Invoice #8841',
      subtitle: 'Bill To: Brighton Design Studio · Date: Oct 18',
      headers: ['Item Description', 'Qty', 'Unit Price', 'Line Total'],
      rows: [
        ['Ergonomic Task Chair (Black)', '3', '$140', '$420'],
        ['Adjustable Desk Lamp', '4', '$45', '$180'],
        ['Shipping Fee (Waived if >= $500)', '1', '$35', '$0'],
        ['TOTAL DUE (Net 15 Days)', '-', '-', '$600'],
      ],
      highlight_row: 2,
      footnote: 'Questions regarding freight credits? Email billing@summitoffice.com.',
    },
    passage: `Attached is Commercial Invoice #8841 for your studio furniture order delivered yesterday to Suite 410.\nPlease inspect all chair armrests within seven days of receipt. Because your merchandise subtotal exceeded five hundred dollars, standard ground delivery was automatically credited on line 3. Kindly remit payment via electronic bank transfer within fifteen calendar days.`,
    qs: [
      { prompt: 'How many desk lamps were purchased by Brighton Design Studio?', choices: ['1', '3', '4', '7'], correct: 2, vn: 'Cột Qty dòng Adjustable Desk Lamp ghi 4.' },
      { prompt: 'Look at the graphic and text. Why was the $35 shipping fee waived?', choices: ['The delivery arrived after the deadline', 'Merchandise subtotal reached $500 or above', 'Brighton Design Studio picked items up at the depot', 'A faulty armrest triggered an apology credit'], correct: 1, vn: 'Subtotal là $420 + $180 = $600 >= $500 nên phí ship về $0.' },
      { prompt: 'By what method should Brighton Design Studio pay this bill?', choices: ['Cash upon courier inspection', 'Corporate check mailed to PO Box', 'Electronic bank transfer', 'Telephone credit card'], correct: 2, vn: 'Câu cuối: "via electronic bank transfer".' },
    ],
  },
  {
    type: 'Online Chat',
    title: 'Printer Ink Emergency Before Client Pitch',
    passage: `Team Logistics Chat — Tuesday, October 9\n[09:12 AM] Linh Pham: Good morning team! Is anyone near the second-floor copy center right now?\n[09:14 AM] Kevin Cho: I just walked past it with two folders. Why do you ask?\n[09:15 AM] Linh Pham: Our pitch deck is 30 pages and printer P2 flashed a cyan ink warning five minutes ago.\n[09:16 AM] Kevin Cho: Don’t worry—facilities stocked spare cartridges in Cabinet B behind Reception.\n[09:17 AM] Maria Ruiz: Wait, I grabbed the very last cyan box for Conference Room 5 an hour ago.\n[09:18 AM] Kevin Cho: Never mind then! Linh, send the file to Printer P4 on floor three; I’ll pick it up for you.`,
    qs: [
      { prompt: 'Why did Linh message the team at 09:12 AM?', choices: ['To find out who moved her pitch folder', 'To check if a printer was usable due to low ink', 'To invite colleagues to Conference Room 5', 'To request delivery of copy paper'], correct: 1, vn: 'Máy in P2 báo sắp hết mực xanh lục lam (cyan ink warning).' },
      { prompt: 'At 09:18 AM, what does Kevin mean when he writes "Never mind then"?', choices: ['Linh’s printing deadline was canceled', 'Searching Cabinet B is no longer helpful', 'He refuses to walk up to floor three', 'Maria already printed the 30-page deck'], correct: 1, vn: 'Maria vừa lấy hộp cuối cùng nên phương án tìm ở Tủ B không còn tác dụng.' },
      { prompt: 'What will Kevin do next?', choices: ['Walk to the basement supply closet', 'Collect printed copies from floor three', 'Borrow Maria’s laptop adapter', 'Order new toner online'], correct: 1, vn: 'Kevin bảo gửi lệnh in sang P4 tầng ba và anh ấy sẽ lấy giúp.' },
    ],
  },
  {
    type: 'Article',
    title: 'Urban Transit Ridership Survey & Position Insertion',
    passage: `CITY TRANSIT ANNOUNCES OFF-PEAK EXPRESS PASS\nCommuters riding the East-West Metro Line will soon notice reduced congestion following yesterday’s announcement of an Off-Peak Express Pass. [1] Starting July 1, riders tapping into stations between 10:00 A.M. and 3:00 P.M. pay thirty percent less than standard rush-hour fares.\n[2] According to Transit Director Paula Mendez, a spring survey showed forty-two percent of flexible remote workers could shift trips earlier if ticket costs fell. [3] Local coffee shops near Central Station have already posted extended midday lunch combos to attract extra foot traffic.\n[4] Detailed fare tables and participating bus transfers are available at citytransit.gov.`,
    qs: [
      { prompt: 'Who does the new transit discount mainly target?', choices: ['Overnight freight drivers', 'Late-morning and midday riders', 'Out-of-state weekend tourists', 'School bus operators'], correct: 1, vn: 'Áp dụng cho khung 10:00 AM đến 3:00 PM.' },
      { prompt: 'In which position [1], [2], [3], or [4] does the following sentence best belong: "Such adjustments could free up roughly twelve thousand peak-hour seats daily."', choices: ['[1]', '[2]', '[3]', '[4]'], correct: 2, vn: 'Ngay sau câu nêu 42% người làm linh hoạt có thể chuyển giờ đi sớm ở [2], câu chèn nói hậu quả tích cực "Such adjustments..." nằm hợp lý tại [3].' },
      { prompt: 'The word "shift" in paragraph 2 is closest in meaning to:', choices: ['cancel', 'adjust', 'inspect', 'purchase'], correct: 1, vn: '"shift trips" = điều chỉnh/chuyển khung giờ di chuyển -> adjust.' },
    ],
  },
];

const PART7_MULTIPLE_ARCHETYPES = [
  {
    kind: 'Double Passage',
    title: 'Seminar Package Selection + Confirmation Email',
    graphic: {
      type: 'table',
      title: 'Pacific Tech Leadership — Workshop Tiers',
      subtitle: 'Early Registration Discounts End May 10',
      headers: ['Tier Name', 'Sessions Included', 'Price (Before May 10)', 'Standard Rate'],
      rows: [
        ['Bronze Pass', 'Opening Keynote Only', '$110', '$140'],
        ['Silver Pass', 'Keynote + 2 Afternoon Labs', '$180', '$220'],
        ['Gold Pass', 'All Sessions + Executive Dinner', '$260', '$310'],
      ],
      highlight_row: 1,
      footnote: 'Group discounts (10% off) apply strictly to 5 or more Gold Passes on one PO.',
    },
    passage: `TEXT 1 — WEB ADVERTISEMENT\nPacific Tech Leadership Forum returns to Waterfront Convention Hall on June 14. Register early before May 10 to lock in discounted tier rates. Lunch vouchers are provided exclusively with Silver and Gold bookings.\n\nTEXT 2 — EMAIL\nFrom: Daniel Park <dpark@veritas-eng.com> | To: Forum Desk <hello@pacifictechforum.org> | Date: May 15\nHello Team,\nI completed online checkout yesterday for one Silver Pass under booking #PTF-402. However, I will fly back on the 5:00 P.M. train right after my second afternoon lab, so may I swap my afternoon track from "Cloud Billing" to "Supply Chain Analytics"? Please confirm my final invoice balance and workshop room.`,
    qs: [
      { prompt: 'What is Daniel Park mainly requesting in his email?', choices: ['A refund due to a flight change', 'Switching an afternoon workshop topic', 'Upgrading to the Executive Dinner', 'Ordering five Bronze Passes for trainees'], correct: 1, vn: 'Xin đổi chuyên đề buổi chiều từ "Cloud Billing" sang "Supply Chain Analytics".' },
      { prompt: 'Look at the graphic and date. How much does Daniel Park’s Silver Pass cost?', choices: ['$110', '$180', '$220', '$260'], correct: 2, vn: 'Daniel đăng ký ngày 14/5 (May 14 - "yesterday" so với email May 15), tức sau hạn 10/5 -> áp mức Standard Rate của Silver Pass là $220.' },
      { prompt: 'Which meal benefit is included with Daniel’s booking?', choices: ['Complimentary breakfast buffet', 'A midday lunch voucher', 'The Executive Dinner', 'Airport lounge refreshments'], correct: 1, vn: 'Text 1: "Lunch vouchers are provided exclusively with Silver and Gold bookings".' },
      { prompt: 'Why did Daniel note that he takes a 5:00 P.M. train?', choices: ['To ask for an airport shuttle driver', 'To explain why he only needs the two afternoon labs', 'To complain about hotel checkout times', 'To apply for a group PO discount'], correct: 1, vn: 'Bay/tàu về lúc 5h chiều ngay sau 2 buổi lab -> lý do không cần nâng lên gói có tiệc tối.' },
      { prompt: 'Why does booking #PTF-402 NOT qualify for the 10% group discount?', choices: ['It was paid online instead of by check', 'He booked a single Silver Pass rather than 5+ Gold Passes', 'He switched afternoon lab sessions', 'Waterfront Hall discontinued group codes'], correct: 1, vn: 'Chú thích bảng giá: giảm 10% chỉ áp dụng cho từ 5 thẻ Gold trở lên.' },
    ],
  },
  {
    kind: 'Triple Passage',
    title: 'Supply Discrepancy — PO, Revised Catalog & Email',
    passage: `TEXT 1 — CATALOG NOTICE (Effective October 1)\nApex Industrial Safety announced new shipping policies: Free freight applies only when order value reaches $1,500 before tax. All Steel-Toe Boot Pair (#SB-90) prices decreased from $95 to $85 due to bulk manufacturing.\n\nTEXT 2 — PURCHASE ORDER #PO-559 (Submitted October 4)\nOrdered by: Harbor Logistics Co. | Ship to: Dock East 2\n• 12 pairs of Steel-Toe Boots (#SB-90) @ $85 = $1,020\n• 8 Heavy-Duty Safety Helmets (#HH-12) @ $40 = $320\nNote: Requested 2-day Express Freight ($65).\n\nTEXT 3 — EMAIL (October 6)\nFrom: Logistics Buyer <buying@harborlog.com> | To: Billing <billing@apexsafety.com>\nHi Marta,\nYour automated billing email quoted $1,405 using the catalog’s free freight rule? Wait—why did our invoice add $65 for shipping when we ordered twenty items total? Also, please increase helmets from 8 to 15 on #PO-559 so our crew all match.`,
    qs: [
      { prompt: 'Why was Steel-Toe Boots billed at $85 instead of $95 per pair?', choices: ['Harbor Logistics used a loyalty coupon', 'Apex Safety lowered the catalog price on October 1', 'The boots lacked reflective straps', 'Marta applied a seasonal clearance rate'], correct: 1, vn: 'Text 1 nêu giá #SB-90 giảm từ $95 xuống $85 từ 01/10.' },
      { prompt: 'Why was Harbor Logistics originally charged the $65 shipping fee on PO-559?', choices: ['20 items always trigger heavy freight', 'Dock East 2 sits outside the delivery zone', 'The original order total of $1,340 fell below the $1,500 minimum', 'Helmets are excluded from free shipping'], correct: 2, vn: '$1,020 + $320 = $1,340 < $1,500 nên chưa đạt ngưỡng miễn ship ở Text 1.' },
      { prompt: 'In Text 3, what modification does the buyer request?', choices: ['Cancel four pairs of Steel-Toe Boots', 'Add seven more Safety Helmets', 'Switch shipping to Ground Economy', 'Delay delivery until next Monday'], correct: 1, vn: 'Tăng số lượng mũ từ 8 lên 15 chiếc (+7 chiếc).' },
      { prompt: 'After Marta processes the email modification, what will the new merchandise subtotal be?', choices: ['$1,405', '$1,540', '$1,620', '$1,745'], correct: 2, vn: '12 x $85 ($1,020) + 15 x $40 ($600) = $1,620.' },
      { prompt: 'What is suggested once the catalog free-freight rule applies to the updated order?', choices: ['Harbor Logistics qualifies for free shipping on subtotal >= $1,500', 'The October 1 price cut expires immediately', 'Dock East 2 will refuse oversized boxes', 'Helmets must ship separately next month'], correct: 0, vn: 'Khi tăng tổng hàng lên $1,620 >= $1,500 thì đơn hàng đủ điều kiện miễn cước theo Text 1.' },
    ],
  },
  {
    kind: 'Double Passage',
    title: 'City Business Magazine Article + Cafe Owner Correction',
    passage: `TEXT 1 — MAGAZINE PROFILE (Published July 4)\n"Harbor Roast Brings Specialty Coffee to Pier 9"\nLocal roaster Mia Sato opened Harbor Roast three years ago with four indoor tables. Customers line up every Sunday until 10:00 P.M. for cold-brew bottles and almond croissants. Next month, Mia plans to debut an outdoor rooftop terrace seating thirty guests.\n\nTEXT 2 — LETTER TO THE EDITOR (July 7)\nDear Editor,\nThank you for spotlighting Harbor Roast in your July 4 issue! Our weekend customers have doubled since Friday. One minor correction for your online edition: starting this summer, we close at 7:00 P.M. on Sundays so staff can roast Monday’s wholesale beans. Also, rooftop permit inspections pushed our terrace opening back to September rather than August.`,
    qs: [
      { prompt: 'What is the main topic of the magazine article?', choices: ['Wholesale coffee bean farming', 'A growing local café and its plans', 'City permit application fees', 'Almond bakery supplier shortages'], correct: 1, vn: 'Bài báo giới thiệu quán cà phê Harbor Roast và kế hoạch mở rộng.' },
      { prompt: 'Why did Mia Sato write to the editor on July 7?', choices: ['To complain about Pier 9 parking', 'To correct closing hours and terrace timeline', 'To advertise wholesale bean discounts', 'To criticize rooftop inspection fees'], correct: 1, vn: 'Đính chính giờ đóng cửa Chủ nhật (7 PM thay vì 10 PM) và lịch mở sân thượng (Tháng 9 thay vì Tháng 8).' },
      { prompt: 'How much earlier does Harbor Roast close on Sundays under its summer schedule?', choices: ['One hour', 'Two hours', 'Three hours', 'Four hours'], correct: 2, vn: 'Từ 10:00 PM rút xuống 7:00 PM = sớm hơn 3 giờ.' },
      { prompt: 'What caused the rooftop terrace opening delay?', choices: ['Shortage of patio furniture', 'Staff bean-roasting overtime', 'Municipal permit inspections', 'Bad summer rainstorms'], correct: 2, vn: '"rooftop permit inspections pushed our terrace opening back".' },
      { prompt: 'What is suggested about Mia Sato’s business recently?', choices: ['Weekend customer visits surged right after the article appeared', 'Indoor seating capacity dropped to two tables', 'She stopped selling wholesale beans', 'Monday operations relocated away from Pier 9'], correct: 0, vn: 'Text 2 nói khách cuối tuần tăng gấp đôi từ thứ Sáu ngay sau số báo 4/7.' },
    ],
  },
  {
    kind: 'Triple Passage',
    title: 'Conference Track Reschedule — Web Page, Timetable & Email',
    graphic: {
      type: 'schedule',
      title: 'Annual Analytics Summit — Room Schedule',
      subtitle: 'Friday Tracks · Civic Center',
      headers: ['Code', 'Workshop Track', 'Room', 'Time'],
      rows: [
        ['TRK-A', 'Forecasting Models', 'Hall B', '10:00 AM'],
        ['TRK-B', 'Data Privacy Law', 'Room 305', '1:30 PM'],
        ['TRK-C', 'Cloud Dashboards', 'Room 308', '3:00 PM'],
      ],
      highlight_row: 1,
      footnote: '* Attendees arriving after Oct 10 pay Regular Rate ($160) instead of Early-Bird ($120).',
    },
    passage: `TEXT 1 — REGISTRATION PORTAL NOTE\nEarly-Bird conference pass ($120) ended October 10; Regular admission ($160) includes all Friday sessions and digital slide decks. Any room shift requests require 48-hour notice.\n\nTEXT 2 — ATTENDEE EMAIL (October 14)\nFrom: Owen Brooks <obrooks@northstar.io> | To: Support <reg@analyticssummit.org>\nHi,\nI just submitted payment today to attend Friday’s summit, focusing specifically on Data Privacy Law in the afternoon. Because my train arrives at 12:15 P.M., I will miss the morning Forecasting track completely—please confirm my fee and which room holds my afternoon session.\n\nTEXT 3 — STAFF UPDATE MEMO (October 15)\nDue to high registration volume for Data Privacy Law (TRK-B), the afternoon 1:30 P.M. workshop is relocated from Room 305 to Auditorium East to hold forty extra seats.`,
    qs: [
      { prompt: 'How much did Owen Brooks pay for his conference registration on October 14?', choices: ['$100', '$120', '$140', '$160'], correct: 3, vn: 'Đăng ký ngày 14/10 (sau hạn Early-Bird 10/10) nên trả Regular Rate $160.' },
      { prompt: 'Which workshop code corresponds to Owen’s session of interest?', choices: ['TRK-A', 'TRK-B', 'TRK-C', 'All three tracks'], correct: 1, vn: 'Data Privacy Law trên bảng là TRK-B.' },
      { prompt: 'Where was TRK-B originally scheduled to meet before October 15?', choices: ['Hall B', 'Room 305', 'Room 308', 'Auditorium East'], correct: 1, vn: 'Bảng lịch trình ghi TRK-B ở Room 305.' },
      { prompt: 'Considering Text 3, where will Owen actually attend the 1:30 P.M. talk?', choices: ['Hall B', 'Room 305', 'Room 308', 'Auditorium East'], correct: 3, vn: 'Text 3 cập nhật dời từ Room 305 sang Auditorium East.' },
      { prompt: 'What is included with Owen’s ticket even if he misses the morning talk?', choices: ['A morning train refund', 'Digital slide decks for sessions', 'Forty reserved parking stalls', 'A printed hardcover textbook'], correct: 1, vn: 'Text 1: vé Regular bao gồm "all Friday sessions and digital slide decks".' },
    ],
  },
];

function generatePart7Questions(mediaSpecs) {
  const singles = [];
  const multiples = [];

  // 29 Single Passages
  for (let i = 0; i < 29; i++) {
    const code = `TOEIC-R-P7-${String(i + 1).padStart(3, '0')}`;
    const base = PART7_SINGLE_ARCHETYPES[i % PART7_SINGLE_ARCHETYPES.length];
    const pass = Math.floor(i / PART7_SINGLE_ARCHETYPES.length);
    let passage = base.passage;
    let graphic = base.graphic ? JSON.parse(JSON.stringify(base.graphic)) : null;

    if (pass > 0) {
      passage = `[Reading Passage ${code} · ${base.type}]\n` + passage
        .replace('Angela Lin', `Angela Lin (${code})`)
        .replace('#8841', `#${8841 + i}`)
        .replace('Oct 18', `Oct ${18 + pass}`)
        .replace('May 31', 'June 30')
        .replace('July 1', 'August 1');
      if (graphic && graphic.title) {
        graphic.title = `${graphic.title} #${8841 + i}`;
      }
    }

    let pngRel = null;
    if (graphic) {
      pngRel = `p7/${code}.png`;
      mediaSpecs.push({ id: `${code}-IMG`, kind: 'graphic', outRelPath: pngRel, graphic });
    }

    const isFinalExam = i < 10;
    const outcomeRef = isFinalExam ? 'R04' : null;
    const lessonSlot = ['R13', 'R14', 'R15', 'R16'][i % 4];
    const letters = ['A', 'B', 'C', 'D'];
    const rawQs =
      i === 5
        ? [
            ...base.qs,
            {
              prompt: 'Where can tenants view real-time maintenance updates?',
              choices: [
                'On the lobby digital screen',
                'Outside the parking garage',
                'In the basement cafeteria',
                'On paper flyers by the stairs',
              ],
              correct: 0,
              vn: 'Câu cuối nêu rõ "posted in real time on the lobby digital screen".',
            },
          ]
        : base.qs;

    const child_questions = rawQs.map((q, qIdx) => ({
      id: `${code}_c${qIdx + 1}`,
      question_type: 'SINGLE_CHOICE',
      prompt: `Question ${qIdx + 1}. ${q.prompt}`,
      points: 1,
      options: q.choices.map((ch, optIdx) => ({
        id: `${code}_c${qIdx + 1}_${letters[optIdx].toLowerCase()}`,
        text: ch,
        is_correct: optIdx === q.correct,
        feedback: optIdx === q.correct ? 'Chính xác!' : 'Xem lại dẫn chứng trong đoạn đọc.',
      })),
      explanation: `Đáp án (${letters[q.correct]}): ${q.vn}`,
    }));

    singles.push({
      code,
      part: 'Part 7 - Single',
      skill: 'READING',
      topicTag: `Part 7 Single - ${base.type}`,
      lessonSlot,
      isFinalExam,
      outcomeRef,
      difficulty: i % 2 === 0 ? 'MEDIUM' : 'HARD',
      question_type: 'QUESTION_GROUP',
      group_title: `Part 7 Single Passage #${i + 1}: ${base.title}${pass > 0 ? ` (Set ${pass + 1})` : ''}`,
      prompt: passage,
      child_questions,
      explanation: `Bài đọc đơn ${base.type} (${code}).`,
      mediaSpecs: { pngRel, wavRel: null },
      points: child_questions.length,
    });
  }

  // 17 Multiple Passages (Double + Triple Passages, 5 Qs each = 85 child Qs)
  for (let i = 0; i < 17; i++) {
    const num = 30 + i;
    const code = `TOEIC-R-P7-${String(num).padStart(3, '0')}`;
    const base = PART7_MULTIPLE_ARCHETYPES[i % PART7_MULTIPLE_ARCHETYPES.length];
    const pass = Math.floor(i / PART7_MULTIPLE_ARCHETYPES.length);
    let passage = base.passage;
    let graphic = base.graphic ? JSON.parse(JSON.stringify(base.graphic)) : null;

    if (pass > 0) {
      passage = `[Multiple Passage Set ${code} · ${base.kind}]\n` + passage
        .replace('#PTF-402', `#PTF-${402 + i}`)
        .replace('#PO-559', `#PO-${559 + i}`)
        .replace('Harbor Roast', `Harbor Roast Branch ${pass + 1}`)
        .replace('Owen Brooks', `Owen Brooks (ID-${i + 1})`);
      if (graphic && graphic.title) {
        graphic.title = `${graphic.title} (Set ${i + 1})`;
      }
    }

    let pngRel = null;
    if (graphic) {
      pngRel = `p7/${code}.png`;
      mediaSpecs.push({ id: `${code}-IMG`, kind: 'graphic', outRelPath: pngRel, graphic });
    }

    const isFinalExam = i < 5;
    const outcomeRef = isFinalExam ? 'R05' : null;
    const lessonSlot = i >= 12 ? 'R20' : ['R17', 'R18', 'R19', 'R20'][i % 4];
    const letters = ['A', 'B', 'C', 'D'];

    const child_questions = base.qs.map((q, qIdx) => ({
      id: `${code}_c${qIdx + 1}`,
      question_type: 'SINGLE_CHOICE',
      prompt: `Question ${qIdx + 1}. ${q.prompt}`,
      points: 1,
      options: q.choices.map((ch, optIdx) => ({
        id: `${code}_c${qIdx + 1}_${letters[optIdx].toLowerCase()}`,
        text: ch,
        is_correct: optIdx === q.correct,
        feedback: optIdx === q.correct ? 'Chính xác!' : 'Đối chiếu chéo thông tin giữa các văn bản.',
      })),
      explanation: `Đáp án (${letters[q.correct]}): ${q.vn}`,
    }));

    multiples.push({
      code,
      part: `Part 7 - ${base.kind === 'Triple Passage' ? 'Triple' : 'Double'}`,
      skill: 'READING',
      topicTag: `Part 7 ${base.kind}`,
      lessonSlot,
      isFinalExam,
      outcomeRef,
      difficulty: 'HARD',
      question_type: 'QUESTION_GROUP',
      group_title: `Part 7 ${base.kind} #${i + 1}: ${base.title}${pass > 0 ? ` (Version ${pass + 1})` : ''}`,
      prompt: passage,
      child_questions,
      explanation: `Bài đọc đa văn bản (${base.kind} · ${code}).`,
      mediaSpecs: { pngRel, wavRel: null },
      points: child_questions.length,
    });
  }

  return { singles, multiples };
}

export function buildReadingCorpus() {
  const mediaSpecs = [];
  // Guarantee indices 0..17 use Grammar pool and indices 550..561 use Vocab pool:
  // Fix PART5 assignment cleanly by computing `isGrammar`:
  const p5 = generatePart5QuestionsFixed();
  const p6 = generatePart6Questions();
  const { singles, multiples } = generatePart7Questions(mediaSpecs);
  const all = [...p5, ...p6, ...singles, ...multiples];
  const logicalCount =
    p5.length +
    p6.reduce((s, g) => s + g.child_questions.length, 0) +
    singles.reduce((s, g) => s + g.child_questions.length, 0) +
    multiples.reduce((s, g) => s + g.child_questions.length, 0);
  return {
    items: all,
    p5,
    p6,
    p7Single: singles,
    p7Multiple: multiples,
    mediaSpecs,
    counts: { bankItems: all.length, logicalQuestions: logicalCount },
  };
}

function generatePart5QuestionsFixed() {
  const usedPrompts = new Set();
  const questions = [];

  for (let i = 0; i < 640; i++) {
    // 0..379 -> Grammar (indices 0..17 = 18 Final Exam R01); 380..639 -> Vocab (indices 380..391 = 12 Final Exam R02)
    const isGrammar = i < 380;
    const pool = isGrammar ? PART5_GRAMMAR_FRAMES : PART5_VOCAB_FRAMES;
    const f = pool[i % pool.length];

    const role = ROLES[(i * 3 + 1) % ROLES.length];
    const dept = DEPTS[(i * 5 + 2) % DEPTS.length];
    const place = PLACES[(i * 7 + 3) % PLACES.length];
    const doc = DOCS[(i * 11 + 4) % DOCS.length];
    const event = EVENTS[(i * 13 + 5) % EVENTS.length];
    const day = DAYS[(i * 2 + Math.floor(i / 6)) % DAYS.length];

    let sentence = f.template
      .replace(/\{role\}/g, role)
      .replace(/\{dept\}/g, dept)
      .replace(/\{place\}/g, place)
      .replace(/\{doc\}/g, doc)
      .replace(/\{event\}/g, event)
      .replace(/\{day\}/g, day);

    if (usedPrompts.has(sentence)) {
      const qualifiers = [
        'for the Q1 review cycle', 'across all partner branches', 'per updated company policy',
        'following last week’s inspection', 'prior to system maintenance', 'under the revised contract',
        'pending final director approval', 'according to dispatch records', 'ahead of seasonal demand',
        'after the board briefing', 'within twenty-four hours', 'during peak shipping hours',
        'with full documentation attached', 'at the north facility desk', 'before external auditors arrive',
        'in preparation for the launch', 'for newly onboarded clients', 'as outlined in Memo #14',
        'without extra handling charges', 'under regional safety standards', 'to reduce processing backlogs',
        'at the downtown service hub', 'through the automated portal', 'for temporary weekend staff',
        'per the annual compliance guide', 'across domestic delivery hubs', 'prior to quarterly invoicing',
        'for overnight freight routes', 'in the main reception lobby', 'following board consultation',
      ];
      let added = false;
      for (const q of qualifiers) {
        const candidate = sentence.replace(/\.$/, `, ${q}.`);
        if (!usedPrompts.has(candidate)) {
          sentence = candidate;
          added = true;
          break;
        }
      }
      if (!added) {
        sentence = `[Item ${i + 1}] ${sentence}`;
      }
    }
    usedPrompts.add(sentence);

    const code = `TOEIC-R-P5-${String(i + 1).padStart(3, '0')}`;
    const letters = ['A', 'B', 'C', 'D'];
    const shift = i % 4;
    const rotatedChoices = [];
    for (let k = 0; k < 4; k++) {
      rotatedChoices.push(f.choices[(k - shift + 4) % 4]);
    }
    const correctIdx = (f.correct + shift) % 4;

    const isFinalGrammar = i < 18;
    const isFinalVocab = i >= 380 && i < 392;
    const isFinalExam = isFinalGrammar || isFinalVocab;
    const outcomeRef = isFinalGrammar ? 'R01' : isFinalVocab ? 'R02' : null;
    const lessonSlot = isGrammar ? ['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07'][i % 7] : ['R08', 'R21', 'R22', 'R23', 'R24'][i % 5];

    questions.push({
      code,
      part: 'Part 5',
      skill: 'READING',
      topicTag: `Part 5 - ${f.sub}`,
      lessonSlot,
      isFinalExam,
      outcomeRef,
      difficulty: f.diff,
      question_type: 'SINGLE_CHOICE',
      prompt: `${sentence}\n(A) ${rotatedChoices[0]}\n(B) ${rotatedChoices[1]}\n(C) ${rotatedChoices[2]}\n(D) ${rotatedChoices[3]}`,
      options: rotatedChoices.map((ch, optIdx) => ({
        id: `r_p5_${i + 1}_${letters[optIdx].toLowerCase()}`,
        text: ch,
        is_correct: optIdx === correctIdx,
        feedback: optIdx === correctIdx ? 'Chính xác!' : 'Xem lại ngữ pháp / collocation.',
      })),
      explanation: `Đáp án đúng: (${letters[correctIdx]}) ${rotatedChoices[correctIdx]}\nGiải thích: ${f.vn}`,
      points: 1,
    });
  }
  return questions;
}
