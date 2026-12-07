export const CLIENT_MARKET_CHANNEL='aip:client:market';

/** 查询当前生效的付费会员资格。 */
export function marketMembershipSql(user:string, seller=false) {
  return `exists (select 1 from membership_terms member where member.user_id=${user}
    and member.start_at<=statement_timestamp() and member.end_at>statement_timestamp()
    and ${seller ? "member.tier='plusx5'" : "member.tier in ('plus','plusx5')"})`;
}

/** 校验公开角色、持有人或当前有效的共享参与者。 */
export function characterInteractionSql(user:string) {
  return `(c.private_owner_id is null or c.private_owner_id=${user} or exists (
    select 1 from character_market_offers offer join character_market_access access on access.offer_id=offer.id and access.user_id=${user}
    join users owner on owner.id=offer.seller_id and owner.status='active'
    where offer.character_id=c.id and offer.seller_id=c.private_owner_id and offer.kind='share' and offer.status='open'
      and ${marketMembershipSql(user)} and ${marketMembershipSql('offer.seller_id',true)}
  ))`;
}
