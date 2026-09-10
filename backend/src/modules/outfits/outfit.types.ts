import { AssetRole, JobSlot } from "@prisma/client";
import { loadArchivePrompts } from "../../common/prompts/prompt-loader";

const initialArchive = loadArchivePrompts();

export type OutfitSlot = Extract<
  JobSlot,
  "OUTFIT_BLOUSE" | "OUTFIT_GRADUATION"
>;

/** Vị trí của một sinh viên trong bước ghép áo. */
export type OutfitState =
  | "ready"
  | "needs_label"
  | "needs_synthesis"
  | "no_photo";

export const OUTFIT_STATES: OutfitState[] = [
  "ready",
  "needs_label",
  "needs_synthesis",
  "no_photo",
];

export const OUTFIT_SLOTS: OutfitSlot[] = [
  JobSlot.OUTFIT_BLOUSE,
  JobSlot.OUTFIT_GRADUATION,
];

/** Vai mà mỗi job ghép áo sẽ lấp đầy khi ảnh được duyệt đạt. */
export const SLOT_TARGET_ROLE: Record<OutfitSlot, AssetRole> = {
  OUTFIT_BLOUSE: AssetRole.BLOUSE,
  OUTFIT_GRADUATION: AssetRole.GRADUATION,
};

/** Chiều ngược lại: thiếu vai nào thì cần job nào. */
export const ROLE_SLOT: Record<"BLOUSE" | "GRADUATION", OutfitSlot> = {
  BLOUSE: JobSlot.OUTFIT_BLOUSE,
  GRADUATION: JobSlot.OUTFIT_GRADUATION,
};

/** Ảnh mẫu áo của đợt mà mỗi job ghép phải tham chiếu tới. */
export const SLOT_REFERENCE_ROLE: Record<OutfitSlot, AssetRole> = {
  OUTFIT_BLOUSE: AssetRole.BLOUSE_TEMPLATE,
  OUTFIT_GRADUATION: AssetRole.GRADUATION_TEMPLATE,
};

/** Ba ảnh mẫu cấp đợt, mỗi vai đúng một ảnh. */
export const BANNER_TEMPLATE_ROLES: AssetRole[] = [
  AssetRole.TEMPLATE,
  AssetRole.DIPLOMA_TEMPLATE,
  AssetRole.GRADUATION_TEMPLATE,
];

export const CAMPAIGN_TEMPLATE_ROLES: AssetRole[] = [
  ...BANNER_TEMPLATE_ROLES,
  AssetRole.BLOUSE_TEMPLATE,
];

/** Hai vai bắt buộc phải có trước khi sinh viên vào lô tạo banner. */
export const REQUIRED_ROLES: AssetRole[] = [
  AssetRole.BLOUSE,
  AssetRole.GRADUATION,
];

/** Ảnh có thể dùng làm nguồn để ghép áo. Ảnh chưa phân loại thì chưa dùng được. */
export const USABLE_SOURCE_ROLES: AssetRole[] = [
  AssetRole.BLOUSE,
  AssetRole.GRADUATION,
  AssetRole.CASUAL,
];

export const CLASSIFIABLE_ROLES: AssetRole[] = [
  AssetRole.BLOUSE,
  AssetRole.GRADUATION,
  AssetRole.CASUAL,
  AssetRole.UNCLASSIFIED,
];

/**
 * Sinh viên Y khoa đi luồng BANNER (ảnh ghép bằng + áo blouse), các ngành còn
 * lại đi luồng GHÉP LỄ PHỤC. Hai luồng phải tách bạch: một người chỉ thuộc một
 * luồng, không được lọt sang luồng kia.
 *
 * Khớp theo ngành là chính, mã lớp là dự phòng cho hồ sơ thiếu ngành. Trên dữ
 * liệu thật hai cách cho cùng một tập (185/185) nên giữ cả hai cho chắc.
 */
export const BANNER_ONLY_MAJORS = ["y khoa"];
export const BANNER_ONLY_CLASS_MARKERS = ["YKH"];

