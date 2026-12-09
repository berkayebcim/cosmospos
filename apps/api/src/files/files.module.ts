import { Global, Module } from '@nestjs/common';
import { FilesService } from './files.service.js';
import { MediaController } from './media.controller.js';
import { StorageService } from './storage.service.js';

@Global()
@Module({
  controllers: [MediaController],
  providers: [StorageService, FilesService],
  exports: [FilesService, StorageService],
})
export class FilesModule {}
