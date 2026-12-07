import { z } from 'zod';

export const giftIdSchema = z.string().regex(/^[a-z]{1,30}$/);
export const assetPriceSchema = z.number().int().min(1).max(100000);
export const heartTicketId = 'heart-ticket';
