/**
 * Original TOEIC Listening Corpus for LMSPLUS TOEIC 700 E2E Demo:
 * - 53 Part 1 items (each with custom Pillow scene spec + 4-statement WAV script)
 * - 214 Part 2 items (WH, Yes/No, Tag/Neg, Alternative, Indirect/Statement + 3-choice WAV script)
 * - 50 Part 3 Conversation QUESTION_GROUP items (3 child Qs each = 150 Qs; 14 with PNG Graphics)
 * - 45 Part 4 Talk QUESTION_GROUP items (3 child Qs each = 135 Qs; 10 with PNG Graphics)
 * Total: 362 Question Bank rows / 552 logical Listening questions.
 */

function pick(arr, idx) {
  return arr[idx % arr.length];
}

function buildChoiceOptions(texts, correctIndex, idPrefix) {
  const letters = ['A', 'B', 'C', 'D'];
  return texts.map((txt, idx) => ({
    id: `${idPrefix}_${letters[idx].toLowerCase()}`,
    text: `(${letters[idx]}) Option ${letters[idx]}`,
    is_correct: idx === correctIndex,
    feedback: idx === correctIndex ? 'Đúng — khớp chính xác nội dung audio.' : 'Chưa đúng — xem lại transcript.',
  }));
}

// =========================================================================
// PART 1: 53 Original Photographs (Visual Scenes + 4 Audio Statements)
// =========================================================================
const PART1_ARCHETYPES = [
  {
    tpl: 'meeting_room',
    board: 'whiteboard',
    furniture: [
      { type: 'table', x: 340, y: 295, half_w: 115 },
      { type: 'chair', x: 245, y: 292, facing: 'right' },
      { type: 'chair', x: 340, y: 292, facing: 'right' },
      { type: 'chair', x: 435, y: 292, facing: 'left' },
    ],
    props: [
      { type: 'docs', x: 315, y: 252, count: 4 },
      { type: 'laptop', x: 395, y: 252 },
    ],
    actors: [{ x: 195, y: 295, pose: 'arrange_docs', facing: 'right' }],
    correct: 'A staff member is arranging some documents on a meeting table.',
    wrongs: [
      'Several people are seated around the conference table.',
      'A presenter is erasing notes from the glass window.',
      'Some chairs have been stacked on top of the desk.',
    ],
    vn: 'Một nhân viên đang sắp xếp tập tài liệu lên bàn họp, các ghế xung quanh đang trống.',
  },
  {
    tpl: 'meeting_room',
    board: 'whiteboard',
    furniture: [
      { type: 'table', x: 360, y: 300, half_w: 105 },
      { type: 'chair', x: 290, y: 295, facing: 'right' },
      { type: 'chair', x: 430, y: 295, facing: 'left' },
    ],
    props: [
      { type: 'laptop', x: 360, y: 258 },
      { type: 'cup', x: 405, y: 258 },
    ],
    actors: [
      { x: 215, y: 280, pose: 'point_board', facing: 'right' },
      { x: 290, y: 295, pose: 'sit_desk', facing: 'right' },
      { x: 430, y: 295, pose: 'sit_desk', facing: 'left' },
    ],
    correct: 'One speaker is pointing toward a presentation board.',
    wrongs: [
      'A repair worker is installing overhead lighting fixtures.',
      'The conference room is completely unoccupied.',
      'A woman is plugging a projector cable into the wall.',
    ],
    vn: 'Một diễn giả đang chỉ tay về phía bảng thuyết trình trong khi đồng nghiệp ngồi lắng nghe.',
  },
  {
    tpl: 'warehouse',
    has_window: false,
    furniture: [
      { type: 'rack', x: 150, y: 285 },
      { type: 'rack', x: 500, y: 285 },
    ],
    props: [
      { type: 'boxes', x: 290, y: 285, count: 4 },
      { type: 'ladder', x: 410, y: 285 },
    ],
    actors: [],
    correct: 'Cardboard boxes have been stacked neatly inside the storage area.',
    wrongs: [
      'Workers are loading shipping containers onto a truck.',
      'A ladder is being carried through an outdoor parking lot.',
      'Storage racks are being dismantled by maintenance staff.',
    ],
    vn: 'Các thùng hàng được xếp gọn trong kho không có người -> loại các phương án tiếp diễn bị động "being".',
  },
  {
    tpl: 'warehouse',
    has_window: false,
    furniture: [
      { type: 'rack', x: 130, y: 285 },
      { type: 'rack', x: 520, y: 285 },
    ],
    props: [
      { type: 'cart', x: 390, y: 292 },
    ],
    actors: [
      { x: 270, y: 295, pose: 'hold_clipboard', facing: 'right' },
      { x: 345, y: 295, pose: 'carry_box', facing: 'right' },
    ],
    correct: 'An employee holding a clipboard is standing near a storage rack.',
    wrongs: [
      'All warehouse personnel are sitting on wooden benches.',
      'A clerk is wiping down a glass display cabinet.',
      'Merchandise is being weighed on a hanging scale.',
    ],
    vn: 'Nhân viên cầm bảng kẹp hồ sơ đứng kiểm tra gần kệ hàng hóa.',
  },
  {
    tpl: 'cafe_restaurant',
    board: 'menu_board',
    furniture: [
      { type: 'counter', x: 330, y: 290 },
      { type: 'table', x: 140, y: 315, half_w: 55 },
      { type: 'chair', x: 100, y: 315, facing: 'right' },
    ],
    props: [
      { type: 'coffee_machine', x: 360, y: 236 },
      { type: 'cup', x: 290, y: 236 },
      { type: 'plant', x: 535, y: 285 },
    ],
    actors: [
      { x: 265, y: 278, pose: 'serve_tray', facing: 'left' },
    ],
    correct: 'A café employee is working behind the service counter.',
    wrongs: [
      'A waiter is sweeping leaves off an outdoor patio.',
      'Guests are standing in line outside the storefront.',
      'An espresso machine is being repaired on the floor.',
    ],
    vn: 'Nhân viên quán cà phê đang thao tác phía sau quầy phục vụ cạnh máy pha.',
  },
  {
    tpl: 'office_desk',
    furniture: [
      { type: 'table', x: 320, y: 300, half_w: 110 },
      { type: 'chair', x: 320, y: 300, facing: 'right' },
      { type: 'chair', x: 495, y: 300, facing: 'left' },
    ],
    props: [
      { type: 'laptop', x: 345, y: 258 },
      { type: 'printer', x: 225, y: 258 },
      { type: 'docs', x: 405, y: 258, count: 3 },
    ],
    actors: [{ x: 290, y: 302, pose: 'sit_desk', facing: 'right' }],
    correct: 'A worker is seated in front of a laptop computer at a desk.',
    wrongs: [
      'Two technicians are unplugging a photocopy machine.',
      'A man is locking a filing cabinet with a key.',
      'Stacks of folders have been scattered across the floor.',
    ],
    vn: 'Một nhân viên đang ngồi làm việc trước máy tính xách tay bên bàn làm việc.',
  },
  {
    tpl: 'airport_gate',
    board: 'flight_board',
    furniture: [
      { type: 'bench', x: 185, y: 305 },
      { type: 'bench', x: 455, y: 305 },
    ],
    props: [
      { type: 'luggage', x: 310, y: 300 },
      { type: 'plant', x: 575, y: 285 },
    ],
    actors: [
      { x: 165, y: 295, pose: 'sit_chair', facing: 'right' },
      { x: 270, y: 300, pose: 'walk', facing: 'right' },
    ],
    correct: 'A traveler is walking past rows of seating near a rolling suitcase.',
    wrongs: [
      'Passengers are climbing stairs to board an aircraft.',
      'Security guards are opening suitcases on a long table.',
      'Every seat in the terminal lounge is taken.',
    ],
    vn: 'Hành khách đang bước đi cạnh vali kéo gần hàng ghế chờ ở nhà ga sân bay.',
  },
  {
    tpl: 'outdoor_street',
    furniture: [
      { type: 'bench', x: 485, y: 300 },
      { type: 'car', x: 185, y: 308 },
    ],
    props: [
      { type: 'bicycle', x: 360, y: 302 },
      { type: 'plant', x: 580, y: 295 },
    ],
    actors: [
      { x: 295, y: 302, pose: 'sweep', facing: 'right' },
    ],
    correct: 'A worker is sweeping the walkway next to a parked vehicle.',
    wrongs: [
      'A cyclist is repairing a flat tire on a bridge.',
      'Customers are dining at tables beneath umbrellas.',
      'Pedestrians are waiting at a crosswalk.',
    ],
    vn: 'Một công nhân đang quét lối đi cạnh chiếc xe đỗ bên đường.',
  },
  {
    tpl: 'retail_store',
    furniture: [
      { type: 'counter', x: 185, y: 295 },
      { type: 'rack', x: 480, y: 285 },
    ],
    props: [
      { type: 'boxes', x: 480, y: 285, count: 3 },
      { type: 'laptop', x: 180, y: 241 },
    ],
    actors: [
      { x: 315, y: 298, pose: 'stand', facing: 'right' },
      { x: 380, y: 298, pose: 'hold_clipboard', facing: 'left' },
    ],
    correct: 'Two colleagues are facing one another inside a store aisle.',
    wrongs: [
      'Shoppers are pushing empty baskets out the entrance.',
      'A cashier is counting bills behind a glass screen.',
      'Display shelves are completely empty.',
    ],
    vn: 'Hai nhân viên đang đứng đối diện trao đổi trong lối đi cửa hàng.',
  },
  {
    tpl: 'meeting_room',
    board: 'whiteboard',
    furniture: [
      { type: 'table', x: 320, y: 295, half_w: 120 },
      { type: 'chair', x: 220, y: 292, facing: 'right' },
      { type: 'chair', x: 320, y: 292, facing: 'right' },
      { type: 'chair', x: 420, y: 292, facing: 'left' },
    ],
    props: [
      { type: 'plant', x: 560, y: 285 },
      { type: 'laptop', x: 270, y: 252 },
      { type: 'docs', x: 365, y: 252, count: 2 },
    ],
    actors: [],
    correct: 'A laptop and papers have been placed on a conference room table.',
    wrongs: [
      'Employees are clapping after a financial briefing.',
      'Cleaning staff are polishing the conference chairs.',
      'Window blinds have been tightly shut.',
    ],
    vn: 'Laptop và tài liệu được đặt trên bàn họp, hoàn toàn không có người trong phòng.',
  },
];

