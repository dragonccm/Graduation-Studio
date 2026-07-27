import type { FastifyRequest } from "fastify";
import { Controller, Inject, Post, Query, Req } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { Roles } from "../auth/auth.decorators";
import { ExportsService } from "./exports.service";

/**
 * Đẩy ảnh có sẵn ở máy (gói local, ví dụ 284 banner đã export) lên hệ thống
 * đăng ký. Không gắn với campaign nào vì file đến từ ổ đĩa người dùng; mã sinh
 * viên do frontend suy từ tên file và gửi qua query.
 */
@Controller("graduation-photos")
@Roles(UserRole.ADMIN, UserRole.OPERATOR)
export class GraduationUploadController {
  constructor(
    @Inject(ExportsService) private readonly exports: ExportsService,
  ) {}

  @Post("upload-local")
  async uploadLocal(
    @Query("masv") masv: string,
    @Req() request: FastifyRequest,
  ) {
    return this.exports.uploadLocalPhoto(masv, await request.file());
  }
}
