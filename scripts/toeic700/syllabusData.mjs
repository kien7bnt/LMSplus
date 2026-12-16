/**
 * Full 48-lesson progressive syllabus for TOEIC-L700 (24 lessons) & TOEIC-R700 (24 lessons).
 * Complies with Section 5 & Section 6:
 * - Each lesson: 120 minutes (total 48h/course, 96h curriculum)
 * - Progressive difficulty from Foundation -> Strategy -> Speed & Trap Avoidance -> Full Mock
 * - Full blocks: Objective Callout, Theory & Strategy, Vocabulary/Grammar Table, Worked Example (EN+VN), Interactive Practice Quiz, Summary.
 */

function makeStandardTimeAllocation(isExam = false, partType = 'STANDARD') {
  if (isExam && partType === 'LISTENING_MOCK') {
    return '10 phút Phổ biến quy chế · 45 phút Làm đề Listening chuẩn 100 câu · 50 phút Chữa chi tiết các bẫy âm & suy luận · 15 phút Tổng kết điểm yếu';
  }
  if (isExam && partType === 'READING_MOCK') {
    return '5 phút Hướng dẫn phân bổ 75 phút · 75 phút Làm đề Reading chuẩn 100 câu · 30 phút Chữa nhóm câu suy luận & từ vựng · 10 phút Tổng kết chiến thuật';
  }
  return '10 phút Ôn tập & giới thiệu mục tiêu · 30 phút Lý thuyết & kỹ thuật làm bài · 30 phút Ví dụ & thực hành có hướng dẫn · 35 phút Bài luyện tập cá nhân · 15 phút Chữa bài & tổng kết';
}

export function buildLessonBlocks(lesson, practiceQuestions = []) {
  const blocks = [];
  const durationLine = lesson.timeBreakdown || makeStandardTimeAllocation(lesson.isExam, lesson.examKind);
  blocks.push({
    id: `${lesson.code}_obj`,
    block_type: 'callout',
    content: {
      variant: 'learning_objective',
      title: `Mục tiêu & Phân bổ 120 phút — ${lesson.title}`,
      text: [
        `• Mục tiêu: ${lesson.objectives}`,
        `• Độ khó & cấp độ: ${lesson.levelLabel}`,
        `• Chuẩn đầu ra tham chiếu: ${lesson.outcomeRefs.join(', ')}`,
        `• Phân bổ thời lượng: ${durationLine}`,
      ].join('\n'),
    },
  });

  blocks.push({
    id: `${lesson.code}_h_theory`,
    block_type: 'heading',
    content: { text: '1. Lý thuyết & Kỹ thuật trọng tâm', level: 2 },
  });

  blocks.push({
    id: `${lesson.code}_p_warmup`,
    block_type: 'paragraph',
    content: {
      text: `Khởi động & kết nối bài trước (10 phút): ${lesson.warmup}\n\nChiến thuật trọng tâm (30 phút): ${lesson.theory}`,
    },
  });

  blocks.push({
    id: `${lesson.code}_vocab_tbl`,
    block_type: 'table',
    content: {
      has_header: true,
      rows: [
        ['Từ vựng / Cấu trúc', 'Phân loại', 'Ý nghĩa tiếng Việt', 'Ngữ cảnh TOEIC điển hình'],
        ...lesson.vocabRows.map((r) => [r.term, r.pos, r.meaning, r.example]),
      ],
    },
  });

  blocks.push({
    id: `${lesson.code}_worked_ex`,
    block_type: 'worked_example',
    content: {
      title: `2. Ví dụ minh họa có hướng dẫn (${lesson.example.topic})`,
      problem: lesson.example.enPrompt,
      button_label: 'Xem phân tích tiếng Việt & đáp án',
      hide_label: 'Ẩn phân tích',
      final_answer: lesson.example.answer,
      steps: lesson.example.steps.map((s, idx) => ({
        title: `Bước ${idx + 1}: ${s.title}`,
        explanation: s.detail,
      })),
    },
  });

  if (practiceQuestions.length > 0) {
    blocks.push({
      id: `${lesson.code}_practice_quiz`,
      block_type: 'quiz',
      content: {
        quiz_kind: 'QUICK_CHECK',
        title: `3. Bài luyện tập thực hành — ${lesson.code}`,
        description: `Hoàn thành ${practiceQuestions.length} câu hỏi luyện tập dưới đây (không ghi điểm chuẩn đầu ra cuối khóa).`,
        pass_score_pct: 70,
        max_attempts: 5,
        is_required: false,
        show_answer_after_submit: true,
        show_explanation: true,
        questions: practiceQuestions,
      },
    });
  }

  blocks.push({
    id: `${lesson.code}_summary`,
    block_type: 'callout',
    content: {
      variant: 'summary',
      title: '4. Tổng kết & Lưu ý tránh bẫy (15 phút)',
      text: lesson.takeaway,
    },
  });

  return blocks;
}