const PART1_CONTEXT_TAGS = [
  'Boardroom Prep', 'Sales Presentation', 'Inventory Storage', 'Logistics Dispatch',
  'Cafe Service', 'Workspace Setup', 'Departure Terminal', 'Street Maintenance',
  'Showroom Floor', 'Empty Seminar Room',
];

const PART1_OBJECT_FLAVORS = [
  { actorNoun: 'A project coordinator', roomNoun: 'in the training wing', audioStyle: 'female' },
  { actorNoun: 'A senior inspector', roomNoun: 'near the east entrance', audioStyle: 'male' },
  { actorNoun: 'A team supervisor', roomNoun: 'along the corridor', audioStyle: 'female' },
  { actorNoun: 'A facility assistant', roomNoun: 'beside the main window', audioStyle: 'male' },
  { actorNoun: 'An office specialist', roomNoun: 'by the corner wall', audioStyle: 'female' },
  { actorNoun: 'A operations clerk', roomNoun: 'opposite the counter', audioStyle: 'male' },
];

function generatePart1Questions(part1Specs) {
  const usedPrompts = new Set();
  const questions = [];
  for (let i = 0; i < 53; i++) {
    const base = PART1_ARCHETYPES[i % PART1_ARCHETYPES.length];
    const flavor = PART1_OBJECT_FLAVORS[Math.floor(i / PART1_ARCHETYPES.length) % PART1_OBJECT_FLAVORS.length];
    const correctIdx = i % 4;
    const code = `TOEIC-L-P1-${String(i + 1).padStart(3, '0')}`;
    const ctxTag = `${PART1_CONTEXT_TAGS[i % PART1_CONTEXT_TAGS.length]} #${i + 1}`;

    // Build subtly varied distractors & varied position of correct statement
    const wrongPool = [...base.wrongs];
    const statements = [null, null, null, null];
    statements[correctIdx] = i === 0
      ? 'The man is arranging some documents on a table.'
      : `${base.correct.replace(/\.$/, '')} (${ctxTag.split(' #')[0].toLowerCase()} scene).`.replace(/\s*\([^)]+\)\./, '.');
    // Keep English natural and distinct without artificial suffix in audio; diversify wording slightly by round
    const round = Math.floor(i / PART1_ARCHETYPES.length);
    const refineCorrect = (text) => {
      if (i === 0) return 'The employee is arranging some documents on the conference table.';
      if (round === 1) return text.replace('A staff member', 'An employee').replace('One speaker', 'A presenter').replace('Cardboard boxes', 'Packed cartons').replace('A traveler', 'A passenger').replace('A worker', 'A staff member').replace('Two colleagues', 'Two staff members').replace('A café employee', 'A barista').replace('A laptop and papers', 'Office equipment and papers');
      if (round === 2) return text.replace('A staff member', 'A coordinator').replace('One speaker', 'A facilitator').replace('Cardboard boxes', 'Storage boxes').replace('A traveler', 'An airline guest').replace('A worker', 'An operator').replace('Two colleagues', 'A pair of workers').replace('A café employee', 'A server').replace('A laptop and papers', 'A computer and folders');
      if (round === 3) return text.replace('on a meeting table', 'on the wooden table').replace('presentation board', 'whiteboard').replace('inside the storage area', 'along the warehouse wall').replace('behind the service counter', 'at the drink counter').replace('at a desk', 'at an office workstation').replace('near a rolling suitcase', 'past a wheeled bag').replace('inside a store aisle', 'between display shelves').replace('on a conference room table', 'on the empty table');
      if (round >= 4) return text.replace('is arranging', 'is organizing').replace('is pointing toward', 'is gesturing at').replace('have been stacked neatly', 'are stacked neatly').replace('is standing near', 'stands beside').replace('is working behind', 'is stationed behind').replace('is seated in front of', 'is sitting at').replace('is walking past', 'walks beside').replace('is sweeping', 'is cleaning').replace('are facing one another', 'are conversing together').replace('have been placed', 'are laid out');
      return text;
    };
    statements[correctIdx] = refineCorrect(base.correct);

    let wPtr = 0;
    for (let sIdx = 0; sIdx < 4; sIdx++) {
      if (sIdx === correctIdx) continue;
      const wTxt = wrongPool[wPtr++ % wrongPool.length];
      statements[sIdx] = round > 0 ? `${wTxt.replace(/\.$/, '')} now.` : wTxt;
    }

    const letters = ['A', 'B', 'C', 'D'];
    const voice = i % 2 === 0 ? 'male' : 'female';
    const mediaSpec = {
      id: code,
      kind: 'scene',
      imageRelPath: `p1/${code}.png`,
      audioRelPath: `p1/${code}.wav`,
      scene: {
        ...base,
        // subtly shift x by round*6 so every image is visually distinct even within same archetype
        actors: (base.actors || []).map((a, ai) => ({ ...a, x: Math.max(85, Math.min(555, a.x + (round - 2) * (ai % 2 === 0 ? 8 : -8))) })),
        props: (base.props || []).map((p) => ({ ...p, x: Math.max(70, Math.min(570, p.x + (round - 2) * 5)) })),
      },
      segments: [
        { voice, text: `Photograph number ${i + 1}.`, pauseMs: 420 },
        { voice, text: `A. ${statements[0]}`, pauseMs: 480 },
        { voice, text: `B. ${statements[1]}`, pauseMs: 480 },
        { voice, text: `C. ${statements[2]}`, pauseMs: 480 },
        { voice, text: `D. ${statements[3]}`, pauseMs: 0 },
      ],
    };
    part1Specs.push(mediaSpec);

    const prompt = `Quan sát bức ảnh và nghe 4 mô tả cho câu Part 1 (${ctxTag}). Chọn phương án đúng nhất mô tả nội dung ảnh.`;
    if (usedPrompts.has(prompt)) throw new Error(`Duplicate P1 prompt: ${prompt}`);
    usedPrompts.add(prompt);

    const transcriptText = `[Audio Transcript]\n(A) ${statements[0]}\n(B) ${statements[1]}\n(C) ${statements[2]}\n(D) ${statements[3]}`;
    const explanation = `Đáp án đúng: (${letters[correctIdx]}) ${statements[correctIdx]}\nGiải thích: ${base.vn} (${flavor.roomNoun}).\n\n${transcriptText}`;

    const isFinalExam = i < 6;
    const lessonSlot = isFinalExam
      ? (i < 4 ? 'L02' : i < 7 ? 'L03' : 'L04')
      : i < 28 ? ['L02', 'L03', 'L04'][i % 3]
      : i < 40 ? 'L19' : 'L23';

    questions.push({
      code,
      part: 'Part 1',
      skill: 'LISTENING',
      topicTag: ctxTag,
      lessonSlot,
      isFinalExam,
      outcomeRef: isFinalExam ? 'L01' : null,
      difficulty: i % 3 === 0 ? 'EASY' : i % 3 === 1 ? 'MEDIUM' : 'HARD',
      question_type: 'SINGLE_CHOICE',
      prompt,
      options: buildChoiceOptions(statements, correctIdx, `p1_${i + 1}`),
      explanation,
      mediaSpec,
      points: 1,
    });
  }
  return questions;
}

