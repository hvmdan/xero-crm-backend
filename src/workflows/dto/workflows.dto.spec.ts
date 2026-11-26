import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateWorkflowDto, WorkflowConditionDto } from './workflows.dto';

describe('Workflow DTOs', () => {
  it('keeps a condition value through whitelist validation', async () => {
    const dto = plainToInstance(WorkflowConditionDto, { field: 'payload.score', operator: 'gte', value: 50 });
    expect(await validate(dto)).toHaveLength(0);
  });

  it('accepts a workflow with nested conditions and actions', async () => {
    const dto = plainToInstance(CreateWorkflowDto, {
      name: 'Spec workflow',
      trigger: 'MANUAL',
      conditions: [{ field: 'payload.score', operator: 'gte', value: 50 }],
      actions: [{ type: 'CREATE_TASK', config: { title: 'Follow up' } }],
    });
    expect(await validate(dto)).toHaveLength(0);
  });
});
