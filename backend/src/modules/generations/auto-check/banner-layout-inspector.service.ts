import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

const ISSUES = [
  "FRONT_SUBJECT_NOT_DOMINANT",
  "REAR_SUBJECT_TOO_LARGE",
  "LEFT_RIGHT_OR_LAYERING_WRONG",
  "FRONT_ARMS_NOT_CROSSED",
  "REAR_DIPLOMA_POSE_WRONG",
] as const;

type LayoutIssue = (typeof ISSUES)[number];
type LayoutVerdict = "PASS" | "FAIL" | "UNCERTAIN" | "NOT_RUN";

export type BannerLayoutInspection = {
  available: boolean;
  verdict: LayoutVerdict;
  confidence: number;
  issues: LayoutIssue[];
  shouldRetry: boolean;
  needsDetailedReview: boolean;
  reason?: string;
};

const PROMPT = `You are a strict visual quality gate for a graduation banner.

You receive two images in this exact order:
1. CANDIDATE BANNER to inspect.
2. LOCKED BANNER TEMPLATE, used only to verify composition.

Ignore identity, facial resemblance, fine clothing texture, text legibility and image sharpness. Inspect ONLY these layout failures:
- FRONT_SUBJECT_NOT_DOMINANT: the foreground/right lab-coat figure is not the larger focal subject (about 55–60% of the two-person composition).
- REAR_SUBJECT_TOO_LARGE: the rear/left graduate is not clearly smaller (about 15–20% smaller than the foreground figure).
- LEFT_RIGHT_OR_LAYERING_WRONG: the lab-coat figure is not foreground/right or does not overlap the rear/left graduate correctly.
- FRONT_ARMS_NOT_CROSSED: the foreground lab-coat figure does not have both arms crossed naturally.
- REAR_DIPLOMA_POSE_WRONG: the rear graduate is not behind-left with one raised arm holding the diploma overhead.

IMPORTANT SCALE OVERRIDE: do not require either person to be larger or smaller. The two people must have the same natural body scale and implied height. The rear/left graduate is positioned higher only because they are vertically offset behind the lower foreground/right lab-coat figure. For FRONT_SUBJECT_NOT_DOMINANT, assess only whether the lab-coat figure remains lower, foreground and viewer-right; for REAR_SUBJECT_TOO_LARGE, report only a visible body-scale mismatch.

Return PASS only when none of these failures is visible. Return FAIL when at least one is clearly visible. Return UNCERTAIN if image quality/crop makes the layout impossible to judge. Do not infer failures that are not visible.

Return JSON only: {"verdict":"PASS|FAIL|UNCERTAIN","confidence":0.0,"issues":["..."]}.`;

const RESPONSE_FORMAT = {
  type: "json_schema",
  json_schema: {
    name: "banner_layout_check",
    schema: {
      type: "object",
      properties: {
        verdict: { type: "string", enum: ["PASS", "FAIL", "UNCERTAIN"] },
        confidence: { type: "number" },
        issues: {
          type: "array",
          items: { type: "string", enum: ISSUES },
        },
      },
      required: ["verdict", "confidence", "issues"],
      additionalProperties: false,
    },
  },
};

type ChatResponse = {
  choices?: Array<{ message?: { content?: string } }>;
};

/**
 * Optional visual composition check. It intentionally reuses the school's
 * OpenAI-compatible vision endpoint when configured for outfit classification,
 * so no new cloud dependency is required. If the endpoint is unavailable,
 * generation continues to human review normally.
 */
@Injectable()
export class BannerLayoutInspectorService {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  async inspect(
    candidate: Buffer,
    candidateMimeType: string,
    template: Buffer,
    templateMimeType: string,
  ): Promise<BannerLayoutInspection> {
    const baseUrl = this.baseUrl;
    const model = this.model;
    if (!baseUrl || !model)
      return this.notRun("Chưa cấu hình endpoint kiểm tra bố cục.");

    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(this.key ? { authorization: `Bearer ${this.key}` } : {}),
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: PROMPT },
                {
                  type: "image_url",
                  image_url: {
                    url: `data:${candidateMimeType};base64,${candidate.toString("base64")}`,
                  },
                },
                {
                  type: "image_url",
                  image_url: {
                    url: `data:${templateMimeType};base64,${template.toString("base64")}`,
                  },
                },
              ],
            },
          ],
          temperature: 0,
          max_tokens: 180,
          response_format: RESPONSE_FORMAT,
        }),
      });
      if (!response.ok)
        return this.notRun(`Endpoint kiểm tra bố cục trả HTTP ${response.status}.`);
      return this.parse(await response.json());
    } catch (error) {
      return this.notRun(
        error instanceof Error ? error.message : "Không gọi được kiểm tra bố cục.",
      );
    }
  }

  private get baseUrl() {
    return this.config
      .get<string>("BANNER_LAYOUT_CHECK_URL")
      ?.trim()
      .replace(/\/+$/, "") || this.config
      .get<string>("OUTFIT_CLASSIFIER_URL", "")
      .trim()
      .replace(/\/+$/, "");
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

  private retryThreshold() {
    return Math.min(
      1,
      Math.max(0, Number(this.config.get("BANNER_LAYOUT_RETRY_CONFIDENCE", "0.85"))),
    );
  }

  private notRun(reason: string): BannerLayoutInspection {
    return {
      available: false,
      verdict: "NOT_RUN",
      confidence: 0,
      issues: [],
      shouldRetry: false,
      needsDetailedReview: false,
      reason,
    };
  }

  private parse(payload: unknown): BannerLayoutInspection {
    const text = (payload as ChatResponse)?.choices?.[0]?.message?.content;
    if (!text) return this.notRun("Bộ kiểm tra bố cục không trả nội dung.");
    const parsed = this.extractJson(text);
    if (!parsed) return this.notRun("Bộ kiểm tra bố cục trả JSON không hợp lệ.");
    const verdict =
      parsed.verdict === "PASS" ||
      parsed.verdict === "FAIL" ||
      parsed.verdict === "UNCERTAIN"
        ? parsed.verdict
        : "UNCERTAIN";
    const confidence = Number.isFinite(Number(parsed.confidence))
      ? Math.min(1, Math.max(0, Number(parsed.confidence)))
      : 0;
    const issues = Array.isArray(parsed.issues)
      ? parsed.issues.filter((issue): issue is LayoutIssue =>
          ISSUES.includes(issue as LayoutIssue),
        )
      : [];
    // Composition judgement is useful to route an image to a human, but must
    // not rewrite the generation prompt or invent a different layout.
    const shouldRetry = false;
    return {
      available: true,
      verdict,
      confidence,
      issues,
      shouldRetry,
      needsDetailedReview: verdict !== "PASS",
    };
  }

  private extractJson(
    text: string,
  ): { verdict?: unknown; confidence?: unknown; issues?: unknown } | null {
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = (fenced ? fenced[1] : text).trim();
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    try {
      return JSON.parse(candidate.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}