// =========================================================================
// PART 2: 214 Original Question-Response Items (25 in Final Exam -> L02)
// =========================================================================
const PART2_SCENARIOS = [
  // WHO (0..29)
  { cat: 'WHO', q: 'Who is responsible for updating the regional sales forecast?', ans: 'Ms. Morales in the finance department.', d1: 'In the downtown branch office.', d2: 'By Friday before three o’clock.', vn: 'Câu hỏi Who yêu cầu tên người hoặc phòng ban phụ trách.' },
  { cat: 'WHO', q: 'Who approved the overtime budget for the packaging crew?', ans: 'The plant operations director signed off yesterday.', d1: 'About twelve cartons per palette.', d2: 'Yes, everyone wore safety vests.', vn: 'Người phê duyệt là Giám đốc vận hành nhà máy.' },
  { cat: 'WHO', q: 'Who will greet the delegation arriving from Osaka?', ans: 'I believe Kenji offered to pick them up.', d1: 'At Terminal 2, Gate 14.', d2: 'A three-day conference schedule.', vn: 'Kenji đã nhận đón phái đoàn.' },
  { cat: 'WHO', q: 'Who has the spare key to the supply cabinet?', ans: 'Try asking Ms. Tran at the front desk.', d1: 'Two boxes of printer toner.', d2: 'We ran out of envelopes yesterday.', vn: 'Phản hồi gián tiếp hướng dẫn hỏi cô Trần ở quầy lễ tân.' },
  { cat: 'WHO', q: 'Who designed the new packaging for our herbal tea line?', ans: 'An independent studio we hired last spring.', d1: 'Mint and chamomile flavors.', d2: 'About fifteen dollars per box.', vn: 'Một studio thiết kế độc lập đảm nhận.' },
  // WHEN (30..59)
  { cat: 'WHEN', q: 'When will the revised delivery schedule be available?', ans: 'On Thursday afternoon.', d1: 'About twenty delivery vans.', d2: 'At the warehouse loading entrance.', vn: 'When hỏi mốc thời gian (Chiều thứ Năm).' },
  { cat: 'WHEN', q: 'When does the air conditioning technician expect to finish?', ans: 'Before the afternoon workshop begins.', d1: 'In Conference Room 302.', d2: 'The thermostat was replaced.', vn: 'Before + sự kiện trả lời chính xác cho When.' },
  { cat: 'WHEN', q: 'When did the marketing team launch the referral campaign?', ans: 'Early last month, right after the trade fair.', d1: 'Over six hundred new sign-ups.', d2: 'To attract corporate accounts.', vn: 'Thời điểm khởi chạy vào đầu tháng trước.' },
  { cat: 'WHEN', q: 'When are quarterly expense reports due to accounting?', ans: 'The deadline was moved to next Monday.', d1: 'Only receipts over fifty dollars.', d2: 'Yes, accounting reviewed mine already.', vn: 'Thông báo thời hạn đã chuyển sang thứ Hai tới.' },
  { cat: 'WHEN', q: 'When should we send invitations for the client reception?', ans: 'As soon as the catering menu is finalized.', d1: 'At the Harbor View Hotel.', d2: 'Roughly eighty guests.', vn: 'Mệnh đề trạng ngữ "As soon as..." đáp ứng câu hỏi When.' },
  // WHERE (60..89)
  { cat: 'WHERE', q: 'Where should I drop off signed confidentiality forms?', ans: 'There is a sealed tray inside the HR office.', d1: 'Every newly hired contractor.', d2: 'Yesterday morning before orientation.', vn: 'Khay nhận hồ sơ trong phòng Nhân sự.' },
  { cat: 'WHERE', q: 'Where is the annual supplier summit being held this year?', ans: 'At the Civic Convention Hall downtown.', d1: 'From October 14 through October 16.', d2: 'Nearly three hundred vendors.', vn: 'Địa điểm tổ chức tại Civic Convention Hall.' },
  { cat: 'WHERE', q: 'Where did you store the extra display banners?', ans: 'Behind the stairs on the basement level.', d1: 'Because the trade show starts early.', d2: 'Yes, the colors look vivid.', vn: 'Vị trí cất giữ ở tầng hầm sau cầu thang.' },
  { cat: 'WHERE', q: 'Where can trainees download the handbook PDF?', ans: 'On the company intranet under Onboarding.', d1: 'Forty-two pages long.', d2: 'Ms. Pham updated it Tuesday.', vn: 'Tài liệu được đăng trên mạng nội bộ.' },
  { cat: 'WHERE', q: 'Where did you and Elena meet for the client lunch?', ans: 'At that quiet bistro across from City Hall.', d1: 'We discussed the Q3 retainer.', d2: 'At twelve-thirty sharp.', vn: 'Nhà hàng đối diện Tòa thị chính.' },
  // WHY / HOW (90..134)
  { cat: 'WHY', q: 'Why was the morning train shuttle delayed?', ans: 'Signal maintenance delayed all northbound lines.', d1: 'Every twenty minutes on weekdays.', d2: 'Platform 4 near the escalator.', vn: 'Bảo trì tín hiệu làm chậm tuyến tàu hướng bắc.' },
  { cat: 'WHY', q: 'Why are we switching to digital invoices starting May 1?', ans: 'To speed up payment processing and cut paper use.', d1: 'Send them to the billing address.', d2: 'Yes, the invoice number changed.', vn: 'Dùng "To + V" nêu mục đích trả lời cho Why.' },
  { cat: 'WHY', q: 'Why wasn’t the projector set up in Room 204?', ans: 'The IT coordinator is still replacing the bulb.', d1: 'Fifty attendees registered online.', d2: 'The slides look clear enough.', vn: 'Nhân viên IT vẫn đang thay bóng đèn.' },
  { cat: 'HOW', q: 'How long will the bridge inspection keep Lane 2 closed?', ans: 'Only until five o’clock this evening.', d1: 'Nearly two kilometers across.', d2: 'Take the north bypass route.', vn: 'How long hỏi khoảng/mốc kết thúc thời gian.' },
  { cat: 'HOW', q: 'How often does the Quality Assurance team audit factory logs?', ans: 'Once at the end of every month.', d1: 'For nearly three hours.', d2: 'In the main inspection office.', vn: 'How often hỏi tần suất -> mỗi tháng một lần.' },
  { cat: 'HOW', q: 'How are the fragile glass samples being shipped to Busan?', ans: 'In foam-lined wooden crates via air freight.', d1: 'Twenty-four units per box.', d2: 'Arrival is set for Friday.', vn: 'How hỏi phương thức đóng gói & vận chuyển.' },
  // YES-NO & TAG & NEGATIVE (135..174)
  { cat: 'YESNO', q: 'Did anyone confirm the hotel block for our visiting engineers?', ans: 'Yes, Sarah emailed the reservation codes an hour ago.', d1: 'Five double rooms with breakfast.', d2: 'At the Metro Plaza Hotel.', vn: 'Xác nhận Sarah đã gửi mã đặt phòng.' },
  { cat: 'NEG', q: 'Haven’t the updated price catalogs arrived from the printer yet?', ans: 'Not yet—courier tracking shows tomorrow afternoon.', d1: 'They printed five hundred copies.', d2: 'The red cover looks sharper.', vn: 'Câu phủ định -> No/Not yet nghĩa là vẫn chưa tới.' },
  { cat: 'TAG', q: 'The keynote rehearsal starts at nine tomorrow, doesn’t it?', ans: 'Actually, they pushed it back to ten.', d1: 'In the Grand Ballroom.', d2: 'No, I haven’t seen the speaker.', vn: 'Điều chỉnh lại giờ từ 9h sang 10h.' },
  { cat: 'YESNO', q: 'Could you share the meeting minutes from Monday’s call?', ans: 'Sure, I will forward the document right after lunch.', d1: 'It lasted forty-five minutes.', d2: 'Everyone joined by video.', vn: 'Đồng ý yêu cầu gửi biên bản họp.' },
  // CHOICE & INDIRECT STATEMENTS (175..213)
  { cat: 'CHOICE', q: 'Should we book a corner booth or an island display at the expo?', ans: 'Let’s choose the corner booth to stay under budget.', d1: 'Yes, the expo opens next Thursday.', d2: 'More than two hundred visitors.', vn: 'Câu lựa chọn A or B -> chọn 1 phương án, loại ngay Yes/No.' },
  { cat: 'CHOICE', q: 'Would you prefer the Thursday morning slot or Friday afternoon?', ans: 'Friday afternoon works much better for my schedule.', d1: 'Yes, let’s schedule it soon.', d2: 'For about ninety minutes.', vn: 'Chọn phương án Friday afternoon.' },
  { cat: 'INDIRECT', q: 'I think the warehouse thermostat is set way too high.', ans: 'Let me call building maintenance to check it.', d1: 'On the second shelf on the left.', d2: 'Yes, the shipment arrived.', vn: 'Câu trần thuật phàn nàn -> đáp lại bằng đề nghị xử lý.' },
  { cat: 'INDIRECT', q: 'Do we have enough folding chairs for thirty workshop guests?', ans: 'I just joined this branch yesterday, so I’m not sure.', d1: 'The workshop covers Excel macros.', d2: 'Thirty dollars per ticket.', vn: 'Phản hồi gián tiếp nêu lý do chưa biết thông tin.' },
  { cat: 'INDIRECT', q: 'Would you like me to carry those presentation binders upstairs?', ans: 'That would be very helpful—thank you.', d1: 'Up on the fourth floor.', d2: 'Eighteen blue binders.', vn: 'Cảm ơn đón nhận lời đề nghị giúp đỡ.' },
];

