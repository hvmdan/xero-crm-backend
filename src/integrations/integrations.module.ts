import { Module } from '@nestjs/common';
import { CustomersModule } from '@/customers/customers.module';
import { LeadsModule } from '@/leads/leads.module';
import { DealsModule } from '@/deals/deals.module';
import { IntegrationsController } from './integrations.controller';
import { ApiKeysController } from './api-keys.controller';
import { ExternalController } from './external.controller';
import { IntegrationsService } from './integrations.service';
import { ApiKeyGuard } from './guards/api-key.guard';

@Module({
  imports: [CustomersModule, LeadsModule, DealsModule],
  controllers: [IntegrationsController, ApiKeysController, ExternalController],
  providers: [IntegrationsService, ApiKeyGuard],
  exports: [IntegrationsService],
})
export class IntegrationsModule {}