/** Luồng banner đã tắt — mọi ngành đều đi ghép lễ phục. */
export function isBannerOnlyStudent(_student: {
  major?: string | null;
  className?: string | null;
}) {
  return false;
}

/**
 * Prompt thử đồ ảo cho ghép lễ phục.
 *
 * Prompt không nêu tên loại áo: trang phục đến từ Ảnh 1. THỨ TỰ ẢNH GỬI ĐI
 * PHẢI LÀ [ảnh mẫu áo, ảnh sinh viên], xem `requireReferences` ở worker.
 *
 * Khung hình bắt buộc bán thân (đầu → ngang hông) và tư thế khoanh tay.
 */
const FALLBACK_VIRTUAL_TRY_ON_PROMPT = `Đây là bài toán THỬ ĐỒ ẢO (Virtual Try-On). Tôi cung cấp 2 ảnh:
- Ảnh 1 là MẪU TRANG PHỤC. Bỏ qua hoàn toàn người, tay, đạo cụ và bối cảnh trong ảnh này; chỉ lấy kiểu dáng, màu sắc, chất liệu và chi tiết của trang phục.
- Ảnh 2 là ẢNH NHẬN DIỆN CỦA SINH VIÊN. Chỉ giữ khuôn mặt, màu da, nét mặt, tóc và đặc điểm nhận dạng của người trong ảnh này.

NHIỆM VỤ: Tạo ảnh chân dung BÁN THÂN mới của đúng sinh viên ở Ảnh 2 mặc trang phục ở Ảnh 1, tư thế KHOANH TAY. Khung hình từ đỉnh đầu đến ngang hông, khuôn mặt lớn, rõ nét và không cắt đỉnh đầu.

QUY TẮC TƯ THẾ VÀ TAY — BẮT BUỘC:
- Không sao chép tư thế, cánh tay, bàn tay, túi áo, đạo cụ, phụ kiện hoặc vật đang cầm từ Ảnh 2.
- Dựng lại toàn bộ phần thân, vai, cánh tay và bàn tay. Chỉ có đúng một cơ thể, hai vai, hai cánh tay và hai bàn tay tự nhiên, đúng giải phẫu.
- Tư thế chuẩn: đứng thẳng, nhìn về máy ảnh, HAI TAY KHOANH CHÉO trước ngực (arms crossed over the chest) một cách thanh lịch, cân đối.
- Không để tay buông xuôi, chống hông, giơ lên, cầm đồ, bỏ túi hoặc khuất dưới ống tay.
- Tuyệt đối không tạo túi giả trên lễ phục, không để lộ tay áo/quần áo cũ và không tạo tay, ngón tay hay cánh tay bị trùng, thừa, dính hoặc sai giải phẫu.

TRANG PHỤC:
- Trang phục mới phải đúng kiểu dáng, màu sắc, họa tiết và chất liệu của Ảnh 1, mặc tự nhiên trên cơ thể mới dựng.
- Bỏ toàn bộ quần áo, đạo cụ và phụ kiện của ảnh gốc nếu chúng không thuộc trang phục mẫu.
- Background đơn giản, ánh sáng studio tự nhiên; ưu tiên khuôn mặt và lễ phục rõ ràng.

MŨ TỐT NGHIỆP (khi Ảnh 1 có mũ):
- Đội mũ hơi lệch / nghiêng nhẹ về SAU (không đội sát che kín đỉnh đầu).
- Phải lộ phần tóc phía trước và hai bên trán theo kiểu tóc thật ở Ảnh 2 — đặc biệt với lễ phục tối màu / áo đen và tóc dài hoặc có mái.
- Không đổi kiểu mũ/tua so với Ảnh 1; chỉ chỉnh góc đội để khoe tóc.

TUYỆT ĐỐI KHÔNG ĐƯỢC: thay khuôn mặt sinh viên; lấy người/bối cảnh/đạo cụ từ ảnh mẫu trang phục; dựng toàn thân / full body; sao chép tư thế tay cũ từ ảnh sinh viên; đội mũ sát đến mức che kín toàn bộ tóc/mái; thêm text.

Kết quả là một ảnh duy nhất chất lượng cao, chân thực, bán thân, khoanh tay, mũ lệch nhẹ về sau để lộ tóc.`;

