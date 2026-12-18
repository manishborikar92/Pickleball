import { createNotificationsService } from '../../src/modules/notifications/notifications.service.js';
import { createNotificationsRepository } from '../../src/modules/notifications/notifications.repository.js';

export const createNotificationServiceForTest = (prisma) => createNotificationsService({ repository: createNotificationsRepository({ prisma }), transport: { async send() { return { provider: 'dry_run', delivered: true }; } } });
