import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@/common/decorators/access.decorator';
import { TenantId } from '@/common/decorators/current-user.decorator';
import { AuditService } from './audit.service';
import { AuditQueryDto } from './dto/audit-logs.dto';

@ApiTags('Audit Logs')
@Controller('audit-logs')
export class AuditLogsController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @Permissions('audit:read')
  @ApiOperation({ summary: 'List tenant audit logs (restricted)' })
  findAll(
    @TenantId() tenantId: string,
    @Query() query: AuditQueryDto,
  ) {
    return this.auditService.findAll(tenantId, query);
  }
}