export const TOEIC_L700_SPEC = {
  code: 'TOEIC-L700',
  title: 'TOEIC Listening 700',
  subject: 'Tiếng Anh luyện thi TOEIC',
  description: 'Môn học phát triển toàn diện kỹ năng nghe hiểu TOEIC Part 1–4 từ nền tảng phát âm đến kỹ thuật xử lý hội thoại và bài nói phức hợp hướng tới mục tiêu 700+.',
  objectives: 'Đạt tối thiểu 350/495 điểm phần Listening (tổng điểm mục tiêu 700+); nhận diện chính xác hành động, phản hồi gián tiếp, ý chính, chi tiết suy luận và thông tin kết hợp bảng biểu.',
  target_audience: 'Học viên có nền tảng tiếng Anh cơ bản (khoảng 400–450 TOEIC) muốn nâng mức Listening lên 350+.',
  prerequisites: 'Hoàn thành kiểm tra xếp lớp đầu vào hoặc có vốn từ vựng văn phòng cơ bản.',
  intro: 'Khóa Listening gồm 24 buổi (48 giờ) chia theo 6 chuyên đề tăng dần độ khó, kết hợp âm thanh đa giọng đọc thực tế và biểu đồ trực quan.',
  topics: [
    {
      code: 'L-T01',
      title: 'Chủ đề 1: Nền tảng Listening',
      description: 'Định hướng mục tiêu 350+ Listening, kiểm tra chẩn đoán đầu vào và kỹ thuật nối âm - nuốt âm.',
      chapters: [
        {
          code: 'L-CH01',
          title: 'Kiểm tra đầu vào và kỹ thuật nghe',
          lessons: [
            {
              code: 'L01',
              title: 'Buổi 01: Kiểm tra chẩn đoán Listening & Chiến thuật phân biệt âm tương đồng',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 1 — Nền tảng & Chẩn đoán',
              outcomeRefs: ['L01', 'L02'],
              objectives: 'Xác định điểm xuất phát ở 4 Part Listening và nắm vững kỹ thuật nhận diện nối âm, âm cuối và từ đồng âm dễ nhầm.',
              warmup: 'Giới thiệu cấu trúc 100 câu Listening trong 45 phút và cách đọc trước câu hỏi trong thời gian Directions.',
              theory: 'Người Việt thường mất điểm do bỏ qua âm cuối (/s/, /t/, /ed/) và hiện tượng nối phụ âm–nguyên âm (check out, picked up). Luôn đọc lướt từ khóa động từ và danh từ trước khi băng chạy.',
              vocabRows: [
                { term: 'schedule vs. reschedule', pos: 'Verb/Noun', meaning: 'lịch trình / dời lịch', example: 'Let us reschedule the briefing for Thursday.' },
                { term: 'check in / check out', pos: 'Phrasal Verb', meaning: 'làm thủ tục nhận / trả phòng', example: 'Guests check in at the lobby counter.' },
                { term: 'turn in / turn off', pos: 'Phrasal Verb', meaning: 'nộp lại / tắt thiết bị', example: 'Please turn in your badge before leaving.' },
              ],
              example: {
                topic: 'Nối âm & phân biệt từ gần âm',
                enPrompt: 'Audio cue: "The technician has already inspected the printer tray."\nQuestion: What did the technician inspect?',
                answer: 'The printer tray (Khay máy in).',
                steps: [
                  { title: 'Tách cụm từ nối âm', detail: '"has already" thường đọc nối gần giống "ha-zalready"; chú ý danh từ chính cuối câu "printer tray".' },
                  { title: 'Loại bẫy gần âm', detail: 'Không nhầm "printer tray" với "train station" hay "letter tray" nếu không khớp ngữ cảnh kỹ thuật.' },
                ],
              },
              takeaway: 'Luôn ghi nhớ bộ ba yếu tố khi nghe: Ai (Subject) – Làm gì (Action Verb) – Ở đâu/Khi nào (Place/Time).',
            },
          ],
        },
      ],
    },
    {
      code: 'L-T02',
      title: 'Chủ đề 2: Part 1 – Photographs',
      description: 'Phân tích tranh mô tả 1 người, nhiều người và tranh tả vật/không gian không có người.',
      chapters: [
        {
          code: 'L-CH02',
          title: 'Mô tả người, đồ vật, không gian',
          lessons: [
            {
              code: 'L02',
              title: 'Buổi 02: Tranh một người & cấu trúc thì Hiện tại tiếp diễn (S + is + V-ing)',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 1 — Nền tảng Part 1',
              outcomeRefs: ['L01'],
              objectives: 'Nhận diện chính xác động tác tay, tư thế cơ thể và ánh nhìn của nhân vật trong tranh một người.',
              warmup: 'Ôn lại cách phát hiện âm cuối khi động từ chia V-ing.',
              theory: 'Với tranh 1 người, 75% đáp án đúng mô tả động tác đang diễn ra (is arranging, is holding, is reaching for). Cẩn thận bẫy động từ trạng thái (wearing vs. putting on: mặc sẵn trên người dùng wearing, đang đeo vào dùng putting on).',
              vocabRows: [
                { term: 'be arranging documents', pos: 'V-ing Phrase', meaning: 'đang sắp xếp tài liệu', example: 'The employee is arranging documents on the table.' },
                { term: 'be adjusting equipment', pos: 'V-ing Phrase', meaning: 'đang điều chỉnh thiết bị', example: 'A technician is adjusting a monitor.' },
                { term: 'be pushing a cart', pos: 'V-ing Phrase', meaning: 'đang đẩy xe đẩy hàng', example: 'The worker is pushing a cart down the aisle.' },
              ],
              example: {
                topic: 'Phân biệt trạng thái và hành động',
                enPrompt: '[Scene: A man standing at a conference table holding stacked folders while chairs are empty]\n(A) The man is arranging some documents on a table.\n(B) Some people are sitting around the table.',
                answer: '(A) The man is arranging some documents on a table.',
                steps: [
                  { title: 'Quan sát chủ thể chính', detail: 'Trong phòng chỉ có 1 nhân viên đang thao tác với tập tài liệu, toàn bộ ghế còn trống.' },
                  { title: 'Loại trừ đáp án sai đối tượng', detail: 'Phương án (B) nói "Some people are sitting" sai vì không ai ngồi quanh bàn.' },
                ],
              },
              takeaway: 'Kiểm tra kỹ đôi tay và hướng nhìn của nhân vật trước khi nghe 4 lựa chọn A–D.',
            },
            {
              code: 'L03',
              title: 'Buổi 03: Tranh nhiều người & phân biệt tương tác nhóm trong công sở',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 2 — Chiến thuật Part 1',
              outcomeRefs: ['L01'],
              objectives: 'Phân biệt hành động chung của cả nhóm (They/Some people) với hành động riêng của một cá nhân (One of the women/A man).',
              warmup: 'Nhắc lại khác biệt giữa wearing / trying on / putting on trong Part 1.',
              theory: 'Khi ảnh có từ 2 người trở lên, đáp án đúng có thể mô tả hoạt động chung hoặc một người nổi bật (One person is pointing at a screen while others watch). Bẫy phổ biến là gán hành động của người này cho người kia hoặc phóng đại số lượng.',
              vocabRows: [
                { term: 'gathered around', pos: 'Verb Phrase', meaning: 'tụ họp xung quanh', example: 'Colleagues are gathered around a whiteboard.' },
                { term: 'handing ... to', pos: 'V-ing Phrase', meaning: 'đang đưa vật gì cho ai', example: 'One clerk is handing a receipt to a customer.' },
                { term: 'facing one another', pos: 'V-ing Phrase', meaning: 'đang quay mặt về phía nhau', example: 'Two travelers are facing each other near the gate.' },
              ],
              example: {
                topic: 'Xác định chủ thể trong tranh nhóm',
                enPrompt: '[Scene: Two staff members standing next to a whiteboard; one points at a bar chart]\n(A) One speaker is pointing toward a presentation board.\n(B) Everyone is leaving the auditorium.',
                answer: '(A) One speaker is pointing toward a presentation board.',
                steps: [
                  { title: 'Kiểm tra danh từ cụm số ít/số nhiều', detail: '"One speaker" khớp chính xác với người đang giơ tay chỉ lên bảng trắng.' },
                  { title: 'Loại phương án mâu thuẫn bối cảnh', detail: 'Không ai đang rời khỏi phòng nên (B) bị loại.' },
                ],
              },
              takeaway: 'Luôn nghe kỹ giới từ chỉ vị trí: next to, across from, behind, in front of.',
            },
            {
              code: 'L04',
              title: 'Buổi 04: Tranh tả vật & câu bị động "is being V-ed" không có người',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 3 — Bẫy nâng cao Part 1',
              outcomeRefs: ['L01'],
              objectives: 'Loại bỏ ngay câu có cụm "is being + V3/ed" khi bức ảnh hoàn toàn không có con người.',
              warmup: 'Phân tích 3 câu bẫy chủ ngữ trong tranh nhiều người buổi trước.',
              theory: 'Quy tắc vàng Part 1: Nếu tranh KHÔNG có người, mọi câu dùng thì hiện tại tiếp diễn bị động ("are being loaded", "is being cleaned") đều SAI (ngoại trừ máy tự động đang vận hành cực hiếm). Đáp án đúng dùng bị động trạng thái: "have been stacked", "are parked in rows", "are displayed".',
              vocabRows: [
                { term: 'have been stacked', pos: 'Passive Perfect', meaning: 'đã được xếp chồng sẵn', example: 'Boxes have been stacked neatly against the wall.' },
                { term: 'are unoccupied / empty', pos: 'Adjective Phrase', meaning: 'đang bỏ trống, không có người ngồi', example: 'Several rows of seats are unoccupied.' },
                { term: 'is leaned against', pos: 'State Passive', meaning: 'đang tựa vào', example: 'A ladder is leaned against the storage shelf.' },
              ],
              example: {
                topic: 'Loại bẫy "being" trong tranh không có người',
                enPrompt: '[Scene: Empty warehouse aisle with pallets of boxes stacked on racks]\n(A) Cardboard boxes are being carried out the door.\n(B) Cartons have been stored on metal shelves.',
                answer: '(B) Cartons have been stored on metal shelves.',
                steps: [
                  { title: 'Kiểm tra sự hiện diện của con người', detail: 'Trong ảnh không có công nhân nào, do đó hành động đang vác "are being carried" bất khả thi.' },
                  { title: 'Chọn câu tả trạng thái tĩnh', detail: '"have been stored on metal shelves" mô tả đúng vị trí hiện tại của thùng hàng.' },
                ],
              },
              takeaway: 'Tranh vắng người = Cấm chọn "being + V-ed"; ưu tiên "have been + V3", "is positioned", "there are".',
            },
          ],
        },
      ],
    },
    {
      code: 'L-T03',
      title: 'Chủ đề 3: Part 2 – Question-Response',
      description: 'Xử lý nhanh 25 câu Hỏi-Đáp: WH-questions, Yes/No, lựa chọn/trần thuật và câu trả lời gián tiếp.',
      chapters: [
        {
          code: 'L-CH03',
          title: 'WH questions, Yes/No, phản hồi gián tiếp',
          lessons: [
            {
              code: 'L05',
              title: 'Buổi 05: Câu hỏi Who, When, Where & kỹ thuật bắt từ để hỏi đầu câu',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 1 — Nền tảng Part 2',
              outcomeRefs: ['L02'],
              objectives: 'Nghe dứt khoát 2 chữ đầu tiên của câu hỏi Who/When/Where và khớp đúng loại thông tin người/thời gian/nơi chốn.',
              warmup: 'Khởi động phản xạ nghe 5 giây/câu vì Part 2 không in chữ trên đề.',
              theory: 'Who -> tên riêng, chức danh, phòng ban; When -> giờ, thứ, tháng, mệnh đề after/until/by; Where -> phòng, tầng, trang web, "on your desk". Cẩn thận bẫy lặp lại danh từ hoặc phát âm na ná (copy / coffee).',
              vocabRows: [
                { term: 'by Friday afternoon', pos: 'Time Phrase', meaning: 'trước chiều thứ Sáu', example: 'The invoice should arrive by Friday afternoon.' },
                { term: 'at the reception desk', pos: 'Location Phrase', meaning: 'tại quầy lễ tân', example: 'Visitor passes are kept at the reception desk.' },
                { term: 'head of logistics', pos: 'Title', meaning: 'trưởng bộ phận hậu cần', example: 'Ms. Park, the head of logistics, approved it.' },
              ],
              example: {
                topic: 'Loại bẫy lặp từ trong câu hỏi When',
                enPrompt: 'Q: When will the revised delivery schedule be available?\n(A) On Thursday afternoon.\n(B) About twenty delivery trucks.\n(C) Yes, it was scheduled.',
                answer: '(A) On Thursday afternoon.',
                steps: [
                  { title: 'Xác định từ hỏi "When"', detail: 'Yêu cầu mốc thời gian.' },
                  { title: 'Loại (B) lặp từ "delivery" và (C) trả lời Yes', detail: 'WH-question không bao giờ đáp bằng Yes/No; (A) cung cấp đúng thời điểm.' },
                ],
              },
              takeaway: 'Không chạy theo từ lặp lại từ câu hỏi; lặp từ 90% là bẫy.',
            },
            {
              code: 'L06',
              title: 'Buổi 06: Câu hỏi How, Why & câu trả lời nêu lý do / phương tiện',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 2 — Chiến thuật Part 2',
              outcomeRefs: ['L02'],
              objectives: 'Phân biệt nhanh các biến thể How (How long, How often, How much, How soon, How did) và câu trả lời Why không dùng "Because".',
              warmup: 'Mini drill 5 câu hỏi Who/When/Where tốc độ cao.',
              theory: 'Câu hỏi Why ở mức 700 thường bỏ chữ "Because", thay bằng động từ nguyên mẫu chỉ mục đích ("To save shipping fees") hoặc mệnh đề nguyên nhân ngầm ("The main printer broke down"). Với How, từ thứ 2 quyết định nghĩa câu hỏi!',
              vocabRows: [
                { term: 'every quarter', pos: 'Frequency', meaning: 'mỗi quý một lần', example: 'We audit inventory every quarter.' },
                { term: 'To reduce overhead', pos: 'Reason (Infinitive)', meaning: 'Để giảm chi phí vận hành', example: 'Why move online? To reduce overhead.' },
                { term: 'by courier', pos: 'Means/Method', meaning: 'bằng chuyển phát nhanh', example: 'Contracts were sent by courier.' },
              ],
              example: {
                topic: 'Why không cần Because',
                enPrompt: 'Q: Why was this morning’s workshop postponed?\n(A) Because of the guest speaker.\n(B) Our keynote speaker missed her flight.\n(C) In Conference Room B.',
                answer: '(B) Our keynote speaker missed her flight.',
                steps: [
                  { title: 'Bắt từ hỏi Why', detail: 'Tìm nguyên nhân khiến hội thảo bị hoãn.' },
                  { title: 'Đánh giá ngữ nghĩa thực tế', detail: '(B) giải thích lý do hợp lý dù không mở đầu bằng Because; (A) cụt nghĩa và (C) trả lời Where.' },
                ],
              },
              takeaway: 'Luôn nghe ghép How + tính từ/trạng từ (How long / How many / How far).',
            },
            {
              code: 'L07',
              title: 'Buổi 07: Yes/No, Câu hỏi đuôi, Phủ định & Câu lựa chọn (A or B)',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 2 — Mở rộng Part 2',
              outcomeRefs: ['L02'],
              objectives: 'Trả lời chuẩn câu hỏi A or B (không chọn Yes/No) và hiểu quy tắc Yes/No độc lập với thể phủ định.',
              warmup: 'Ôn câu hỏi How/Why rút gọn.',
              theory: 'Trong câu hỏi lựa chọn ("Would you prefer tea or coffee?"), đáp án đúng chọn 1 trong 2 ("Tea, please"), cả hai ("Either is fine") hoặc phương án thứ 3 ("Actually, I’d rather have water") — CẤM chọn Yes/No. Câu hỏi phủ định ("Didn’t you sign...") trả lời Yes nếu ĐÃ làm, No nếu CHƯA làm.',
              vocabRows: [
                { term: 'Either works for me', pos: 'Choice Reply', meaning: 'Cái nào cũng ổn với tôi', example: 'Monday or Tuesday? Either works for me.' },
                { term: 'Actually, neither', pos: 'Choice Reply', meaning: 'Thực ra không cái nào cả', example: 'Actually, neither fits our budget.' },
                { term: 'Isn’t the report due...', pos: 'Negative Question', meaning: 'Không phải báo cáo đến hạn sao?', example: 'No, they extended the deadline.' },
              ],
              example: {
                topic: 'Xử lý câu hỏi lựa chọn A or B',
                enPrompt: 'Q: Should we mail the brochures today or wait until the price list is updated?\n(A) Yes, the brochure looks great.\n(B) Let’s wait for the updated prices.\n(C) Three hundred copies.',
                answer: '(B) Let’s wait for the updated prices.',
                steps: [
                  { title: 'Nhận diện cấu trúc A or B', detail: 'Loại ngay (A) vì dùng Yes.' },
                  { title: 'Khớp vế lựa chọn thứ hai', detail: '(B) chọn rõ phương án đợi bảng giá mới.' },
                ],
              },
              takeaway: 'Cứ thấy câu hỏi có "or" thì gạch bỏ ngay lựa chọn bắt đầu bằng Yes/No.',
            },
            {
              code: 'L08',
              title: 'Buổi 08: Câu trần thuật (Statements) & Phản hồi gián tiếp mức 700+',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 3 — Nâng cao Part 2',
              outcomeRefs: ['L02'],
              objectives: 'Làm chủ 35% câu hỏi Part 2 có đáp án gián tiếp: "I haven’t checked yet", "Ask Ms. Chen", đề nghị giúp đỡ.',
              warmup: 'Luyện phân biệt Yes/No cho câu hỏi đuôi.',
              theory: 'Đáp án đúng ở mốc TOEIC 700 thường thoái thác lịch sự ("I just started here last week", "Let me ask the manager"), trả lời bằng một câu hỏi lại ("Why do you ask?"), hoặc xác nhận đã hoàn tất trước khi người nói nhờ.',
              vocabRows: [
                { term: 'Let me double-check', pos: 'Indirect Reply', meaning: 'Để tôi kiểm tra lại đã', example: 'Where is the file? Let me double-check.' },
                { term: 'That sounds practical', pos: 'Statement Reply', meaning: 'Nghe rất thiết thực đấy', example: 'We should digitize receipts. — That sounds practical.' },
                { term: 'I wasn’t at the meeting', pos: 'Indirect Reply', meaning: 'Tôi đã không có mặt ở buổi họp', example: 'What did they decide? — I wasn’t at the meeting.' },
              ],
              example: {
                topic: 'Phản hồi gián tiếp chuyển trách nhiệm',
                enPrompt: 'Q: Do you know the Wi-Fi password for the training lab?\n(A) Ask the IT desk on the second floor.\n(B) It lasted two hours.\n(C) The password was changed too often.',
                answer: '(A) Ask the IT desk on the second floor.',
                steps: [
                  { title: 'Nhận diện dạng Yes/No xin thông tin', detail: 'Người trả lời không biết trực tiếp.' },
                  { title: 'Chấp nhận hướng dẫn hợp lý', detail: '(A) chỉ người nghe nơi có câu trả lời — mẫu điển hình của đáp án gián tiếp.' },
                ],
              },
              takeaway: 'Khi 2 phương án đều sai rõ, câu nghe có vẻ né tránh nhưng hợp logic hội thoại chính là đáp án đúng!',
            },
          ],
        },
      ],
    },
    {
      code: 'L-T04',
      title: 'Chủ đề 4: Part 3 – Conversations',
      description: 'Xử lý 13 đoạn hội thoại (39 câu hỏi): ý chính, chi tiết cụ thể, người nói ngụ ý gì và câu hỏi bảng biểu.',
      chapters: [
        {
          code: 'L-CH04',
          title: 'Hội thoại công sở, dịch vụ, lịch trình',
          lessons: [
            {
              code: 'L09',
              title: 'Buổi 09: Chiến thuật 3 nhịp trước khi nghe & Câu hỏi Ý chính / Địa điểm / Nghề nghiệp',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 1 — Nền tảng Part 3',
              outcomeRefs: ['L03'],
              objectives: 'Áp dụng quy tắc đọc trước 3 câu hỏi (13 giây) và xác định đúng chủ đề cuộc hội thoại, nơi làm việc hoặc vai trò hai nhân vật.',
              warmup: 'Tổng hợp câu hỏi gián tiếp Part 2 và chuyển sang nghe hội thoại dài 35–45 giây.',
              theory: 'Câu đầu tiên của mỗi nhóm Part 3 thường hỏi ngữ cảnh tổng quan (Who are the speakers? Where are they? What are they discussing?). Câu trả lời xuất hiện ngay 2 lượt thoại đầu tiên bằng từ khóa ngữ cảnh chứ không nói thẳng danh xưng.',
              vocabRows: [
                { term: 'supplier agreement', pos: 'Noun Phrase', meaning: 'hợp đồng nhà cung cấp', example: 'Have you reviewed the supplier agreement?' },
                { term: 'client onboarding', pos: 'Noun Phrase', meaning: 'quy trình tiếp nhận khách hàng mới', example: 'We simplified client onboarding.' },
                { term: 'reception area', pos: 'Location', meaning: 'khu vực lễ tân', example: 'Please sign in at the reception area.' },
              ],
              example: {
                topic: 'Suy luận chủ đề từ lượt thoại mở đầu',
                enPrompt: 'W: Hi David. Have you finished reviewing the supplier agreement?\nM: Almost. I just need to confirm shipping costs with finance.\nQ: What are the speakers discussing?',
                answer: 'A supplier agreement.',
                steps: [
                  { title: 'Bắt thông tin lượt thoại 1', detail: 'Nhân vật nữ nhắc trực tiếp "reviewing the supplier agreement".' },
                  { title: 'Phân tách ý chính và việc kế tiếp', detail: '"shipping costs" là việc người nam cần xác nhận (dành cho câu hỏi số 2), không phải chủ đề chính.' },
                ],
              },
              takeaway: 'Luôn dùng kỹ thuật "Đọc 3 câu – Ngón tay dò – Chọn ngay" và không nán lại nếu lỡ câu cũ.',
            },
            {
              code: 'L10',
              title: 'Buổi 10: Bắt thông tin chi tiết, điều chỉnh lịch trình & Paraphrase trong dịch vụ khách hàng',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 2 — Chiến thuật Part 3',
              outcomeRefs: ['L04'],
              objectives: 'Nhận diện các từ khóa đồng nghĩa (paraphrase) thường gặp giữa transcript và phương án chọn trong ngữ cảnh khách sạn, nhà hàng, mua hàng.',
              warmup: 'Kiểm tra tốc độ đọc lướt 3 câu hỏi dưới 12 giây.',
              theory: 'TOEIC ít khi lặp nguyên văn tính từ/động từ trong câu đáp án đúng. Ví dụ: audio nói "make sure the hotel lobby looks neat" -> đáp án viết "improve the appearance of the entrance"; audio nói "out of stock until Monday" -> đáp án là "item is temporarily unavailable".',
              vocabRows: [
                { term: 'out of stock -> unavailable', pos: 'Paraphrase', meaning: 'hết hàng / tạm thời không có sẵn', example: 'That printer ink is temporarily unavailable.' },
                { term: 'reimburse -> cover expenses', pos: 'Paraphrase', meaning: 'hoàn tiền / chi trả chi phí', example: 'Accounting will cover travel expenses.' },
                { term: 'postpone -> delay / move back', pos: 'Paraphrase', meaning: 'hoãn lại / dời muộn hơn', example: 'The launch was moved back two days.' },
              ],
              example: {
                topic: 'Nhận diện Paraphrase đổi thông tin',
                enPrompt: 'Audio: "Originally we planned to ship on Tuesday, but the courier asked us to hold until Thursday morning."\nQ: When will the shipment depart?',
                answer: 'On Thursday.',
                steps: [
                  { title: 'Cẩn thận bẫy "Originally"', detail: 'Thông tin "Tuesday" là kế hoạch cũ bị hủy bởi từ chuyển "but".' },
                  { title: 'Lấy thông tin cập nhật sau từ nối', detail: 'Thời gian chốt cuối cùng là Thursday morning.' },
                ],
              },
              takeaway: 'Sau các từ "but / actually / unfortunately / instead" luôn chứa đáp án thật.',
            },
            {
              code: 'L11',
              title: 'Buổi 11: Hội thoại ba người (Three-speaker Conversations) & theo dõi hành động kế tiếp',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 2 — Nâng cao Part 3',
              outcomeRefs: ['L03', 'L04'],
              objectives: 'Phân biệt đúng phát ngôn của từng người trong nhóm 3 người (2 nam 1 nữ hoặc ngược lại) và bắt câu hỏi "What will the man/woman do next?".',
              warmup: 'Ôn 5 cặp paraphrase phổ biến buổi 10.',
              theory: 'Hội thoại 3 người xuất hiện khoảng 2–3 đoạn trong đề thật. Hãy chú ý tên riêng được gọi ("Thanks, Carlos", "Could you handle that, Sarah?") để biết ai làm hành động gì. Với câu hỏi "do next", đáp án nằm ở cuối hội thoại với mẫu "I’ll...", "Let me...", "Why don’t I...".',
              vocabRows: [
                { term: 'I’ll take care of that', pos: 'Next Action', meaning: 'Để tôi lo việc đó', example: 'I will take care of printing the agenda.' },
                { term: 'Could you forward it to...', pos: 'Request', meaning: 'Bạn chuyển tiếp giúp tới...', example: 'Could you forward the receipt to billing?' },
                { term: 'Let’s divide the tasks', pos: 'Coordination', meaning: 'Hãy chia đầu việc ra', example: 'Let us divide the tasks among all three of us.' },
              ],
              example: {
                topic: 'Bắt hành động tiếp theo của đúng người nói',
                enPrompt: 'W1: Did the catering order arrive? W2: Not yet. M: I’ll call the café right away to check on the van.\nQ: What will the man do next?',
                answer: 'Contact a food vendor.',
                steps: [
                  { title: 'Lọc đúng giọng nam (the man)', detail: 'Hai nhân vật nữ hỏi và báo chưa tới; nhân vật nam nói "I’ll call the café".' },
                  { title: 'Chuyển nghĩa đáp án', detail: '"call the café" đồng nghĩa với "Contact a food vendor".' },
                ],
              },
              takeaway: 'Câu hỏi "What will [X] do next?" luôn khóa chặt vào lượt thoại cuối và đúng giới tính của X.',
            },
            {
              code: 'L12',
              title: 'Buổi 12: Câu hỏi hàm ý (Speaker Intention / "What does the speaker mean when he says...")',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 3 — Bẫy suy luận Part 3',
              outcomeRefs: ['L04'],
              objectives: 'Hiểu đúng ý ngầm ẩn sau một câu nói ngắn được trích trong ngoặc kép dựa vào câu ngay trước và ngay sau nó.',
              warmup: 'Đặt tình huống giao tiếp thực tế về từ chối lịch sự.',
              theory: 'Đề sẽ trích một câu rất bâng quơ như "Isn’t that scheduled for floor three?" hoặc "Actually, my calendar is clear". Không dịch nghĩa đen! Phải nghe câu kích thích ngay phía trước và phản ứng của người kia để hiểu người nói muốn cảnh báo lỗi, từ chối, hay đồng ý hỗ trợ.',
              vocabRows: [
                { term: 'My hands are full', pos: 'Idiom', meaning: 'Tôi đang quá bận / không nhận thêm việc được', example: 'I cannot review the draft today — my hands are full.' },
                { term: 'Isn’t it out of warranty?', pos: 'Implied Objection', meaning: 'Ngụ ý nên mua mới thay vì sửa / đã hết bảo hành', example: 'Repair it? Isn’t it out of warranty?' },
                { term: 'You read my mind', pos: 'Implied Agreement', meaning: 'Bạn nói đúng ý tôi nghĩ đấy', example: 'Let’s move the deadline. — You read my mind.' },
              ],
              example: {
                topic: 'Giải mã câu trích dẫn trong ngoặc kép',
                enPrompt: 'M: We should reserve the upstairs room for 40 guests.\nW: Well, the fire code caps that room at 25.\nQ: What does the woman imply when she mentions the fire code?',
                answer: 'The upstairs room is too small for the event.',
                steps: [
                  { title: 'Xem đề xuất ngay trước câu trích', detail: 'Người nam muốn đặt phòng trên lầu cho 40 khách.' },
                  { title: 'Suy luận ý người nữ', detail: 'Giới hạn 25 người đồng nghĩa phòng đó không đủ chỗ (từ chối lịch sự).' },
                ],
              },
              takeaway: 'Luôn kẹp chặt câu trích dẫn vào ngữ cảnh 1 câu trước + 1 câu sau để thấy mục đích thật sự.',
            },
            {
              code: 'L13',
              title: 'Buổi 13: Hội thoại kết hợp Biểu đồ, Lịch trình & Bảng giá (Part 3 Graphic)',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 3 — Xử lý thông tin đa kênh',
              outcomeRefs: ['L03', 'L04'],
              objectives: 'Đối chiếu dữ liệu nghe được (không xuất hiện trực tiếp tên đáp án) với một cột khác trên bảng biểu để tìm thông tin đích.',
              warmup: 'Hướng dẫn đọc cấu trúc bảng 2 chiều trong 4 giây trước khi băng phát.',
              theory: 'Trong câu Graphic của Part 3, băng KHÔNG bao giờ đọc thẳng từ bạn cần chọn. Ví dụ bảng có cột [Phòng — Sức chứa — Giá thuê], băng nói "cần phòng chứa ít nhất 30 người", bạn phải tự dò hàng có sức chứa >=30 rồi đọc sang cột Tên phòng hoặc Giá thuê để chọn đáp án.',
              vocabRows: [
                { term: 'Look at the graphic', pos: 'Cue Phrase', meaning: 'Nhìn vào bảng biểu / sơ đồ đi kèm', example: 'Look at the graphic. Which room will they reserve?' },
                { term: 'column / row mismatch', pos: 'Listening Trap', meaning: 'Bẫy đọc nhầm hàng hoặc nhầm đơn vị cột', example: 'Check whether the table lists monthly or annual rates.' },
                { term: 'within budget', pos: 'Constraint', meaning: 'nằm trong ngân sách cho phép', example: 'Pick the fastest shipping option under 50 dollars.' },
              ],
              example: {
                topic: 'Đối chiếu gián tiếp Audio -> Graphic',
                enPrompt: '[Table: Express Courier $35 / 1 day | Standard Van $18 / 3 days | Freight Pallet $50 / 5 days]\nAudio: "We cannot spend more than $25 on delivery this week."\nQ: Look at the graphic. Which shipping tier will the speakers select?',
                answer: 'Standard Van ($18 / 3 days).',
                steps: [
                  { title: 'Bắt điều kiện lọc từ Audio', detail: 'Điều kiện ngân sách: không vượt quá $25.' },
                  { title: 'Tra bảng để chọn phương án duy nhất phù hợp', detail: 'Chỉ có Standard Van ($18) đáp ứng tiêu chí dưới $25.' },
                ],
              },
              takeaway: 'Câu hỏi Part 3 Graphic yêu cầu kết hợp 2 bước: Audio cho Điều kiện -> Bảng cho Giá trị khớp.',
            },
          ],
        },
      ],
    },
    {
      code: 'L-T05',
      title: 'Chủ đề 5: Part 4 – Talks',
      description: 'Làm chủ 10 bài nói độc thoại: tin nhắn thoại, thông báo, quảng cáo, bản tin phát thanh và bài thuyết trình có hình ảnh.',
      chapters: [
        {
          code: 'L-CH05',
          title: 'Thông báo, quảng cáo, hướng dẫn',
          lessons: [
            {
              code: 'L14',
              title: 'Buổi 14: Tin nhắn thoại & Bản tin phát thanh giao thông – thời tiết',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 1 — Nền tảng Part 4',
              outcomeRefs: ['L05'],
              objectives: 'Xác định danh tính người gọi, lý do gọi điện/phát thanh và yêu cầu người nghe phải thực hiện sau cuộc gọi.',
              warmup: 'So sánh tốc độ ra đáp án giữa Part 3 hội thoại và Part 4 độc thoại một giọng.',
              theory: 'Trong bài Voice Message ("Hi, this is Hannah from Summit Logistics..."), 3 thông tin cốt lõi theo đúng thứ tự: (1) Người gọi là ai / ở đâu -> (2) Vấn đề phát sinh (chậm hàng, đổi giờ, sai hóa đơn) -> (3) Người nghe cần gọi lại số nào hoặc bấm phím nào trước mấy giờ.',
              vocabRows: [
                { term: 'press extension 204', pos: 'Instruction', meaning: 'bấm số máy lẻ 204', example: 'Return my call at 555-0192, extension 204.' },
                { term: 'detour / roadwork', pos: 'Traffic Term', meaning: 'đường vòng / thi công đường', example: 'Drivers should take the Oak Street detour.' },
                { term: 'left a message regarding', pos: 'Purpose', meaning: 'nhắn lại liên quan đến việc', example: 'I am calling regarding invoice #442.' },
              ],
              example: {
                topic: 'Theo dõi thứ tự thông tin trong Voice Message',
                enPrompt: 'Audio: "Hello Mr. Sato, this is Claire from Apex Dental. Because Dr. Reed is attending a conference tomorrow morning, we need to move your 9 AM checkup to 2 PM. Please call back if that doesn’t work."\nQ: Why is Claire calling?',
                answer: 'To reschedule an appointment.',
                steps: [
                  { title: 'Nghe lý do ngay sau lời chào', detail: 'Vế "move your 9 AM checkup to 2 PM" nói rõ việc dời lịch hẹn.' },
                  { title: 'Chuyển sang ngôn ngữ đáp án', detail: '"move ... to" = reschedule.' },
                ],
              },
              takeaway: 'Part 4 chỉ có 1 giọng đọc đều — đừng mất tập trung ở câu thứ 2 vì câu hỏi 1, 2, 3 luôn chảy theo thứ tự từ trên xuống.',
            },
            {
              code: 'L15',
              title: 'Buổi 15: Thông báo công cộng tại sân bay, ga tàu, siêu thị & nội bộ văn phòng',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 2 — Chiến thuật Part 4',
              outcomeRefs: ['L05'],
              objectives: 'Bắt chuẩn địa điểm công cộng, thay đổi cửa khởi hành/phòng họp và ưu đãi khuyến mãi ngắn hạn.',
              warmup: 'Luyện nghe 2 tin nhắn thoại liên tiếp không nghỉ.',
              theory: 'Thông báo sân bay/cửa hàng hay cài bẫy đổi số ("Gate 12 has been changed to Gate 18", "The 15% discount applies only until 6 PM today"). Luôn lắng nghe từ báo thay đổi: "Attention passengers", "effective immediately", "as a reminder".',
              vocabRows: [
                { term: 'boarding gate relocated', pos: 'Airport Notice', meaning: 'cửa lên máy bay được chuyển sang', example: 'Passengers for Flight 308, boarding has relocated to Gate B7.' },
                { term: 'complimentary shuttle', pos: 'Service Notice', meaning: 'xe trung chuyển miễn phí', example: 'A complimentary shuttle runs every 20 minutes.' },
                { term: 'valid today only', pos: 'Promotion', meaning: 'chỉ có hiệu lực hôm nay', example: 'Members receive 20% off, valid today only.' },
              ],
              example: {
                topic: 'Bắt thông tin chuyển cổng tại sân bay',
                enPrompt: 'Audio: "Attention flyers bound for Seoul on Flight KA-214. Due to maintenance at Gate A3, boarding will now take place at Gate A11. Please stay near the desk for priority seating."\nQ: What change does the speaker announce?',
                answer: 'A departure location has changed.',
                steps: [
                  { title: 'Nhận diện cặp cổng cũ – mới', detail: 'A3 bị bảo trì -> chuyển sang A11.' },
                  { title: 'Đối chiếu đáp án paraphrase', detail: '"Gate" được diễn đạt lại thành "departure location".' },
                ],
              },
              takeaway: 'Nghe thấy cặp số A và B nối bằng "moved to / updated to / instead of" thì đáp án chắc chắn là số B.',
            },
            {
              code: 'L16',
              title: 'Buổi 16: Quảng cáo thương mại & Bài giới thiệu diễn giả / sự kiện',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 2 — Mở rộng Part 4',
              outcomeRefs: ['L05'],
              objectives: 'Nhận diện đối tượng mục tiêu của quảng cáo, điểm khác biệt sản phẩm mới và thành tích nổi bật của diễn giả được giới thiệu.',
              warmup: 'Đọc nhanh các cụm paraphrase phổ biến trong quảng cáo (affordable = budget-friendly, guarantee = warranty).',
              theory: 'Bài giới thiệu diễn giả luôn hỏi: (1) Khách mời sắp nói làm nghề gì / viết sách gì? (2) Khách mời vừa đạt giải thưởng gì trước đây? (3) Người nghe làm gì tiếp theo ("Before she begins, pick up a handout"). Quảng cáo luôn hỏi: Dịch vụ gì mới ra mắt và làm sao nhận ưu đãi (enter promo code / visit website).',
              vocabRows: [
                { term: 'newly launched', pos: 'Ad Phrase', meaning: 'mới ra mắt thị trường', example: 'Try our newly launched ergonomic chair.' },
                { term: 'keynote speaker', pos: 'Event Role', meaning: 'diễn giả chính', example: 'Please welcome tonight’s keynote speaker.' },
                { term: 'enter promo code', pos: 'CTA', meaning: 'nhập mã giảm giá', example: 'Enter promo code SAVE15 at checkout.' },
              ],
              example: {
                topic: 'Xử lý bài giới thiệu sự kiện',
                enPrompt: 'Audio: "Thank you for joining tonight’s Tech Design Forum. Before Professor Alan Price speaks about urban transit, remember that signed copies of his latest book are on sale at the lobby table."\nQ: What can listeners purchase in the lobby?',
                answer: 'Reading material written by the speaker.',
                steps: [
                  { title: 'Nghe danh từ sau "on sale at the lobby table"', detail: '"signed copies of his latest book".' },
                  { title: 'Khớp paraphrase', detail: '"his latest book" tương ứng với "Reading material written by the speaker".' },
                ],
              },
              takeaway: 'Cẩn thận thì hiện tại hoàn thành ("has led the division for ten years") khi hỏi kinh nghiệm của diễn giả.',
            },
            {
              code: 'L17',
              title: 'Buổi 17: Bài thuyết trình họp nội bộ, đào tạo nhân viên & hướng dẫn tham quan (Tour)',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 3 — Nâng cao Part 4',
              outcomeRefs: ['L05'],
              objectives: 'Theo dõi diễn biến quy trình hướng dẫn, quy định an toàn trong nhà máy/bảo tàng và phân tích câu hỏi ngụ ý trong Part 4.',
              warmup: 'Nghe 1 đoạn giới thiệu diễn giả và xác định 3 dữ kiện chính.',
              theory: 'Hướng dẫn viên (Tour guide) hoặc Quản lý đào tạo (Training Lead) thường đưa ra quy tắc cấm/khuyến khích ("Flash photography is strictly prohibited", "Safety goggles must remain on inside Assembly Wing B") và chỉ định điểm dừng tiếp theo ("Next, we’ll head upstairs to see the robotics demo").',
              vocabRows: [
                { term: 'strictly prohibited', pos: 'Safety Rule', meaning: 'bị nghiêm cấm hoàn toàn', example: 'Recording inside the studio is strictly prohibited.' },
                { term: 'wear protective gear', pos: 'Requirement', meaning: 'đeo đồ bảo hộ', example: 'Visitors must wear protective helmets on the floor.' },
                { term: 'brief Q&A session', pos: 'Agenda', meaning: 'phần hỏi đáp ngắn', example: 'We will wrap up with a brief Q&A session.' },
              ],
              example: {
                topic: 'Quy định an toàn trong hướng dẫn nhà máy',
                enPrompt: 'Audio: "Welcome to SunGrid Manufacturing. As we walk past the battery line, please keep behind the yellow painted line at all times, and wait until the lobby break to take photos."\nQ: What are visitors asked to do during the assembly line tour?',
                answer: 'Remain within a marked area.',
                steps: [
                  { title: 'Nghe mệnh lệnh điều kiện', detail: '"keep behind the yellow painted line at all times".' },
                  { title: 'Nhận diện đồng nghĩa', detail: '"behind the yellow painted line" -> "within a marked area".' },
                ],
              },
              takeaway: 'Các cụm imperative ("Make sure you...", "Be sure to...", "Remember not to...") 90% xuất hiện trong câu hỏi chi tiết.',
            },
            {
              code: 'L18',
              title: 'Buổi 18: Part 4 kết hợp Biểu đồ doanh số, Bảng phân công & Bản đồ gian hàng',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 3 — Đa kênh Part 4',
              outcomeRefs: ['L05'],
              objectives: 'Kết hợp thông tin từ biểu đồ đường/cột/bản đồ mặt bằng với lời giảng giải trực tiếp trong bài nói.',
              warmup: 'Ôn lại cách quét bảng trong 4 giây từ Buổi 13.',
              theory: 'Với biểu đồ cột/đường trong Part 4, người nói thường nhận xét xu hướng ("Notice how the sharpest drop occurred right after June", "That top-performing branch will receive extra staff") mà KHÔNG đọc tên tháng hay tên chi nhánh. Nhìn vào biểu đồ xem cột cao nhất/giảm mạnh nhất thuộc tên nào để khoanh đáp án.',
              vocabRows: [
                { term: 'sharpest decline', pos: 'Chart Trend', meaning: 'mức sụt giảm mạnh nhất', example: 'Look at the chart showing the sharpest decline.' },
                { term: 'adjacent to the entrance', pos: 'Map Location', meaning: 'nằm ngay sát lối vào', example: 'Booth C4 sits adjacent to the entrance.' },
                { term: 'surpassed target', pos: 'Performance', meaning: 'vượt chỉ tiêu đề ra', example: 'Only Q4 surpassed our annual target.' },
              ],
              example: {
                topic: 'Đọc biểu đồ cột theo gợi ý xu hướng',
                enPrompt: '[Bar Chart: North 420 | East 690 | South 810 | West 510]\nAudio: "The regional branch that achieved the highest volume will host next year’s training summit."\nQ: Look at the chart. Which branch will host the summit?',
                answer: 'South branch (810 units).',
                steps: [
                  { title: 'Tìm điều kiện trong lời nói', detail: '"highest volume" (số lượng cao nhất).' },
                  { title: 'Đọc cột cao nhất trên đồ thị', detail: 'South đạt 810, cao hơn North, East, West.' },
                ],
              },
              takeaway: 'Tập trung bắt các tính từ so sánh nhất (highest, lowest, steepest drop, closest to exit) khi đề có biểu đồ.',
            },
          ],
        },
      ],
    },
    {
      code: 'L-T06',
      title: 'Chủ đề 6: Luyện thi tổng hợp',
      description: 'Tổng ôn Part 1–4 kết hợp bảng biểu, Mini Test, Full Mock Test 100 câu Listening và chữa chi tiết.',
      chapters: [
        {
          code: 'L-CH06',
          title: 'Câu hỏi kết hợp hình ảnh, mini test, mock test, chữa đề',
          lessons: [
            {
              code: 'L19',
              title: 'Buổi 19: Chuyên đề câu hỏi kết hợp hình ảnh & bản đồ nâng cao (Part 1 + Part 3/4 Graphics)',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 3 — Chuyên sâu tổng hợp',
              outcomeRefs: ['L01', 'L04', 'L05'],
              objectives: 'Xử lý thuần thục nhóm câu hỏi trực quan dễ mất điểm ở mức 700+: ảnh đồ vật chi tiết và sơ đồ tầng/lịch trình nhiều cột.',
              warmup: 'Đặt mục tiêu 100% chính xác phần Graphic trong Part 3 & 4.',
              theory: 'Phối hợp đồng thời kỹ thuật quét nhanh tiêu đề bảng, đơn vị đo (giờ/USD/phần trăm) và các chú thích chân bảng (asterisk * notes), vì đáp án bẫy hay ẩn trong điều kiện phụ ở cuối bảng.',
              vocabRows: [
                { term: 'valid only for VIP members', pos: 'Footnote Trap', meaning: 'chỉ áp dụng cho hội viên VIP', example: 'Check footnotes before selecting the cheapest rate.' },
                { term: 'revised floor plan', pos: 'Map Update', meaning: 'sơ đồ mặt bằng đã chỉnh sửa', example: 'Workshop B swapped places with Lounge A.' },
                { term: 'stacked diagonally', pos: 'Part 1 Visual', meaning: 'xếp chéo / tựa nghiêng', example: 'Boxes are arranged neatly along the corridor.' },
              ],
              example: {
                topic: 'Đọc chú thích bảng biểu kết hợp audio sửa lịch',
                enPrompt: '[Schedule: 09:00 Keynote (Hall A) | 10:30 Security Workshop (Room 202) | 13:00 Data Panel (Hall B)]\nAudio: "Note that the mid-morning session has been pushed back by 30 minutes."\nQ: Which session starts at 11:00 now?',
                answer: 'Security Workshop.',
                steps: [
                  { title: 'Tìm khung giờ mid-morning trên lịch', detail: '10:30 Security Workshop.' },
                  { title: 'Cộng 30 phút bị dời ("pushed back")', detail: '10:30 + 30p = 11:00.' },
                ],
              },
              takeaway: 'Cụm "pushed back / moved up": pushed back = dời muộn hơn (+), moved up = đẩy sớm hơn (-).',
            },
            {
              code: 'L20',
              title: 'Buổi 20: Mini Test Listening 50 câu tổng hợp P1–P4 & Kiểm soát tâm lý phòng thi',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 3 — Thi thử bán phần',
              outcomeRefs: ['L01', 'L02', 'L03', 'L05'],
              objectives: 'Thực hiện bài Mini Test 50 câu theo đúng áp lực thời gian chuẩn và tự chấm tỷ lệ đúng từng Part để khoanh vùng điểm yếu.',
              warmup: 'Kiểm tra tư thế ngồi, bút chì/thao tác click chuột dứt khoát không quay đầu lại.',
              theory: 'Nguyên tắc 3 giây quyết định: Sau khi nghe xong câu cuối của một đoạn, tối đa 3 giây phải chọn xong cả 3 câu rồi phóng mắt sang nhóm kế tiếp ngay lập tức.',
              vocabRows: [
                { term: 'pace management', pos: 'Exam Skill', meaning: 'quản lý nhịp độ làm bài', example: 'Maintain steady pace through Part 3.' },
                { term: 'distractor elimination', pos: 'Exam Skill', meaning: 'loại trừ phương án gây nhiễu', example: 'Cross out false options immediately in your mind.' },
                { term: 'move on immediately', pos: 'Habit', meaning: 'chuyển tiếp ngay lập tức', example: 'Never sacrifice three future questions for one missed item.' },
              ],
              example: {
                topic: 'Xử lý khi bị lỡ câu 1 trong nhóm 3 câu Part 3',
                enPrompt: 'Tình huống: Bạn không nghe kịp câu hỏi đầu tiên (What department does the woman work in?) nhưng băng đã sang câu 2.',
                answer: 'Chọn nhanh đáp án hợp lý nhất theo trực giác ngữ cảnh, chuyển ngay tập trung vào câu 2 và 3.',
                steps: [
                  { title: 'Ngắt suy nghĩ tiếc nuối', detail: 'Ở lại nghĩ câu 1 sẽ làm mất thêm câu 2 và câu 3.' },
                  { title: 'Khóa từ khóa câu 2', detail: 'Lấy lại 2/3 điểm của đoạn hội thoại đó.' },
                ],
              },
              takeaway: 'Bỏ 1 câu cứu 2 câu — kỷ luật chuyển nhịp là chìa khóa đạt 350+ Listening.',
            },
            {
              code: 'L21',
              title: 'Buổi 21: Chữa chi tiết Mini Test Listening & Khắc phục lỗi nghe hiểu thực tế',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 3 — Phân tích lỗi sai',
              outcomeRefs: ['L02', 'L04', 'L06'],
              objectives: 'Phân loại lỗi sai theo 3 nhóm (không nghe ra từ mới, bị lừa bởi từ lặp âm, sai suy luận hàm ý) và luyện nghe chép chính tả đoạn khó.',
              warmup: 'Thống kê tỷ lệ đúng trên từng Part của Mini Test Buổi 20.',
              theory: 'Mỗi lỗi sai cần ghi rõ lý do thật: "Biết mặt chữ nhưng không nhận ra khi nối âm" hay "Thiếu vốn từ vựng chuyên ngành". Với nhóm 1, nghe lại 3 lần ở tốc độ chuẩn có nhìn transcript rồi tắt transcript nghe lại.',
              vocabRows: [
                { term: 'reimbursement claim', pos: 'Office Noun', meaning: 'yêu cầu hoàn tiền công tác', example: 'Submit receipts with your reimbursement claim.' },
                { term: 'expedited freight', pos: 'Logistics Noun', meaning: 'vận chuyển hàng hóa hỏa tốc', example: 'We upgraded to expedited freight.' },
                { term: 'venue capacity', pos: 'Event Noun', meaning: 'sức chứa địa điểm', example: 'Verify venue capacity before confirming invitations.' },
              ],
              example: {
                topic: 'Phân tích lỗi sai bẫy gần âm trong Part 2/3',
                enPrompt: 'Audio: "The warehouse manager signed the lease yesterday."\nDistractor: "The manager stood in line for hours."',
                answer: 'Bẫy đồng âm gần giống: "signed the lease" vs "stood in line".',
                steps: [
                  { title: 'Đối chiếu phiên âm', detail: 'signed (/saɪnd/) - lease (/liːs/) dễ lẫn khi lơ đãng với line (/laɪn/).' },
                  { title: 'Khắc phục', detail: 'Nghe theo cả cụm nghĩa "signed the lease" (ký hợp đồng thuê kho) thay vì từng chữ rời.' },
                ],
              },
              takeaway: 'Học từ vựng Listening bằng tai trước (nghe phát âm chuẩn Anh-Mỹ, Anh-Anh), tránh chỉ đọc thầm bằng mắt.',
            },
            {
              code: 'L22',
              title: 'Buổi 22: Luyện nghe chuyên sâu tốc độ cao & Giao tiếp tình huống thực tế (L06)',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 4 — Sẵn sàng 700+',
              outcomeRefs: ['L03', 'L04', 'L06'],
              objectives: 'Thích ứng tốc độ nói tự nhiên của giọng Anh-Mỹ/Anh-Anh và hoàn thành bài đánh giá giao tiếp tình huống thực tế cho chuẩn đầu ra L06.',
              warmup: 'Khởi động nghe nối âm phức hợp (going to -> gonna, want to -> wanna, could you -> coudja).',
              theory: 'Chuẩn đầu ra L06 đòi hỏi học viên không chỉ khoanh trắc nghiệm mà còn ghi chú nhanh (note-taking) thông tin chính cuộc gọi/cuộc họp thực tế: Ai? Ngày nào? Việc gì? Xác nhận lại cho đối tác bằng email ngắn gọn chính xác.',
              vocabRows: [
                { term: 'action items', pos: 'Meeting Term', meaning: 'các đầu việc cần làm sau họp', example: 'Let me summarize our three action items.' },
                { term: 'follow up with', pos: 'Phrasal Verb', meaning: 'theo sát / liên hệ lại với', example: 'I will follow up with the printing shop on Monday.' },
                { term: 'tentative date', pos: 'Schedule Term', meaning: 'ngày dự kiến (chưa chốt cứng)', example: 'March 12 is a tentative launch date.' },
              ],
              example: {
                topic: 'Ghi chú thực tế 4 thông số cuộc gọi đặt phòng',
                enPrompt: 'Audio call: "This is Kevin from Horizon Events. Could you hold 18 single rooms for March 14–16 under booking code HE-700, with projector setup in Seminar Room 2?"',
                answer: 'Guest: Kevin (Horizon Events) · Rooms: 18 singles · Dates: Mar 14–16 · Setup: Projector in Seminar Room 2 (Code HE-700).',
                steps: [
                  { title: 'Tách số liệu và mã xác nhận', detail: 'Ghi tắt nhanh: 18 sgl, Mar 14-16, HE-700.' },
                  { title: 'Kiểm tra yêu cầu đặc biệt', detail: 'Projector setup in Seminar Room 2.' },
                ],
              },
              takeaway: 'Hoàn thành bài tập ghi chú tình huống thực tế giúp giảng viên đánh giá chính xác năng lực L06.',
            },
            {
              code: 'L23',
              title: 'Buổi 23: Thi thử toàn phần (Mock Test Listening — 45 phút nghiêm túc)',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 4 — Đánh giá tổng kết',
              isExam: true,
              examKind: 'LISTENING_MOCK',
              timeBreakdown: makeStandardTimeAllocation(true, 'LISTENING_MOCK'),
              outcomeRefs: ['L01', 'L02', 'L03', 'L04', 'L05'],
              objectives: 'Thực hiện mô phỏng kỳ thi TOEIC Listening đầy đủ 4 kỹ năng nghe Part 1–4 dưới điều kiện tính giờ tự động.',
              warmup: 'Kiểm tra âm lượng tai nghe/loa và quy định thi nghiêm túc trước khi bấm bắt đầu.',
              theory: 'Áp dụng trọn vẹn quy trình 24 buổi: Đọc lướt câu hỏi đúng nhịp 13 giây – bắt paraphrase – lọc điều kiện graphic – loại bẫy âm và giữ vững sự tập trung suốt 45 phút liên tục.',
              vocabRows: [
                { term: 'blueprint / floor plan', pos: 'Mock Vocab', meaning: 'bản vẽ thiết kế / mặt bằng', example: 'Review the updated floor plan.' },
                { term: 'quarterly revenue', pos: 'Mock Vocab', meaning: 'doanh thu hàng quý', example: 'Quarterly revenue climbed by 14 percent.' },
                { term: 'mandatory safety briefing', pos: 'Mock Vocab', meaning: 'buổi hướng dẫn an toàn bắt buộc', example: 'Attend the mandatory safety briefing at 8 AM.' },
              ],
              example: {
                topic: 'Chiến thuật phân bổ sức bền qua 100 câu',
                enPrompt: 'Nhịp chuẩn: P1 (3 phút) -> P2 (9 phút) -> P3 (17 phút) -> P4 (15 phút).',
                answer: 'Giữ nhịp hít thở nhẹ giữa các đoạn Directions để reset sự tập trung.',
                steps: [
                  { title: 'Giai đoạn 1 (P1–P2)', detail: 'Dùng P1 làm nóng tai; tập trung cao độ 2 từ đầu câu của P2.' },
                  { title: 'Giai đoạn 2 (P3–P4)', detail: 'Dùng mắt đọc câu hỏi của nhóm sau trong lúc băng đọc câu hỏi nhóm trước.' },
                ],
              },
              takeaway: 'Ghi nhận điểm từng Part để buổi cuối tổng kết và đối chiếu đạt chuẩn L01–L05 >= 70%.',
            },
            {
              code: 'L24',
              title: 'Buổi 24: Chữa đề Mock Test Listening & Tổng kết đạt chuẩn đầu ra L01–L06',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 4 — Tổng kết & Đánh giá',
              outcomeRefs: ['L01', 'L02', 'L03', 'L04', 'L05', 'L06'],
              objectives: 'Chữa các câu khó tỷ lệ sai cao trong Mock Test, xác nhận mức độ đáp ứng L01–L05 (tự động >=70%) và L06 (giảng viên đánh giá).',
              warmup: 'Công bố bảng phân tích kết quả từng học viên theo từng chuẩn đầu ra L01–L05.',
              theory: 'Tổng hợp lại toàn bộ chiến thuật cốt lõi trước ngày thi thật: Part 1 check người + động tác + trạng thái; Part 2 WH-logic + gián tiếp; Part 3/4 câu hỏi trước – đáp án theo thứ tự – Graphic lọc 2 chiều.',
              vocabRows: [
                { term: 'benchmark mastery', pos: 'Review', meaning: 'ngưỡng đạt chuẩn năng lực', example: 'Achieving 70%+ per outcome certifies readiness.' },
                { term: 'diagnostic review', pos: 'Review', meaning: 'rà soát chẩn đoán lỗi', example: 'Use diagnostic results to plan final practice.' },
                { term: 'real-world readiness', pos: 'Review', meaning: 'sẵn sàng giao tiếp thực tế', example: 'Listening fluency supports workplace comprehension.' },
              ],
              example: {
                topic: 'Tổng kết chuỗi kỹ thuật đạt 350+ Listening',
                enPrompt: 'Lộ trình ôn tập 7 ngày cuối: 2 ngày P1–P2 phản xạ + 3 ngày P3–P4 Graphic/Intention + 2 đề Full bấm giờ.',
                answer: 'Duy trì nhịp độ tối thiểu 30 phút nghe tiếng Anh mỗi ngày.',
                steps: [
                  { title: 'Củng cố L01–L05', detail: 'Ôn lại nhóm câu dưới 75% trong hồ sơ năng lực.' },
                  { title: 'Chốt L06', detail: 'Hoàn thiện phản hồi thực tế với giảng viên.' },
                ],
              },
              takeaway: 'Chúc mừng bạn hoàn tất học phần TOEIC Listening 700 — sẵn sàng bước vào kỳ thi chính thức!',
            },
          ],
        },
      ],
    },
  ],
};

