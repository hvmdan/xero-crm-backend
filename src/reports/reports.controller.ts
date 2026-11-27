import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { Permissions } from '@/common/decorators/access.decorator';
import { AuthenticatedUser, CurrentUser, TenantId } from '@/common/decorators/current-user.decorator';
import { ReportsService } from './reports.service';
import { CreateReportDto, ReportQueryDto, UpdateReportDto } from './dto/reports.dto';

@ApiTags('Reports & Exports')
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get()
  @Permissions('reports:read')
  findAll(@TenantId() tenantId: string, @Query() query: ReportQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.reportsService.findAll(tenantId, query, user);
  }

  @Get(':id')
  @Permissions('reports:read')
  findOne(@TenantId() tenantId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.reportsService.findOne(tenantId, id, user);
  }

  @Get(':id/download')
  @Permissions('reports:read')
  @ApiOperation({ summary: 'Download a generated Excel, CSV or PDF report' })
  async download(@TenantId() tenantId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Res() response: Response) {
    const { buffer, filename, report } = await this.reportsService.download(tenantId, id, user);
    response.setHeader('Content-Type', report.format === 'PDF' ? 'application/pdf' : report.format === 'CSV' ? 'text/csv' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    response.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    response.send(buffer);
  }

  @Post()
  @Permissions('reports:write')
  @ApiOperation({ summary: 'Queue a large report for background generation' })
  create(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Body() dto: CreateReportDto, @CurrentUser() user: AuthenticatedUser) {
    return this.reportsService.create(tenantId, actorId, dto, user);
  }

  @Patch(':id')
  @Permissions('reports:write')
  @ApiOperation({ summary: 'Update report metadata and re-queue generation' })
  update(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: UpdateReportDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reportsService.update(tenantId, actorId, id, dto, user);
  }

  @Delete(':id')
  @Permissions('reports:write')
  remove(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.reportsService.remove(tenantId, actorId, id, user);
  }
}
