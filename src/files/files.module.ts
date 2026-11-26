import { Module } from '@nestjs/common';
import { FilesController } from './files.controller';
import { FilesService } from './files.service';
import { LocalStorageProvider, STORAGE_PROVIDER } from './storage.provider';

@Module({
  controllers: [FilesController],
  providers: [
    FilesService,
    LocalStorageProvider,
    { provide: STORAGE_PROVIDER, useExisting: LocalStorageProvider },
  ],
  exports: [FilesService, STORAGE_PROVIDER],
})
export class FilesModule {}
