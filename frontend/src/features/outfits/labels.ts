import type { OutfitRole, OutfitState } from "../../services/apiClient";

export const ROLE_LABEL: Record<OutfitRole, string> = {
  BLOUSE: "Áo blouse",
  GRADUATION: "Lễ phục",
  CASUAL: "Đồ thường",
  UNCLASSIFIED: "Chưa rõ",
};

export const STATE_LABEL: Record<OutfitState, string> = {
  ready: "Đủ hai ảnh",
  needs_label: "Chờ gán nhãn",
  needs_synthesis: "Sẽ ghép áo",
  no_photo: "Chưa có ảnh",
};

/** Ảnh nguồn có thể mang bốn nhãn này; người vận hành chọn được tất cả. */
export const SELECTABLE_ROLES: OutfitRole[] = [
  "BLOUSE",
  "GRADUATION",
  "CASUAL",
  "UNCLASSIFIED",
];

export function classifiedByLabel(
  classifiedBy: string | null,
  confidence: number | null,
) {
  if (classifiedBy === "operator") return "Người gán";
  if (classifiedBy === "system") return "Hệ thống ghép";
  if (classifiedBy === "ai")
    return confidence === null
      ? "AI đề xuất"
      : `AI · ${Math.round(confidence * 100)}%`;
  return "Chưa gán nhãn";
}
