import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { normalizeReferenceImage } from "../../common/images/reference-image-normalizer";

const CATEGORIES = [
  "LAYOUT",
  "STYLE",
  "POSE",
  "FACE_IDENTITY",
  "BODY_BUILD",
  "WARDROBE",
  "PROP",
  "BACKGROUND",
] as const;

const SEVERITIES = ["CRITICAL", "MAJOR", "MINOR"] as const;

type ComparisonCategory = (typeof CATEGORIES)[number];
type ComparisonSeverity = (typeof SEVERITIES)[number];

export type BannerComparisonIssue = {
  category: ComparisonCategory;
  severity: ComparisonSeverity;
  observation: string;
  repairInstruction: string;
};

export type BannerComparison = {
  available: boolean;
  verdict: "PASS" | "NEEDS_REPAIR" | "UNCERTAIN" | "NOT_RUN";
  score: number;
  summary: string;
  issues: BannerComparisonIssue[];
  retryInstruction: string;
  reason?: string;
};

type ChatResponse = {
  choices?: Array<{ message?: { content?: string } }>;
};

const PROMPT = `You are the final visual reviewer for a graduation banner. Compare the three images in this exact order:
1. GENERATED BANNER: the result to review.
2. LOCKED BANNER TEMPLATE: the visual master for style and composition only.
3. ORIGINAL STUDENT PHOTO: the only source for the student's face, hair, skin tone and natural body build.

Review in two separate passes:
A. Compare IMAGE 1 with IMAGE 2 for overall style and exact composition: canvas/framing, crop, pose, relative scale, depth, left-right placement, overlap, hand and diploma placement, clothing silhouette, lighting, background and bottom fade. IMAGE 2 is absolute for these visual decisions. The two people must retain the same natural body scale and implied height; the graduate is higher only because they are vertically offset behind the lower foreground blouse figure. Do not treat the higher graduate as intentionally smaller or the lower blouse figure as intentionally larger.
B. Compare the two people in IMAGE 1 with IMAGE 3 for identity and build: recognizable facial geometry, skin tone, hair, neck/shoulders, torso, arms and hands. The student must look natural, but their body must still occupy exactly the template's composition. Do not report that the result differs from the template person's face or body: those are intentionally replaced.

HAND CHECK: report a POSE issue when any arm, hand or visible finger required by the template pose is missing, cropped away, duplicated, fused, malformed or anatomically implausible. The rear graduate must visibly hold the diploma with one complete raised hand; the front lab-coat figure must have two complete crossed arms and natural visible hands.

GAZE AND BOTTOM-FADE CHECK: report a POSE issue if either face/head/eye line looks in a different direction from IMAGE 2's template pose. Report a STYLE or BACKGROUND issue if the template's soft lower feather fade is missing, too high/low, too sharp, or fades any face, hair, hand, arm or diploma.

GENDER AND BODY CHECK: assess body form and clothing fit only; never treat the student's real face, facial proportions, expression character or skin tone as something to masculinize or feminize. Derive gender presentation and natural body build only from IMAGE 3. If the student is male, report a BODY_BUILD issue when either figure retains a clearly feminine template silhouette, long template hair, narrow shoulders, feminine neck/torso, delicate female hands, or feminine V-neck styling. If the student is female, apply the same comparison in the other direction. Do not infer hidden anatomy; report only visible discrepancies.

BACKGROUND REQUIREMENT: the approved final background color is the uniform solid color #FFFFDB. Treat #FFFFDB as correct and never report it as a discrepancy, even if IMAGE 2 has a slightly different cream background. Report a BACKGROUND issue only when IMAGE 1 has a non-uniform background, transparency, gradients, texture, panels, shadows, holes, or a clearly different color from #FFFFDB.

Report only visible, actionable discrepancies. Do not invent measurements, do not diagnose details hidden by crop, and do not recommend a new composition. When repairing, preserve IMAGE 2's composition absolutely and adjust only the student representation to fit it naturally.

Return Vietnamese JSON only in this schema:
{
  "verdict":"PASS|NEEDS_REPAIR|UNCERTAIN",
  "score":0,
  "summary":"brief Vietnamese conclusion",
  "issues":[{
    "category":"LAYOUT|STYLE|POSE|FACE_IDENTITY|BODY_BUILD|WARDROBE|PROP|BACKGROUND",
    "severity":"CRITICAL|MAJOR|MINOR",
    "observation":"visible discrepancy in Vietnamese",
    "repairInstruction":"precise Vietnamese instruction for the next generation"
  }]
}`;

const RESPONSE_FORMAT = {
  type: "json_schema",
  json_schema: {
    name: "banner_visual_comparison",
    schema: {
      type: "object",
      properties: {
        verdict: {
          type: "string",
          enum: ["PASS", "NEEDS_REPAIR", "UNCERTAIN"],
        },
        score: { type: "number" },
        summary: { type: "string" },
        issues: {
          type: "array",
          items: {
            type: "object",
            properties: {
              category: { type: "string", enum: CATEGORIES },
              severity: { type: "string", enum: SEVERITIES },
              observation: { type: "string" },
              repairInstruction: { type: "string" },
            },
            required: ["category", "severity", "observation", "repairInstruction"],
            additionalProperties: false,
          },
        },
      },
      required: ["verdict", "score", "summary", "issues"],
      additionalProperties: false,
    },
  },
};

/**
 * On-demand, three-image review for a human operator. This deliberately does
 * not decide a review or mutate a prompt; the returned repair note is shown to
 * the operator first and is only used when they explicitly request a retry.
 */
