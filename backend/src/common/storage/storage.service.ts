import type { Readable } from "node:stream";
import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { LocalStorageService } from "./local-storage.service";
import { S3StorageService } from "./s3-storage.service";

@Injectable()
export class StorageService {
  constructor(
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(LocalStorageService) private readonly local: LocalStorageService,
    @Inject(S3StorageService) private readonly s3: S3StorageService,
  ) {}

  private get driver() {
    const name = this.config.get<string>("STORAGE_DRIVER", "local").toLowerCase();
    if (name === "local") return this.local;
    if (name === "s3") return this.s3;
    throw new BadRequestException(`STORAGE_DRIVER không được hỗ trợ: ${name}.`);
  }

  save(relativePath: string, buffer: Buffer) {
    return this.driver.save(relativePath, buffer);
  }

  saveStream(relativePath: string, stream: Readable) {
    return this.driver.saveStream(relativePath, stream);
  }

  read(relativePath: string) {
    return this.driver.read(relativePath);
  }

  openReadStream(relativePath: string) {
    return this.driver.openReadStream(relativePath);
  }

  downloadUrl(relativePath: string) {
    return this.driver.downloadUrl(relativePath);
  }

  removeDirectory(relativePath: string) {
    return this.driver.removeDirectory(relativePath);
  }

  async check() {
    await this.driver.check();
    return this.config.get<string>("STORAGE_DRIVER", "local").toLowerCase();
  }
}
