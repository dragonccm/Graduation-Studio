import { randomUUID } from "node:crypto";
import {
  ConflictException,
  Inject,
  Injectable,
  OnModuleDestroy,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import Redis from "ioredis";

/**
 * Khóa các thao tác hàng loạt theo từng đợt, để nhiều người dùng chung hệ thống
 * không cùng lúc chạy một việc trên cùng một đợt.
 *
 * Các thao tác như "chia lô", "nạp thêm từ API", "dùng ảnh gốc" đều đọc trạng
 * thái rồi mới ghi. Hai người bấm cùng lúc thì cả hai đều thấy "chưa có" và cùng
 * tạo job — sinh ra ảnh trùng, tốn lượt tạo thật.
 *
 * Dùng Redis chứ không dùng khóa tư vấn của Postgres: khóa tư vấn bám theo phiên
 * kết nối, mà Prisma đi qua pool nên lệnh nhả khóa có thể rơi vào kết nối khác và
 * khóa kẹt lại. Khóa Redis có TTL nên tự hết hạn kể cả khi tiến trình chết giữa
 * chừng, và cũng đúng khi sau này chạy nhiều tiến trình backend.
 *
 * Ai vào sau nhận 409 kèm lời nhắc, thay vì âm thầm chạy song song.
 */
@Injectable()
export class CampaignLockService implements OnModuleDestroy {
  /** Đủ dài cho thao tác nặng nhất (nạp cả nghìn sinh viên), vẫn tự hết hạn. */
  private static readonly TTL_MS = 10 * 60 * 1000;
  private readonly redis: Redis;

  constructor(@Inject(ConfigService) config: ConfigService) {
    this.redis = new Redis(
      config.get<string>("REDIS_URL", "redis://localhost:6379"),
      { maxRetriesPerRequest: null },
    );
  }

  async run<T>(
    campaignId: string,
    action: string,
    busyMessage: string,
    work: () => Promise<T>,
  ): Promise<T> {
    const key = `campaign-lock:${campaignId}:${action}`;
    // Mã riêng mỗi lần giữ khóa: chỉ người đang giữ mới nhả được, tránh nhả nhầm
    // khóa của người sau khi khóa của mình đã hết hạn.
    const holder = randomUUID();
    const acquired = await this.redis.set(
      key,
      holder,
      "PX",
      CampaignLockService.TTL_MS,
      "NX",
    );
    if (!acquired) throw new ConflictException(busyMessage);
    try {
      return await work();
    } finally {
      await this.redis
        .eval(
          "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
          1,
          key,
          holder,
        )
        .catch(() => {
          /* Không nhả được thì TTL sẽ dọn; không dựng thêm lỗi ở đây. */
        });
    }
  }

  async onModuleDestroy() {
    await this.redis.quit().catch(() => {
      /* Đang tắt máy chủ; kết nối hỏng cũng không cần báo. */
    });
  }
}
