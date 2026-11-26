import { Module } from '@nestjs/common';
import { AiController } from './ai.controller';
import { AiService, NotImplementedAiProvider } from './ai.service';

@Module({
  controllers: [AiController],
  providers: [AiService, NotImplementedAiProvider],
  exports: [AiService],
})
export class AiModule {}
