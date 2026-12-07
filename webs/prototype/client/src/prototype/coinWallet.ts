export interface CoinBalances {
  coins: number;
  bonusCoins: number;
  withdrawableCoins: number;
}
export type CoinPurpose = "platform" | "market";

// 校验余额及来源额度，来源额度为总余额子集。
function validBalances(wallet: CoinBalances) {
  return (
    [wallet.coins, wallet.bonusCoins, wallet.withdrawableCoins].every(
      (value) => Number.isSafeInteger(value) && value >= 0,
    ) && wallet.bonusCoins <= wallet.coins - wallet.withdrawableCoins
  );
}

// 规划星币扣款，先赠送再普通余额最后卖出收入；角色交易不使用赠送额度。
export function planCoinSpend(
  wallet: CoinBalances,
  amount: number,
  purpose: CoinPurpose,
): CoinBalances | null {
  if (!validBalances(wallet) || !Number.isSafeInteger(amount) || amount <= 0)
    return null;
  const bonusCoins =
    purpose === "platform" ? Math.min(amount, wallet.bonusCoins) : 0;
  const regular = wallet.coins - wallet.bonusCoins - wallet.withdrawableCoins;
  const withdrawableCoins = Math.max(0, amount - bonusCoins - regular);
  return withdrawableCoins <= wallet.withdrawableCoins
    ? { coins: amount, bonusCoins, withdrawableCoins }
    : null;
}

// 校验提现资格与卖出收入额度，不改动余额。
export function canWithdrawCoins(
  wallet: CoinBalances,
  amount: number,
  member: string | null,
): boolean {
  return (
    member === "plusx5" &&
    validBalances(wallet) &&
    Number.isSafeInteger(amount) &&
    amount > 0 &&
    amount <= wallet.withdrawableCoins
  );
}

// 将单币扣款来源转换为订单明细。
export function formatCoinSpend(spent: CoinBalances): string {
  const regular = spent.coins - spent.bonusCoins - spent.withdrawableCoins;
  const sources = [
    spent.bonusCoins ? `赠送 ${spent.bonusCoins}` : "",
    regular ? `普通余额 ${regular}` : "",
    spent.withdrawableCoins ? `卖出收入 ${spent.withdrawableCoins}` : "",
  ].filter(Boolean);
  return `星币 −${spent.coins}（${sources.join(" · ")}）`;
}
