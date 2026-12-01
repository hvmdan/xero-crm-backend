import { Module } from '@nestjs/common';
import { AiController } from './ai.controller';
import { AiService, RuleBasedAiProvider } from './ai.service';

@Module({
  controllers: [AiController],
  providers: [AiService, RuleBasedAiProvider],
  exports: [AiService],
})
export class AiModule {}