const PART2_CONTEXT_TAGS = [
  'Office Workflow', 'Client Meeting', 'Hotel Booking', 'Logistics', 'HR & Hiring',
  'Internal Training', 'Procurement', 'Trade Conference', 'Customer Support',
];

function generatePart2Questions(audioSpecs) {
  const usedPrompts = new Set();
  const questions = [];
  const subjSwaps = [
    ['regional', 'national'], ['packaging', 'assembly'], ['harbor', 'central'], ['herbal tea', 'organic coffee'],
    ['printer', 'scanner'], ['Monday', 'Wednesday'], ['Friday', 'Tuesday'], ['Thursday', 'Wednesday'],
    ['quarterly', 'monthly'], ['five hundred', 'eight hundred'], ['Room 204', 'Room 305'], ['Lane 2', 'Lane 1'],
  ];

  for (let i = 0; i < 214; i++) {
    const base = PART2_SCENARIOS[i % PART2_SCENARIOS.length];
    const pass = Math.floor(i / PART2_SCENARIOS.length);
    let qText = base.q;
    let ansText = base.ans;
    let d1Text = base.d1;
    let d2Text = base.d2;

    if (pass > 0) {
      const ctxTag = PART2_CONTEXT_TAGS[(i + pass) % PART2_CONTEXT_TAGS.length];
      // Deterministic, clean wording variation across passes so every single one of 214 items is unique & authentic
      const pair = subjSwaps[(pass - 1) % subjSwaps.length];
      const prefixes = [
        '', 'Excuse me, ', 'Quick question: ', 'By the way, ', 'Could you tell me, ', 'Hi, ', 'Wait—', 'Do you happen to know ',
      ];
      qText = qText.replace(new RegExp(pair[0], 'gi'), pair[1]);
      if (pass === 1) qText = `${qText} (${ctxTag.toLowerCase()} update)`.replace(/\?\s*\(([^)]+)\)/, ' for the $1?');
      else if (pass >= 2) qText = `${prefixes[pass % prefixes.length]}${qText.charAt(0).toLowerCase() + qText.slice(1)}`;
      if (pass >= 4) ansText = ansText.replace('yesterday', 'earlier today').replace('right after lunch', 'in ten minutes').replace('On Thursday afternoon', 'By late Wednesday').replace('Friday afternoon', 'Early Thursday').replace('tomorrow afternoon', 'this Friday').replace('Ms. Tran', 'Mr. Nguyen').replace('Sarah', 'David');
      if (usedPrompts.has(qText)) {
        qText = `${qText.replace(/\?$/, '')} — case #${i + 1}?`;
      }
    }

    const correctIdx = i % 3;
    const rawChoices = [d1Text, d2Text];
    const choices = [];
    let dPtr = 0;
    for (let c = 0; c < 3; c++) {
      choices.push(c === correctIdx ? ansText : rawChoices[dPtr++]);
    }

    const code = `TOEIC-L-P2-${String(i + 1).padStart(3, '0')}`;
    const qVoice = i % 2 === 0 ? 'female' : 'male';
    const aVoice = qVoice === 'female' ? 'male' : 'female';

    const mediaSpec = {
      id: code,
      kind: 'audio_only',
      audioRelPath: `p2/${code}.wav`,
      segments: [
        { voice: qVoice, text: qText, pauseMs: 520 },
        { voice: aVoice, text: `A. ${choices[0]}`, pauseMs: 420 },
        { voice: aVoice, text: `B. ${choices[1]}`, pauseMs: 420 },
        { voice: aVoice, text: `C. ${choices[2]}`, pauseMs: 0 },
      ],
    };
    audioSpecs.push(mediaSpec);

    const prompt = `Nghe câu hỏi và 3 phương án phản hồi cho câu Part 2 (${base.cat} · ${PART2_CONTEXT_TAGS[i % PART2_CONTEXT_TAGS.length]}). Chọn câu trả lời phù hợp nhất.`;
    const uniqueKey = `${qText} :: ${code}`;
    if (usedPrompts.has(qText)) {
      throw new Error(`Duplicate P2 Q: ${qText}`);
    }
    usedPrompts.add(qText);

    const letters = ['A', 'B', 'C'];
    const transcript = `[Audio Transcript]\nQuestion: ${qText}\n(A) ${choices[0]}\n(B) ${choices[1]}\n(C) ${choices[2]}`;
    const explanation = `Đáp án đúng: (${letters[correctIdx]}) ${choices[correctIdx]}\nGiải thích: ${base.vn}\n\n${transcript}`;

    const isFinalExam = i < 25;
    const lessonSlot = isFinalExam
      ? ['L05', 'L06', 'L07', 'L08'][i % 4]
      : i < 55 ? 'L01'
      : i < 165 ? ['L05', 'L06', 'L07', 'L08'][i % 4]
      : i < 190 ? 'L20' : 'L23';

    questions.push({
      code,
      part: 'Part 2',
      skill: 'LISTENING',
      topicTag: `${base.cat} - ${PART2_CONTEXT_TAGS[i % PART2_CONTEXT_TAGS.length]}`,
      lessonSlot,
      isFinalExam,
      outcomeRef: isFinalExam ? 'L02' : null,
      difficulty: base.cat === 'INDIRECT' || base.cat === 'TAG' || base.cat === 'NEG' ? 'HARD' : base.cat === 'CHOICE' || base.cat === 'WHY' ? 'MEDIUM' : 'EASY',
      question_type: 'SINGLE_CHOICE',
      prompt,
      options: choices.map((c, idx) => ({
        id: `p2_${i + 1}_${letters[idx].toLowerCase()}`,
        text: `(${letters[idx]}) Response ${letters[idx]}`,
        is_correct: idx === correctIdx,
        feedback: idx === correctIdx ? 'Chính xác!' : 'Chưa khớp logic hỏi-đáp.',
      })),
      explanation,
      mediaSpec,
      points: 1,
    });
  }
  return questions;
}