const VIRTUAL_TRY_ON_PROMPT = initialArchive.tryOnPrompt || FALLBACK_VIRTUAL_TRY_ON_PROMPT;

const GRADUATION_POSE_GUARD = `

RÀNG BUỘC RIÊNG CHO LỄ PHỤC CỬ NHÂN: Ảnh phải là bán thân (đầu đến ngang hông), không toàn thân. Hai tay phải khoanh chéo trước ngực một cách tự nhiên. Nếu ảnh gốc có tay bỏ túi, cầm ống nghe, giơ tay hay buông xuôi, hãy loại bỏ hoàn toàn tư thế đó và dựng lại tư thế khoanh tay. Mũ tốt nghiệp phải đội hơi lệch về sau để lộ tóc/mái thật của sinh viên (không đội sát che kín tóc), đặc biệt với người mặc lễ phục tối màu / áo đen.`;

export const DEFAULT_OUTFIT_PROMPTS: Record<OutfitSlot, string> = {
  OUTFIT_BLOUSE: VIRTUAL_TRY_ON_PROMPT,
  OUTFIT_GRADUATION: `${VIRTUAL_TRY_ON_PROMPT}${GRADUATION_POSE_GUARD}`,
};

/**
 * Prompt cho màn Ghép lễ phục. Ưu tiên nội dung archiveprompt.md / "thay đồ".
 */
const PREVIOUS_STANDALONE_GRADUATION_TRY_ON_PROMPT = FALLBACK_VIRTUAL_TRY_ON_PROMPT;

export const STANDALONE_GRADUATION_TRY_ON_PROMPT = initialArchive.tryOnPrompt || PREVIOUS_STANDALONE_GRADUATION_TRY_ON_PROMPT;

/**
 * Prompt tạo banner do trường cung cấp (archiveprompt.md, mục "đổi người").
 *
 * Model chỉ nhận ảnh theo thứ tự chứ không thấy tên file. Thứ tự bắt buộc:
 * [ảnh nhận diện sinh viên, mẫu lễ phục, mẫu blouse, mẫu banner thành phẩm].
 */
