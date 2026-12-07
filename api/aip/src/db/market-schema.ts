import { index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const characterMarketOffers = pgTable('character_market_offers', {
  id:uuid('id'), characterId:uuid('character_id'), sellerId:uuid('seller_id'), buyerId:uuid('buyer_id'),
  kind:text('kind'), status:text('status'), price:integer('price'), note:text('note'),
  createdAt:timestamp('created_at',{withTimezone:true}).defaultNow(),
  updatedAt:timestamp('updated_at',{withTimezone:true}).defaultNow(),
}, t=>[
  index('market_offer_id_idx').on(t.id),
  index('market_offer_character_status_idx').on(t.characterId,t.status),
  index('market_offer_seller_idx').on(t.sellerId,t.updatedAt),
  index('market_offer_buyer_idx').on(t.buyerId,t.updatedAt),
  index('market_offer_status_time_idx').on(t.status,t.updatedAt,t.id),
]);

export const characterMarketAccess = pgTable('character_market_access', {
  offerId:uuid('offer_id'), userId:uuid('user_id'),
}, t=>[index('market_access_offer_user_idx').on(t.offerId,t.userId)]);

