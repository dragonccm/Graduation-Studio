import type { OutfitPhoto, OutfitRole } from "../../services/apiClient";
import { ROLE_LABEL, SELECTABLE_ROLES, classifiedByLabel } from "./labels";

/**
 * Một ảnh nguồn kèm nhãn áo. Ảnh do hệ thống ghép không đổi nhãn được: vai của
 * nó do chính job ghép quyết định, muốn đổi thì phải loại ở hàng duyệt.
 */
export function OutfitPhotoCell({
  photo,
  disabled,
  onLabel,
}: {
  photo: OutfitPhoto;
  disabled: boolean;
  onLabel: (photoId: string, role: OutfitRole) => void;
}) {
  const synthesized = photo.origin === "SYNTHESIZED";
  return (
    <div className="outfit-photo">
      <a
        className="student-photo-thumbnail"
        href={photo.url}
        target="_blank"
        rel="noreferrer"
      >
        <img
          src={photo.thumbnailUrl}
          alt={`Ảnh nguồn của ${photo.fileName}`}
          loading="lazy"
          decoding="async"
        />
      </a>
      <div className="outfit-photo-meta">
        {synthesized ? (
          <span className="status-pill neutral">{ROLE_LABEL[photo.role]}</span>
        ) : (
          <select
            className="outfit-role-select"
            value={photo.role}
            disabled={disabled}
            aria-label={`Loại áo trong ảnh ${photo.fileName}`}
            onChange={(event) =>
              onLabel(photo.id, event.target.value as OutfitRole)
            }
          >
            {SELECTABLE_ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABEL[role]}
              </option>
            ))}
          </select>
        )}
        <small>{classifiedByLabel(photo.classifiedBy, photo.confidence)}</small>
      </div>
    </div>
  );
}