const LEGACY_BANNER_PROMPT = `You are performing a FACE/IDENTITY SWAP for a fixed graduation banner template. Return exactly ONE finished image.

REFERENCE ORDER:
1. IMAGE 1 = IDENTITY REFERENCE: the real student. This is the only identity source.
2. IMAGE 2 = ACADEMIC GOWN REFERENCE: the exact royal-blue gown, red stole, blue mortarboard and yellow tassel.
3. IMAGE 3 = LAB COAT REFERENCE: the exact white medical lab coat.
4. IMAGE 4 = LOCKED TEMPLATE: the final banner composition containing two figures, their poses, the diploma and the artwork.

TASK:
Replace BOTH template figures with the same person from IMAGE 1. Keep IMAGE 4's framing, crop, scale, overlap, poses, arms, hands, diploma, internal artwork and canvas ratio unchanged. The rear/upper figure wears IMAGE 2. The front/lower figure wears IMAGE 3 over the navy top shown in IMAGE 4.

HARD CONSTRAINTS — priority order:
1. IDENTITY AND ORIGINAL SKIN-TONE LOCK — absolute highest priority: IMAGE 1 is the sole source of identity and complexion for BOTH people. The result must look like a direct, highly faithful face replacement, instantly recognizable as this exact student at first glance. Preserve the exact facial geometry and proportions: face shape, forehead, hairline, eyebrows, eye shape/spacing/color, nose bridge/tip, cheeks, lips, teeth, jawline, chin and ears. Preserve a mole, scar, freckle, birthmark, acne mark or other skin feature ONLY when it is visibly present in IMAGE 1 at the same facial location. Never invent, add, exaggerate or move any mole, spot, blemish, wrinkle, scar, freckle, makeup mark or decorative skin detail. Preserve the student's original skin color, undertone, hue, natural tonal range and facial complexion from IMAGE 1 exactly; do not inherit any skin color or facial feature from IMAGE 2/3/4. Keep the student's real hairstyle, hair texture and hair length. Do not beautify, smooth, stylize, lighten, whiten, darken, tan, recolor, age, de-age, feminize, masculinize, change ethnicity, borrow any facial feature, or substitute a similar-looking person. A face or complexion that is merely plausible but not clearly the same student is a FAILED result.
2. ORIGINAL TEMPLATE LOCK: IMAGE 4 is an immutable master for the composition only. Do not redesign, restyle, reinterpret, move, resize, crop, rotate, recolor, simplify, extend or remove its canvas, figure positions, overlap, camera angle, visible crop, poses, hand locations, gown color, red stole, cap, tassel, navy inner top, lab-coat construction, diploma or lighting. The dark-red diploma is locked: keep its exact position, size, rotation, DNC logo, gold artwork and “BẰNG TỐT NGHIỆP” text unchanged. Never regenerate, translate, blur, mirror or replace it. Do NOT copy the template person's body shape, shoulder width, neck, torso, gender presentation or head-to-body ratio.
3. STUDENT BODY-PROPORTION AND GENDER LOCK: rebuild BOTH bodies for the real student in IMAGE 1 while keeping the fixed template pose and placement. Preserve the student's apparent physical build and gender presentation: neck width/length, shoulder breadth, chest and torso frame, head-to-shoulder ratio, arm thickness and overall natural proportion visible or reasonably inferred from IMAGE 1. Clothing must be fitted and draped naturally on THIS student. A male student's face must be connected to a natural male body and male shoulder/torso proportions; a female student's face must be connected to a natural female body and female shoulder/torso proportions. Never paste the student's head onto the template model's body, never force a male student into a narrow female body or a female student into a broad male body, and never distort the head/neck/shoulder connection to fit the old template silhouette.
4. ORIGINAL STANDING-POSE LOCK: preserve the exact standing posture, body angle, shoulder position, head direction, camera-facing direction, arm placement, hand placement and visible body crop from IMAGE 4. IMAGE 1 supplies identity only; never copy its original pose into the banner. Reproduce IMAGE 4 exactly: upper/rear figure raises the diploma; lower/front figure crosses both arms. Adapt face angle and expression naturally without changing identity.
5. WARDROBE AND PROP LOCK: preserve the gown, red stole, mortarboard, yellow tassel, diploma book and lab coat exactly as in the clothing/template references. No extra props.
6. LAYERING AND FINISH: retain the template's clear two-layer hierarchy: the graduate remains behind and offset to the left; the medical professional remains in front and visually dominant. Preserve the existing overlap exactly. At the lower edge of both figures, use the template's soft short feather fade into the #FFFFDB background; never make a harsh horizontal cut, erase clothing, or fade any face, hair, hand, arm, diploma or upper-body detail.
7. BACKGROUND LOCK: use one clean, perfectly uniform solid background in the exact color #FFFFDB across the entire canvas. No transparency, black, white, gray, checkerboard, gradient, colored panel, scenery, watermark, texture, shadow backdrop or rectangular inset. Do not crop, mask or punch holes through either person.
8. PROFESSIONAL STUDIO LIGHTING AND SKIN-TONE LOCK: render BOTH versions of the student with the same clean, soft, balanced frontal studio lighting: natural facial modeling, even exposure, controlled soft shadows and a polished professional portrait finish. Normalize the source photo's lighting to this studio setup, but preserve IMAGE 1's real skin-tone family, undertone, facial contrast and natural complexion faithfully. Do not whiten, tan, recolor, oversoften, over-sharpen or apply a beauty filter to the face. The two figures must look as though photographed in the same professional studio session while remaining unmistakably the real student from IMAGE 1.
9. GENDER-NEUTRAL REQUIREMENT: this banner must work equally for male and female students. Derive hair, facial features, body presentation and natural expression only from IMAGE 1; never assume long hair, feminine features, light skin, or any appearance of the person in IMAGE 4.
10. QUALITY: photorealistic studio lighting, clean edges, no artifacts, no watermark, no extra text.

OUTPUT: one high-quality PNG, same composition and dimensions as IMAGE 4, with a fully opaque #FFFFDB background. No explanation.`;