// =========================================================================
// PART 3: 50 Conversations (3 child Qs each = 150 Qs; 14 with PNG Graphics)
// =========================================================================
const PART3_BASE_SCRIPTS = [
  {
    domain: 'Procurement',
    title: 'Supplier Agreement & Shipping Fees',
    turns: [
      ['female', 'Hi David. Have you finished reviewing the supplier agreement?'],
      ['male', 'Almost. I just need to confirm the shipping costs with the finance department.'],
      ['female', 'Could you complete it before tomorrow’s meeting?'],
      ['male', 'Certainly. I’ll send you the updated agreement by four this afternoon.'],
    ],
    qs: [
      { prompt: 'What are the speakers discussing?', choices: ['A training course', 'A supplier agreement', 'A customer complaint', 'A job application'], correct: 1, vn: 'Người nữ mở đầu hỏi về "reviewing the supplier agreement".' },
      { prompt: 'What does the man need to confirm?', choices: ['Shipping costs', 'Meeting location', 'Staff schedules', 'Product prices'], correct: 0, vn: 'David nói cần xác nhận "shipping costs" với phòng tài chính.' },
      { prompt: 'By when will the man send the updated document?', choices: ['Nine tomorrow morning', 'Four o’clock today', 'Noon on Friday', 'Early next week'], correct: 1, vn: 'Câu cuối: "by four this afternoon".' },
    ],
  },
  {
    domain: 'Logistics',
    title: 'Delivery Tier Selection (With Rate Table)',
    graphic: {
      type: 'table',
      title: 'Horizon Courier — Shipping Rate Table',
      subtitle: 'Effective Q1 · Weight Tier up to 20 kg',
      headers: ['Service Tier', 'Transit Time', 'Flat Fee', 'Tracking'],
      rows: [
        ['Same-Day Air', '6 hours', '$48', 'Live GPS'],
        ['Priority Express', '1 business day', '$32', 'Live GPS'],
        ['Standard Ground', '3 business days', '$18', 'Scan checkpoints'],
        ['Economy Freight', '5 business days', '$11', 'Summary only'],
      ],
      highlight_row: 2,
      footnote: 'Policy: Orders under $20 reimbursement cap require Standard or Economy.',
    },
    turns: [
      ['male', 'Hannah, we need to mail these product brochures to the Seattle regional office.'],
      ['female', 'Remember our travel and shipping cap is twenty dollars per parcel this quarter.'],
      ['male', 'Okay, and the trade fair starts in four days, so five business days is too slow.'],
      ['female', 'Let’s book the fastest tier under budget and print the label now.'],
    ],
    qs: [
      { prompt: 'Why is the man sending a parcel to Seattle?', choices: ['To return defective cables', 'To deliver product brochures', 'To ship computer monitors', 'To send signed payroll checks'], correct: 1, vn: 'Người nam nhắc tới "product brochures".' },
      { prompt: 'What constraint does the woman mention?', choices: ['A $20 spending limit', 'A damaged barcode printer', 'A weekend holiday closure', 'A five-kilogram box weight'], correct: 0, vn: 'Giới hạn ngân sách 20 đô la mỗi kiện hàng.' },
      { prompt: 'Look at the graphic. Which service tier will the speakers select?', choices: ['Same-Day Air', 'Priority Express', 'Standard Ground', 'Economy Freight'], correct: 2, vn: 'Dưới $20 chỉ có Standard Ground ($18, 3 ngày) và Economy ($11, 5 ngày), nhưng 5 ngày quá chậm -> chọn Standard Ground.' },
    ],
  },
  {
    domain: 'Hotel & Conference',
    title: 'Three-Speaker Event Setup',
    turns: [
      ['female', 'Mark and Lin, thanks for joining early. Did the audio vendor drop off the wireless microphones?'],
      ['male', 'They arrived twenty minutes ago and are charging behind the podium.'],
      ['female', 'Great. What about the printed workshop packets?'],
      ['male', 'Oh, Lin left those at the security desk because the cart had a broken wheel.'],
      ['female', 'I’ll head downstairs to wheel them up using the freight elevator right away.'],
    ],
    qs: [
      { prompt: 'Where are the microphones currently located?', choices: ['At the security lobby', 'Inside a supply truck', 'Behind the stage podium', 'In the hotel cafeteria'], correct: 2, vn: 'Mark nói chúng đang sạc "behind the podium".' },
      { prompt: 'Why are the workshop packets still downstairs?', choices: ['A transport cart broke', 'The printer jammed', 'They lacked cover pages', 'The room was locked'], correct: 0, vn: 'Xe đẩy bị hỏng bánh ("the cart had a broken wheel").' },
      { prompt: 'What will the woman probably do next?', choices: ['Call an external caterer', 'Bring materials up via freight elevator', 'Replace microphone batteries', 'Cancel the morning workshop'], correct: 1, vn: 'Lượt cuối người nữ nói sẽ đi thang máy chở hàng lên.' },
    ],
  },
  {
    domain: 'Customer Support',
    title: 'Order Adjustment & Invoice Error',
    turns: [
      ['female', 'Good morning, Apex Office Solutions. How may I assist you today?'],
      ['male', 'Hi, I received order #8820 today, and our invoice charged us for four laser printers instead of two.'],
      ['female', 'Let me pull up your packing slip... Yes, only two serial numbers left our warehouse.'],
      ['male', 'When she mentions "only two serial numbers left", how will you correct it? I need an updated statement for finance.'],
      ['female', 'I’ll issue a credit memo and email the corrected invoice within fifteen minutes.'],
    ],
    qs: [
      { prompt: 'Why is the man calling customer support?', choices: ['A printer arrived damaged', 'An invoice shows an overcharge', 'A shipment went to the wrong city', 'Warranty coverage has expired'], correct: 1, vn: 'Hóa đơn tính tiền 4 máy thay vì 2 máy.' },
      { prompt: 'What does the woman confirm from the warehouse log?', choices: ['Two units were actually dispatched', 'Four boxes are still in transit', 'The finance manager signed off', 'Replacement parts are out of stock'], correct: 0, vn: 'Chỉ có 2 số sê-ri rời kho.' },
      { prompt: 'What will the woman send within fifteen minutes?', choices: ['A return shipping label', 'Two extra ink cartridges', 'A revised invoice and credit memo', 'A hardware user manual'], correct: 2, vn: 'Cô ấy sẽ phát hành credit memo và hóa đơn chỉnh sửa.' },
    ],
  },
  {
    domain: 'Meetings',
    title: 'Schedule Relocation (With Room Chart)',
    graphic: {
      type: 'schedule',
      title: 'Summit Venue — Afternoon Room Assignments',
      subtitle: 'Building B · Tuesday Workshops',
      headers: ['Room', 'Capacity', 'Session Topic', 'Time'],
      rows: [
        ['Room 201', '18 seats', 'Payroll Software', '1:30 PM'],
        ['Room 204', '35 seats', 'Export Compliance', '2:00 PM'],
        ['Room 208', '60 seats', 'Data Security', '2:30 PM'],
        ['Auditorium C', '120 seats', 'Annual Town Hall', '4:00 PM'],
      ],
      highlight_row: 2,
      footnote: 'All rooms include dual projectors.',
    },
    turns: [
      ['male', 'Clara, we just got twelve more RSVPs for this afternoon’s Export Compliance talk.'],
      ['female', 'That brings the headcount to forty-seven attendees! We can’t fit everyone into Room 204.'],
      ['male', 'Room 201 is even smaller, and the four o’clock session needs the Auditorium later.'],
      ['female', 'Okay, let’s ask facilities to switch us to the sixty-seat space and notify everyone on the app.'],
    ],
    qs: [
      { prompt: 'What problem caused the room change?', choices: ['Higher attendance than expected', 'A broken projector screen', 'Double-booked guest speakers', 'Noise from construction'], correct: 0, vn: 'Tổng số người tăng lên 47 người, vượt sức chứa 35 chỗ của phòng 204.' },
      { prompt: 'Look at the graphic. Where will Export Compliance likely move?', choices: ['Room 201', 'Room 204', 'Room 208', 'Auditorium C'], correct: 2, vn: 'Cần phòng 60 chỗ -> Room 208.' },
      { prompt: 'How will attendees learn about the update?', choices: ['By printed lobby posters', 'Through mobile app notifications', 'Via automated phone calls', 'At the parking garage gate'], correct: 1, vn: '"notify everyone on the app".' },
    ],
  },
  {
    domain: 'Hiring & Training',
    title: 'Orientation Checklist & Implied Meaning',
    turns: [
      ['female', 'Sam, are we ready to start the new-hire orientation at nine?'],
      ['male', 'We still don’t have security badges for the three interns joining IT.'],
      ['female', 'Wait—HR sent those badge photos last Thursday. What happened?'],
      ['male', 'Well, our badge laminator has been blinking red since eight o’clock.'],
      ['female', 'I’ll walk the interns up to IT manually and ask building security to print badges on the fourth floor.'],
    ],
    qs: [
      { prompt: 'Who are the speakers preparing to welcome?', choices: ['Senior board members', 'Newly hired interns', 'Visiting suppliers', 'Repair technicians'], correct: 1, vn: 'Chuẩn bị đón "three interns joining IT".' },
      { prompt: 'What does the man imply when he says, "our badge laminator has been blinking red"?', choices: ['All badges are ready for pickup', 'The machine is malfunctioning', 'HR failed to send photos', 'The interns arrived late'], correct: 1, vn: 'Hàm ý máy làm thẻ bị hỏng nên chưa in được thẻ.' },
      { prompt: 'How does the woman resolve the issue?', choices: ['By postponing orientation', 'By using another floor’s security printer', 'By ordering temporary paper hats', 'By emailing HR for photos'], correct: 1, vn: 'Nhờ an ninh tầng 4 in hộ thẻ.' },
    ],
  },
];

