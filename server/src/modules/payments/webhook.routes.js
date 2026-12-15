import express from 'express';
import { createWebhookController } from './webhook.controller.js';

export const RAZORPAY_WEBHOOK_PATH = '/payments/webhooks/razorpay';

export function createPaymentsWebhookRouter({ paymentsService, secret }) {
  const router = express.Router();
  router.post(RAZORPAY_WEBHOOK_PATH, express.raw({ type: 'application/json', limit: '256kb', inflate: false }),
    createWebhookController({ paymentsService, secret }));
  return router;
}
