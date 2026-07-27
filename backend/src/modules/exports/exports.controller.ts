import { Body, Controller, Inject, Param, Post } from "@nestjs/common";
import { ExportsService } from "./exports.service";
import { UserRole } from "@prisma/client";
import { JobSlot } from "@prisma/client";
import { Roles } from "../auth/auth.decorators";

@Controller("campaigns/:campaignId/exports")
@Roles(UserRole.ADMIN, UserRole.OPERATOR)
export class ExportsController {
  constructor(
    @Inject(ExportsService) private readonly exports: ExportsService,
  ) {}

  @Post()
  create(@Param("campaignId") campaignId: string) {
    return this.exports.create(campaignId);
  }

  /** Export dedicated to the standalone graduation try-on workflow. */
  @Post("graduation")
  createGraduation(@Param("campaignId") campaignId: string) {
    return this.exports.create(campaignId, JobSlot.OUTFIT_GRADUATION);
  }

  /**
   * Tải ngược ảnh đã duyệt lên hệ thống đăng ký tốt nghiệp, theo lô. Frontend
   * gọi lặp với offset tăng dần cho tới khi `done`, hiển thị tiến trình.
   */
  @Post("upload-approved")
  uploadApproved(
    @Param("campaignId") campaignId: string,
    @Body() body: { offset?: number; limit?: number },
  ) {
    return this.exports.uploadApproved(
      campaignId,
      Number(body?.offset) || 0,
      Number(body?.limit) || 20,
    );
  }
}
