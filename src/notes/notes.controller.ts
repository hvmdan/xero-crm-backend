import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@/common/decorators/access.decorator';
import { AuthenticatedUser, CurrentUser, TenantId } from '@/common/decorators/current-user.decorator';
import { NotesService } from './notes.service';
import { CreateNoteDto, NoteQueryDto, UpdateNoteDto } from './dto/notes.dto';

@ApiTags('Notes')
@Controller('notes')
export class NotesController {
  constructor(private readonly notesService: NotesService) {}

  @Get()
  @Permissions('notes:read')
  findAll(@TenantId() tenantId: string, @Query() query: NoteQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.notesService.findAll(tenantId, query, user);
  }

  @Get(':id')
  @Permissions('notes:read')
  findOne(@TenantId() tenantId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.notesService.findOne(tenantId, id, user);
  }

  @Post()
  @Permissions('notes:write')
  @ApiOperation({ summary: 'Add an internal note to a customer, contact, lead or deal' })
  create(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Body() dto: CreateNoteDto, @CurrentUser() user: AuthenticatedUser) {
    return this.notesService.create(tenantId, actorId, dto, user);
  }

  @Patch(':id')
  @Permissions('notes:write')
  update(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: UpdateNoteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.notesService.update(tenantId, actorId, id, dto, user);
  }

  @Delete(':id')
  @Permissions('notes:delete')
  remove(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.notesService.remove(tenantId, actorId, id, user);
  }
}
