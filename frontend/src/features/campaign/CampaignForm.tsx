import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useWorkflow } from "../workflow/WorkflowProvider";
import type { CampaignDraft } from "../workflow/types";
import { api, type TemplateRole } from "../../services/apiClient";
import { TemplatePicker } from "./TemplatePicker";

type Picked = Partial<Record<TemplateRole, File>>;

export function CampaignForm({ workflow = "banner" }: { workflow?: "banner" | "graduation" }) {
  const { campaign, setCampaign, openCampaign, startNewCampaign } = useWorkflow();
  const navigate = useNavigate();
  const [picked, setPicked] = useState<Picked>(
    campaign?.template ? { template: campaign.template } : {},
  );
  const [existing, setExisting] = useState<Partial<Record<TemplateRole, string>>>({});
  const [defaultPrompt, setDefaultPrompt] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Sau khi database bị reset, localStorage của trình duyệt vẫn có thể giữ ID
  // đợt cũ. Xác nhận ID này trước để form luôn tạo POST đợt mới, thay vì PATCH
  // vào một đợt không còn tồn tại.
  useEffect(() => {
    if (!campaign?.id) return;
    api.getCampaign(campaign.id).catch((reason) => {
      if (reason instanceof Error && reason.message.includes("Không tìm thấy đợt")) {
        setCampaign(undefined);
        setExisting({});
        setPicked({});
      }
    });
  }, [campaign?.id, setCampaign]);

  // Ảnh mẫu đã tải lên từ lần trước không được bắt chọn lại khi sửa đợt.
  useEffect(() => {
    if (!campaign?.id) return;
    api
      .listTemplates(campaign.id)
      .then(setExisting)
      .catch(() => undefined);
  }, [campaign?.id]);

  useEffect(() => {
    api
      .defaultPrompts()
      .then((prompts) => setDefaultPrompt(prompts.banner))
      .catch(() => undefined);
  }, []);

  // Hai composer có vùng làm việc riêng. Khi mở form theo workflow, không lấy
  // nhầm đợt đang thao tác của luồng còn lại.
  useEffect(() => {
    if (workflow === "graduation") startNewCampaign("graduation");
  }, [workflow]);

  const pick = (role: TemplateRole) => (file?: File) =>
    setPicked((current) => ({ ...current, [role]: file }));
  const hasRequiredTemplates = workflow === "graduation" || Boolean(
    (picked.template || existing.template) &&
      (picked.diploma || existing.diploma) &&
      (picked.graduation || existing.graduation),
  );

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!hasRequiredTemplates || !defaultPrompt) return;
    const data = new FormData(event.currentTarget);
    const draft: CampaignDraft = {
      id: campaign?.id,
      name: String(data.get("name")),
      // Các thông số này là chuẩn vận hành cố định, không cần người dùng điền
      // lại ở mỗi đợt. Chỉ tên đợt và ảnh mẫu là dữ liệu cấu hình thực sự.
      faculty: campaign?.faculty || "Đợt tốt nghiệp",
      prompt: campaign?.prompt || defaultPrompt,
      aspectRatio: "3:4",
      template: picked.template,
    };
    try {
      setSaving(true);
      setError("");
      let saved: { id: string };
      try {
        saved = await api.saveCampaign(draft);
      } catch (reason) {
        // Đóng khe thời gian nhỏ khi người dùng bấm Lưu trước khi effect phía
        // trên kịp phát hiện localStorage đang giữ campaign đã bị xóa.
        if (
          draft.id &&
          reason instanceof Error &&
          reason.message.includes("Không tìm thấy đợt")
        ) {
          draft.id = undefined;
          saved = await api.saveCampaign(draft);
        } else {
          throw reason;
        }
      }
      for (const [role, file] of Object.entries(picked)) {
        if (file) await api.uploadTemplate(saved.id, role as TemplateRole, file);
      }
      const savedDraft = { ...draft, id: saved.id };
      if (workflow === "graduation") openCampaign(savedDraft, [], [], 0, "graduation");
      else setCampaign(savedDraft);
      navigate(workflow === "graduation" ? "/graduation-tryon" : "/students");
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Không lưu được đợt tốt nghiệp.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="setup-form" onSubmit={submit}>
      <div className="form-fields">
        <label>
          Tên đợt
          <input
            name="name"
            required
            autoFocus
            defaultValue={campaign?.name ?? (workflow === "graduation" ? "Ghép lễ phục 2026" : "Tốt nghiệp 2026")}
            placeholder={workflow === "graduation" ? "Ví dụ: Lễ phục đợt tháng 8/2026" : "Ví dụ: Tốt nghiệp tháng 8/2026"}
          />
          <small className="field-hint">
            Chỉ dùng để phân biệt các đợt trong danh sách quản lý.
          </small>
        </label>
      </div>
      {workflow === "banner" && <><p className="template-section-note">
        Cung cấp ba ảnh dùng chung cho toàn đợt. Ảnh người được lấy riêng theo từng sinh viên ở bước nhập danh sách.
      </p>
      <div className="template-grid">
        <TemplatePicker
          title="Banner mẫu"
          hint="Bố cục, áo blouse, dáng đứng và nền chuẩn"
          required
          file={picked.template}
          existingUrl={existing.template}
          onPick={pick("template")}
        />
        <TemplatePicker
          title="Mẫu bằng tốt nghiệp"
          hint="Ảnh bìa bằng DNC rõ logo và chữ"
          required
          file={picked.diploma}
          existingUrl={existing.diploma}
          onPick={pick("diploma")}
        />
        <TemplatePicker
          title="Mẫu lễ phục và mũ"
          hint="Áo, khăn đỏ, mũ và tua rua chuẩn của trường"
          file={picked.graduation}
          existingUrl={existing.graduation}
          onPick={pick("graduation")}
        />
      </div></>}
      <footer className="form-actions">
        {error && (
          <div className="inline-error compact" role="alert">
            {error}
          </div>
        )}
        <button className="primary-button" disabled={!hasRequiredTemplates || !defaultPrompt || saving}>
          {saving ? "Đang lưu dữ liệu..." : workflow === "graduation" ? "Tạo đợt ghép lễ phục →" : "Lưu và nhập danh sách sinh viên →"}
        </button>
      </footer>
    </form>
  );
}
