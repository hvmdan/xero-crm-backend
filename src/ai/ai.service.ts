import {
  ConfigService,
} from '@nestjs/config';
import { Injectable, Logger, NotImplementedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { encrypt } from '@/common/utils/crypto.util';
import { AiProvider } from './ai-provider.interface';

/**
 * Placeholder provider. It exists so a real provider can be dropped in later
 * without changing callers. It never calls an external service.
 */
@Injectable()
export class NotImplementedAiProvider implements AiProvider {
  readonly name = 'not-implemented';
  scoreLead(): Promise<{ score: number; rationale: string }> {
    return Promise.reject(new NotImplementedException('AI lead scoring is not implemented. Use /leads/:id/rescore for rules-based scoring.'));
  }
  summarizeInteractions(): Promise<{ summary: string }> {
    return Promise.reject(new NotImplementedException('AI summarization is not implemented.'));
  }
  recommendNextAction(): Promise<{ recommendation: string }> {
    return Promise.reject(new NotImplementedException('AI recommendations are not implemented.'));
  }
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private readonly provider: AiProvider;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    provider: NotImplementedAiProvider,
  ) {
    this.provider = provider;
  }

  status() {
    return {
      aiEnabled: this.config.get<boolean>('ai.enabled'),
      configuredProvider: this.config.get<string>('ai.provider'),
      activeProvider: this.provider.name,
      capabilities: ['lead_scoring', 'summarization', 'recommendations'],
      implemented: false,
      note: 'Only provider interfaces and configuration storage exist. No AI inference is performed.',
    };
  }

  private async log(tenantId: string, actorId: string | undefined, capability: string) {
    await this.prisma.aiRequestLog.create({
      data: {
        tenantId,
        actorId,
        capability,
        status: 'NOT_IMPLEMENTED',
        provider: this.provider.name,
      },
    });
    this.logger.warn(`AI capability '${capability}' requested but not implemented.`);
  }

  async scoreLead(tenantId: string, actorId: string, leadId: string) {
    await this.log(tenantId, actorId, 'lead_scoring');
    throw new NotImplementedException('AI lead scoring is not implemented. Use the rules-based scoring endpoint instead.');
  }

  async summarize(tenantId: string, actorId: string, customerId: string) {
    await this.log(tenantId, actorId, 'summarization');
    throw new NotImplementedException('AI interaction summarization is not implemented.');
  }

  async recommend(tenantId: string, actorId: string, entityType: string, entityId: string) {
    await this.log(tenantId, actorId, 'recommendation');
    throw new NotImplementedException('AI recommendations are not implemented.');
  }

  configs(tenantId: string) {
    return this.prisma.aiProviderConfig.findMany({
      where: { tenantId },
      select: { id: true, provider: true, model: true, isEnabled: true, createdAt: true, updatedAt: true },
    });
  }

  async configure(tenantId: string, actorId: string, payload: {
    provider: string;
    model?: string;
    apiKey?: string;
    isEnabled?: boolean;
    config?: Record<string, unknown>;
  }) {
    const key = this.config.get<string>('auth.encryptionKey') ?? '';
    const config = await this.prisma.aiProviderConfig.upsert({
      where: { tenantId_provider: { tenantId, provider: payload.provider } },
      update: {
        model: payload.model,
        apiKey: payload.apiKey ? encrypt(payload.apiKey, key) : undefined,
        isEnabled: payload.isEnabled ?? false,
        config: payload.config ? (payload.config as Prisma.InputJsonValue) : undefined,
      },
      create: {
        tenantId,
        provider: payload.provider,
        model: payload.model,
        apiKey: payload.apiKey ? encrypt(payload.apiKey, key) : null,
        isEnabled: payload.isEnabled ?? false,
        config: (payload.config ?? {}) as Prisma.InputJsonValue,
      },
      select: { id: true, provider: true, model: true, isEnabled: true, createdAt: true },
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'AiProviderConfig', entityId: config.id });
    return config;
  }
}
