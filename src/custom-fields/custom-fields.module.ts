import { Module } from '@nestjs/common';
import {
  CustomFieldsController,
  SettingsController,
  TagsController,
} from './custom-fields.controller';
import { CustomFieldsService } from './custom-fields.service';

@Module({
  controllers: [CustomFieldsController, SettingsController, TagsController],
  providers: [CustomFieldsService],
  exports: [CustomFieldsService],
})
export class CustomFieldsModule {}