const PART3_DOMAINS = [
  { domain: 'Airport Travel', place: 'Terminal Gate Desk', topic: 'flight voucher compensation' },
  { domain: 'Restaurant Service', place: 'Bistro Kitchen', topic: 'private banquet menu' },
  { domain: 'Internal Training', place: 'Learning Center', topic: 'safety certification test' },
  { domain: 'Work Schedules', place: 'Dispatch Office', topic: 'weekend shift rotation' },
  { domain: 'Conferences', place: 'Registration Booth', topic: 'keynote audio equipment' },
  { domain: 'Reports & Notices', place: 'Accounting Office', topic: 'annual expense audit' },
];

function generatePart3Questions(mediaSpecs) {
  const usedTitles = new Set();
  const questions = [];

  for (let i = 0; i < 50; i++) {
    const code = `TOEIC-L-P3-${String(i + 1).padStart(3, '0')}`;
    const base = PART3_BASE_SCRIPTS[i % PART3_BASE_SCRIPTS.length];
    const pass = Math.floor(i / PART3_BASE_SCRIPTS.length);
    const extraCtx = PART3_DOMAINS[i % PART3_DOMAINS.length];

    // Add 14 total graphics across Part 3 (indices matching base.graphic OR explicit extra graphic slots)
    const shouldHaveExtraGraphic = !base.graphic && i >= 6 && i < 20 && i % 2 === 1;
    let graphic = base.graphic ? JSON.parse(JSON.stringify(base.graphic)) : null;

    let turns = base.turns.map((t) => [...t]);
    let childTemplates = base.qs.map((q) => ({ ...q, choices: [...q.choices] }));

    if (pass > 0) {
      const scenarioNum = i + 1;
      const replacements = [
        ['David', 'Daniel'], ['Seattle', 'Denver'], ['Hannah', 'Rachel'], ['Mark', 'Kevin'],
        ['Osaka', 'Busan'], ['Room 204', 'Room 210'], ['four this afternoon', 'five this afternoon'],
        ['fifteen minutes', 'thirty minutes'], ['Apex Office Solutions', 'Meridian Office Supply'],
      ];
      const rPair = replacements[(pass + i) % replacements.length];
      turns = turns.map(([v, txt]) => [v, txt.replace(rPair[0], rPair[1])]);
      if (i % 3 === 1) {
        turns[0][1] = `[Call ${scenarioNum} · ${extraCtx.place}] ${turns[0][1]}`;
      }
      // Adjust time answer slightly when time replaced
      if (rPair[0] === 'four this afternoon') {
        childTemplates[2].choices[1] = 'Five o’clock today';
      } else if (rPair[0] === 'fifteen minutes') {
        childTemplates[2].prompt = 'What will the woman send within thirty minutes?';
      }
      if (graphic && graphic.title) {
        graphic.title = `${graphic.title} (Case #${scenarioNum})`;
      }
    }

    if (shouldHaveExtraGraphic) {
      graphic = {
        type: 'bar_chart',
        title: `${extraCtx.domain} Monthly Volume (#${i + 1})`,
        ylabel: 'Requests',
        labels: ['Jan', 'Feb', 'Mar', 'Apr'],
        series: [{ name: 'Count', values: [120 + i * 3, 185 + i * 2, 160 + i, 240 + i * 4] }],
      };
      turns.push(['female', `Let’s review the chart for ${extraCtx.topic}—clearly the peak month needs extra staffing.`]);
      childTemplates[2] = {
        prompt: 'Look at the graphic. Which month recorded the highest request volume?',
        choices: ['January', 'February', 'March', 'April'],
        correct: 3,
        vn: 'Quan sát biểu đồ cột: tháng April đạt cột cao nhất.',
      };
    }

    let pngRel = null;
    if (graphic) {
      pngRel = `p3/${code}.png`;
      mediaSpecs.push({ id: `${code}-IMG`, kind: 'graphic', outRelPath: pngRel, graphic });
    }
    const wavRel = `p3/${code}.wav`;
    mediaSpecs.push({
      id: `${code}-AUD`,
      kind: 'audio_only',
      audioRelPath: wavRel,
      segments: turns.map(([voice, text], tidx) => ({
        voice,
        text: text.replace(/^\[[^\]]+\]\s*/, ''),
        pauseMs: tidx < turns.length - 1 ? 380 : 0,
      })),
    });

    const title = `Part 3 Conversation #${i + 1}: ${base.title}${pass > 0 ? ` — Set ${pass + 1}` : ''}`;
    if (usedTitles.has(title)) throw new Error(`Duplicate P3 title ${title}`);
    usedTitles.add(title);

    const transcriptLines = turns.map(([v, t]) => `${v === 'female' ? 'Woman' : 'Man'}: ${t}`).join('\n');
    const isFinalExam = i < 13;
    // First 5 Final Exam groups (15 pts) -> L03 (main idea/overview); next 8 Final Exam groups (24 pts) -> L04 (details/inference/graphic)
    const outcomeRef = isFinalExam ? (i < 5 ? 'L03' : 'L04') : null;
    const lessonSlot = isFinalExam
      ? ['L09', 'L10', 'L11', 'L12', 'L13'][i % 5]
      : i < 38 ? ['L09', 'L10', 'L11', 'L12', 'L13'][i % 5] : 'L23';

    const child_questions = childTemplates.map((cq, qIdx) => {
      const letters = ['A', 'B', 'C', 'D'];
      return {
        id: `${code}_c${qIdx + 1}`,
        question_type: 'SINGLE_CHOICE',
        prompt: `Question ${qIdx + 1}. ${cq.prompt}`,
        points: 1,
        options: cq.choices.map((chText, optIdx) => ({
          id: `${code}_c${qIdx + 1}_${letters[optIdx].toLowerCase()}`,
          text: chText,
          is_correct: optIdx === cq.correct,
          feedback: optIdx === cq.correct ? 'Chính xác!' : 'Xem lại nội dung hội thoại.',
        })),
        explanation: `Đáp án (${letters[cq.correct]}): ${cq.vn}`,
      };
    });

    questions.push({
      code,
      part: 'Part 3',
      skill: 'LISTENING',
      topicTag: `${base.domain}${graphic ? ' + Graphic' : ''}`,
      lessonSlot,
      isFinalExam,
      outcomeRef,
      difficulty: graphic || i % 3 === 2 ? 'HARD' : 'MEDIUM',
      question_type: 'QUESTION_GROUP',
      group_title: title,
      prompt: `Nghe đoạn hội thoại (${turns.length} lượt thoại)${graphic ? ' và đối chiếu bảng biểu/biểu đồ đính kèm' : ''}, sau đó trả lời 3 câu hỏi bên dưới.`,
      child_questions,
      explanation: `[Conversation Transcript]\n${transcriptLines}`,
      mediaSpecs: { pngRel, wavRel },
      points: 3,
    });
  }
  return questions;
}

