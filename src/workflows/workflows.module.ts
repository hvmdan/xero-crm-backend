import { Module } from '@nestjs/common';
import { LeadsModule } from '@/leads/leads.module';
import { TasksModule } from '@/tasks/tasks.module';
import { NotificationsModule } from '@/notifications/notifications.module';
import { WorkflowsController } from './workflows.controller';
import { WorkflowsService } from './workflows.service';

@Module({
  imports: [LeadsModule, TasksModule, NotificationsModule],
  controllers: [WorkflowsController],
  providers: [WorkflowsService],
  exports: [WorkflowsService],
})
export class WorkflowsModule {}
