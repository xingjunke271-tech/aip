import type pg from 'pg';
import type { ChatAllowance, CheckInReward, CheckInStatus, MembershipTerm } from '@aip/contracts';

type Queryable = Pick<pg.Pool, 'query'>;
type QuotaRow = {
  day: string; previousDay: string; permanent: number; dailyLimit: number; dailyUsed: number;
  checkInChats: number; checkInUsed: number; position: number | null; reward: CheckInStatus['reward'] | null;
};

export const memberTermColumns = 'tier,months,start_at as "startAt",end_at as "endAt",daily_chats as "dailyChats",check_in_tickets as "checkInTickets"';

// 计算本地自然日的会员额度，会员当天到期后仍保留当天额度。
export const chatAllowanceJoin = `
  cross join lateral (
    select coalesce((select p.timezone from user_preferences p where p.user_id=v.user_id limit 1),'Asia/Shanghai') as zone
  ) tz
  cross join lateral (select (now() at time zone tz.zone)::date as today) local_day
  left join chat_quota_accounts qa on qa.user_id=v.user_id
  left join chat_quota_days qd on qd.user_id=v.user_id and qd.day=local_day.today::text
  left join lateral (
    select max(m.daily_chats) as limit_today from membership_terms m
    where m.user_id=v.user_id and m.start_at<=now()
      and m.end_at>(local_day.today::timestamp at time zone tz.zone)
  ) daily on true
`;
export const hasChatAllowance = `(
  coalesce(qa.permanent,100)>0 or coalesce(qd.check_in_chats,0)>coalesce(qd.check_in_used,0)
  or coalesce(daily.limit_today,0)>coalesce(qd.daily_used,0)
)`;
export const memberPrioritySql = `(u.created_at+interval '72 hours'>now() or exists (
  select 1 from membership_terms m where m.user_id=u.id and m.start_at<=now() and m.end_at>now()
))`;

// 在业务事务中锁定用户，统一串行化购买、发放与消费。
export async function lockCommerceAccount(db: pg.PoolClient, userId: string) {
  await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))', ['user:'+userId]);
}

// 查询仍有效和已排期的付费期限，按生效时间排序。
export async function readMembershipTerms(db: Queryable, userId: string) {
  return (await db.query<MembershipTerm>(`
    select ${memberTermColumns} from membership_terms where user_id=$1 and end_at>now() order by start_at
  `, [userId])).rows;
}

// 读取注册赠送的模型容灾和优先队列体验截止时间。
export async function readTrialEnd(db: Queryable, userId: string) {
  return (await db.query<{ end: Date }>(`
    select created_at+interval '72 hours' as "end" from users
    where id=$1 and created_at+interval '72 hours'>now()
  `, [userId])).rows[0]?.end?.toISOString() ?? null;
}

// 读取本轮是否走默认容灾，以及普通用户固定使用的模型通道。
export async function readClientChatRouting(db: Queryable, userId: string) {
  return (await db.query<{ member: boolean; ordinaryModelId: string | null }>(`
    select coalesce(${memberPrioritySql},false) as member,
      (select ordinary_model_id from membership_routing where id='chat' limit 1) as "ordinaryModelId"
    from users u where u.id=$1
  `,[userId])).rows[0];
}

// 读取当前自然日、已领签到奖励和各来源的用量。
async function readQuotaRow(db: Queryable, userId: string) {
  return (await db.query<QuotaRow>(`
    select local_day.today::text as day,(local_day.today-1)::text as "previousDay",
      coalesce(qa.permanent,100) as permanent,coalesce(daily.limit_today,0) as "dailyLimit",
      coalesce(qd.daily_used,0) as "dailyUsed",coalesce(qd.check_in_chats,0) as "checkInChats",
      coalesce(qd.check_in_used,0) as "checkInUsed",qd.check_in_position as position,qd.check_in_reward as reward
    from (select $1::uuid as user_id) v ${chatAllowanceJoin}
  `, [userId])).rows[0]!;
}

function allowance(row: QuotaRow): ChatAllowance {
  return { checkIn: Math.max(0,row.checkInChats-row.checkInUsed),
    daily: Math.max(0,row.dailyLimit-row.dailyUsed), permanent: row.permanent };
}

// 读取账号当前可用的签到、会员与永久聊天额度。
export async function readChatAllowance(db: Queryable, userId: string) {
  return allowance(await readQuotaRow(db,userId));
}

// 在注册事务内建立永久聊天额度并发放新用户礼包。
export async function grantStarterChatAllowance(db: pg.PoolClient, userId: string) {
  await db.query('insert into chat_quota_accounts(user_id,permanent) values ($1,100)', [userId]);
}

// 在同一资产事务内增加永久聊天额度。
export async function addPermanentChatAllowance(db: pg.PoolClient, userId: string, quantity: number) {
  const updated = await db.query('update chat_quota_accounts set permanent=permanent+$2 where user_id=$1', [userId,quantity]);
  if (!updated.rowCount) await db.query('insert into chat_quota_accounts(user_id,permanent) values ($1,100+$2)', [userId,quantity]);
}