export const TOEIC_R700_SPEC = {
  code: 'TOEIC-R700',
  title: 'TOEIC Reading 700',
  subject: 'Tiếng Anh luyện thi TOEIC',
  description: 'Môn học trang bị ngữ pháp ứng dụng Part 5–6, kỹ thuật đọc quét & suy luận văn bản đơn/đa đoạn Part 7 giúp đạt tối thiểu 350/495 điểm Reading.',
  objectives: 'Đạt tối thiểu 350/495 Reading; hoàn thành 100 câu trong 75 phút với độ chính xác >=70% cho R01–R05 và xử lý chuẩn xác tài liệu doanh nghiệp R06.',
  target_audience: 'Học viên mục tiêu TOEIC 700+ cần cải thiện tốc độ đọc và độ chuẩn xác ngữ pháp–từ vựng thương mại.',
  prerequisites: 'Nắm các thì cơ bản tiếng Anh và từ loại danh–động–tính–trạng cơ bản.',
  intro: 'Khóa Reading gồm 24 buổi (48 giờ) chia 6 chủ đề sát cấu trúc Part 5, Part 6 và Part 7 với dữ liệu thư tín, hóa đơn, biểu mẫu công việc thực tế.',
  topics: [
    {
      code: 'R-T01',
      title: 'Chủ đề 1: Nền tảng Reading',
      description: 'Kiểm tra đầu vào Reading, chiến lược chia 75 phút (10p P5 + 8p P6 + 55p P7) và kỹ thuật Skimming/Scanning.',
      chapters: [
        {
          code: 'R-CH01',
          title: 'Kiểm tra đầu vào và phương pháp làm bài',
          lessons: [
            {
              code: 'R01',
              title: 'Buổi 01: Kiểm tra đầu vào Reading & Chiến thuật phân bổ 75 phút tối ưu',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 1 — Nền tảng & Chẩn đoán',
              outcomeRefs: ['R01', 'R02'],
              objectives: 'Nắm bảng phân bổ thời gian vàng (20s/câu P5, 45s/câu P6, <1p/câu P7) và kỹ thuật đọc chỗ trống trước khi dịch cả câu.',
              warmup: 'Khảo sát thói quen làm bài đọc hiểu dễ gây thiếu giờ ở 20 câu cuối Part 7.',
              theory: 'Trong Part 5, 45% câu là thuần ngữ pháp (từ loại, đại từ, thì, giới từ) có thể giải trong 10 giây bằng cách nhìn 2 chữ trước và sau chỗ trống mà không cần dịch toàn câu, để dành thời gian cho Part 7.',
              vocabRows: [
                { term: 'efficiency / efficiently', pos: 'Noun / Adv', meaning: 'hiệu suất / một cách hiệu quả', example: 'Time management helps students finish efficiently.' },
                { term: 'allocate', pos: 'Verb', meaning: 'phân bổ', example: 'Allocate no more than 12 minutes to Part 5.' },
                { term: 'scan vs. skim', pos: 'Reading Skill', meaning: 'đọc dò chi tiết / đọc lướt ý chính', example: 'Skim the email header before scanning dates.' },
              ],
              example: {
                topic: 'Nhận diện nhanh câu hỏi Từ loại Part 5 (10 giây)',
                enPrompt: 'The regional director will ______ approve the revised marketing budget on Friday.\n(A) formal  (B) formality  (C) formally  (D) formalize',
                answer: '(C) formally (Trạng từ).',
                steps: [
                  { title: 'Nhìn 4 phương án trước', detail: 'Cùng gốc từ "formal" -> câu hỏi Từ loại (Word Family).' },
                  { title: 'Xét vị trí chỗ trống', detail: 'Nằm giữa trợ động từ "will" và động từ chính "approve" -> cần trạng từ (adv) bổ nghĩa động từ.' },
                ],
              },
              takeaway: 'Quy tắc vàng Part 5: Xem 4 đáp án trước -> Nếu cùng gốc từ, xét cấu trúc chỗ trống rồi chọn ngay dưới 15 giây.',
            },
          ],
        },
      ],
    },
    {
      code: 'R-T02',
      title: 'Chủ đề 2: Part 5 – Incomplete Sentences',
      description: 'Hệ thống 7 chuyên đề ngữ pháp và từ vựng cốt lõi của 30 câu Part 5.',
      chapters: [
        {
          code: 'R-CH02',
          title: 'Từ loại, thì, giới từ, liên từ, mệnh đề',
          lessons: [
            {
              code: 'R02',
              title: 'Buổi 02: Từ loại (Word Forms) — Danh từ, Tính từ, Trạng từ & Hậu tố nhận diện',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 1 — Nền tảng Part 5',
              outcomeRefs: ['R01'],
              objectives: 'Phân biệt chính xác vị trí và đuôi nhận diện của Danh từ (-tion, -ment, -ance), Tính từ (-ive, -al, -ous) và Trạng từ (-ly).',
              warmup: 'Ôn phương pháp nhận dạng gốc từ từ Buổi 01.',
              theory: 'Nhận diện chuỗi cấu trúc chuẩn: Mạo từ (a/an/the) + [Trạng từ] + [Tính từ] + Danh từ; hoặc Động từ + [Danh từ/Cụm danh từ]. Chú ý bẫy danh từ chỉ người vs danh từ chỉ vật (applicant vs application, employee vs employment).',
              vocabRows: [
                { term: 'substantial / substantially', pos: 'Adj / Adv', meaning: 'đáng kể / một cách đáng kể', example: 'Output rose substantially this quarter.' },
                { term: 'compliance', pos: 'Noun', meaning: 'sự tuân thủ', example: 'Full compliance with safety rules is required.' },
                { term: 'productive', pos: 'Adjective', meaning: 'năng suất, hiệu quả', example: 'The board held a productive session.' },
              ],
              example: {
                topic: 'Bẫy danh từ ghép & danh từ người/vật',
                enPrompt: 'Every ______ submitting a proposal must attach a budget breakdown.\n(A) apply  (B) application  (C) applicant  (D) applicable',
                answer: '(C) applicant (Danh từ chỉ người — ứng viên/người nộp).',
                steps: [
                  { title: 'Xét "Every + N(số ít)"', detail: 'Loại động từ (A) và tính từ (D).' },
                  { title: 'Kiểm tra động từ đứng sau "submitting a proposal"', detail: 'Chỉ con người (applicant) mới có thể nộp đề xuất -> chọn (C).' },
                ],
              },
              takeaway: 'Gặp hai đáp án đều là danh từ trong câu Word Form -> đọc ngữ nghĩa xem cần danh từ chỉ Người hay chỉ Vật/Hiện tượng.',
            },
            {
              code: 'R03',
              title: 'Buổi 03: Đại từ (Pronouns) & Từ hạn định (Determiners: another, other, each, every)',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 1 — Nền tảng Part 5',
              outcomeRefs: ['R01'],
              objectives: 'Dùng chuẩn đại từ nhân xưng, sở hữu, phản thân (-self) và phân biệt nhanh another/other/the other/others.',
              warmup: 'Drill 5 câu danh từ–tính từ–trạng từ trong 60 giây.',
              theory: 'Tân ngữ chọn me/him/them; Sở hữu + Danh từ (their budget); Sở hữu độc lập đứng một mình (theirs = their budget); Đại từ phản thân nhấn mạnh tự làm ("completed it herself" hoặc "by themselves"). Another + N(đếm được số ít), Other + N(nhiều/không đếm được).',
              vocabRows: [
                { term: 'by themselves', pos: 'Reflexive Phrase', meaning: 'tự mình (không ai giúp)', example: 'Trainees assembled the kits by themselves.' },
                { term: 'those who', pos: 'Demonstrative Pronoun', meaning: 'những người mà', example: 'Tickets are free for those who register early.' },
                { term: 'other / another', pos: 'Determiner', meaning: 'những cái khác / một cái khác', example: 'Please attach another receipt or other documents.' },
              ],
              example: {
                topic: 'Đại từ sở hữu đứng độc lập vs tính từ sở hữu',
                enPrompt: 'Our marketing plan uses social video, whereas ______ relies heavily on print flyers.\n(A) they  (B) them  (C) their  (D) theirs',
                answer: '(D) theirs (= their marketing plan).',
                steps: [
                  { title: 'Kiểm tra từ đứng sau chỗ trống', detail: 'Sau chỗ trống là động từ "relies", KHÔNG có danh từ đi kèm.' },
                  { title: 'Loại "their" vì thiếu N', detail: 'Chọn đại từ sở hữu "theirs" thay cho cụm "their marketing plan".' },
                ],
              },
              takeaway: 'Có danh từ đi sau -> dùng "their/our/its"; Không có danh từ, làm chủ/tân ngữ -> dùng "theirs/ours".',
            },
            {
              code: 'R04',
              title: 'Buổi 04: Động từ — Thì (Tenses), Hòa hợp chủ-vị & Bị động (Active vs. Passive)',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 2 — Chiến thuật Part 5',
              outcomeRefs: ['R01'],
              objectives: 'Chia chuẩn 12 thì thường gặp trong kinh doanh, tránh bẫy cụm giới từ giữa chủ ngữ và động từ, phân biệt chủ động–bị động bằng tân ngữ sau chỗ trống.',
              warmup: 'Kiểm tra nhanh câu hỏi đại từ phản thân.',
              theory: 'Mẹo 3 giây Chủ động/Bị động: Sau chỗ trống CÓ cụm danh từ làm tân ngữ -> ưu tiên Chủ động; Sau chỗ trống là giới từ/trạng từ/hết câu -> ưu tiên Bị động (trừ ngoại động từ nhận 2 tân ngữ như send/offer/award). Hòa hợp chủ–vị: Gạch bỏ cụm từ giới từ "of/in/with..." để tìm danh từ lõi làm chủ ngữ.',
              vocabRows: [
                { term: 'is scheduled to', pos: 'Passive + to-V', meaning: 'được lên lịch để', example: 'The shipment is scheduled to arrive at noon.' },
                { term: 'has been expanding', pos: 'Pres. Perf. Cont.', meaning: 'vẫn đang liên tục mở rộng', example: 'The firm has been expanding since 2022.' },
                { term: 'A wide range of items + V(số ít)', pos: 'S-V Agreement', meaning: 'Chủ ngữ chính là "range"', example: 'A wide range of services is available.' },
              ],
              example: {
                topic: 'Hòa hợp Chủ ngữ - Động từ khi có cụm giới từ dài',
                enPrompt: 'The quarterly report summarizing all regional factory expenses ______ submitted yesterday.\n(A) were  (B) was  (C) have  (D) are',
                answer: '(B) was.',
                steps: [
                  { title: 'Tìm danh từ lõi của chủ ngữ', detail: '"The quarterly report" (số ít); phần "summarizing all regional factory expenses" chỉ là cụm bổ nghĩa.' },
                  { title: 'Kiểm tra mốc thời gian "yesterday"', detail: 'Quá khứ đơn bị động số ít -> "was submitted".' },
                ],
              },
              takeaway: 'Khi chủ ngữ có "of / with / along with / V-ing", danh từ ĐẦU TIÊN trước giới từ mới là chủ ngữ quyết định chia động từ!',
            },
            {
              code: 'R05',
              title: 'Buổi 05: Phân từ (V-ing / V-ed), Động từ nguyên mẫu (To-V / V-ing) & Câu điều kiện',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 2 — Chiến thuật Part 5',
              outcomeRefs: ['R01'],
              objectives: 'Chọn đúng tính từ phân từ (-ing chỉ tính chất/chủ động vs -ed chỉ cảm giác/bị động) và đảo ngữ câu điều kiện loại 1/2/3 (Should / Were / Had).',
              warmup: 'Mini drill 5 câu chia thì và hòa hợp chủ-vị.',
              theory: 'Sau recommend/suggest/insist/essential (giả định thức) dùng V nguyên mẫu không "to" ("recommend that he attend"). Đảo ngữ điều kiện trong văn phong trang trọng TOEIC: "Should you need assistance..." = "If you need assistance...".',
              vocabRows: [
                { term: 'Should you require', pos: 'Inversion Cond. 1', meaning: 'Nếu quý khách cần', example: 'Should you require a refund, contact support.' },
                { term: 'updated / enclosing', pos: 'Participle', meaning: 'được cập nhật / đính kèm', example: 'Please review the updated brochure.' },
                { term: 'look forward to + V-ing', pos: 'Gerund Pattern', meaning: 'mong đợi làm gì', example: 'We look forward to receiving your application.' },
              ],
              example: {
                topic: 'Đảo ngữ Điều kiện loại 1 trong Email công việc',
                enPrompt: '______ any technical issues occur during the live broadcast, notify the media team immediately.\n(A) Should  (B) Were  (C) Had  (D) If only',
                answer: '(A) Should (Should + S + V nguyên mẫu).',
                steps: [
                  { title: 'Quan sát cấu trúc động từ "occur" nguyên mẫu + mệnh đề chính mệnh lệnh "notify"', detail: 'Đây là điều kiện loại 1 rút "If" đảo trợ động từ lên đầu.' },
                  { title: 'Loại Were / Had', detail: 'Were đi với "to V", Had đi với "V3/ed" — chỉ có Should đi trực tiếp với động từ nguyên mẫu "occur".' },
                ],
              },
              takeaway: 'Nhớ công thức cố định câu điều kiện đảo ngữ: Should + S + V0 | Were + S + to-V | Had + S + V3.',
            },
            {
              code: 'R06',
              title: 'Buổi 06: Giới từ (Prepositions) vs. Liên từ (Conjunctions) & Liên từ kép',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 3 — Bẫy cấu trúc Part 5',
              outcomeRefs: ['R01'],
              objectives: 'Phân biệt rạch ròi Giới từ (+ Cụm danh từ) với Liên từ (+ Mệnh đề S-V) ở nhóm từ đồng nghĩa: despite vs although, because of vs because, during vs while.',
              warmup: 'Ôn phân từ và đảo ngữ câu điều kiện.',
              theory: 'Bước 1: Nhìn sau chỗ trống xem có Động từ chia thì (Mệnh đề S+V) hay chỉ có Cụm danh từ/V-ing. Có V -> chọn Liên từ (although, because, while, once). Chỉ có Cụm N -> chọn Giới từ (despite, due to, during, upon). Liên từ kép: both...and, either...or, neither...nor, not only...but also.',
              vocabRows: [
                { term: 'despite / in spite of (+ N)', pos: 'Preposition', meaning: 'mặc dù (+ cụm danh từ)', example: 'Despite heavy rain, the outdoor expo opened.' },
                { term: 'provided that (+ S+V)', pos: 'Conjunction', meaning: 'miễn là / với điều kiện là', example: 'Travel costs are covered provided that receipts are kept.' },
                { term: 'prior to (+ N / V-ing)', pos: 'Preposition', meaning: 'trước khi', example: 'Sign the form prior to entering the lab.' },
              ],
              example: {
                topic: 'Phân biệt Because vs Because of / Due to',
                enPrompt: '______ the temporary bridge closure, morning shuttle routes will divert via Highway 4.\n(A) Because  (B) Due to  (C) Although  (D) Since',
                answer: '(B) Due to.',
                steps: [
                  { title: 'Kiểm tra cụm sau chỗ trống đến dấu phẩy', detail: '"the temporary bridge closure" là cụm danh từ, KHÔNG có động từ chia thì.' },
                  { title: 'Loại toàn bộ Liên từ', detail: 'Because, Although, Since đều đòi hỏi mệnh đề S+V -> duy nhất giới từ kép "Due to" phù hợp.' },
                ],
              },
              takeaway: '90% câu bẫy During/While, Despite/Although chỉ cần đếm xem phía sau có động từ chia thì hay không!',
            },
            {
              code: 'R07',
              title: 'Buổi 07: Mệnh đề quan hệ (Relative Clauses) & Rút gọn mệnh đề trạng ngữ',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 3 — Nâng cao Part 5',
              outcomeRefs: ['R01'],
              objectives: 'Dùng đúng who/whom/whose/which/where/what và nhận diện mệnh đề quan hệ rút gọn (V-ing / V3) cùng trạng từ quan hệ sau giới từ (in which, for whom).',
              warmup: 'Luyện nhanh 5 câu phân biệt giới từ vs liên từ.',
              theory: 'Whose + Danh từ ("employees whose badges expired"); Sau dấu phẩy không dùng "that"; Giới từ + whom/which ("the contract under which we operate"); What = the thing that (đứng đầu làm chủ/tân ngữ mà không có danh từ tiền ngữ phía trước).',
              vocabRows: [
                { term: 'whose (+ Noun)', pos: 'Possessive Rel.', meaning: 'mà ... của họ / của nó', example: 'Staff whose shifts start at 7 AM get parking passes.' },
                { term: 'in which / where', pos: 'Rel. Location', meaning: 'nơi mà / trong đó', example: 'Visit the portal in which schedules are posted.' },
                { term: 'anyone wishing to', pos: 'Reduced Clause', meaning: 'bất kỳ ai mong muốn', example: 'Anyone wishing to attend must RSVP.' },
              ],
              example: {
                topic: 'Whose sở hữu vs Who/Which',
                enPrompt: 'Customers ______ warranty cards were lost may present a digital purchase receipt.\n(A) who  (B) whom  (C) whose  (D) which',
                answer: '(C) whose.',
                steps: [
                  { title: 'Xét mối quan hệ giữa Customers và warranty cards', detail: '"thẻ bảo hành CỦA khách hàng" -> mang nghĩa sở hữu.' },
                  { title: 'Kiểm tra cấu trúc "whose + N + V"', detail: 'Sau chỗ trống là cụm danh từ "warranty cards" làm chủ ngữ của "were lost" -> chọn whose.' },
                ],
              },
              takeaway: 'Danh từ 1 [chỗ trống] Danh từ 2 + Động từ -> Kiểm tra quan hệ "Danh từ 2 của Danh từ 1" để chọn ngay "whose".',
            },
            {
              code: 'R08',
              title: 'Buổi 08: Từ vựng thương mại TOEIC 700+ (Collocations, Phrasal Verbs & Từ đồng nghĩa ngữ cảnh)',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 3 — Từ vựng nâng cao Part 5',
              outcomeRefs: ['R02'],
              objectives: 'Giải quyết 40% câu hỏi nghĩa từ vựng Part 5 bằng kỹ thuật ghép cụm cố định (collocation) và loại trừ dựa trên ngữ cảnh tích cực/tiêu cực.',
              warmup: 'Tổng ôn 6 buổi ngữ pháp Part 5.',
              theory: 'Câu hỏi từ vựng 4 đáp án khác nhau hoàn toàn đòi hỏi đọc đủ chủ ngữ – động từ – tân ngữ. Chú ý cặp collocation vàng: "meet a deadline", "conduct an inspection", "issue a refund", "comply with regulations", "waive a fee".',
              vocabRows: [
                { term: 'waive a fee', pos: 'Collocation', meaning: 'miễn giảm một khoản phí', example: 'The bank agreed to waive the annual service fee.' },
                { term: 'stringent inspection', pos: 'Collocation', meaning: 'kiểm định nghiêm ngặt', example: 'All shipments pass a stringent inspection.' },
                { term: 'unprecedented demand', pos: 'Collocation', meaning: 'nhu cầu cao chưa từng có', example: 'We faced unprecedented demand last month.' },
              ],
              example: {
                topic: 'Chọn động từ theo cụm kết hợp cố định (Collocation)',
                enPrompt: 'Management will ______ a thorough audit of all warehouse safety logs next month.\n(A) conduct  (B) arrive  (C) reside  (D) persuade',
                answer: '(A) conduct (conduct an audit — tiến hành kiểm tra/kiểm toán).',
                steps: [
                  { title: 'Nhìn tân ngữ "a thorough audit"', detail: 'Tìm ngoại động từ phù hợp nghĩa thực hiện kiểm toán.' },
                  { title: 'Loại (B), (C) nội động từ và (D) nghĩa thuyết phục người', detail: 'Chỉ có "conduct" đi tự nhiên với "audit / survey / inspection".' },
                ],
              },
              takeaway: 'Học từ vựng Part 5 theo cụm Động từ + Danh từ (verb-object collocations) nhanh hơn gấp 3 lần học từng từ đơn lẻ.',
            },
          ],
        },
      ],
    },
    {
      code: 'R-T03',
      title: 'Chủ đề 3: Part 6 – Text Completion',
      description: 'Chiến thuật 16 câu điền đoạn văn (4 đoạn): kết hợp ngữ pháp ngắn, từ nối chuyển đoạn và điền cả câu mới (Sentence Insertion).',
      chapters: [
        {
          code: 'R-CH03',
          title: 'Ngữ pháp, từ vựng, liên kết đoạn văn',
          lessons: [
            {
              code: 'R09',
              title: 'Buổi 09: Ngữ pháp theo mạch văn & Thì động từ xuyên suốt đoạn Email/Thông báo',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 2 — Nền tảng Part 6',
              outcomeRefs: ['R01', 'R03'],
              objectives: 'Không tách rời 1 câu khỏi mạch văn Part 6; nhận biết thì tương lai/quá khứ/hiện tại hoàn thành dựa vào câu đầu tiên của đoạn.',
              warmup: 'Phân biệt cách làm câu ngữ pháp trong Part 5 (1 câu) vs Part 6 (cả đoạn văn).',
              theory: 'Khác với Part 5, một chỗ trống chia thì ở câu số 3 trong Part 6 thường KHÔNG có từ chỉ thời gian ở ngay câu đó — mốc thời gian nằm ở câu 1 hoặc câu 2! Đọc từ câu tiêu đề ("Subject:") và câu mở đầu.',
              vocabRows: [
                { term: 'enclosed / attached', pos: 'Business Adjectives', meaning: 'được gửi kèm theo', example: 'Enclosed please find the signed contract.' },
                { term: 'as a token of appreciation', pos: 'Idiom', meaning: 'như một lời tri ân', example: 'Receive a $20 voucher as a token of appreciation.' },
                { term: 'upon receipt', pos: 'Time Phrase', meaning: 'ngay khi nhận được', example: 'Inspect items upon receipt.' },
              ],
              example: {
                topic: 'Xác định thì dựa vào ngữ cảnh câu trước đó',
                enPrompt: 'Line 1: "Last Tuesday, GreenLeaf opened its fourth retail showroom." Line 2: "Over 400 residents ______ the ribbon-cutting ceremony."\n(A) attend  (B) attended  (C) will attend  (D) have attend',
                answer: '(B) attended.',
                steps: [
                  { title: 'Tìm mốc thời gian ở Line 1', detail: '"Last Tuesday" thiết lập toàn bộ sự kiện khai trương đã xảy ra trong quá khứ.' },
                  { title: 'Chia thì đồng nhất', detail: 'Loại hiện tại (A), tương lai (C), sai cấu trúc (D) -> chọn "attended".' },
                ],
              },
              takeaway: 'Luôn đọc từ dòng Subject và câu đầu đoạn văn Part 6 — tuyệt đối không nhảy cóc thẳng tới chỗ trống.',
            },
            {
              code: 'R10',
              title: 'Buổi 10: Trạng từ liên kết (However, Therefore, Meanwhile, In addition) & Từ vựng đoạn văn',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 2 — Chiến thuật Part 6',
              outcomeRefs: ['R02', 'R03'],
              objectives: 'Chọn chính xác từ nối logic giữa hai câu dựa trên quan hệ tương phản, nguyên nhân–kết quả, bổ sung hoặc song song thời gian.',
              warmup: 'Đọc nhanh 1 đoạn thông báo và khoanh toàn bộ mốc thời gian.',
              theory: 'Nhóm Đối lập: However, Nevertheless, On the other hand, Instead; Nhóm Kết quả: Therefore, Consequently, As a result; Nhóm Bổ sung: Furthermore, Moreover, In addition; Nhóm Ví dụ: For instance. Đọc câu liền trước và nửa đầu câu chứa chỗ trống để chốt logic.',
              vocabRows: [
                { term: 'Consequently / Therefore', pos: 'Cause-Effect', meaning: 'Vì thế / Hậu quả là', example: 'Costs surged; consequently, prices rose 5%.' },
                { term: 'Otherwise', pos: 'Contrast/Condition', meaning: 'Nếu không thì', example: 'RSVP by noon. Otherwise, seats are released.' },
                { term: 'Meanwhile', pos: 'Simultaneous', meaning: 'Trong lúc đó', example: 'Repairs start upstairs. Meanwhile, Lobby B stays open.' },
              ],
              example: {
                topic: 'Chọn trạng từ liên kết giữa 2 câu',
                enPrompt: 'The downtown branch closes at 5 PM for electrical maintenance. ______, our suburban store remains open until 9 PM.\n(A) Consequently  (B) However  (C) Similarly  (D) For example',
                answer: '(B) However (Quan hệ đối lập giữa đóng cửa sớm vs vẫn mở muộn).',
                steps: [
                  { title: 'Tóm tắt 2 vế câu', detail: 'Vế 1: Chi nhánh trung tâm đóng 5h (-) vs Vế 2: Cửa hàng ngoại ô mở đến 9h (+).' },
                  { title: 'Chọn liên từ tương phản', detail: 'Hai vế ngược hướng -> chọn "However".' },
                ],
              },
              takeaway: 'Đánh dấu (+) hoặc (-) cho câu trước và câu sau chỗ trống giúp chọn trạng từ liên kết chính xác 100%.',
            },
            {
              code: 'R11',
              title: 'Buổi 11: Chiến thuật câu hỏi điền cả câu hoàn chỉnh (Sentence Insertion)',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 3 — Điểm phân loại Part 6',
              outcomeRefs: ['R03'],
              objectives: 'Giải quyết câu khó nhất Part 6 (chọn 1 trong 4 câu văn) bằng kỹ thuật bám đại từ tham chiếu (this, these, such, it) và dòng chảy chủ đề.',
              warmup: 'Thực hành 3 câu từ nối Part 6 tốc độ 30s/câu.',
              theory: 'Câu điền vào chỗ trống đóng vai trò cầu nối giữa câu TRƯỚC và câu SAU nó. Mẹo cực nhạy: Nhìn đại từ mở đầu ở câu SAU ("This adjustment...", "He/She...") hoặc đại từ ở chính câu cần điền để kiểm tra sự khớp chủ ngữ và không bị "đứt mạch".',
              vocabRows: [
                { term: 'reference pronouns (this/such)', pos: 'Cohesion Cue', meaning: 'từ quy chiếu nối câu trước', example: '"This fee" must match a fee mentioned earlier.' },
                { term: 'closing call-to-action', pos: 'Email Pattern', meaning: 'câu kết kêu gọi hành động', example: 'Contact our help desk if you have questions.' },
                { term: 'topic shift', pos: 'Discourse', meaning: 'chuyển sang ý mới', example: 'A transitional sentence bridges budget to staffing.' },
              ],
              example: {
                topic: 'Kiểm tra từ quy chiếu câu liền sau',
                enPrompt: 'Sentence 1: We will replace all warehouse forklifts next week. [BLANK]. Sentence 3: During that training, operators must wear safety vests.\n(A) Delivery trucks arrive on Mondays.\n(B) All drivers must complete a two-hour briefing first.\n(C) The warehouse floor was painted.',
                answer: '(B) All drivers must complete a two-hour briefing first.',
                steps: [
                  { title: 'Tìm "neo" ở Sentence 3', detail: 'Sentence 3 nhắc "During that training" (Trong buổi tập huấn đó).' },
                  { title: 'Tìm câu có ý tập huấn/hướng dẫn', detail: 'Chỉ có (B) nhắc "a two-hour briefing" để làm tiền ngữ cho "that training".' },
                ],
              },
              takeaway: 'Luôn kiểm tra "that + Danh từ" hoặc "This/They" ở câu ngay sau chỗ trống — nó sẽ chỉ thẳng đáp án!',
            },
            {
              code: 'R12',
              title: 'Buổi 12: Luyện tập tổng hợp Part 6 — 4 văn bản liên hoàn dưới 8 phút',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 3 — Tăng tốc Part 6',
              outcomeRefs: ['R02', 'R03'],
              objectives: 'Hoàn thiện 16 câu Part 6 hoàn chỉnh trong giới hạn <= 8 phút với độ chính xác >= 75%, cân bằng giữa đọc hiểu mạch và câu ngữ pháp.',
              warmup: 'Nhắc lại checklist kiểm tra mạch câu cho Sentence Insertion.',
              theory: 'Trong bài thi thật, đọc câu đầu mỗi đoạn, xử lý ngay các câu ngữ pháp/từ vựng theo trật tự đọc tự nhiên từ trên xuống để khi chạm tới câu điền cả câu, bạn đã nắm trọn 100% nội dung bài viết mà không phải đọc lại.',
              vocabRows: [
                { term: 'complimentary upgrade', pos: 'Hotel/Airline', meaning: 'nâng hạng miễn phí', example: 'Enjoy a complimentary upgrade on your next stay.' },
                { term: 'effective next month', pos: 'Policy Term', meaning: 'có hiệu lực từ tháng sau', example: 'New remote guidelines take effect next month.' },
                { term: 'inconvenience', pos: 'Customer Care', meaning: 'sự bất tiện', example: 'We apologize for any inconvenience caused.' },
              ],
              example: {
                topic: 'Tổng hợp cả 4 dạng câu hỏi trong 1 đoạn Memo',
                enPrompt: 'Đọc lướt cấu trúc chuẩn 4 lỗ trống trong 1 đoạn Part 6: 1 Grammar + 1 Vocabulary + 1 Transition + 1 Sentence Insertion.',
                answer: 'Làm liền mạch theo đúng thứ tự đọc từ trên xuống để tiết kiệm 40 giây mỗi đoạn.',
                steps: [
                  { title: 'Xác định mục đích văn bản qua tiêu đề', detail: 'Thông báo bảo trì / Tuyển dụng / Thay đổi chính sách.' },
                  { title: 'Chốt câu cuối bằng mạch kết luận', detail: 'Thường là câu cảm ơn hoặc hướng dẫn liên hệ khi chỗ trống ở cuối thư.' },
                ],
              },
              takeaway: 'Part 6 chuẩn mực tiêu tốn tối đa 2 phút cho 1 đoạn 4 câu (~8 phút toàn Part 6).',
            },
          ],
        },
      ],
    },
    {
      code: 'R-T04',
      title: 'Chủ đề 4: Part 7 – Single Passages',
      description: 'Chiến thuật đọc hiểu 10 đoạn đơn (Email, Memo, Notice, Advertisement, Invoice, Schedule, Article, Chat).',
      chapters: [
        {
          code: 'R-CH04',
          title: 'Email, thông báo, quảng cáo, lịch trình',
          lessons: [
            {
              code: 'R13',
              title: 'Buổi 13: Email & Memo nội bộ — Câu hỏi Mục đích, Chi tiết và Đối tượng nhận',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 1 — Nền tảng Part 7',
              outcomeRefs: ['R04'],
              objectives: 'Khai thác triệt để thông tin header (From / To / Date / Subject), phân biệt ý định người gửi và tra cứu từ khóa nhanh không cần dịch toàn bài.',
              warmup: 'Đọc nhanh phần Subject & First Paragraph để đoán thể loại Email (yêu cầu, thông báo, khiếu nại, mời họp).',
              theory: '85% câu hỏi "Why was this e-mail written?" nằm trong 3 dòng đầu tiên của đoạn mở bài hoặc dòng Subject. Câu hỏi chi tiết có từ khóa số liệu, tên riêng hoặc ngày tháng nên dùng kỹ năng Scanning dò ngược trong bài rồi đọc cả câu chứa từ khóa đó.',
              vocabRows: [
                { term: 'in response to', pos: 'Email Opener', meaning: 'để phản hồi lại', example: 'I am writing in response to your inquiry.' },
                { term: 'as requested', pos: 'Memo Phrase', meaning: 'như đã yêu cầu', example: 'As requested, the draft has been uploaded.' },
                { term: 'quarterly review', pos: 'Business Noun', meaning: 'đánh giá theo quý', example: 'Prepare metrics for Tuesday’s quarterly review.' },
              ],
              example: {
                topic: 'Đọc Header & Câu chủ đề tìm mục đích Email',
                enPrompt: 'From: A. Lin <alin@metro.org> | To: All Building Tenants | Subject: Weekend Elevator Testing\nLine 1: Please note that Passenger Elevators B and C will be offline Saturday 8 AM–1 PM for mandatory safety checks.\nQ: What is the main purpose of this notice?',
                answer: 'To inform occupants of temporary equipment maintenance.',
                steps: [
                  { title: 'Kết hợp Subject + To + Line 1', detail: 'Gửi tới "Building Tenants" về việc "Elevators offline... for mandatory safety checks".' },
                  { title: 'Paraphrase sang đáp án', detail: 'Tenants -> occupants; offline for safety checks -> temporary equipment maintenance.' },
                ],
              },
              takeaway: 'Đừng bao giờ bỏ qua các dòng From / To / Date / Subject — chúng thường trả lời trực tiếp cho 1 câu hỏi!',
            },
            {
              code: 'R14',
              title: 'Buổi 14: Notice, Advertisement & Customer Review — Bắt điều kiện ngoại lệ & câu hỏi "NOT mentioned"',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 2 — Chiến thuật Part 7',
              outcomeRefs: ['R04'],
              objectives: 'Xử lý nhanh câu hỏi NOT / EXCEPT (phủ định) bằng phương pháp loại trừ có đánh dấu vị trí từng đáp án A, B, C, D.',
              warmup: 'Luyện 1 Email có 3 câu hỏi tìm mục đích và hành động người nhận.',
              theory: 'Với câu hỏi "What is NOT indicated about X?", đừng đọc lại cả bài 4 lần! Đọc 4 phương án A-B-C-D trước để ghi nhớ 4 ý ngắn, rồi quét bài theo danh sách gạch đầu dòng/đoạn văn; thấy ý nào khớp thì loại, ý còn sót lại hoặc trái ngược số liệu là đáp án.',
              vocabRows: [
                { term: 'offer valid exclusively for', pos: 'Ad Constraint', meaning: 'ưu đãi chỉ áp dụng riêng cho', example: 'Valid exclusively for first-time subscribers.' },
                { term: 'non-refundable deposit', pos: 'Terms', meaning: 'tiền cọc không hoàn lại', example: 'A $100 non-refundable deposit secures your spot.' },
                { term: 'drawback / downside', pos: 'Review Noun', meaning: 'điểm hạn chế', example: 'The only drawback was slow delivery.' },
              ],
              example: {
                topic: 'Giải câu hỏi phủ định NOT true nhanh và chắc',
                enPrompt: 'Ad features: Free installation · 3-year warranty · Weekend delivery available · Minimum order $150.\nQ: What is NOT true about the offer?',
                answer: 'Orders under $100 qualify for the service.',
                steps: [
                  { title: 'Kiểm tra từng điều kiện trong bài', detail: 'Miễn phí lắp đặt (True), bảo hành 3 năm (True), giao cuối tuần (True), đơn tối thiểu $150.' },
                  { title: 'Phát hiện mâu thuẫn số liệu', detail: 'Đơn dưới $100 trái với yêu cầu tối thiểu $150.' },
                ],
              },
              takeaway: 'Câu NOT / EXCEPT thường dùng "từ phủ định" hoặc "sửa lệch con số" ngay ở câu mấu chốt.',
            },
            {
              code: 'R15',
              title: 'Buổi 15: Invoice, Purchase Order, Work Schedule & Application Form (Văn bản biểu bảng)',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 2 — Đọc biểu mẫu Part 7',
              outcomeRefs: ['R04'],
              objectives: 'Đọc chính xác hóa đơn, đơn đặt hàng, lịch trực/ca làm việc, tổng tiền chiết khấu và phần chú thích điều khoản phía dưới bảng.',
              warmup: 'Ôn câu hỏi NOT/EXCEPT.',
              theory: 'Bài hóa đơn/biểu mẫu dễ mất điểm ở phần phép tính nhỏ hoặc footnote: "Subtotal", "Handling fee waived over $200", "Late fee applies after 15 days", "Subtotal vs Grand Total". Luôn kiểm tra tên cột, số lượng (Qty) nhân đơn giá (Unit Price).',
              vocabRows: [
                { term: 'quantity / unit price', pos: 'Invoice', meaning: 'số lượng / đơn giá', example: '4 units at $45 each equals $180.' },
                { term: 'billing vs shipping address', pos: 'PO Term', meaning: 'địa chỉ thanh toán vs giao hàng', example: 'Send invoice to billing HQ, ship to Warehouse East.' },
                { term: 'balance due', pos: 'Invoice', meaning: 'số dư còn phải trả', example: 'Remaining balance due upon final delivery.' },
              ],
              example: {
                topic: 'Tính số tiền/phí dựa vào điều kiện dưới hóa đơn',
                enPrompt: 'Order lines: Office Chairs (3 x $80 = $240). Note: Delivery fee $25 is waived for orders $200 or more.\nQ: How much did the buyer pay for shipping?',
                answer: '$0 (Miễn phí giao hàng).',
                steps: [
                  { title: 'Kiểm tra tổng giá trị đơn hàng', detail: 'Tổng tiền ghế là $240.' },
                  { title: 'Áp dụng điều khoản chân hóa đơn', detail: 'Vì $240 >= $200 nên phí $25 được miễn ("waived").' },
                ],
              },
              takeaway: 'Luôn kiểm tra kỹ các dòng chữ nhỏ (Note / Terms) ở đáy Hóa đơn và Lịch trình!',
            },
            {
              code: 'R16',
              title: 'Buổi 16: Tin nhắn nhóm (Online Chat / Text Chain) & Câu hỏi chèn câu "[1][2][3][4]" + Từ đồng nghĩa',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 3 — Nâng cao Single Passages',
              outcomeRefs: ['R04'],
              objectives: 'Hiểu ngữ cảnh câu nói ngắn trong đoạn Chat nhiều người và xử lý thuần thục 2 dạng câu hỏi đặc trưng Part 7: Từ gần nghĩa ("closest in meaning to") và Điền câu vào vị trí [1]–[4].',
              warmup: 'Làm 1 bài Invoice 3 câu hỏi.',
              theory: '1) Trong Chat công việc, câu trích trong ngoặc kép ("At [10:15 AM], What does Ms. Lee mean when she writes: Never mind?") phải nhìn lên câu ngay trước đó để biết cô ấy đang hủy yêu cầu gì. 2) Với câu từ đồng nghĩa ("The word check in paragraph 2 is closest in meaning to"), thử thay cả 4 lựa chọn vào nguyên văn ngữ cảnh để xem nghĩa nào khớp nhất — tuyệt đối không chọn theo nghĩa phổ biến nhất ngoài ngữ cảnh!',
              vocabRows: [
                { term: 'closest in meaning to', pos: 'Vocab Question', meaning: 'gần nghĩa nhất trong ngữ cảnh này', example: '"cover" costs = pay for; "cover" a story = report.' },
                { term: 'Never mind / Sorted it out', pos: 'Chat Cue', meaning: 'Thôi không cần nữa / Tôi xử lý xong rồi', example: 'Implies assistance is no longer needed.' },
                { term: 'position [1]–[4]', pos: 'Insertion', meaning: 'vị trí chèn câu phù hợp nhất', example: 'Check pronouns & logical link around [1]-[4].' },
              ],
              example: {
                topic: 'Từ đồng nghĩa theo ngữ cảnh thực tế',
                enPrompt: '"Please ensure all badges remain visible at all times while on the factory floor."\nQ: The word "remain" is closest in meaning to...\n(A) stay  (B) rest  (C) survive  (D) leave behind',
                answer: '(A) stay (remain visible = stay visible).',
                steps: [
                  { title: 'Loại nghĩa khác ngữ cảnh', detail: 'Nghĩa "đồ thừa/còn lại" (rest/leave) không đi với tính từ "visible".' },
                  { title: 'Thử thay trực tiếp', detail: '"stay visible" giữ nguyên nghĩa chuẩn xác.' },
                ],
              },
              takeaway: 'Đừng chọn nghĩa thuộc lòng — hãy thế trực tiếp phương án vào câu trong bài đọc để kiểm chứng.',
            },
          ],
        },
      ],
    },
    {
      code: 'R-T05',
      title: 'Chủ đề 5: Part 7 – Multiple Passages',
      description: 'Kỹ thuật đối chiếu chéo văn bản kép (Double) và văn bản ba (Triple Passages) cùng suy luận liên văn bản.',
      chapters: [
        {
          code: 'R-CH05',
          title: 'Văn bản kép, văn bản ba, suy luận',
          lessons: [
            {
              code: 'R17',
              title: 'Buổi 17: Văn bản kép (Double Passages) — Mô hình Quảng cáo + Email đặt dịch vụ / Khiếu nại',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 2 — Nền tảng Multiple Passages',
              outcomeRefs: ['R05'],
              objectives: 'Biết rõ câu hỏi nào tìm ở Văn bản 1, câu nào tìm ở Văn bản 2 và cách liên kết đối chiếu 1–2 câu hỏi "bắc cầu" giữa hai văn bản.',
              warmup: 'Thử sức đọc song song 1 thông báo ngắn + 1 email phản hồi.',
              theory: 'Nguyên tắc 5 câu hỏi của Double Passages: Câu 1–2 thường nằm ở Passage 1; Câu 3 nằm ở Passage 2; có 1–2 câu ĐỐI CHIẾU CHÉO đòi hỏi lấy 1 dữ kiện ở văn bản A (ví dụ: tên gói dịch vụ khách đặt trong Email) tra ngược sang văn bản B (bảng giá/quy định trong Quảng cáo) để kết luận.',
              vocabRows: [
                { term: 'cross-reference', pos: 'Reading Strategy', meaning: 'đối chiếu chéo dữ kiện giữa 2 văn bản', example: 'Match invoice item #B2 with email feedback.' },
                { term: 'eligible for discount', pos: 'Policy Term', meaning: 'đủ điều kiện được giảm giá', example: 'Orders confirmed in Text 2 meet Text 1 tier.' },
                { term: 'discrepancy', pos: 'Issue Noun', meaning: 'sự sai lệch / chênh lệch số liệu', example: 'Spot the discrepancy between PO and Invoice.' },
              ],
              example: {
                topic: 'Câu hỏi bắc cầu Double Passage (Email + Bảng giá)',
                enPrompt: 'Text 1 (Ad): Gold Plan $80/mo (includes 2 workshops) | Silver Plan $50/mo (1 workshop).\nText 2 (Email): "I registered for your $50 package."\nQ: How many workshops can the sender attend?',
                answer: '1 workshop.',
                steps: [
                  { title: 'Xác định gói từ Text 2', detail: 'Người gửi đăng ký gói $50.' },
                  { title: 'Tra ngược Text 1', detail: 'Gói $50 là Silver Plan -> quyền lợi 1 workshop.' },
                ],
              },
              takeaway: 'Luôn tự hỏi khi đọc Double Passage: "Thông tin A ở bài 2 khớp với quy định/mục nào ở bài 1?"',
            },
            {
              code: 'R18',
              title: 'Buổi 18: Văn bản kép nâng cao — Bài báo (Article) + Email phản hồi & Suy luận ngầm',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 3 — Chiến thuật Multiple Passages',
              outcomeRefs: ['R05'],
              objectives: 'Phát hiện lỗi sai/đề xuất điều chỉnh từ người đọc bài báo và trả lời đúng các câu hỏi suy luận ("What is suggested about...").',
              warmup: 'Giải 1 bộ Double Passage Quảng cáo + Email trong 3.5 phút.',
              theory: 'Khi Text 1 là Bài báo/Review và Text 2 là Email bình luận hoặc Đính chính, câu hỏi thường xoay quanh: "Người viết Email không đồng ý điều gì trong bài báo?", hoặc suy luận tên nhân vật xuất hiện ở cả hai bài ("What is suggested about Mr. Cho?"). Chú ý chi tiết ngày tháng xuất bản bài báo so với thời điểm viết email!',
              vocabRows: [
                { term: 'correction / erratum', pos: 'Article Term', meaning: 'đính chính thông tin sai', example: 'The editor issued a correction regarding the opening date.' },
                { term: 'inaccurate figure', pos: 'Article Term', meaning: 'số liệu chưa chính xác', example: 'Text 2 notes an inaccurate attendance figure in Text 1.' },
                { term: 'it can be inferred', pos: 'Question Cue', meaning: 'có thể suy luận rằng', example: 'Infer the author’s reason from date differences.' },
              ],
              example: {
                topic: 'So sánh thời điểm & phát hiện điểm cần sửa',
                enPrompt: 'Article (May 3): "Harbor Café opens every Sunday until 10 PM." Email (May 5): "Your article lists old Sunday hours; we now close at 7 PM on Sundays."\nQ: What is true about Harbor Café?',
                answer: 'Its weekend closing time has been shortened.',
                steps: [
                  { title: 'Đối chiếu 10 PM (Article cũ) và 7 PM (Email mới)', detail: 'Đóng cửa sớm hơn trước.' },
                  { title: 'Suy luận hợp lý', detail: 'Quán hoạt động ít giờ hơn vào Chủ nhật.' },
                ],
              },
              takeaway: 'Đừng quên đọc dòng Ngày tháng (Date) ở đầu bài báo và Email — sự chênh lệch ngày tạo ra các câu suy luận ăn điểm.',
            },
            {
              code: 'R19',
              title: 'Buổi 19: Văn bản ba (Triple Passages) — Quy trình giải 3 văn bản liên kết trong 5 phút',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 3 — Nâng cao Triple Passages',
              outcomeRefs: ['R05'],
              objectives: 'Làm chủ 3 bộ Triple Passages cuối đề TOEIC bằng kỹ thuật đọc câu hỏi theo cặp và lập bảng đối chiếu nhanh (Mã đơn – Giá – Quy định).',
              warmup: 'Nhận diện cấu trúc 15 câu cuối đề TOEIC (3 bộ x 5 câu).',
              theory: 'Với Triple Passages (ví dụ: Trang web giới thiệu hội nghị + Lịch trình phòng họp + Email xác nhận đăng ký), tuyệt đối KHÔNG đọc liền 1 mạch hết 3 văn bản rồi mới xem câu hỏi vì não sẽ quên chi tiết. Đọc tiêu đề cả 3 văn bản trước (5 giây) để vẽ bản đồ thông tin -> đọc câu hỏi 1–2 tìm ngay ở văn bản tương ứng -> nối sang văn bản 3 cho 2 câu tổng hợp.',
              vocabRows: [
                { term: 'registration confirmation', pos: 'Triple Doc', meaning: 'xác nhận đăng ký', example: 'Matches attendee ID with session room.' },
                { term: 'itinerary / timetable', pos: 'Triple Doc', meaning: 'lịch trình chi tiết', example: 'Check session room changes on timetable.' },
                { term: 'revision request', pos: 'Triple Doc', meaning: 'yêu cầu chỉnh sửa', example: 'Email requests swapping Afternoon Panel A for B.' },
              ],
              example: {
                topic: 'Kết nối 3 mảnh thông tin (Web + Timetable + Email)',
                enPrompt: 'Web: Early-bird price $120 before Oct 10; Regular $160. Timetable: Track B meets in Room 305. Email (Oct 14): "Please put me down for Track B."\nQ: How much must the sender pay and which room will they visit?',
                answer: '$160 and Room 305.',
                steps: [
                  { title: 'So ngày Email (Oct 14) với hạn Early-bird (Oct 10)', detail: 'Sau hạn ưu đãi -> áp giá Regular $160.' },
                  { title: 'Tra "Track B" trong Timetable', detail: 'Track B học tại Room 305.' },
                ],
              },
              takeaway: 'Bản đồ 5 giây đầu giờ ("Bài 1 là gì? Bài 2 là gì? Bài 3 là gì?") giúp giảm 50% thời gian lục tìm thông tin.',
            },
            {
              code: 'R20',
              title: 'Buổi 20: Đọc hiểu & phân tích tài liệu công việc thực tế (Chuẩn R06) + Suy luận phức hợp',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 4 — Sẵn sàng 700+ & Thực tiễn (R06)',
              outcomeRefs: ['R05', 'R06'],
              objectives: 'Phân tích hợp đồng ngắn, thư thông báo điều khoản bồi hoàn và báo cáo nội bộ doanh nghiệp để ra quyết định nghiệp vụ chính xác (R06).',
              warmup: 'Luyện 1 bộ Triple Passage thực tế theo bấm giờ 4 phút 30 giây.',
              theory: 'Chuẩn R06 đánh giá khả năng đọc hiểu văn bản công sở thực tế của học viên: bóc tách điều kiện áp dụng, quyền lợi – nghĩa vụ các bên, phát hiện sai sót giữa đơn hàng (PO) và hóa đơn thanh toán, viết bản tóm tắt quyết định xử lý rõ ràng.',
              vocabRows: [
                { term: 'indemnity / liability', pos: 'Contract Term', meaning: 'bồi thường / trách nhiệm pháp lý', example: 'Clarify vendor liability for delayed freight.' },
                { term: 'breach of timeline', pos: 'Report Term', meaning: 'vi phạm mốc tiến độ', example: 'Report highlights timeline breach on Phase 2.' },
                { term: 'credit memo', pos: 'Finance Term', meaning: 'phiếu ghi có hoàn trừ công nợ', example: 'Issue a credit memo for two damaged monitors.' },
              ],
              example: {
                topic: 'Đối chiếu PO vs Invoice & Đề xuất xử lý thực tế (R06)',
                enPrompt: 'PO #881 ordered 10 monitors @ $220 ($2,200). Invoice #904 billed 12 monitors @ $220 ($2,640) plus $60 express shipping not approved on PO.\nAction needed?',
                answer: 'Yêu cầu nhà cung cấp xuất hóa đơn điều chỉnh giảm 2 màn hình dư và khoản phí $60 chưa phê duyệt (tổng điều chỉnh -$500).',
                steps: [
                  { title: 'So sánh số lượng (10 vs 12)', detail: 'Chênh 2 chiếc x $220 = $440.' },
                  { title: 'Kiểm tra khoản phí phát sinh ($60)', detail: 'Không nằm trong PO đã duyệt -> từ chối thanh toán trước khi xử lý công nợ.' },
                ],
              },
              takeaway: 'Kỹ năng đọc đối chiếu sai lệch giữa tài liệu công việc là bài đánh giá cốt lõi cho chuẩn R06.',
            },
          ],
        },
      ],
    },
    {
      code: 'R-T06',
      title: 'Chủ đề 6: Luyện thi tổng hợp',
      description: 'Mini Test, Full Mock Test 100 câu Reading trong 75 phút và chữa sâu từng nhóm lỗi Part 5–6–7.',
      chapters: [
        {
          code: 'R-CH06',
          title: 'Mini test, mock test, chữa đề',
          lessons: [
            {
              code: 'R21',
              title: 'Buổi 21: Mini Test Reading 50 câu bấm giờ 37 phút & Kiểm tra tốc độ P5–P6–P7',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 3 — Thi thử bán phần',
              outcomeRefs: ['R01', 'R02', 'R03', 'R04'],
              objectives: 'Hoàn tất 50 câu Reading đại diện cho Part 5–6–7 trong đúng 37 phút và xác định thời lượng dư/thiếu từng phần.',
              warmup: 'Nhắc lại kỷ luật 20 giây cho câu từ vựng khó Part 5 (không sa lầy quá 30s).',
              theory: 'Nếu gặp câu Part 5 quá khó về nghĩa từ vựng lạ, chọn ngay đáp án khả dĩ nhất và đánh dấu cờ xem lại nếu còn thời gian cuối giờ — giữ nguyên vẹn 55 phút cho Part 7.',
              vocabRows: [
                { term: 'pacing checkpoint', pos: 'Exam Metric', meaning: 'mốc kiểm tra nhịp giờ', example: 'Check clock after finishing Part 6 (minute 20).' },
                { term: 'educated guess', pos: 'Exam Skill', meaning: 'đoán có cơ sở loại trừ', example: 'Never leave any answer bubble blank.' },
                { term: 'flag for review', pos: 'Test UI', meaning: 'đánh dấu câu nghi vấn', example: 'Flag tricky inference items and revisit.' },
              ],
              example: {
                topic: 'Kiểm soát đồng hồ ở phút thứ 18',
                enPrompt: 'Checkpoint: Đã xong Part 5 (30 câu) + Part 6 (16 câu) tại phút thứ 19 -> Còn 56 phút cho 54 câu Part 7.',
                answer: 'Đạt tiến độ lý tưởng (> 1 phút/câu cho Part 7).',
                steps: [
                  { title: 'Tăng tốc câu dễ Part 7', detail: 'Các bộ Single Passage đầu mất 2–3 phút, tích lũy giờ cho 5 bộ Multiple cuối.' },
                  { title: 'Giữ tâm lý ổn định', detail: 'Không hoảng loạn nếu gặp 1 bài báo dài ở bộ Triple.' },
                ],
              },
              takeaway: 'Mốc chuẩn phòng thi: Xong Part 5 ở phút 10–12, xong Part 6 ở phút 18–20.',
            },
            {
              code: 'R22',
              title: 'Buổi 22: Chữa Mini Test Reading & Tối ưu chiến lược giải bẫy suy luận Part 7',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 3 — Phân tích lỗi sai',
              outcomeRefs: ['R03', 'R04', 'R05'],
              objectives: 'Khắc phục lỗi hiểu sai câu phủ định NOT, bẫy suy luận vượt quá dữ kiện bài đọc và lỗi chọn nhầm từ nối Part 6.',
              warmup: 'Thống kê các câu có tỷ lệ sai cao nhất trong Mini Test Buổi 21.',
              theory: 'Hai lỗi sai phổ biến của học viên ở mốc 600–650 khi lên 700: (1) Suy diễn theo kiến thức đời thường thay vì căn cứ câu chữ bài đọc; (2) Đọc sót từ phủ định (hardly, rarely, unless, except) làm đảo ngược hoàn toàn đáp án.',
              vocabRows: [
                { term: 'unless / except for', pos: 'Negation Trap', meaning: 'trừ khi / ngoại trừ', example: 'No refunds unless merchandise is defective.' },
                { term: 'strictly based on text', pos: 'Inference Rule', meaning: 'suy luận bám sát văn bản', example: 'Reject options adding unstated assumptions.' },
                { term: 'paraphrase accuracy', pos: 'Reading Check', meaning: 'độ chuẩn xác diễn đạt lại', example: 'Verify "up to 30%" vs "exactly 30%".' },
              ],
              example: {
                topic: 'Loại phương án suy diễn quá đà ("Out of Scope")',
                enPrompt: 'Text: "Ms. Tran visited our Paris office twice last year to train retail staff."\nOption A: Ms. Tran lives permanently in France.\nOption B: Ms. Tran has conducted staff training internationally.',
                answer: 'Chọn B; loại A (suy diễn quá mức từ "visited twice").',
                steps: [
                  { title: 'Kiểm chứng Option A', detail: 'Tới thăm 2 lần không chứng minh cô ấy sống cố định tại Pháp.' },
                  { title: 'Kiểm chứng Option B', detail: 'Đào tạo tại Paris là đào tạo quốc tế — suy luận chặt chẽ.' },
                ],
              },
              takeaway: 'Trong Part 7, đáp án suy luận đúng luôn chỉ đi thêm "nửa bước chân" so với dữ kiện gốc, không bao giờ suy đoán vô căn cứ.',
            },
            {
              code: 'R23',
              title: 'Buổi 23: Thi thử toàn phần (Mock Test Reading — 75 phút nghiêm túc)',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 4 — Đánh giá tổng kết',
              isExam: true,
              examKind: 'READING_MOCK',
              timeBreakdown: makeStandardTimeAllocation(true, 'READING_MOCK'),
              outcomeRefs: ['R01', 'R02', 'R03', 'R04', 'R05'],
              objectives: 'Hoàn thành bài thi thử TOEIC Reading 100 câu (Part 5–6–7) trong đúng 75 phút để đo chuẩn đạt R01–R05.',
              warmup: 'Chuẩn bị đồng hồ đếm ngược 75 phút và giữ trạng thái tập trung tối đa.',
              theory: 'Thực hiện đúng trình tự đã rèn luyện: Part 5 (10–12p) -> Part 6 (8p) -> Part 7 Single & Multiple (55p), kiểm tra toàn bộ câu đánh dấu cờ trong 3 phút cuối trước khi nộp bài.',
              vocabRows: [
                { term: 'time discipline', pos: 'Exam Skill', meaning: 'kỷ luật thời gian', example: 'Stick to checkpoints strictly.' },
                { term: 'multi-document synthesis', pos: 'P7 Skill', meaning: 'tổng hợp thông tin đa văn bản', example: 'Cross-check PO numbers across three texts.' },
                { term: 'contextual vocabulary', pos: 'P5-6 Skill', meaning: 'từ vựng theo ngữ cảnh', example: 'Verify collocations cleanly.' },
              ],
              example: {
                topic: 'Trình tự kiểm tra 3 phút cuối giờ',
                enPrompt: 'Checklist trước khi bấm Nộp bài: 1) Không bỏ trống câu nào -> 2) Soát lại các câu R05 Multiple Passages đã đánh dấu cờ.',
                answer: 'Đảm bảo 100% câu hỏi được chọn phương án.',
                steps: [
                  { title: 'Rà số câu chưa trả lời', detail: 'Không để bất kỳ câu nào ở trạng thái SKIPPED.' },
                  { title: 'Kiểm tra phép cộng/trừ số liệu cuối bài Part 7', detail: 'Đảm bảo không đọc nhầm dòng thuế hoặc phí phụ thu.' },
                ],
              },
              takeaway: 'Kết quả bài Mock Test là cơ sở quan trọng đánh giá mức đạt R01–R05 trước khi tổng kết khóa.',
            },
            {
              code: 'R24',
              title: 'Buổi 24: Chữa đề Mock Test Reading & Chốt chuẩn đầu ra R01–R06',
              duration_minutes: 120,
              levelLabel: 'Cấp độ 4 — Tổng kết & Đánh giá',
              outcomeRefs: ['R01', 'R02', 'R03', 'R04', 'R05', 'R06'],
              objectives: 'Phân tích chi tiết bài làm Mock Test Reading, hoàn tất bài đánh giá tài liệu thực tế R06 và chốt hồ sơ đạt chuẩn đầu ra khóa TOEIC 700.',
              warmup: 'Xem bảng tổng hợp kết quả từng chuẩn R01–R05 từ hệ thống LMSPLUS.',
              theory: 'Tổng kết các mảng dễ mất điểm nhất khi chạm ngưỡng 700 và hướng dẫn cách tự luyện duy trì tốc độ đọc hiểu 450+ từ/phút trước khi bước vào kỳ thi chính thức.',
              vocabRows: [
                { term: 'reading stamina', pos: 'Final Skill', meaning: 'sức bền đọc hiểu 75 phút', example: 'Consistent practice preserves reading stamina.' },
                { term: 'mandatory outcome', pos: 'LMS Metric', meaning: 'chuẩn đầu ra bắt buộc', example: 'Meeting all R01–R06 confirms course completion.' },
                { term: 'workplace readiness', pos: 'Outcome Goal', meaning: 'năng lực đọc tài liệu doanh nghiệp', example: 'R06 validates practical contract & invoice analysis.' },
              ],
              example: {
                topic: 'Đánh giá mức đáp ứng 6 chuẩn đầu ra Reading',
                enPrompt: 'Đối chiếu ngưỡng đạt 70% trên từng nhóm năng lực: R01 Ngữ pháp · R02 Từ vựng · R03 Điền đoạn · R04 Văn bản đơn · R05 Văn bản nhiều đoạn · R06 Thực tế.',
                answer: 'Chủ động bù đắp ngay nếu có chuẩn nào dưới 70% trước khi xét hoàn thành khóa.',
                steps: [
                  { title: 'Đọc báo cáo chi tiết từng câu sai', detail: 'Nhấn vào truy xuất căn cứ đánh giá trên LMSPLUS.' },
                  { title: 'Hoàn thiện bài bổ trợ nếu chưa đạt', detail: 'Ôn lại nhóm Multiple Passages R05 khi cần.' },
                ],
              },
              takeaway: 'Chúc mừng bạn đã hoàn thành lộ trình TOEIC Reading 700 và sẵn sàng chinh phục chứng chỉ TOEIC 700+!',
            },
          ],
        },
      ],
    },
  ],
};
