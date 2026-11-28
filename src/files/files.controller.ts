import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { Response } from 'express';
import { Permissions } from '@/common/decorators/access.decorator';
import { AuthenticatedUser, CurrentUser, TenantId } from '@/common/decorators/current-user.decorator';
import { FilesService } from './files.service';
import { buildContentDisposition } from './content-disposition';
import { FileQueryDto, UploadFileDto } from './dto/files.dto';

@ApiTags('Files')
@Controller('files')
export class FilesController {
  constructor(
    private readonly filesService: FilesService,
    private readonly config: ConfigService,
  ) {}

  @Post('upload')
  @Permissions('files:write')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload and associate a validated document' })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: parseInt(process.env.STORAGE_MAX_FILE_SIZE ?? '10485760', 10) },
    }),
  )
  upload(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: UploadFileDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.filesService.upload(tenantId, actorId, file, dto, user);
  }

  @Get()
  @Permissions('files:read')
  findAll(@TenantId() tenantId: string, @Query() query: FileQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.filesService.findAll(tenantId, query, user);
  }

  @Get(':id')
  @Permissions('files:read')
  findOne(@TenantId() tenantId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.filesService.findOne(tenantId, id, user);
  }

  @Get(':id/download')
  @Permissions('files:read')
  @ApiOperation({ summary: 'Download a tenant-scoped document' })
  async download(
    @TenantId() tenantId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Res() response: Response,
  ) {
    const { document, buffer } = await this.filesService.download(tenantId, id, user);
    response.setHeader('Content-Type', document.mimeType);
    response.setHeader('Content-Disposition', buildContentDisposition(document.originalName));
    response.setHeader('Content-Length', buffer.length);
    response.send(buffer);
  }

  @Delete(':id')
  @Permissions('files:delete')
  remove(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.filesService.remove(tenantId, actorId, id, user);
  }
}
