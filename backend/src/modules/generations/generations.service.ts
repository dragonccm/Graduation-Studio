import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../common/prisma.service";

@Injectable()
export class GenerationsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findOne(id: string) {
    const generation = await this.prisma.generationJob.findUnique({
      where: { id },
      include: {
        student: true,
        outputs: { orderBy: { createdAt: "desc" } },
        reviews: { orderBy: { createdAt: "desc" } },
      },
    });
    if (!generation)
      throw new NotFoundException("Không tìm thấy tác vụ tạo ảnh.");
    return generation;
  }
}
