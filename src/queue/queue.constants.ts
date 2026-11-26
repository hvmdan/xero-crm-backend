export const QUEUES = {
  EMAIL: 'crm-email',
  REMINDERS: 'crm-reminders',
  WORKFLOWS: 'crm-workflows',
  WEBHOOKS: 'crm-webhooks',
  WHATSAPP: 'crm-whatsapp',
  REPORTS: 'crm-reports',
} as const;

export const JOBS = {
  SEND_EMAIL: 'send-email',
  PROCESS_REMINDER: 'process-reminder',
  RUN_WORKFLOW: 'run-workflow',
  DELIVER_WEBHOOK: 'deliver-webhook',
  SEND_WHATSAPP: 'send-whatsapp',
  GENERATE_REPORT: 'generate-report',
  RUN_SCHEDULED_WORKFLOW: 'run-scheduled-workflow',
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

/** Default retry policy: 5 attempts with exponential backoff. */
export const DEFAULT_JOB_OPTIONS = {
  attempts: 5,
  backoff: { type: 'exponential' as const, delay: 5000 },
  removeOnComplete: { age: 86400, count: 1000 },
  removeOnFail: { age: 7 * 86400 },
};