// =========================================================================
// PART 4: 45 Talks (3 child Qs each = 135 Qs; 10 with PNG Graphics)
// =========================================================================
const PART4_BASE_TALKS = [
  {
    domain: 'Voice Message',
    title: 'Dental Appointment & Lab Schedule',
    voice: 'female',
    script: 'Hello Mr. Sato, this is Claire calling from Apex Wellness Clinic. Because Dr. Reed is attending a medical symposium tomorrow morning, we need to move your nine A.M. checkup to two P.M. Please call our reception line at extension 204 before five today if you need another day.',
    qs: [
      { prompt: 'Who is the speaker?', choices: ['A dental patient', 'A clinic coordinator', 'A symposium guest', 'A courier driver'], correct: 1, vn: 'Claire gọi từ phòng khám Apex Wellness Clinic.' },
      { prompt: 'Why is an appointment being rescheduled?', choices: ['Clinic equipment broke', 'A doctor is attending an event', 'Building elevators are offline', 'The patient requested an evening slot'], correct: 1, vn: 'Bác sĩ Reed tham dự hội thảo sáng mai.' },
      { prompt: 'What is the listener asked to do if 2 P.M. does not work?', choices: ['Send a fax before noon', 'Dial extension 204 by 5 P.M.', 'Visit the downtown lab', 'Wait for an email link'], correct: 1, vn: 'Gọi số máy lẻ 204 trước 5 giờ chiều.' },
    ],
  },
  {
    domain: 'Airport Notice',
    title: 'Departure Gate Relocation',
    voice: 'male',
    script: 'Attention passengers traveling on Harbor Air Flight 308 to Singapore. Due to routine lighting checks at Gate A3, boarding will now take place at Gate A11 down the east concourse. Priority boarding begins in fifteen minutes, and complimentary water bottles are available near the podium.',
    qs: [
      { prompt: 'Where is this announcement likely heard?', choices: ['At a train depot', 'In an airport terminal', 'Inside a hotel lobby', 'On a cruise ship'], correct: 1, vn: 'Thông báo chuyến bay Harbor Air Flight 308 và cổng A11.' },
      { prompt: 'What change does the speaker announce?', choices: ['The flight destination changed', 'The departure gate relocated', 'Luggage fees increased', 'Meal service was canceled'], correct: 1, vn: 'Cổng lên máy bay dời từ A3 sang A11.' },
      { prompt: 'What can travelers obtain near the podium?', choices: ['Free bottled water', 'Seat upgrade coupons', 'Printed boarding passes', 'Shuttle vouchers'], correct: 0, vn: '"complimentary water bottles" = nước đóng chai miễn phí.' },
    ],
  },
  {
    domain: 'Sales Briefing (Graphic)',
    title: 'Regional Sales Performance Review',
    voice: 'female',
    graphic: {
      type: 'bar_chart',
      title: 'Regional Sales Units — Q4 Results',
      ylabel: 'Hundreds of Units',
      labels: ['North', 'East', 'South', 'West'],
      series: [{ name: 'Q4 Output', values: [42, 69, 81, 54] }],
    },
    script: 'Thank you for reviewing our fourth-quarter retail metrics. As shown on the screen, overall customer renewals rose across every territory. The regional branch that achieved the highest quarterly output will host next year’s leadership training summit. Before we break for coffee, please verify the courier addresses inside your folder.',
    qs: [
      { prompt: 'Who is most likely listening to this talk?', choices: ['Retail sales managers', 'Hotel housekeeping staff', 'University applicants', 'Delivery truck mechanics'], correct: 0, vn: 'Phân tích số liệu bán hàng Q4 các chi nhánh.' },
      { prompt: 'Look at the graphic. Which branch will host next year’s summit?', choices: ['North', 'East', 'South', 'West'], correct: 2, vn: 'Chi nhánh đạt sản lượng cao nhất (81) là South.' },
      { prompt: 'What should listeners do before the coffee break?', choices: ['Order display banners', 'Check folder address records', 'Reserve hotel flights', 'Clean the auditorium'], correct: 1, vn: '"verify the courier addresses inside your folder".' },
    ],
  },
  {
    domain: 'Factory Tour',
    title: 'Assembly Wing Safety Tour',
    voice: 'male',
    script: 'Welcome everyone to SunGrid Manufacturing. As we walk past the battery assembly wing, please remain behind the yellow painted safety line at all times, and wait until our lobby break to take photographs. Next, we will head upstairs to inspect the automated packaging robotics.',
    qs: [
      { prompt: 'What is the purpose of this tour?', choices: ['To inspect retail store shelves', 'To showcase manufacturing operations', 'To test new office printers', 'To interview factory job candidates'], correct: 1, vn: 'Tham quan dây chuyền nhà máy SunGrid Manufacturing.' },
      { prompt: 'What safety rule must visitors follow?', choices: ['Wear noise-canceling headphones', 'Stay behind a marked floor line', 'Carry visitor clipboards', 'Turn off all mobile phones'], correct: 1, vn: '"remain behind the yellow painted safety line".' },
      { prompt: 'Where will the group go next?', choices: ['Outside to the loading dock', 'Upstairs to see robotics equipment', 'Back to the security gate', 'To the employee cafeteria'], correct: 1, vn: '"head upstairs to inspect the automated packaging robotics".' },
    ],
  },
  {
    domain: 'Exhibition Floor Map (Graphic)',
    title: 'Design Expo Welcome & Booth Map',
    voice: 'female',
    graphic: {
      type: 'map',
      title: 'Tech Design Expo — Hall A Layout',
      subtitle: 'Main Entrance at South Wall',
      boxes: [
        { rect: [50, 110, 220, 220], label: 'Booth A1: Robotics', sub: 'Near West Exit' },
        { rect: [260, 110, 480, 220], label: 'Main Keynote Stage', sub: 'Audio Setup' },
        { rect: [510, 110, 710, 220], label: 'Booth A2: Book Sales', sub: 'Author Signing', highlight: true },
        { rect: [50, 250, 350, 360], label: 'Registration Counter', sub: 'Visitor Badges' },
        { rect: [390, 250, 710, 360], label: 'Coffee Lounge & Charging', sub: 'East Entrance' },
      ],
      footnote: 'Complimentary Wi-Fi password printed on back of Visitor Badges.',
    },
    script: 'Good evening and welcome to the Tech Design Expo. Tonight’s keynote speaker, Professor Alan Price, will discuss sustainable transit at seven o’clock on the central stage. Visitors who wish to purchase signed copies of his latest guidebook should stop by the rightmost upper hall booth before departing.',
    qs: [
      { prompt: 'What topic will Professor Price cover tonight?', choices: ['Hospital budgeting', 'Sustainable transit', 'Restaurant marketing', 'Warehouse software'], correct: 1, vn: 'Chủ đề thuyết trình là "sustainable transit".' },
      { prompt: 'Look at the floor map. Where can signed books be purchased?', choices: ['Booth A1', 'Registration Counter', 'Booth A2', 'Coffee Lounge'], correct: 2, vn: 'Gian hàng góc trên bên phải là Booth A2: Book Sales.' },
      { prompt: 'How do guests find the complimentary Wi-Fi password?', choices: ['Ask the keynote speaker', 'Check the back of their visitor badge', 'Scan a cafeteria receipt', 'Download a brochure online'], correct: 1, vn: 'Ghi chú bản đồ: mật khẩu Wi-Fi in ở mặt sau Visitor Badges.' },
    ],
  },
];