@Injectable()
export class BannerComparisonService {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  async compare(input: {
    candidate: Buffer;
    candidateMimeType: string;
    template: Buffer;
    templateMimeType: string;
    identity: Buffer;
    identityMimeType: string;
  }): Promise<BannerComparison> {
    if (!this.baseUrl || !this.model)
      return this.notRun("Chưa cấu hình endpoint AI để phân tích ảnh.");

    try {
      const [candidate, template, identity] = await Promise.all([
        normalizeReferenceImage(input.candidate),
        normalizeReferenceImage(input.template),
        normalizeReferenceImage(input.identity),
      ]);
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(this.key ? { authorization: `Bearer ${this.key}` } : {}),
        },
        body: JSON.stringify({
          model: this.model,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: PROMPT },
                { type: "image_url", image_url: { url: this.dataUrl(candidate.mimeType, candidate.buffer) } },
                { type: "image_url", image_url: { url: this.dataUrl(template.mimeType, template.buffer) } },
                { type: "image_url", image_url: { url: this.dataUrl(identity.mimeType, identity.buffer) } },
              ],
            },
          ],
          temperature: 0,
          max_tokens: 900,
          response_format: RESPONSE_FORMAT,
        }),
      });
      if (!response.ok)
        return this.notRun(`Endpoint phân tích ảnh trả HTTP ${response.status}.`);
      return this.parse(await response.json());
    } catch (error) {
      return this.notRun(
        error instanceof Error ? error.message : "Không gọi được AI phân tích ảnh.",
      );
    }
  }

  private get baseUrl() {
    return (
      this.config.get<string>("BANNER_LAYOUT_CHECK_URL")?.trim() ||
      this.config.get<string>("OUTFIT_CLASSIFIER_URL", "").trim()
    ).replace(/\/+$/, "");
  }

  private get model() {
    return (
      this.config.get<string>("BANNER_LAYOUT_CHECK_MODEL")?.trim() ||
      this.config.get<string>("OUTFIT_CLASSIFIER_MODEL", "").trim()
    );
  }

  private get key() {
    return (
      this.config.get<string>("BANNER_LAYOUT_CHECK_KEY")?.trim() ||
      this.config.get<string>("OUTFIT_CLASSIFIER_KEY", "").trim()
    );
  }

  private dataUrl(mimeType: string, buffer: Buffer) {
    return `data:${mimeType};base64,${buffer.toString("base64")}`;
  }

  private notRun(reason: string): BannerComparison {
    return {
      available: false,
      verdict: "NOT_RUN",
      score: 0,
      summary: "Không thể phân tích ảnh ở thời điểm này.",
      issues: [],
      retryInstruction: "",
      reason,
    };
  }

  private parse(payload: unknown): BannerComparison {
    const text = (payload as ChatResponse)?.choices?.[0]?.message?.content;
    const parsed = text ? this.extractJson(text) : null;
    if (!parsed) return this.notRun("AI phân tích không trả về JSON hợp lệ.");

    const issues = Array.isArray(parsed.issues)
      ? parsed.issues
          .map((issue) => this.parseIssue(issue))
          .filter((issue): issue is BannerComparisonIssue => Boolean(issue))
          .slice(0, 8)
      : [];
    const rawVerdict = parsed.verdict;
    const verdict =
      rawVerdict === "PASS" ||
      rawVerdict === "NEEDS_REPAIR" ||
      rawVerdict === "UNCERTAIN"
        ? rawVerdict
        : issues.length
          ? "NEEDS_REPAIR"
          : "UNCERTAIN";
    const score = Number.isFinite(Number(parsed.score))
      ? Math.min(100, Math.max(0, Math.round(Number(parsed.score))))
      : verdict === "PASS"
        ? 100
        : 0;

    return {
      available: true,
      verdict,
      score,
      summary: this.cleanText(parsed.summary, 360) || "AI chưa nêu kết luận cụ thể.",
      issues,
      retryInstruction:
        verdict === "NEEDS_REPAIR" && issues.length
          ? this.buildRetryInstruction(issues)
          : "",
    };
  }

  private parseIssue(value: unknown): BannerComparisonIssue | null {
    if (!value || typeof value !== "object") return null;
    const issue = value as Record<string, unknown>;
    if (!CATEGORIES.includes(issue.category as ComparisonCategory)) return null;
    if (!SEVERITIES.includes(issue.severity as ComparisonSeverity)) return null;
    const observation = this.cleanText(issue.observation, 360);
    const repairInstruction = this.cleanText(issue.repairInstruction, 420);
    if (!observation || !repairInstruction) return null;
    return {
      category: issue.category as ComparisonCategory,
      severity: issue.severity as ComparisonSeverity,
      observation,
      repairInstruction,
    };
  }

  private cleanText(value: unknown, limit: number) {
    if (typeof value !== "string") return "";
    return value.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, limit);
  }

  /** The review API accepts a 300-character reason. Keep the complete report
   * for the operator, but send only the highest-priority corrections to retry. */
  private buildRetryInstruction(issues: BannerComparisonIssue[]) {
    const severityOrder: Record<ComparisonSeverity, number> = {
      CRITICAL: 0,
      MAJOR: 1,
      MINOR: 2,
    };
    const lines: string[] = [];
    for (const issue of [...issues].sort(
      (left, right) => severityOrder[left.severity] - severityOrder[right.severity],
    )) {
      const instruction = this.cleanText(issue.repairInstruction, 120);
      const next = lines.length ? `${lines.join("; ")}; ${instruction}` : instruction;
      if (next.length > 300) break;
      lines.push(instruction);
    }
    return lines.join("; ").slice(0, 300);
  }

  private extractJson(text: string): Record<string, unknown> | null {
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = (fenced ? fenced[1] : text).trim();
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    try {
      const value: unknown = JSON.parse(candidate.slice(start, end + 1));
      return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
}