// 在用户事务锁内按签到、会员、永久顺序扣减一轮额度。
export async function consumeChatAllowance(db: pg.PoolClient, userId: string) {
  const row = await readQuotaRow(db,userId);
  const quota = allowance(row);
  if (quota.checkIn > 0 || quota.daily > 0) {
    const [daily,checkIn] = quota.checkIn > 0 ? [0,1] : [1,0];
    const updated = await db.query(`
      update chat_quota_days set daily_used=daily_used+$3,check_in_used=check_in_used+$4 where user_id=$1 and day=$2
    `, [userId,row.day,daily,checkIn]);
    if (!updated.rowCount) await db.query(`
      insert into chat_quota_days(user_id,day,daily_used,check_in_used) values ($1,$2,$3,$4)
    `, [userId,row.day,daily,checkIn]);
    return true;
  }
  if (!quota.permanent) return false;
  const updated=await db.query(`
    update chat_quota_accounts set permanent=permanent-1 where user_id=$1 and permanent>0
  `, [userId]);
  if (!updated.rowCount) {
    await db.query('insert into chat_quota_accounts(user_id,permanent) values ($1,99)',[userId]);
  }
  return true;
}

const checkInGifts = ['coffee','chocolate','musicbox'];

// 按当日签到进度计算当前档位的应领权益。
function checkInReward(position: number, active: MembershipTerm | null): CheckInReward {
  const gift = position === 7 ? checkInGifts[active?.tier === 'plusx5' ? 2 : active ? 1 : 0]! : null;
  return {
    chats: active ? 0 : position === 3 ? 12 : 6,
    tickets: active ? active.checkInTickets*(position === 3 ? 2 : 1) : 0,
    gift,
  };
}

// 比较当日实际发放与当前会员权益，计算尚未领取的券和更高档礼物。
function memberSupplement(position: number, received: CheckInReward, active: MembershipTerm | null) {
  if (!active) return null;
  const current=checkInReward(position,active);
  const tickets=Math.max(0,current.tickets-received.tickets);
  const gift=current.gift && checkInGifts.indexOf(current.gift)>checkInGifts.indexOf(received.gift??'')
    ? current.gift : null;
  return tickets || gift ? {tickets,gift} : null;
}

// 返回签到奖励快照和当前可补领的会员奖励。
async function readCheckIn(db: Queryable, userId: string, active: MembershipTerm | null, row: QuotaRow): Promise<CheckInStatus> {
  if (row.position && row.reward) {
    return { position:row.position,claimed:true,reward:row.reward,supplement:memberSupplement(row.position,row.reward,active) };
  }
  const previous = (await db.query<{ position: number }>(`
    select check_in_position as position from chat_quota_days where user_id=$1 and day=$2
  `, [userId,row.previousDay])).rows[0]?.position ?? 0;
  const position = previous % 7 + 1;
  return { position,claimed:false,reward:checkInReward(position,active),supplement:null };
}

// 复用同一份当天记录，计算账号的聊天额度和签到状态。
export async function readDailyAccountBenefits(db: Queryable, userId: string, active: MembershipTerm | null) {
  const row=await readQuotaRow(db,userId);
  return {quota:allowance(row),checkIn:await readCheckIn(db,userId,active,row)};
}

// 在用户锁内领取签到或补领会员奖励，累计记录当日已发的资产。
export async function claimCheckIn(db: pg.PoolClient, userId: string, active: MembershipTerm | null) {
  const row = await readQuotaRow(db,userId);
  const status = await readCheckIn(db,userId,active,row);
  const granted=status.claimed?status.supplement:status.reward;
  if (!granted) return status;
  const reward={...status.reward};
  if (status.claimed) {
    reward.tickets+=granted.tickets;
    if (granted.gift) {
      const previous=reward.gifts ?? (reward.gift ? [reward.gift] : []);
      reward.gifts=[...previous,granted.gift];
      reward.gift=granted.gift;
    }
  }
  if (status.claimed) {
    const updated=await db.query('update chat_quota_days set check_in_reward=$3 where user_id=$1 and day=$2',
      [userId,row.day,JSON.stringify(reward)]);
    if (updated.rowCount!==1) throw new Error('CHECK_IN_RECORD_CHANGED');
  } else {
    const fields = [userId,row.day,status.position,reward.chats,JSON.stringify(reward)];
    const updated = await db.query(`
      update chat_quota_days set check_in_position=$3,check_in_chats=$4,check_in_reward=$5 where user_id=$1 and day=$2
    `, fields);
    if (!updated.rowCount) await db.query(`
      insert into chat_quota_days(user_id,day,check_in_position,check_in_chats,check_in_reward) values ($1,$2,$3,$4,$5)
    `, fields);
  }
  if (granted.tickets) {
    const credited = await db.query('update user_asset_balances set tickets=tickets+$2 where user_id=$1',[userId,granted.tickets]);
    if (!credited.rowCount) await db.query(`
      insert into user_asset_balances(user_id,gifted,paid,withdrawable,tickets) values ($1,0,0,0,$2)
    `, [userId,granted.tickets]);
  }
  if (granted.gift) {
    const gifted = await db.query('update user_gift_inventory set quantity=quantity+1 where user_id=$1 and gift_id=$2',[userId,granted.gift]);
    if (!gifted.rowCount) await db.query('insert into user_gift_inventory(user_id,gift_id,quantity) values ($1,$2,1)',[userId,granted.gift]);
  }
  return { ...status,claimed:true,reward,supplement:null };
}