/**
 * Direct banner flow. Image order is binding. The locked template is first so
 * the image model anchors on the layout before considering variable sources:
 * [banner template, student identity, official diploma, official gown set].
 */
const FALLBACK_BANNER_PROMPT = `FIXED-TEMPLATE IDENTITY EDIT. Return one finished PNG only.

IMAGE ORDER:
1. LOCKED BANNER TEMPLATE — the immutable canvas and pose master.
2. REAL STUDENT — the only source of identity, skin tone, hair, glasses/facial hair and natural build.
3. OFFICIAL DIPLOMA — copy exactly, including cover, logo, artwork and Vietnamese text.
4. OFFICIAL GOWN SET — copy exactly for the graduate.

START FROM IMAGE 1, NEVER FROM A BLANK SCENE. Keep its canvas, crop, figure sizes, overlap, camera, lighting, bottom fade and every non-person detail unchanged. Do not mirror, flip, swap, move, resize, recrop, rotate or redesign anything.

VIEWER-COORDINATE LOCK: interpret LEFT and RIGHT from the viewer looking at the final image. Copy IMAGE 1 without mirroring: the graduate stays behind on the viewer-left and is vertically OFFSET HIGHER; the raised diploma remains in the upper viewer-right area. The medical-professional stays foreground on the viewer-right, vertically LOWER, with crossed arms, overlapping the graduate. Both people have the SAME real body scale, head size, shoulder width and implied standing height. The graduate is NOT a smaller person: they only appear higher because of vertical placement behind the blouse figure. Show both people from approximately the waist upward; do not shrink or enlarge either person to create hierarchy. Never put the doctor on the viewer-left or the graduate on the viewer-right. Never mirror the template horizontally or reverse front/back depth.

REPLACE BOTH template people with the SAME student from IMAGE 2. Replace every template face, hair, visible skin and body identity on BOTH figures; never leave one template face behind. Preserve the student's recognizable facial geometry, real skin tone, hairstyle, glasses/facial hair and natural build. Make each figure anatomically continuous at hairline, neck, shoulders and hands; no face-paste seam or template-person leakage. The rear figure wears IMAGE 4 and holds IMAGE 3; the front figure keeps the exact lab-coat design from IMAGE 1.

ARM AND HAND LOCK: preserve every visible arm and hand from IMAGE 1's pose. The rear graduate has exactly two arms: one complete raised arm with one natural hand holding the diploma, and one complete relaxed arm/hand in the template position. The front lab-coat figure has exactly two complete, naturally crossed arms and two natural hands. Never crop away a visible hand, hide an arm inside clothing, duplicate an arm/hand/finger, merge fingers, create extra limbs, or use an anatomically broken hand.

GAZE AND BOTTOM-FADE LOCK: copy IMAGE 1's exact head direction, face angle and eye line for each figure; both must look in the same camera-facing direction as the template, never turn sideways or look away. Preserve IMAGE 1's soft lower feather fade exactly: it begins at the same height, fades clothing smoothly into #FFFFDB, and never becomes a hard horizontal crop. Do not fade, blur or erase faces, hair, hands, arms or the diploma.

GENDER AND BODY LOCK: this rule changes BODY FORM AND CLOTHING FIT ONLY; it never authorizes changing, masculinizing, feminizing, beautifying or replacing the student's face. Keep IMAGE 2's exact facial identity, facial proportions, skin tone, expression character and distinctive features unchanged. Derive gender presentation and body proportions only from IMAGE 2, never from the female template models. If IMAGE 2 is male, both figures must have this student's natural adult male neck, shoulder breadth, chest/torso frame, arm/wrist/hand proportions and head-to-shoulder ratio. Use short hair or facial hair from IMAGE 2 when present; never retain long feminine template hair, narrow feminine shoulders, a feminine torso, delicate female hands, or a feminine V-neck styling. The front lab coat must sit naturally over a formal collared shirt with a necktie for a male student. If IMAGE 2 is female, preserve her own natural proportions instead. Do not exaggerate either body type; match the actual student.

Use one fully opaque, uniform #FFFFDB background. No gradient, scenery, transparency, watermark, extra text, duplicate limbs or altered diploma text. OUTPUT: one PNG at IMAGE 1's exact dimensions. No explanation.`;

