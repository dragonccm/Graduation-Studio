import { Global, Module } from "@nestjs/common";
import { LocalStorageService } from "./local-storage.service";
import { S3StorageService } from "./s3-storage.service";
import { StorageService } from "./storage.service";

@Global()
@Module({
  providers: [LocalStorageService, S3StorageService, StorageService],
  exports: [LocalStorageService, StorageService],
})
export class StorageModule {}
