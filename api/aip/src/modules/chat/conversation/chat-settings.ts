import type { ClientChatSettings } from '@aip/contracts';
import type pg from 'pg';
import { lockCommerceAccount } from '../../commerce/commerce-account.js';

type StoredSettings = { receive_voice: boolean | null; auto_unlock_voice: boolean | null; auto_unlock_image: boolean | null };
const columns = 'receive_voice,auto_unlock_voice,auto_unlock_image';

function settingsView(row?: StoredSettings): ClientChatSettings {
  return {
    receiveVoice: row?.receive_voice ?? true,
    autoUnlockVoice: row?.auto_unlock_voice ?? false,
    autoUnlockImage: row?.auto_unlock_image ?? false,
  };
}

/** 读取账号级聊天设置，兼容尚未保存偏好的账号。 */
export async function readClientChatSettings(db: Pick<pg.Pool,'query'>, user: string) {
  const { rows: [row] } = await db.query<StoredSettings>(`select ${columns} from user_preferences where user_id=$1 limit 1`, [user]);
  return settingsView(row);
}

/** 在账号锁内合并聊天偏好，保留其他设备已保存的设置。 */
export async function saveClientChatSettings(pool: pg.Pool, user: string, patch: Partial<ClientChatSettings>) {
  const db = await pool.connect();
  try {
    await db.query('begin');
    await lockCommerceAccount(db,user);
    const values = [user,patch.receiveVoice,patch.autoUnlockVoice,patch.autoUnlockImage];
    const updated = await db.query<StoredSettings>(`update user_preferences set
      receive_voice=coalesce($2,receive_voice),auto_unlock_voice=coalesce($3,auto_unlock_voice),
      auto_unlock_image=coalesce($4,auto_unlock_image),updated_at=now()
      where user_id=$1 returning ${columns}`, values);
    const row = updated.rows[0] ?? (await db.query<StoredSettings>(`insert into user_preferences (user_id,${columns})
      values($1,coalesce($2,true),coalesce($3,false),coalesce($4,false)) returning ${columns}`, values)).rows[0];
    await db.query('commit');
    return settingsView(row);
  } catch (error) {
    await db.query('rollback');
    throw error;
  } finally {
    db.release();
  }
}