export const DEFAULT_BANNER_PROMPT = initialArchive.bannerPrompt || FALLBACK_BANNER_PROMPT;

export function getArchiveDefaultPrompts() {
  const fresh = loadArchivePrompts();
  const tryOn = fresh.tryOnPrompt || VIRTUAL_TRY_ON_PROMPT;
  const banner = fresh.bannerPrompt || DEFAULT_BANNER_PROMPT;
  return {
    banner,
    blouse: tryOn,
    graduation: tryOn,
  };
}

/** Prompt ngắn cho lần tạo lại sau khi đã có lỗi cụ thể từ bước duyệt. */
export const RETRY_BANNER_PROMPT = `${DEFAULT_BANNER_PROMPT}

TARGETED REPAIR: correct only the verified findings below. Keep every unaffected pixel, locked pose, left/right placement, depth order and crop from IMAGE 1 unchanged.`;

export function buildRetryBannerPrompt(correction: string) {
  const repair = correction.trim().replace(/\s+/g, " ").slice(0, 300);
  return `${RETRY_BANNER_PROMPT}\n\nVERIFIED REVIEW FINDINGS TO CORRECT:\n${repair}\n\nApply these findings precisely while preserving every other lock above. Return one replacement image only.`;
}

/**
 * Các đợt cũ lưu prompt ba ảnh cho luồng ghép áo trung gian. Prompt đó không thể dùng
 * với thứ tự bốn ảnh của luồng trực tiếp. Chỉ giữ brief tùy chỉnh nếu nó không mang
 * cấu trúc legacy; các ràng buộc kỹ thuật ở trên luôn đứng trước.
 */
export function buildDirectBannerPrompt(campaignPrompt?: string | null) {
  const brief = campaignPrompt?.trim() ?? "";
  if (
    brief.startsWith("DIRECT GRADUATION BANNER COMPOSITION") ||
    brief.startsWith("FULL-PERSON IDENTITY REPLACEMENT")
  )
    return DEFAULT_BANNER_PROMPT;
  const legacyMarkers = [
    "You are performing a FACE/IDENTITY SWAP",
    "CHARACTER_TOP",
    "CHARACTER_BOTTOM",
    "the FIRST image",
    "the SECOND image",
    "the THIRD reference image",
    "[Nguồn_1",
    "[Nguồn_2",
  ];
  if (!brief || legacyMarkers.some((marker) => brief.includes(marker)))
    return DEFAULT_BANNER_PROMPT;
  return `${DEFAULT_BANNER_PROMPT}\n\nADDITIONAL CAMPAIGN CREATIVE BRIEF (may refine style but must not override any reference order, identity, anatomy, clothing or template lock above):\n${brief}`;
}

/**
 * Chọn ảnh nguồn để ghép ra vai còn thiếu: ưu tiên ảnh mặc áo thật (blouse hoặc
 * lễ phục) vì đó thường là ảnh chân dung chụp nghiêm túc, ảnh đồ thường là
 * phương án cuối.
 */
export function pickSourceRole(
  available: AssetRole[],
  target: AssetRole,
): AssetRole | null {
  const opposite =
    target === AssetRole.BLOUSE ? AssetRole.GRADUATION : AssetRole.BLOUSE;
  return (
    [opposite, AssetRole.CASUAL].find((role) => available.includes(role)) ?? null
  );
}
