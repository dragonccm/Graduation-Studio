import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useWorkflow } from "../workflow/WorkflowProvider";
import type { CampaignDraft } from "../workflow/types";
import { api } from "../../services/apiClient";
import { MaterialButton } from "../../components/MaterialButton";
import { MaterialTextField } from "../../components/MaterialTextField";

export function CampaignForm() {
  const { campaign, setCampaign, openCampaign, startNewCampaign } = useWorkflow();
  const navigate = useNavigate();
  const [defaultPrompt, setDefaultPrompt] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [name, setName] = useState(campaign?.name ?? "Ghép lễ phục 2026");

  useEffect(() => {
    if (!campaign?.id) return;
    api.getCampaign(campaign.id).catch((reason) => {
      if (reason instanceof Error && reason.message.includes("Không tìm thấy đợt")) {
        setCampaign(undefined);
      }
    });
  }, [campaign?.id, setCampaign]);

  useEffect(() => {
    api
      .defaultPrompts()
      .then((prompts) => setDefaultPrompt(prompts.banner || prompts.graduation || ""))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    startNewCampaign();
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!defaultPrompt) return;
    const draft: CampaignDraft = {
      id: campaign?.id,
      name,
      faculty: campaign?.faculty || "Đợt tốt nghiệp",
      prompt: campaign?.prompt || defaultPrompt,
      aspectRatio: "3:4",
    };
    try {
      setSaving(true);
      setError("");
      let saved: { id: string };
      try {
        saved = await api.saveCampaign(draft);
      } catch (reason) {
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
      openCampaign({ ...draft, id: saved.id }, [], [], 0);
      navigate("/graduation-tryon");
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
          <MaterialTextField
            name="name"
            label="Tên đợt"
            required
            autoFocus
            value={name}
            onValueChange={setName}
            placeholder="Ví dụ: Lễ phục đợt tháng 8/2026"
          />
          <small className="field-hint">
            Chỉ dùng để phân biệt các đợt trong danh sách quản lý.
          </small>
        </label>
      </div>
      <footer className="form-actions">
        {error && (
          <div className="inline-error compact" role="alert">
            {error}
          </div>
        )}
        <MaterialButton disabled={!defaultPrompt || saving}>
          {saving ? "Đang lưu dữ liệu..." : "Tạo đợt ghép lễ phục →"}
        </MaterialButton>
      </footer>
    </form>
  );
}