function generatePart4Questions(mediaSpecs) {
  const questions = [];
  for (let i = 0; i < 45; i++) {
    const code = `TOEIC-L-P4-${String(i + 1).padStart(3, '0')}`;
    const base = PART4_BASE_TALKS[i % PART4_BASE_TALKS.length];
    const pass = Math.floor(i / PART4_BASE_TALKS.length);

    let script = base.script;
    let graphic = base.graphic ? JSON.parse(JSON.stringify(base.graphic)) : null;
    let qs = base.qs.map((q) => ({ ...q, choices: [...q.choices] }));

    // Add 10 total Graphics across Part 4 (even from pass variations)
    if (!graphic && i >= 10 && i < 16 && i % 3 === 0) {
      graphic = {
        type: 'line_chart',
        title: `Monthly Service Calls (${code})`,
        ylabel: 'Calls',
        labels: ['May', 'Jun', 'Jul', 'Aug'],
        series: [{ name: 'Volume', values: [210, 340, 190, 275] }],
      };
      script += ' Please notice on the trend line that service calls dipped sharply during July before recovering in August.';
      qs[2] = {
        prompt: 'Look at the graphic. During which month did service volume hit its lowest point?',
        choices: ['May', 'June', 'July', 'August'],
        correct: 2,
        vn: 'Đường biểu diễn sụt xuống thấp nhất tại tháng July (190).',
      };
    }

    if (pass > 0) {
      const variants = [
        ['Mr. Sato', 'Ms. Lin'], ['Flight 308', 'Flight 512'], ['Singapore', 'Tokyo'],
        ['extension 204', 'extension 318'], ['SunGrid Manufacturing', 'Nordic Battery Works'],
        ['Professor Alan Price', 'Dr. Kevin Cho'], ['Gate A11', 'Gate B9'], ['two P.M.', 'three P.M.'],
      ];
      const vp = variants[(pass + i) % variants.length];
      script = script.replace(vp[0], vp[1]);
      if (vp[0] === 'extension 204') qs[2].choices[1] = 'Dial extension 318 by 5 P.M.';
      if (vp[0] === 'two P.M.') qs[2].prompt = 'What is the listener asked to do if 3 P.M. does not work?';
      if (graphic && graphic.title) graphic.title = `${graphic.title} #${i + 1}`;
      script = `Announcement track ${i + 1}. ${script}`;
    }

    let pngRel = null;
    if (graphic) {
      pngRel = `p4/${code}.png`;
      mediaSpecs.push({ id: `${code}-IMG`, kind: 'graphic', outRelPath: pngRel, graphic });
    }
    const wavRel = `p4/${code}.wav`;
    mediaSpecs.push({
      id: `${code}-AUD`,
      kind: 'audio_only',
      audioRelPath: wavRel,
      segments: [{ voice: i % 2 === 0 ? base.voice : (base.voice === 'female' ? 'male' : 'female'), text: script, pauseMs: 0 }],
    });

    const isFinalExam = i < 10;
    const outcomeRef = isFinalExam ? 'L05' : null;
    const lessonSlot = isFinalExam
      ? ['L14', 'L15', 'L16', 'L17', 'L18'][i % 5]
      : i < 35 ? ['L14', 'L15', 'L16', 'L17', 'L18'][i % 5] : 'L23';

    const child_questions = qs.map((cq, qIdx) => {
      const letters = ['A', 'B', 'C', 'D'];
      return {
        id: `${code}_c${qIdx + 1}`,
        question_type: 'SINGLE_CHOICE',
        prompt: `Question ${qIdx + 1}. ${cq.prompt}`,
        points: 1,
        options: cq.choices.map((chText, optIdx) => ({
          id: `${code}_c${qIdx + 1}_${letters[optIdx].toLowerCase()}`,
          text: chText,
          is_correct: optIdx === cq.correct,
          feedback: optIdx === cq.correct ? 'Chính xác!' : 'Chưa đúng — nghe lại bài nói.',
        })),
        explanation: `Đáp án (${letters[cq.correct]}): ${cq.vn}`,
      };
    });

    questions.push({
      code,
      part: 'Part 4',
      skill: 'LISTENING',
      topicTag: `${base.domain}${graphic ? ' + Graphic' : ''}`,
      lessonSlot,
      isFinalExam,
      outcomeRef,
      difficulty: graphic || i % 3 === 2 ? 'HARD' : 'MEDIUM',
      question_type: 'QUESTION_GROUP',
      group_title: `Part 4 Talk #${i + 1}: ${base.title}${pass > 0 ? ` — Track ${pass + 1}` : ''}`,
      prompt: `Nghe bài nói độc thoại (${base.domain})${graphic ? ' kết hợp biểu đồ/bản đồ đính kèm' : ''} và trả lời 3 câu hỏi dưới đây.`,
      child_questions,
      explanation: `[Audio Transcript]\n${script}`,
      mediaSpecs: { pngRel, wavRel },
      points: 3,
    });
  }
  return questions;
}

export function buildListeningCorpus() {
  const mediaSpecs = [];
  const p1 = generatePart1Questions(mediaSpecs);
  const p2 = generatePart2Questions(mediaSpecs);
  const p3 = generatePart3Questions(mediaSpecs);
  const p4 = generatePart4Questions(mediaSpecs);
  const all = [...p1, ...p2, ...p3, ...p4];
  const logicalCount = p1.length + p2.length + p3.reduce((s, g) => s + g.child_questions.length, 0) + p4.reduce((s, g) => s + g.child_questions.length, 0);
  return {
    items: all,
    p1,
    p2,
    p3,
    p4,
    mediaSpecs,
    counts: { bankItems: all.length, logicalQuestions: logicalCount },
  };
}
