/** BullMQ queue names shared by the API (producers) and the worker (consumers). */
export const QUEUES = {
  system: 'system',
  pdf: 'pdf-generation',
  images: 'image-processing',
  publishing: 'scheduled-publishing',
  notifications: 'notifications',
} as const;
export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];
