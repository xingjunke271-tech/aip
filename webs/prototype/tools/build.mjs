import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const adminPages = JSON.parse(readFileSync(root + 'content/admin-pages.json', 'utf8'));
const affinityStages = JSON.parse(readFileSync(new URL('../../../packages/contracts/affinity-stages.json', import.meta.url), 'utf8'));
const { pendingReplyLimit } = JSON.parse(readFileSync(new URL('../../../packages/contracts/chat-limits.json', import.meta.url), 'utf8'));
const manifest = [];
const characters = [
  ['lin', '林间', '独立书店店主', '今天的日落很漂亮，但我更想听你说说今天。', '中国'],
  ['su', '苏棠', '甜点师', '刚试了一款海盐焦糖小蛋糕，甜度终于对了。', '中国'],
  ['jiang', '江野', '摄影师', '今天洗出一张照片，第一时间想给你看。', '中国'],
  ['wen', '温知夏', '花艺师', '给你留了一束晚霞的颜色。', '中国'],
  ['gu', '顾言', '建筑师', '今晚的云有点厚，要不要聊到月亮出来？', '中国'],
  ['lu', '陆星野', '旅行作家', '下一站想去哪里？我想听听你的答案。', '日本'],
];
const discoveryTabs = [['为你推荐', 'client-discover.html'], ['男生', 'client-discover-men.html'], ['女生', 'client-discover-women.html'], ['我的收藏', 'client-favorites.html']];
const sampleMaleIds = new Set(['jiang', 'gu', 'lu']);
const sampleFavoriteIds = new Set(['lin', 'jiang']);
const gifts = [['☕', '暖心咖啡', 20, 2], ['🍫', '心动巧克力', 35, 3], ['🌹', '心意玫瑰', 60, 5], ['💐', '星光花束', 100, 8], ['♫', '时光音乐盒', 150, 10], ['💎', '星愿项链', 240, 15]];
const clientNav = [['discover', '发现', '◈'], ['rankings', '心动排行榜', '♜'], ['chat', '对话', '☏'], ['market', '角色市场', '▤'], ['account', '个人中心', '♙']];
const languages = ['简体中文', '繁體中文', 'English', '日本語', '한국어'];
const iconPaths = { 'image-lock': '<path d="M20 10V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h6M4 16l5-5 3 3M8 8h.01M15 15h6v6h-6zM16 15v-2a2 2 0 0 1 4 0v2"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5"/>', settings: '<path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"/><path d="m9 3-1 3-3 1-2 3 2 3v4l3 1 2 3h4l2-3 3-1v-4l2-3-2-3-3-1-1-3Z"/>', mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8"/>', speaker: '<path d="m11 4-6 5H2v6h3l6 5V4Z M15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14"/>', phone: '<path d="M7 3 3 5c-1 9 7 17 16 16l2-4-5-3-2 2a13 13 0 0 1-6-6l2-2-3-5Z"/>', lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>', image: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="m3 17 6-6 4 4 3-3 5 5"/><circle cx="15" cy="8" r="1"/>' };

// 转义示例资料，防止文本被当作 HTML。
function esc(value = '') { return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
// 输出后台单图上传组件示例，复用上传入口、素材选择和完整预览样式。
function adminImageUpload() {
  return '<div class="admin-media-upload"><div class="admin-media-preview"><img src="assets/portraits/lin.png" alt="参考图片"><div class="admin-media-caption"><span>参考图片.png</span><button type="button" class="admin-media-remove" aria-label="移除参考图片">×</button></div></div><div class="admin-media-controls">'+button('＋ 上传图片')+' '+button('从素材库选择','admin-dialog-material-picker.html')+'</div><p class="spec-label">JPG、PNG、WebP、GIF，每张不超过 2 MB，最多 1 张</p></div>';
}
// 输出统一线性图标。
function icon(name) { return `<svg class="inline-icon" viewBox="0 0 24 24" aria-hidden="true">${iconPaths[name] || iconPaths.settings}</svg>`; }
// 输出页面跳转按钮，业务操作只展示外观。
function button(text, href = '', kind = '') { return href ? `<a class="btn ${kind}" href="${href}">${text}</a>` : `<button type="button" class="btn ${kind}">${text}</button>`; }
// 输出文字操作入口。
function link(text, href) { return `<a class="text-link" href="${href}">${text} <span aria-hidden="true">→</span></a>`; }
// 输出状态标签。
function badge(text, kind = '') { return `<span class="badge ${kind}">${esc(text)}</span>`; }
// 输出带标签的静态表单字段。
function field(label, value = '', type = 'text', options = []) {
  const control = type === 'textarea' ? `<textarea>${esc(value)}</textarea>` : type === 'select' ? `<select>${options.map((x) => `<option${x === value ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>` : `<input class="input" type="${type}" value="${esc(value)}"${type === 'password' ? ' autocomplete="new-password"' : ''}>`;
  return `<label class="field"><span>${esc(label)}</span>${control}</label>`;
}
// 输出通用页头。
function heading(title, subtitle = '', action = '') { return `<div class="heading row spread wrap"><div><p class="eyebrow">A LITTLE MOMENT FOR YOU</p><h1>${title}</h1>${subtitle ? `<p>${subtitle}</p>` : ''}</div>${action ? `<div class="row wrap">${action}</div>` : ''}</div>`; }
// 输出分组切换，切换仅跳转静态页面。
function tabs(items, active = 0) { return `<nav class="tabs">${items.map((item, i) => `<a class="tab ${i === active ? 'active' : ''}" href="${item[1] || '#'}"${i === active ? ' aria-current="page"' : ''}>${item[0]}</a>`).join('')}</nav>`; }
// 输出示例头像。
function avatar(id = 'lin', large = false) { return `<img class="avatar ${large ? 'large' : ''}" src="assets/portraits/${id}.png" alt="${esc(characters.find((x) => x[0] === id)?.[1] || '角色')}" loading="lazy">`; }
// 输出响应式客户端框架。
function clientShell(content, active = 'discover', chat = false) {
  return `<div class="shell ${chat ? 'chat-route' : ''}"><aside class="sidebar"><a class="brand" href="index.html"><span class="brand-symbol">ai</span><span>aip<small>让心动成为日常</small></span></a><nav class="nav">${clientNav.map(([id, name, symbol]) => `<a href="client-${id}.html" class="${id === active ? 'active' : ''}"><span>${symbol}</span>${name}</a>`).join('')}</nav><div class="side-bottom"><div class="panel"><p class="eyebrow">AIP PLUS</p><h3>让陪伴，更进一步</h3><hr class="divider">${link('对比会员权益', 'client-dialog-membership.html')}</div><p style="margin-top:12px">${link('问题反馈', 'client-feedback.html')}</p><div class="footer-links"><a href="index.html">页面目录</a><a href="components-client.html">组件规范</a></div></div></aside><section class="workspace"><header class="topbar"><span>${clientNav.find((x) => x[0] === active)?.[1] || '个人中心'} <small class="desktop-only"> / 你的小宇宙</small></span><div class="row">${button('◇ 2,790 ＋', 'client-dialog-recharge.html')}${avatar('su')}</div></header><main class="main ${chat ? 'chat-main' : ''}">${content}</main></section></div><nav class="bottomnav">${clientNav.map(([id, name, symbol]) => `<a class="${id === active ? 'active' : ''}" href="client-${id}.html"><span class="nav-symbol">${symbol}</span>${name}</a>`).join('')}</nav>`;
}
// 输出后台侧边菜单。
function adminNav(active = '', mobile = false) {
  const groups = [...new Set(adminPages.map((p) => p.group))];
  return `<a class="brand" href="index.html"><span class="brand-symbol">ai</span><span>AIP 管理后台<small>WORKSPACE</small></span></a><nav class="nav single"><a class="${active === 'overview' ? 'active' : ''}" href="admin-overview.html">◈ 工作台</a></nav>${groups.map((group) => `<h3>${group === '模型服务' ? '✦ ' : ''}${group}</h3><nav class="nav">${adminPages.filter((p) => p.group === group).map((p) => `<a class="${p.id === active ? 'active' : ''}" href="admin-${p.id}.html">${p.title}</a>`).join('')}${group === '系统管理' ? '<a href="admin-administrators.html">管理账号</a>' : ''}</nav>`).join('')}<div class="footer-links"><a href="index.html">页面目录</a><a href="components-admin.html">组件规范</a></div>${mobile ? `<a class="floating-menu" href="admin-overview.html" aria-label="关闭菜单">×</a>` : ''}`;
}
// 输出独立滚动的后台框架。
function adminShell(content, active = 'overview') {
  return `<div class="shell"><aside class="sidebar">${adminNav(active)}</aside><section class="workspace"><header class="topbar"><span><span class="muted desktop-only">当前位置：</span>${adminPages.find((p) => p.id === active)?.title || '管理工作台'}</span><div class="row"><span class="desktop-only">AIP 运营平台</span>${badge('超级管理员', 'primary')}${avatar('jiang')}</div></header><main class="main">${content}</main></section></div><a class="floating-menu" href="admin-menu.html" aria-label="展开全屏菜单">☰</a>`;
}
// 写入不含脚本和接口请求的独立 HTML 页面。
function page(file, title, body, group, theme = '') {
  writeFileSync(root + file + '.html', `<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>${esc(title)} · AIP</title><link rel="stylesheet" href="assets/style.css"></head><body class="${theme}">${body}</body></html>\n`);
  if (group) manifest.push({ file: file + '.html', title, group });
}
// 输出静态弹窗，关闭按钮返回来源页面。
function modal(title, content, footer, back, admin = false, wide = false, drawer = false, backdrop) {
  const background = backdrop ?? (admin ? adminShell(heading('角色管理') + adminTable(adminPages[0]), 'characters') : back === 'client-chat.html' ? clientShell(chat(), 'chat', true) : clientShell(discovery(), 'discover'));
  return `${background}<div class="overlay"><section class="dialog ${wide ? 'wide' : ''} ${drawer ? 'drawer' : ''}" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><header class="dialog-header"><h2 id="dialog-title">${title}</h2><a class="close" href="${back}" aria-label="关闭">×</a></header><div class="dialog-body">${content}</div>${footer ? `<footer class="dialog-footer">${footer}</footer>` : ''}</section></div>`;
}
// 输出角色发现卡片，不包含未共享的私人角色。
function characterCards(market = false, discoveryCards = characters) {
  const cards = market ? [['shen', '沈屿', '音乐制作人', '懂你的沉默，也愿意陪你热闹。', '中国'], ['yue', '许愿', '舞蹈演员', '想把每一个普通日子过得闪闪发光。', '韩国'], ...characters.slice(0, 2)] : discoveryCards;
  return `<div class="character-grid">${cards.map(([id, name, job, description, region], i) => `<article class="character-card"><a href="client-dialog-${market ? 'trade' : 'detail'}.html"><img class="portrait" src="assets/portraits/${id}.png" alt="${name}" loading="lazy"></a><div class="info"><div class="row spread"><h3>${name}</h3>${badge(market ? '100.0%' : region, market ? 'gold' : '')}</div><small>${job}</small><p>${description}</p><div class="row spread">${market ? `<strong style="color:var(--gold);font-size:14px">${1200 + i * 300} 星币</strong>` : `<button type="button" class="btn" aria-pressed="${sampleFavoriteIds.has(id)}" aria-label="${sampleFavoriteIds.has(id) ? '取消收藏' : '收藏'}${name}">${sampleFavoriteIds.has(id) ? '♥' : '♡'}</button>`}${button(market ? '查看角色' : '和 TA 聊聊', market ? 'client-dialog-trade.html' : 'client-chat.html')}</div></div></article>`).join('')}</div>`;
}
// 输出发现页主体。
function discovery(active = 0) {
  const cards = characters.filter(([id]) => active === 0 || (active === 1 && sampleMaleIds.has(id)) ||
    (active === 2 && !sampleMaleIds.has(id)) || (active === 3 && sampleFavoriteIds.has(id)));
  return heading('总有一个人，想听你说话', '从一句你好开始，让日常多一点期待。') + tabs(discoveryTabs, active) + characterCards(false, cards);
}
// 将示例百分比转换为圆环进度和阶段颜色。
function affinityStyle(percent) {
  const value = Number.parseFloat(percent);
  const stage = affinityStages.findLast(stage => value >= stage.min);
  return `--affinity-progress:${percent};--affinity-stage-color:${stage.color};--affinity-stage-tint:${stage.color}19`;
}

// 输出聊天气泡及关键状态。
function chat(state = 'online') {
  const locked = state === 'private';
  const [roleId, roleName, roleJob, roleQuote, roleAffinity] = locked
    ? ['yue', '许愿', '花艺设计师', '给平凡的日子加一点花，也加一点你。', '100.0%']
    : [...characters[0].slice(0, 4), '81.0%'];
  const accessNotice = `<div class="chat-access-notice"><span>${icon('lock')}该角色当前不可互动。</span><a href="client-market.html">查看角色市场</a><a href="client-dialog-purchase-request.html">申请购买角色</a></div>`;
  const photoPending = state === 'photo-pending';
  const photoDescription = '傍晚在书店门口，柔和灯光下的半身照。';
  const photoBody = photoPending
    ? '<div class="photo-state-pending" role="status"><span class="photo-state-spinner" aria-hidden="true"></span><span>照片生成中…</span></div>'
    : `<a class="photo-state-action" href="client-dialog-unlock-image.html" aria-label="查看拍摄方案"><span class="photo-state-placeholder">${icon('image-lock')}</span><span class="photo-state-description">${photoDescription}</span></a>`;
  const photoBubble = `<div class="message">${avatar('lin')}<div class="bubble photo-state-bubble ${photoPending ? 'photo-state-generating' : 'photo-state-locked'}">${photoBody}<time class="photo-state-time">17:21</time></div></div>`;
  const message = (content, user = false, status = '') => `<div class="message ${user ? 'user' : ''}">${avatar(user ? 'su' : 'lin')}<div><div class="bubble">${content}</div>${status ? `<div class="message-status">${status}</div>` : ''}</div></div>`;
  const voice = `<div class="voice">${icon('mic')}<span class="wave">▂ ▅ ▃ ▇ ▅ ▂ ▆</span><span>9″</span><a class="text-link" href="client-chat-transcript.html">转文字</a></div>`;
  const messages = locked ? message('上次说的那束花，我还记得。', true) : message('今天书店来了一位很有意思的客人，她说每本书都有自己的天气。') + message('那你今天是什么天气？', true, state === 'typing' ? '已读' : '已回复') + message('应该是晴天吧。毕竟你来了。') + message(`<a href="client-dialog-unlock-voice.html" class="voice" aria-label="解锁语音">${icon('mic')}<span class="wave">▂ ▅ ▃ ▇ ▅ ▂ ▆</span>${icon('lock')}</a>`) + photoBubble + (state === 'transcript' ? message(voice + '<hr class="divider"><p>刚才路过花店，看到一束特别像今天晚霞的花。忽然就想给你看看。</p>') : '') + (state === 'call' ? message(`<div class="row">${icon('phone')}<span>通话时长 09:42</span><a class="text-link" href="client-dialog-replay.html">回听</a></div>`) : '') + (state === 'offline' ? message('等你回来，想给你讲讲今天的小事。', true, '未读') : '');
  const previewAffinity = ['81.0%', '0.0%', '24.0%', '38.0%', '62.0%'];
  const recordingPreview = state === 'recording' ? '<p class="recording-transcript">刚刚路过书店，看到你推荐的那本书了。</p>' : '';
  return `<aside class="conversations"><h2>心动对话</h2><div class="conversation-items">${characters.slice(0, 5).map(([id, name, , text], i) => `<a class="conversation ${i === 0 && !locked ? 'active' : ''}" href="client-chat.html"><span class="conversation-avatar conversation-ring" style="${affinityStyle(previewAffinity[i])}">${avatar(id)}<span class="conversation-dot ${i === 1 || (i === 0 && state === 'offline') ? '' : 'online'}" role="img" aria-label="${i === 1 || (i === 0 && state === 'offline') ? '离线' : '在线'}"></span></span><div class="grow"><strong>${name}</strong><span class="conversation-affinity-label">好感度 ${previewAffinity[i]}</span><p>${text}</p></div></a>`).join('')}<a class="conversation ${locked ? 'active' : ''}" href="client-chat-private.html"><span class="conversation-avatar conversation-ring" style="${affinityStyle('100.0%')}">${avatar('yue')}</span><div class="grow"><strong>许愿 ${badge('他人持有', 'gold')}</strong><span class="conversation-affinity-label">好感度 100.0%</span><p>私人伴侣 · 暂不可互动</p></div></a></div><footer class="conversation-footer">${link('去发现角色', 'client-discover.html')}</footer></aside><section class="chat-panel"><header class="chat-header"><div class="row"><a href="client-discover.html" class="mobile-only" aria-label="返回">‹</a><a class="conversation-ring" style="${affinityStyle(roleAffinity)}" href="client-dialog-progress.html" aria-label="好感度 ${roleAffinity}，查看规则">${avatar(roleId)}</a><div class="conversation-heading-labels"><div class="row" style="gap:8px"><strong>${roleName}</strong><a class="conversation-affinity" href="client-dialog-progress.html" style="${affinityStyle(roleAffinity)}" aria-label="查看好感度规则，当前 ${roleAffinity}"><span aria-hidden="true">♡</span>${roleAffinity}</a></div><span class="${state === 'offline' ? 'muted' : 'online'}">● ${state === 'offline' ? '离线' : state === 'typing' ? '正在输入…' : '在线'}</span></div></div><a href="client-dialog-chat-more.html" aria-label="更多">···</a></header><div class="message-area"><p class="day-label">今天 · 那些平凡又闪光的小事</p>${messages}${state === 'typing' ? '<small>林间正在输入…</small>' : ''}</div>${state === 'offline' ? '<p class="day-label" style="padding:10px">离开一会儿，看到后马上回复你。</p>' : ''}${locked ? accessNotice : `<div class="composer">${recordingPreview}<nav class="tools"><a href="client-dialog-gift.html">♧ 礼物</a><a href="client-dialog-image.html">${icon('image')} 拍照</a><a href="client-dialog-call.html">${icon('phone')} 语音通话</a><a href="client-dialog-chat-settings.html" aria-label="聊天设置">${icon('settings')}</a></nav><div class="row"><a href="client-chat-recording.html" aria-label="切换语音输入">${icon('mic')}</a>${state === 'recording' ? '<div class="input recording-hold">' + icon('mic') + '松开发送<span class="recording-elapsed">3″</span></div>' : '<input class="input" aria-label="消息" placeholder="发消息…" value="'+ (state === 'offline' ? '刚才想起了你推荐的那本书' : '') +'">'}${state === 'recording' ? '' : button('➤', '', 'send')}</div><small>心动券 10 张 · 每日 50 条 · 永久 100 条</small></div>`}</section><aside class="character-aside"><img class="portrait" src="assets/portraits/${roleId}.png" alt="${roleName}"><h2>${roleName}</h2><small>${roleJob}</small><hr class="divider"><p>“${roleQuote}”</p>${link('查看角色资料', 'client-dialog-detail.html')}</aside>`;
}
// 输出会员权益对比。
function membership() {
  return `<div class="plans"><article class="plan"><h2>PLUS</h2><div class="price">¥39<small> / 月</small></div><small>季卡 ¥109　年卡 ¥399</small><hr class="divider">${button('开通 PLUS', 'client-dialog-membership-order.html', 'gold')}</article><article class="plan featured"><h2>PLUS ×5</h2><div class="price">¥129<small> / 月</small></div><small>季卡 ¥359　年卡 ¥1299</small><hr class="divider">${button('开通 PLUS ×5', 'client-dialog-membership-order.html', 'gold')}</article></div><div class="table-wrap" style="margin-top:22px"><table><thead><tr><th>会员权益</th><th>普通用户</th><th>PLUS <span class="badge gold">当前</span></th><th>PLUS ×5</th></tr></thead><tbody>${[['每日聊天额度', '0 条', '50 条', '250 条'], ['聊天模型', '通用模型', '高级模型 · 优先队列', '高级模型 · 优先队列'], ['签到奖励', '基础奖励', '会员奖励', '5 倍会员奖励'], ['浏览与购买角色', '—', '支持', '支持'], ['出售、共享与提现', '—', '—', '支持']].map((row) => `<tr>${row.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="spec-label">${link('查看七日签到奖励', 'client-check-in.html')}</p>`;
}
// 输出通用后台数据列表。
function adminTable(config) {
  const rows = config.rows.length ? config.rows : [{ name: '暂无记录' }];
  return `<div class="panel"><div class="filter-row"><input class="input" placeholder="筛选关键字" aria-label="筛选关键字"><select aria-label="状态" style="width:130px"><option>全部状态</option><option>启用</option><option>停用</option></select>${button('查询', '')}${button('重置', '')}${config.fields ? button(config.create || '编辑配置', `admin-edit-${config.id}.html`, 'primary') : ''}</div><div class="table-wrap"><table><thead><tr>${config.id === 'characters' ? '<th>封面</th>' : ''}${config.columns.map((x) => `<th>${esc(x.label)}</th>`).join('')}<th>操作</th></tr></thead><tbody>${rows.map((row) => `<tr>${config.id === 'characters' ? `<td>${row.cover ? `<img class="portrait" src="assets/portraits/${row.id === 'shen' ? 'shen' : 'lin'}.png" alt="${esc(row.name)}">` : '—'}</td>` : ''}${config.columns.map((x) => `<td>${x.key === 'status' ? badge(row[x.key] || '—', 'success') : esc(row[x.key] ?? '—')}</td>`).join('')}<td>${link(config.id === 'withdrawals' ? '处理申请' : config.action || '查看详情', config.id === 'withdrawals' ? 'admin-dialog-withdrawal-review.html' : config.fields ? `admin-edit-${config.id}.html` : `admin-detail-${config.id}.html`)}${config.id === 'characters' ? link('预览', 'admin-dialog-character-preview.html') + link('发布', 'admin-dialog-publish.html') : ''}</td></tr>`).join('')}</tbody></table></div><p class="scroll-hint">左右滑动查看完整表格</p><div class="pagination"><small>共 ${config.rows.length} 条</small><span>‹</span><span style="color:var(--primary)">1</span><span>›</span><small>10 条 / 页</small></div></div>`;
}
// 输出模型类别配置。
function models(kind = 'chat') {
  const names = { video: '视频模型', image: '文生图模型', 'image-edit':'图生图模型', chat: '对话模型', voice: '声音合成' };
  const modelLabel=kind==='image'?'FRWI · ponyxlv2':kind==='image-edit'?'FRWI · qwen-image21-edit':'OpenAI · '+(kind==='chat'?'GPT':names[kind]);
  return heading(names[kind], '', button('测试', ['image','image-edit'].includes(kind)?'admin-dialog-model-test-'+kind+'.html':'admin-dialog-model-test.html') + ' ' + button('任务列表', `admin-tasks-${kind}.html`)) + tabs(Object.entries(names).map(([k, v]) => [v, k === 'chat' ? 'admin-models.html' : `admin-models-${k}.html`]), Object.keys(names).indexOf(kind)) + `<section class="panel"><div class="row spread"><h3>当前通道</h3>${button('重置默认模型')}</div><p style="margin:16px 0">${badge(modelLabel, 'primary')} <small>最近切换：今天 16:20</small></p><div class="field-grid">${field('基础并行上限', '3', 'number')}${field('基础等待容量', '50', 'number')}${field('扩展并行上限（优先专属）', ['image','image-edit'].includes(kind) ? '5' : '2', 'number')}${field('优先扩充容量', '20', 'number')}</div><div class="row spread section"><h3>模型列表</h3>${button('添加模型', 'admin-dialog-model-edit.html', 'primary')}</div><div class="table-wrap"><table><thead><tr><th></th><th>厂商 + 模型</th><th>状态</th><th>余额</th><th>执行次数</th><th>异常次数</th><th>操作</th></tr></thead><tbody><tr><td>⠿</td><td>${esc(modelLabel)} ${badge('主模型', 'primary')}</td><td><span class="switch on" role="img" aria-label="启用"></span></td><td>—</td><td>403</td><td>17</td><td>${link('编辑', 'admin-dialog-model-edit.html')}</td></tr><tr><td>⠿</td><td>OpenAI · 备用通道 ${badge('备用')}</td><td><span class="switch" role="img" aria-label="停用"></span></td><td>—</td><td>0</td><td>0</td><td>${link('编辑', 'admin-dialog-model-edit.html')}</td></tr></tbody></table></div><div style="margin-top:22px">${button('保存配置', '', 'primary')}</div></section>`;
}
// 输出不同类型的任务队列。
function tasks(kind = 'chat') {
  const names = { chat: '对话任务', image: '文生图任务', 'image-edit':'图生图任务', video: '视频任务', voice: '声音合成' };
  return heading('任务队列') + tabs(Object.entries(names).map(([k, v]) => [v, k === 'chat' ? 'admin-tasks.html' : `admin-tasks-${k}.html`]), Object.keys(names).indexOf(kind)) + `<div class="panel"><div class="filter-row"><input class="input" placeholder="任务 ID / 任务来源" aria-label="任务 ID 或来源"><select aria-label="任务状态" style="width:150px"><option>全部状态</option><option>排队中</option><option>执行中</option><option>已完成</option><option>失败</option></select>${button('查询')}</div><div class="table-wrap"><table><thead><tr><th>任务 ID</th><th>任务来源</th>${kind !== 'chat' ? '<th>结果预览</th>' : ''}<th>模型</th><th>状态</th><th>${kind === 'chat' ? '输入 / 输出 Token' : '消耗积分'}</th><th>执行耗时</th><th>操作</th></tr></thead><tbody>${[['T-26001', '角色设定生成', '已完成', '4.28 秒'], ['T-26002', '客户端聊天', '执行中', '—'], ['T-26003', '译文生成', '失败', '1.02 秒']].map(([id, source, status, duration], i) => `<tr><td>${id}</td><td>${kind === 'chat' ? source : '角色素材生成'}</td>${kind !== 'chat' ? '<td>'+taskPreview(kind)+'</td>' : ''}<td>OpenAI</td><td>${badge(status, i === 2 ? '' : 'success')}</td><td>${kind === 'chat' ? '862 / 346' : '—'}</td><td>${duration}</td><td>${link('详情', kind === 'chat' ? 'admin-dialog-task-detail.html' : 'admin-dialog-task-'+kind+'.html')}<button class="btn" disabled>重新入队</button></td></tr>`).join('')}</tbody></table></div></div>`;
}
// 输出图片、视频和声音任务各自的结果预览。
function taskPreview(kind) {
  if (kind === 'voice') return `<div class="voice" style="min-width:130px">${icon('mic')} ▂ ▅ ▃ ▇ ▅ 9″</div>`;
  return `<div class="row"><img class="portrait" style="width:42px" src="assets/portraits/lin.png" alt="任务结果">${kind === 'video' ? '<span>▷ 00:05</span>' : ''}</div>`;
}
// 输出后台角色编辑及其他配置表单。
function editor(config) {
  const row = config.rows[0] || {};
  let form = `<div class="field-grid">${(config.fields || []).map((f) => `<div class="${f.type === 'textarea' ? 'wide' : ''}">${field(f.label + (f.required ? ' *' : ''), row[f.key] ?? '', f.type || 'text', f.options || f.optionItems?.map((x) => x.label) || [])}</div>`).join('')}</div>`;
  if (config.id === 'characters') form = `<div class="field-grid">${field('角色名称 *', '林间')}${field('性别 *', '女', 'select', ['女', '男'])}${field('年龄 *', '24', 'number')}${field('国家／地区', '中国', 'select', ['未选择', '中国', '日本', '韩国', '欧美', '其他', '架空'])}<div class="wide">${field('职业 *', '独立书店店主')}</div></div><div class="row spread section"><h3>角色设定</h3>${link('AI 生成', 'admin-dialog-setting-generate.html')}</div>${field('完整设定 *', '喜欢阅读与咖啡，说话自然简洁，善于记住对方的小事。会主动联想、延续话题，不使用动作描写。', 'textarea')}<hr class="divider"><div class="row spread section"><h3>图片与视频</h3>${button('AI 生成', 'admin-dialog-media-generate.html')}</div><div class="asset-row"><img class="portrait" src="assets/portraits/lin.png" alt="角色封面"><div class="upload portrait-upload">＋ 上传素材</div></div><p class="spec-label">图片 2 MB 以内，支持多张图片和视频；封面按 3:4 展示。</p><hr class="divider"><h3 class="section">音色参考</h3><div class="upload">＋ 上传音色参考文件</div>${field('音色参考台词', '今天的日落很漂亮，但我更想听你说说今天。', 'textarea')}<hr class="divider">${field('排序', '1', 'number')}`;
  return modal(config.id === 'characters' ? '编辑角色' : '编辑' + config.title, form, button('取消', `admin-${config.id}.html`) + button('保存', '', 'primary'), `admin-${config.id}.html`, true, false, true);
}

mkdirSync(root, { recursive: true });
page('client-discover', '发现', clientShell(discovery()), '客户端页面');
page('client-discover-men', '发现 · 男生', clientShell(discovery(1)), '客户端页面');
page('client-discover-women', '发现 · 女生', clientShell(discovery(2)), '客户端页面');
page('client-favorites', '我的收藏', clientShell(discovery(3) + '<div class="character-grid section" style="margin-top:18px"><article class="character-card"><img class="portrait" src="assets/portraits/yue.png" alt="许愿"><div class="info"><div class="row spread"><h3>许愿</h3>' + badge('他人持有', 'gold') + '</div><p>私人伴侣 · 暂不可互动</p>' + button('查看对话', 'client-chat-private.html') + '</div></article></div>'), '客户端页面');
for (const [suffix, state, title] of [['', 'online', '日常聊天'], ['-offline', 'offline', '角色离线'], ['-typing', 'typing', '正在输入'], ['-photo-pending', 'photo-pending', '照片生成中'], ['-recording', 'recording', '语音输入'], ['-transcript', 'transcript', '语音转文字'], ['-call', 'call', '通话记录'], ['-private', 'private', '他人的私人伴侣']]) page('client-chat' + suffix, title, clientShell(chat(state), 'chat', true), suffix ? '客户端状态' : '客户端页面');

const feedbackHome = 'client-chat-feedback.html';
const chatFeedbackStates = [
  ['send', '发送未获确认', '页面顶部轻提示，输入框保留草稿'],
  ['quota', '聊天额度不足', '顶部轻提示，输入框上方提供额度入口'],
  ['list', '对话列表加载失败', '错误和重试同一行'],
  ['detail', '聊天记录加载失败', '首次加载、断线补拉和更早消息共用提示及重试'],
  ['unavailable', '角色暂时不可聊天', '底部提示，保留历史记录'],
  ['offline', '角色离线', '聊天服务不可用或实时连接断开均显示离线'],
  ['waiting-below-limit', `${pendingReplyLimit - 1} 条待回复`, '发送按钮可用'],
  ['waiting', `${pendingReplyLimit} 条待回复`, '发送按钮禁用，提示「消息已发送，等待回复…」'],
  ['gift-load', '礼物列表加载失败', '送礼弹窗内显示错误和重试'],
  ['gift-limit', '送礼次数已达上限', '确认送礼后显示顶部轻提示'],
  ['gift-balance', '购买礼物时星币不足', '确认区提供充值入口，禁用确认'],
  ['memory-load', '共同记忆加载失败', '共同记忆弹窗内显示错误和重试'],
  ['memory-delete', '共同记忆删除失败', '顶部轻提示，保留原记忆及确认操作'],
];
const chatFeedbackGroup = '聊天反馈原型';
const chatNetworkError = '连接失败，请稍后再试。';
const chatQuotaError = '聊天额度不足，可在个人中心补充';
const chatGiftLimit = '今天已向该角色送礼 2 次，明天再送吧。';

// 展示实际聊天界面的反馈位置，原生链接仅用于切换原型状态。
function chatFeedbackPreview(state) {
  const error = (text) => `<p class="chat-feedback-error" role="alert">${text}</p>`;
  const retry = '<a class="text-link" href="client-chat-feedback-ready.html">重试</a>';
  const list = state === 'list';
  const offline = state === 'offline' || state === 'reconnect';
  const unavailable = state === 'unavailable';
  const noDetail = state === 'detail';
  const reachedLimit = state === 'waiting';
  const pendingCount = reachedLimit ? pendingReplyLimit : state === 'waiting-below-limit' ? pendingReplyLimit - 1 : offline ? 1 : 0;
  const sampleDraft = ['send', 'quota', 'waiting', 'waiting-below-limit'].includes(state) ? '下次去书店，我想挑一本你喜欢的书。' : '';
  const bubble = (text, time, user = false) => `<div class="message ${user ? 'user' : ''}">${avatar(user ? 'su' : 'lin')}<div class="bubble">${text}<small class="sample-chat-time">${time}</small></div></div>`;
  const status = {
    unavailable: '该角色暂无法聊天，历史消息仍可查看。',
    offline: '暂时离开一会儿，回来看到就回复你。',
    waiting: '消息已发送，等待回复…',
  }[offline ? 'offline' : state];
  const toast = { send: chatNetworkError, quota: chatQuotaError, 'gift-limit': chatGiftLimit, 'memory-delete': '暂时无法完成，请稍后再试' }[state];
  const statusLine = status ? `<p class="sample-chat-status muted" role="status">${status}</p>` : state === 'quota' ? `<p class="sample-chat-status">${link('补充额度', 'client-account.html')}</p>` : '';
  const listBody = list ? `<div class="sample-chat-list-error">${error(chatNetworkError)}${retry}</div>` : `<a class="conversation active" href="client-chat-feedback-ready.html"><span class="conversation-avatar">${avatar('lin')}${unavailable ? '' : `<span class="conversation-dot ${offline ? '' : 'online'}" role="img" aria-label="${offline ? '离线' : '在线'}"></span>`}</span><div><strong>林间</strong><p>应该是晴天吧。毕竟你来了。</p></div></a>`;
  const conversation = `<aside class="conversations"><h2>心动对话</h2><div class="conversation-items">${listBody}</div><footer class="conversation-footer"><a class="text-link" href="${feedbackHome}">← 聊天反馈原型</a></footer></aside>`;
  const header = `<header class="chat-header"><div class="row"><a href="${feedbackHome}" class="mobile-only" aria-label="返回聊天反馈原型">‹</a>${avatar('lin')}<div><div class="row"><strong>林间</strong>${badge('38.0%', 'primary')}</div>${unavailable ? '' : `<small class="${offline ? 'muted' : 'online'}">● ${offline ? '离线' : '在线'}</small>`}</div></div><a href="${feedbackHome}" aria-label="查看聊天反馈状态">···</a></header>`;
  const loadError = ['detail', 'sync', 'history'].includes(state) ? `<div class="sample-chat-load-error">${error('聊天记录加载失败')}${retry}</div>` : '';
  const messages = noDetail ? '' : '<p class="day-label">2026年11月24日</p>'
    + bubble('今天书店来了一位客人，她说每本书都有自己的天气。', '12:37')
    + bubble('那你今天是什么天气？', '12:38', true)
    + bubble('应该是晴天吧。毕竟你来了。', '12:38')
    + ['刚才想起了你推荐的那本书。', '今天在地铁上读了几页。', '有一段特别想讲给你听。', '等你忙完再说也可以。']
      .slice(0, pendingCount).map((text, i) => bubble(text, `12:${40 + i}`, true)).join('');
  const composer = unavailable ? '' : `<div class="composer"><nav class="tools"><a href="client-chat-feedback-gift-load.html">♧ 礼物</a></nav><div class="row"><input class="input" aria-label="消息" placeholder="发消息…" value="${esc(sampleDraft)}"><button class="btn send" type="button" aria-label="发送"${reachedLimit || !sampleDraft ? ' disabled' : ''}>➤</button></div><small>心动券 10 张 · 每日 ${state === 'quota' ? '0 条 · 永久 0' : '50 条 · 永久 100'} 条</small></div>`;
  const panel = list ? '<section class="chat-panel empty muted">选择一位角色开始对话</section>' : `<section class="chat-panel">${header}${loadError}<div class="message-area">${messages}</div>${statusLine}${composer}</section><aside class="character-aside"><img class="portrait" src="assets/portraits/lin.png" alt="林间"><h2>林间</h2></aside>`;
  const shell = clientShell(`<div class="sample-chat-feedback ${list ? 'sample-chat-list' : ''}">${conversation}${panel}</div>`, 'chat', !list);

  const giftChoice = `<div class="panel row spread"><div><strong>🌹 心意玫瑰</strong><p class="muted">60 星币 / 件</p></div>${badge('好感度 +5', 'primary')}</div>`;
  const giftConfirm = button('取消', 'client-chat-feedback-ready.html') + `<button type="button" class="btn primary"${state === 'gift-balance' ? ' disabled' : ''}>确认购买并送出</button>`;
  const dialogs = {
    'gift-load': ['把心意送给林间', `<div class="stack">${error(chatNetworkError)}${retry}</div>`, ''],
    'gift-limit': ['把心意送给林间', `${giftChoice}<div class="setting-row"><span>合计</span><strong>60 星币</strong></div>`, giftConfirm],
    'gift-balance': ['把心意送给林间', `${giftChoice}<div class="setting-row"><span>合计</span><strong>60 星币</strong></div><p class="muted">可用 20 星币</p>${link('星币不足，去充值', 'client-dialog-recharge.html')}`, giftConfirm],
    'memory-load': ['被认真记住的小事', `<div class="empty sample-chat-memory-error">${error(chatNetworkError)}${retry}</div>`, ''],
    'memory-delete': ['被认真记住的小事', `<div class="panel"><p>你喜欢不太甜的甜点</p><hr class="divider"><p class="muted">删除这条记忆？</p><div class="row" style="justify-content:flex-end;margin-top:8px">${button('取消', 'client-chat-feedback-ready.html')}${button('删除', '', 'danger')}</div></div>`, ''],
  };
  const dialog = dialogs[state];
  return (dialog ? modal(...dialog, feedbackHome, false, false, false, shell) : shell)
    + (toast ? `<div class="sample-chat-toast" role="alert"><div>${toast}</div></div>` : '');
}

page('client-chat-feedback', '聊天反馈原型', `<main class="catalog"><p>${link('全部原型', 'index.html')}</p><section class="catalog-section"><h1>聊天反馈原型</h1><p class="muted">选择一个状态查看。手机端自动适配，短暂提示在这里停留以便查看。</p><div class="grid">${chatFeedbackStates.map(([id, title, description]) => `<a class="catalog-link sample-chat-link" href="client-chat-feedback-${id}.html"><span><strong>${title}</strong><small>${description}</small></span><span class="muted">↗</span></a>`).join('')}</div></section></main>`, chatFeedbackGroup);
for (const [id, title] of chatFeedbackStates) page(`client-chat-feedback-${id}`, title, chatFeedbackPreview(id), chatFeedbackGroup);
for (const [id, title] of [['sync', '聊天记录加载失败'], ['history', '聊天记录加载失败'], ['reconnect', '角色离线']]) {
  page(`client-chat-feedback-${id}`, title, chatFeedbackPreview(id));
}
page('client-chat-feedback-ready', '恢复后的对话', chatFeedbackPreview('ready'), chatFeedbackGroup);

page('client-market', '角色市场', clientShell(heading('遇见另一种可能', '每一个特别的灵魂，都值得被认真相待。') + tabs([['正在出售', 'client-market.html'], ['共享角色', 'client-market-shared.html']]) + characterCards(true), 'market'), '客户端页面');
page('client-market-shared', '共享角色', clientShell(heading('共享角色') + tabs([['正在出售', 'client-market.html'], ['共享角色', 'client-market-shared.html']], 1) + '<div class="character-grid">' + ['shen','yue','lu'].map((id,i) => '<article class="character-card"><img class="portrait" src="assets/portraits/'+id+'.png" alt="共享角色"><div class="info"><div class="row spread"><h3>'+['沈屿','许愿','陆星野'][i]+'</h3>'+badge('100.0%', 'gold')+'</div><p>共享中 · 私人伴侣</p>'+button('和 TA 聊聊', 'client-chat.html')+'</div></article>').join('') + '</div>', 'market'), '客户端页面');
page('client-market-locked', '市场会员权限', clientShell(heading('角色市场') + '<div class="panel empty"><span style="font-size:40px">♛</span><strong>为心动，开启更多可能</strong><p>开通 PLUS，即可浏览和购买角色。</p><br>' + button('查看会员权益', 'client-dialog-membership.html', 'gold') + '</div>', 'market'), '客户端状态');
page('client-rankings', '心动排行榜', clientShell(heading('心动，有迹可循') + tabs([['角色人气榜', 'client-rankings.html'], ['用户好感榜', 'client-rankings-users.html']]) + tabs([['日榜', 'client-rankings.html'], ['周榜', 'client-rankings-week.html'], ['月榜', 'client-rankings-month.html'], ['总榜', 'client-rankings-all.html']]) + '<div class="panel">' + characters.map(([id, name, job], i) => `<div class="rank-row"><span class="rank-number">${i + 1}</span>${avatar(id)}<div><h3>${name}</h3><small>${job}</small></div><span>${(8260 - i * 761).toLocaleString()} <small>人气</small></span></div>`).join('') + '</div>', 'rankings'), '客户端页面');
for (const [suffix, title] of [['week', '周榜'], ['month', '月榜'], ['all', '总榜'], ['users', '用户好感榜']]) page('client-rankings-' + suffix, title, clientShell(heading('心动排行榜 · ' + title) + tabs([['角色人气榜', 'client-rankings.html'], ['用户好感榜', 'client-rankings-users.html']], suffix === 'users' ? 1 : 0) + tabs([['日榜', 'client-rankings.html'], ['周榜', 'client-rankings-week.html'], ['月榜', 'client-rankings-month.html'], ['总榜', 'client-rankings-all.html']], Math.max(0, ['day', 'week', 'month', 'all'].indexOf(suffix))) + '<div class="panel">' + characters.slice(0, 5).map(([id, name], i) => `<div class="rank-row"><span class="rank-number">${i + 1}</span>${avatar(id)}<div><h3>${suffix === 'users' ? ['小予', '晚风', '海盐', '夏日', '星河'][i] : name}</h3><small>${suffix === 'users' ? '完全攻略角色' : '人气'}</small></div><strong>${suffix === 'users' ? (18 - i * 2) + ' 位' : (15600 - i * 1025).toLocaleString()}</strong></div>`).join('') + '</div>', 'rankings'), '客户端状态');

const accountTabs = [['我的背包', 'client-account.html'], ['我的角色', 'client-characters.html'], ['心动相册', 'client-album.html'], ['订单记录', 'client-orders.html'], ['偏好与反馈', 'client-preferences.html']];
// 输出个人中心的公共资产卡片和分区。
function account(content, active = 0) {
  return clientShell(`<div class="row spread wrap heading"><div class="row">${avatar('su', true)}<div><p class="eyebrow">MY LITTLE UNIVERSE</p><h1>晚上好，小予。</h1><small>把日常过成值得心动的小事。</small><br>${link('编辑个人资料', 'client-profile.html')}</div></div>${button('♧ 每日签到', 'client-check-in.html')}</div><div class="grid four section">${[['星币', '2,790', '星币', '充值', 'recharge'], ['可提现星币', '360', '星币', '提现', 'withdraw'], ['心动券', '10', '张', '购买心动券', 'buy-tickets'], ['聊天额度', '150', '条', '购买聊天额度', 'buy-messages']].map(([name, amount, unit, action, target]) => `<article class="card stat"><div><small>${name}</small><a href="client-dialog-wallet-rules.html" class="hint-icon" aria-label="查看规则">?</a></div><strong class="number">${amount}<small>${unit}</small></strong>${link(action, `client-dialog-${target}.html`)}</article>`).join('')}</div><div class="membership-banner row spread wrap section"><div><p class="eyebrow">AIP PLUS / PLUS ×5</p><h2>更细腻的回应，更从容的陪伴</h2><small>模型自动容灾 · 优先排队 · 更多聊天额度</small></div>${button('对比会员权益', 'client-dialog-membership.html', 'gold')}</div>${tabs(accountTabs, active)}${content}<hr class="divider"><div style="text-align:center">${button('⇥ 退出登录', 'client-dialog-logout.html')}</div>`, 'account');
}
const giftCards = gifts.map(([symbol, name, price, growth]) => `<article class="card gift-card"><span class="gift-icon">${symbol}</span><div><h3>${name} <small style="display:inline">× 1</small></h3><small>好感度 +${growth}% · ${price} 星币 / 件</small>${link('购买 1 件', 'client-dialog-buy-gift.html')}　${link('选择角色赠送', 'client-dialog-gift.html')}</div></article>`).join('');
page('client-account', '个人中心 · 我的背包', account('<div class="grid two">' + giftCards + '</div>'), '客户端页面');
page('client-characters', '我的角色', account(`<div class="grid two"><article class="panel"><div class="row">${avatar('shen', true)}<div><h2>沈屿</h2>${badge('私人伴侣', 'gold')} ${badge('100.0%')}</div></div><hr class="divider"><div class="row wrap">${button('和 TA 聊聊', 'client-chat.html')}${button('更换外观', 'client-dialog-cover.html')}${button('出售角色', 'client-dialog-list.html')}${button('共享设置', 'client-dialog-share.html')}</div><hr class="divider">${link('查看购买申请', 'client-dialog-requests.html')}</article></div>`, 1), '客户端页面');
page('client-album', '心动相册', account(`<div class="character-grid">${['lin', 'su', 'wen', 'jiang'].map((id) => `<div class="character-card"><img class="portrait" src="assets/portraits/${id}.png" alt="心动相册"><div class="info row spread"><small>11月16日</small>${link('查看', 'client-dialog-photo.html')}</div></div>`).join('')}</div>`, 2), '客户端页面');
page('client-orders', '订单记录', account(`<div class="panel table-wrap"><table><thead><tr><th>订单</th><th>金额</th><th>状态</th><th></th></tr></thead><tbody><tr><td>PLUS 月卡</td><td>¥39</td><td>${badge('已完成', 'success')}</td><td>${link('详情', 'client-dialog-order.html')}</td></tr><tr><td>心动券 ×10</td><td>50 星币</td><td>${badge('已完成', 'success')}</td><td>${link('详情', 'client-dialog-order.html')}</td></tr></tbody></table></div>`, 3), '客户端页面');
page('client-preferences', '偏好与反馈', account(`<div class="panel"><div class="setting-row"><span>语言</span>${link('简体中文', 'client-dialog-language.html')}</div><div class="setting-row"><span>时区</span><small>Asia/Shanghai</small></div><div class="setting-row">${link('修改密码', 'client-dialog-password.html')}</div><div class="setting-row">${link('问题反馈', 'client-feedback.html')}</div></div>`, 4), '客户端页面');
page('client-feedback', '问题反馈', clientShell(`<a class="text-link" href="client-preferences.html">← 偏好与反馈</a><div class="row spread wrap heading"><h1>问题反馈</h1>${button('提交反馈', 'client-dialog-feedback.html', 'primary')}</div><div class="panel empty">暂无反馈</div>`, 'account'), '客户端页面');
page('client-profile', '编辑个人资料', modal('编辑个人资料',
  `<div class="row section">${avatar('su', true)}<div><label class="field"><span>更换头像</span><input class="input" type="file" accept="image/jpeg,image/png,image/webp"></label>${link('非方形头像裁剪', 'client-profile-crop.html')}</div></div>` + field('昵称', '小予'),
  button('取消', 'client-account.html') + button('保存', '', 'primary'), 'client-account.html', false, false, false,
  account('<div class="grid two">' + giftCards + '</div>')), '客户端弹窗');
page('client-profile-crop', '裁剪头像', modal('裁剪头像',
  '<img src="assets/portraits/lin.png" alt="正方形头像预览" style="display:block;width:min(100%,224px);aspect-ratio:1;object-fit:cover;margin:0 auto 16px;border-radius:10px"><label class="field"><span>上下调整</span><input type="range" min="0" max="100" value="50"></label>',
  button('取消', 'client-profile.html') + button('使用此裁剪', 'client-profile.html', 'primary'), 'client-profile.html', false, false, false,
  account('<div class="grid two">' + giftCards + '</div>')), '客户端弹窗');
page('client-check-in', '每日签到', clientShell(heading('每天见面，都是一件小事', '连续签到 7 天，一个新的心动周期。') + `<div class="panel section"><div class="row spread"><div><h2>已经连续签到 2 天</h2><small>PLUS · 今日可领 2 张心动券</small></div>${button('立即签到', '', 'primary')}</div></div><div class="check-grid">${Array.from({ length: 7 }, (_, i) => `<article class="day-card ${i === 2 ? 'selected' : ''}"><small>第 ${i + 1} 天</small><span class="gift-icon">${i === 6 ? '🍫' : '✧'}</span><h3>${i === 6 ? '心动巧克力' : i === 2 ? '心动券 ×4' : '心动券 ×2'}</h3><small>${i < 2 ? '已领取' : i === 2 ? '今日可领 · 含额外奖励' : '待领取'}</small></article>`).join('')}</div><div class="panel" style="margin-top:24px"><h3 class="section">不同身份的签到奖励</h3><div class="table-wrap"><table><thead><tr><th>奖励</th><th>普通用户</th><th>PLUS</th><th>PLUS ×5</th></tr></thead><tbody><tr><td>每日</td><td>当日聊天 6 条</td><td>心动券 2 张</td><td>心动券 10 张</td></tr><tr><td>第 3 天额外</td><td>当日聊天 6 条</td><td>心动券 2 张</td><td>心动券 10 张</td></tr><tr><td>第 7 天额外</td><td>暖心咖啡</td><td>心动巧克力</td><td>时光音乐盒</td></tr></tbody></table></div><p class="spec-label">按本地时区每日刷新，漏签后重新开始；签到不赠送星币。</p></div>`, 'account'), '客户端页面');

for (const [id, title] of [['login', '欢迎回来'], ['register', '遇见，从这里开始'], ['forgot', '找回密码']]) {
  const register = id === 'register';
  const form = heading(title) + (register ? field('昵称', '小予') + link('换一个昵称', 'client-register.html') + '<div style="height:18px"></div>' + field('性别', '女', 'select', ['女', '男']) : '') + field('邮箱', '', 'email') + (id !== 'login' ? `<label class="field"><span>邮箱验证码</span><div class="row"><input class="input" placeholder="验证码">${button('获取验证码')}</div></label>` : '') + field(id === 'forgot' ? '新密码' : '密码', '', 'password') + (register ? '<p class="spec-label">至少 8 位，包含字母和数字。</p><label class="row section" style="font-size:12px"><input type="checkbox">我已年满 18 岁，并同意用户协议与隐私政策</label>' : '') + `<div style="margin-top:20px">${button(id === 'login' ? '登录' : register ? '注册并领取礼包' : '重置密码', '', 'primary')}</div><div class="footer-links"><a href="client-login.html">登录</a><a href="client-register.html">注册账号</a><a href="client-forgot.html">忘记密码</a></div>`;
  page('client-' + id, title, `<div class="auth-page"><aside class="auth-story"><p class="eyebrow">AIP · YOUR LITTLE UNIVERSE</p><h1>从一句你好，<br>到每一天的期待。</h1><p>有人记得你随口说过的小事，也有人等你讲完今天。</p><img src="assets/portraits/lin.png" alt="林间"></aside><main class="auth-form"><div class="panel">${form}</div></main></div>`, '客户端页面');
}

const clientDialogs = [
  ['detail', '认识林间', `<div class="grid two"><img class="portrait" src="assets/portraits/lin.png" alt="林间"><div><p class="eyebrow">THIS IS ME</p><h2>林间</h2><small>24 岁 · 中国 · 独立书店店主</small><hr class="divider"><p>喜欢阅读与咖啡，也喜欢听人讲那些看起来不重要的小事。忙的时候会认真工作，有空时会想起你。</p><hr class="divider">${badge('♡ 328 人收藏')}</div></div>`, button('♡ 收藏') + button('和 TA 聊聊', 'client-chat.html', 'primary'), true],
  ['chat-settings', '聊天设置', ['私密模式', '接收语音消息', '自动解锁语音', '自动解锁图片'].map((label, i) => `<div class="setting-row"><span>${label}</span><span class="switch ${i < 2 ? 'on' : ''}" role="img" aria-label="${i < 2 ? '开启' : '关闭'}"></span></div>`).join(''), ''],
  ['chat-more', '与林间的点滴', `<div class="setting-row">共同记忆${link('查看', 'client-dialog-memory.html')}</div><div class="setting-row">好感度${link('81.0%', 'client-dialog-progress.html')}</div><div class="setting-row">角色资料${link('查看', 'client-dialog-detail.html')}</div>`, ''],
  ['progress', '好感度', `
    <div class="affinity-preview">
      <div class="affinity-preview-summary" style="${affinityStyle('81.0%')}"><small>当前好感度</small><strong>81.0<small>%</small></strong></div>
      <ol aria-label="好感度阶段">${affinityStages.map(stage => `<li style="--affinity-stage-color:${stage.color};--affinity-stage-tint:${stage.color}19"${stage.id === 5 ? ' aria-current="step"' : ''}><div><h3>${stage.title} <small>${stage.min}%–${stage.max === 100 ? 99.9 : stage.max + 0.9}%</small></h3><p>${stage.description} · 聊天加分 ×${stage.chatScoreMultiplier}</p></div><span>✓ ${stage.id === 5 ? '当前阶段' : '已解锁'}</span></li>`).join('')}</ol>
      <div class="affinity-preview-milestone">${icon('lock')}<div><strong>100% · 成为私人伴侣</strong><p>持有人可更换人物外观，出售或共享角色。</p></div></div>
      <section><h3>好感规则</h3><p>聊天按当前阶段倍率加分。送礼每天最多增加 30 点。</p><p>已解锁的功能会保留。</p></section>
    </div>`, ''],
  ['gift', '把心意送给林间', `<div class="grid two">${gifts.map(([symbol, name, price, growth], i) => `<div class="choice ${i === 0 ? 'selected' : ''}"><span class="gift-icon">${symbol}</span><h3>${name}</h3><small>好感度 +${growth}%</small><p>${price} 星币</p><small>${i === 0 ? '背包 1 件' : '背包 0 件'}</small></div>`).join('')}</div>`, button('购买并送出', 'client-dialog-buy-gift.html', 'primary'), true],
  ['buy-gift', '购买并送出', `<div class="row section"><span class="gift-icon">☕</span><div><h2>暖心咖啡</h2><small>送给林间 · 好感度 +2%</small></div></div>${field('数量', '1', 'number')}<div class="setting-row"><span>合计</span><strong>20 星币</strong></div>`, button('取消', 'client-dialog-gift.html') + button('确认购买并送出', '', 'primary')],
  ['buy-messages', '再聊一会', `<p class="muted section">购买的聊天额度永久有效。</p><div class="choice-grid">${[[20, 10], [100, 50], [200, 100]].map(([amount, price], i) => `<div class="choice ${i === 0 ? 'selected' : ''}"><strong>${amount} 条</strong><small>${price} 星币</small></div>`).join('')}</div><div class="setting-row"><span>合计</span><strong>10 星币</strong></div>`, button('确认购买', '', 'primary')],
  ['buy-tickets', '购买心动券', `<p class="muted section">心动券不过期，可用于解锁更多互动。</p><div class="choice-grid">${[10, 20, 50].map((n, i) => `<div class="choice ${i === 0 ? 'selected' : ''}"><strong>${n} 张</strong><small>${n * 5} 星币</small></div>`).join('')}</div><div class="setting-row"><span>合计</span><strong>50 星币</strong></div>`, button('确认购买', '', 'primary')],
  ['unlock-voice', '解锁语音', '<p>消耗 1 张心动券 · 可用 8 张</p>', button('取消', 'client-chat.html') + button('确认解锁', 'client-chat-transcript.html', 'primary')],
  ['unlock-image', '解锁图片', '<p>消耗 1 张心动券 · 可用 8 张</p>', button('取消', 'client-chat.html') + button('确认解锁', 'client-dialog-photo.html', 'primary')],
  ['insufficient', '心动券不足', `<div class="notice error section">还差 1 张心动券</div><div class="setting-row"><span>本次需要</span><strong>1 张心动券</strong></div><div class="setting-row"><span>当前可用</span><strong>0 张心动券</strong></div>`, button('稍后再说', 'client-chat.html') + button('去购买', 'client-dialog-buy-tickets.html', 'primary')],
  ['image', '想留住这一刻', `<img class="portrait section" style="width:150px;margin:0 auto 22px" src="assets/portraits/lin.png" alt="林间">${field('想拍什么？', '', 'textarea')}<div class="row spread"><small>本次消耗 1 张心动券</small><small>可用 10 张</small></div>`, button('拍照', '', 'primary')],
  ['photo', '心动瞬间', `<img class="portrait" style="max-width:360px;margin:auto" src="assets/portraits/lin.png" alt="林间的照片">`, '<a class="btn primary" href="assets/portraits/lin.png" download>下载图片</a>' + button('动态视频', 'client-dialog-video.html')],
  ['video', '让这一刻动起来', `<img class="portrait section" style="width:180px;margin:0 auto 20px" src="assets/portraits/lin.png" alt="动态视频参考照片"><small>5 秒 · 720P</small><div class="setting-row"><span>本次消耗</span><strong>30 张心动券</strong></div>`, button('去购买', 'client-dialog-buy-tickets.html') + '<button class="btn primary" disabled>生成动态视频</button>'],
  ['call', '语音通话', `<div class="call">${avatar('lin')}<h2>林间</h2><p class="muted" style="margin:15px 0">想听听你的声音</p></div><div class="setting-row"><span>每 10 分钟</span><strong>18 张心动券</strong></div><div class="row spread"><small>可用 10 张</small>${link('去购买', 'client-dialog-buy-tickets.html')}</div>`, '<button class="btn primary" disabled>发起语音通话</button>'],
  ['call-active', '正在通话', `<div class="call">${avatar('lin')}<h2>林间</h2><p class="time">08:42</p><div class="call-controls"><span class="call-control" aria-label="麦克风">${icon('mic')}</span><span class="call-control" aria-label="喇叭">${icon('speaker')}</span><a class="call-control hangup" href="client-chat-call.html" aria-label="挂断">${icon('phone')}</a></div></div>`, ''],
  ['call-low', '正在通话', `<div class="call">${avatar('lin')}<h2>林间</h2><p class="time">09:12</p><div class="notice error">心动券不足，48 秒后结束通话。</div><p style="margin:16px">${link('去购买', 'client-dialog-buy-tickets.html')}</p><div class="call-controls"><span class="call-control">${icon('mic')}</span><span class="call-control">${icon('speaker')}</span><a class="call-control hangup" href="client-chat-call.html" aria-label="挂断">${icon('phone')}</a></div></div>`, ''],
  ['replay', '那次与你的通话', `<div class="call">${avatar('lin')}<h2>林间</h2><p class="time">09:42</p><div class="voice" style="justify-content:center">▷ <span class="wave">▂ ▅ ▃ ▇ ▅ ▂ ▆</span></div><small>00:00 / 09:42</small></div>`, ''],
  ['memory', '被认真记住的小事', ['你喜欢不太甜的甜点', '你的生日是 6 月 18 日'].map(text => `<div class="notification row"><p class="grow">${text}</p><a class="memory-remove" href="client-dialog-memory-delete.html" aria-label="删除" title="删除">${icon('trash')}</a></div>`).join(''), ''],
  ['memory-delete', '删除这条记忆？', '<p>删除后，林间将不再把这条内容作为共同记忆。</p>', button('保留', 'client-dialog-memory.html') + button('确认删除', '', 'danger')],
  ['trade', '与沈屿的下一段故事', `<div class="row section">${avatar('shen', true)}<div><h2>沈屿</h2><small>音乐制作人</small><br>${badge('好感度 100.0%', 'gold')}</div></div><div class="setting-row"><span>持有人</span><span>晚风</span></div><div class="setting-row"><span>售价</span><strong>1,200 星币</strong></div>`, button('确认购买', 'client-dialog-trade-confirm.html', 'primary')],
  ['trade-confirm', '确认购买角色', '<p class="section">购买后，沈屿将成为你的私人伴侣。</p><div class="setting-row"><span>应付</span><strong>1,200 星币</strong></div><small>可用于角色交易的余额 1,800 星币</small>', button('取消', 'client-market.html') + button('确认购买', '', 'primary')],
  ['purchase-request', '申请购买私人角色', '<p class="muted section">许愿 · 私人角色 · 好感度 100</p>' + field('意向出价（星币）', '1200', 'number') + field('给持有人的备注', '', 'textarea') + '<p class="notice">提交申请不扣除星币。持有人同意后，由你确认付款，成交后获得角色互动资格。</p>', button('提交购买申请', '', 'primary')],
  ['requests', '角色购买申请', `<div class="panel"><div class="row spread"><h3>晚风想购买沈屿</h3>${badge('待处理')}</div><p style="margin:16px 0">报价：1,200 星币</p><p class="muted section">很喜欢他的性格，希望能让他陪伴我的日常。</p><div class="row">${button('拒绝', 'client-dialog-request-result.html')}${button('接受报价', 'client-dialog-request-result.html', 'primary')}</div></div>`, ''],
  ['request-result', '报价已接受', '<p>等待对方确认购买。完成付款后，角色归属将转移。</p>', button('完成', 'client-characters.html', 'primary')],
  ['list', '出售私人伴侣', `<div class="row section">${avatar('shen')}<h3>沈屿 · 100.0%</h3></div>${field('出售价格（星币）', '1200', 'number')}<p class="spec-label">出售角色需要 PLUS ×5。</p>`, button('取消', 'client-characters.html') + button('确认上架', '', 'primary')],
  ['share', '共享设置', '<div class="setting-row"><span>共享沈屿</span><span class="switch on" role="img" aria-label="共享已开启"></span></div><p class="spec-label">其他用户与共享角色互动时，实际消耗心动券价值的 5% 计入分红。</p>', button('保存设置', '', 'primary')],
  ['cover', '更换人物外观', `<div class="asset-row section"><img class="portrait" src="assets/portraits/shen.png" alt="当前外观"><div class="upload portrait-upload">＋ 上传图片</div></div>${field('外观描述', '', 'textarea')}`, button('保存外观', '', 'primary')],
  ['withdraw', '提现', `<p class="number section">360 <small>可提现星币</small></p>${field('提现星币', '200', 'number')}${field('收款方式', '支付宝', 'select', ['支付宝', '银行卡'])}${field('收款账号', '')}${field('收款姓名', '')}<div class="setting-row"><span>手续费</span><strong>20 星币</strong></div><div class="setting-row"><span>实际到账</span><strong>¥18</strong></div>`, button('提交申请', '', 'primary')],
  ['withdraw-detail', '提现进度', `<div class="notice section">审核中</div><div class="setting-row"><span>申请金额</span><strong>200 星币</strong></div><div class="setting-row"><span>申请时间</span><small>2026-11-16 15:20</small></div><div class="setting-row"><span>收款账号</span><small>xia***@example.test</small></div>`, button('完成', 'client-account.html', 'primary')],
  ['membership', '让每一次回应，更贴近你', membership(), '', true],
  ['membership-order', '开通 PLUS', tabs([['月卡', 'client-dialog-membership-order.html'], ['季卡', 'client-dialog-membership-order.html'], ['年卡', 'client-dialog-membership-order.html']]) + '<div class="setting-row"><span>PLUS 月卡</span><strong>¥39</strong></div><small>手动续费</small>', button('确认开通', '', 'gold')],
  ['recharge', '补充一点星光', `<div class="choice-grid">${[10, 50, 100].map((n, i) => `<div class="choice ${i === 1 ? 'selected' : ''}"><strong>${n * 10} 星币</strong><small>¥${n}</small></div>`).join('')}</div><div class="setting-row"><span>合计</span><strong>¥50</strong></div>`, button('确认充值', '', 'primary')],
  ['wallet-rules', '资产说明', '<h3>星币</h3><p class="spec-label section">可用于购买平台商品。赠送星币不能直接购买角色。</p><h3>可提现星币</h3><p class="spec-label section">已包含在星币总余额中，是符合提现条件的收入部分。</p><h3>心动券</h3><p class="spec-label section">永久有效。图片 1 张，语音 1 张；视频和通话按对应页面显示数量消耗。</p><h3>聊天额度</h3><p class="spec-label">先使用每日额度，再使用永久额度。每日额度按账号时区刷新。</p>', ''],
  ['language', '语言', languages.map((l, i) => `<div class="setting-row"><span>${l}</span>${i === 0 ? '<span style="color:var(--primary)">✓</span>' : ''}</div>`).join(''), button('完成', 'client-preferences.html', 'primary')],
  ['feedback', '想听听你的建议', field('反馈类型', '功能建议', 'select', ['功能建议', '使用问题', '内容反馈']) + field('反馈内容', '', 'textarea'), button('提交反馈', 'client-feedback.html', 'primary')],
  ['password', '修改密码', field('当前密码', '', 'password') + field('新密码', '', 'password') + field('确认新密码', '', 'password'), button('保存密码', '', 'primary')],
  ['logout', '要暂时离开吗？', '<p>下次见面，我们继续聊。</p>', button('再待一会', 'client-account.html') + button('退出登录', 'client-login.html', 'primary')],
  ['welcome', '欢迎来到你的小宇宙', '<p class="section">一份小小的见面礼，陪你开启第一段对话。</p><div class="notice"><p>永久聊天额度　100 条</p><p>心动券　10 张</p><p>暖心咖啡　1 杯</p><p>PLUS 体验卡　3 天</p></div><p class="spec-label">体验卡提供模型自动容灾和优先排队。</p>', button('去认识新朋友', 'client-discover.html', 'primary')],
  ['order', '订单详情', '<div class="setting-row"><span>商品</span><strong>PLUS 月卡</strong></div><div class="setting-row"><span>支付金额</span><strong>¥39</strong></div><div class="setting-row"><span>订单状态</span>'+badge('已完成', 'success')+'</div><div class="setting-row"><span>订单编号</span><small>AIP202611160001</small></div>', button('完成', 'client-orders.html', 'primary')],
];
for (const [id, title, body, footer, wide] of clientDialogs) {
  if (id === 'purchase-request') {
    page('client-dialog-' + id, title, modal(title, body, footer, 'client-chat-private.html', false, false, false,
      clientShell(chat('private'), 'chat', true)), '客户端弹窗');
    continue;
  }
  page('client-dialog-' + id, title, modal(title, body, footer, id.startsWith('chat') || ['progress', 'unlock-voice', 'unlock-image', 'image', 'call', 'call-active', 'call-low', 'replay', 'memory'].includes(id) ? 'client-chat.html' : 'client-account.html', false, wide), '客户端弹窗');
}

page('admin-overview', '管理工作台', adminShell(heading('下午好，管理员', '把今天的重要事项，一件件安排好。') + `<div class="grid four section">${[['待发布角色', 3, 'characters'], ['待处理反馈', 8, 'feedback'], ['待审核提现', 2, 'withdrawals'], ['待审核译文', 6, 'translations']].map(([name, n, target]) => `<a class="card stat" href="admin-${target}.html"><small>${name}</small><strong class="number">${n}</strong><span class="text-link">立即处理 →</span></a>`).join('')}</div><div class="panel"><h3 class="section">常用入口</h3><div class="grid">${[['新增角色', 'edit-characters'], ['配置会员', 'membership'], ['查看任务', 'tasks'], ['模型测试', 'dialog-model-test'], ['管理账号', 'administrators'], ['操作审计', 'audit']].map(([name, target]) => `<a class="catalog-link" href="admin-${target}.html">${name}<span>→</span></a>`).join('')}</div></div>`), '后台页面', 'admin');
for (const config of adminPages) {
  let content = heading(config.title) + adminTable(config);
  if (config.id === 'models') content = models();
  if (config.id === 'tasks') content = tasks();
  if (config.id === 'translations') content = heading('译文审核', '', button('批量审核', 'admin-dialog-translations.html', 'primary')) + adminTable(config);
  if (config.id === 'permissions') content = heading('权限管理', '', button('新增角色', 'admin-dialog-permissions.html', 'primary')) + adminTable(config) + `<div class="panel">${link('编辑角色权限', 'admin-dialog-permissions.html')}</div>`;
  page('admin-' + config.id, config.title, adminShell(content, config.id), '后台页面', 'admin');
  if (config.fields) page('admin-edit-' + config.id, '编辑' + config.title, editor(config), '后台抽屉', 'admin');
  else if (!['models', 'tasks'].includes(config.id)) page('admin-detail-' + config.id, config.title + '详情', modal(config.title + '详情', Object.entries(config.rows[0] || { status: '暂无记录' }).filter(([key]) => !['id', 'cover'].includes(key)).map(([key, value]) => `<div class="setting-row"><span>${esc(config.columns.find((c) => c.key === key)?.label || config.fields?.find((f) => f.key === key)?.label || ({ qualification: '申请时资格', account: '收款信息', reference: '打款凭据', content: '内容', reply: '回复', recipient: '接收用户', scope: '适用范围' }[key]) || key)}</span><span>${esc(value)}</span></div>`).join(''), button('返回', 'admin-' + config.id + '.html'), 'admin-' + config.id + '.html', true, false, true), '后台抽屉', 'admin');
}
for (const kind of ['image','image-edit', 'video', 'voice']) {
  page('admin-models-' + kind, { image: '图片模型', video: '视频模型', voice: '声音合成模型' }[kind], adminShell(models(kind), 'models'), '后台分类状态', 'admin');
  page('admin-tasks-' + kind, { image: '图片任务', video: '视频任务', voice: '声音合成任务' }[kind], adminShell(tasks(kind), 'tasks'), '后台分类状态', 'admin');
}
page('admin-tasks-chat', '对话任务', adminShell(tasks(), 'tasks'), '后台分类状态', 'admin');
page('admin-menu', '移动端全屏菜单', `<main class="menu-page">${adminNav('', true)}</main>`, '后台状态', 'admin');
page('admin-administrators', '管理账号', adminShell(heading('管理账号', '', button('新增管理员', 'admin-dialog-administrator.html', 'primary')) + `<div class="panel table-wrap"><table><thead><tr><th>账号</th><th>昵称</th><th>角色</th><th>状态</th><th>操作</th></tr></thead><tbody>${[['admin', '管理员', '超级管理员'], ['operator', '小林', '运营'], ['support', '小陈', '客服']].map(([id, name, role]) => `<tr><td>${id}</td><td>${name}</td><td>${role}</td><td>${badge('启用', 'success')}</td><td>${link('编辑', 'admin-dialog-administrator.html')}${link('分配角色', 'admin-dialog-admin-roles.html')}${link('停用', 'admin-dialog-disable.html')}</td></tr>`).join('')}</tbody></table></div>`, 'permissions'), '后台页面', 'admin');
for (const [id, title] of [['login', '登录管理后台'], ['bootstrap', '创建管理员']]) page('admin-' + id, title, `<div class="auth-form" style="min-height:100dvh"><section class="panel"><p class="eyebrow">AIP WORKSPACE</p><h1 class="section">${title}</h1>${field('账号', 'admin')}${field('密码', '', 'password')}${id === 'bootstrap' ? field('确认密码', '', 'password') : ''}<p class="spec-label section">密码至少 6 位</p>${button(id === 'login' ? '登录' : '创建管理员', '', 'primary')}</section></div>`, '后台页面', 'admin');

const adminDialogs = [
  ['model-edit', '编辑模型', field('供应商 *', 'OpenAI', 'select', ['OpenAI', 'DeepSeek']) + field('模型 *', 'GPT', 'select', ['GPT']) + field('API Key *', '', 'password') + field('接口地址', '') + '<small>留空使用默认地址</small><div class="setting-row"><span>启用模型</span><span class="switch on" role="img" aria-label="启用"></span></div>', button('取消', 'admin-models.html') + button('保存模型', '', 'primary')],
  ['deepseek-edit', 'DeepSeek 模型', field('供应商 *', 'DeepSeek', 'select', ['OpenAI', 'DeepSeek']) + field('模型 *', 'deepseek-flash', 'select', ['deepseek-flash', 'deepseek-v4-pro']) + field('API Key *', '', 'password') + field('接口地址', '') + '<small>留空使用 DeepSeek 官方地址</small>', button('保存模型', '', 'primary')],
  ['model-test', '模型测试', field('调用模型', '自动选择（允许容灾）', 'select', ['自动选择（允许容灾）', 'OpenAI · gpt-5-mini', 'OpenAI · gpt-4.1-mini']) + '<p class="spec-label section">选择具体模型时，仅调用该模型，失败不自动切换。</p>' + field('系统提示词', '可留空，填写内容原样发送', 'textarea') + field('测试内容', '用一句自然的话打个招呼。', 'textarea') + '<div class="notice section">你好呀，今天有没有一件让你想分享的小事？</div><small>OpenAI · GPT　耗时 1.42 秒　输入 36 / 输出 24 Token</small>', button('测试', '', 'primary')],
  ['setting-generate', 'AI 生成角色设定', field('简单描述', '温柔的书店店主，喜欢读书和咖啡。', 'textarea') + button('生成设定', '', 'primary') + '<hr class="divider">' + field('生成结果', '林间，24 岁，经营一家独立书店。她表达自然简洁，有自己的生活节奏，喜欢从日常细节延续话题，认真记住对方的小事。', 'textarea'), button('采用并继续编辑', 'admin-edit-characters.html', 'primary')],
  ['media-generate', 'AI 生成素材', tabs([['图片', 'admin-dialog-media-generate.html'], ['视频', 'admin-dialog-video-generate.html']]) + field('生成要求', '书店窗边，自然光，温暖日常。', 'textarea') + '<div class="row spread section"><small>比例 3:4</small>'+badge('待生成')+'</div><div class="upload" style="height:180px">生成结果</div>', button('开始生成', '', 'primary')],
  ['video-generate', 'AI 生成视频', tabs([['图片', 'admin-dialog-media-generate.html'], ['视频', 'admin-dialog-video-generate.html']], 1) + '<div class="asset-row section"><img class="portrait" src="assets/portraits/lin.png" alt="视频参考图"></div>' + field('生成要求', '轻轻抬头，镜头缓慢靠近。', 'textarea') + '<small>参考图片 · 3:4</small>', button('开始生成', '', 'primary')],
  ['character-preview', '角色资料预览', '<img class="portrait" style="max-width:260px;margin:0 auto" src="assets/portraits/lin.png" alt="林间"><div style="text-align:center;margin-top:20px"><h2>林间</h2><small>独立书店店主 · 中国</small><p class="spec-label">喜欢阅读与咖啡，愿意认真听你说完今天的小事。</p></div>', ''],
  ['task-detail', '任务详情', '<div class="setting-row"><span>任务 ID</span><strong>T-26001</strong></div><div class="setting-row"><span>任务来源</span><strong>角色设定生成</strong></div><div class="setting-row"><span>状态</span>'+badge('已完成', 'success')+'</div><div class="setting-row"><span>输入 / 输出 Token</span><strong>862 / 346</strong></div><div class="setting-row"><span>执行耗时</span><strong>4.28 秒</strong></div><hr class="divider"><h3>输出内容</h3><p class="spec-label">林间是一位经营独立书店的店主，表达自然简洁，喜欢阅读与咖啡。</p>', '<button class="btn" disabled>重新入队</button>'],
  ['translations', '多语言审核', '<div class="notice section">林间 · 职业与角色设定</div><div class="grid two">'+languages.map((l, i) => `<section class="panel"><h3 class="section">${l}</h3>${field('职业', ['独立书店店主', '獨立書店店主', 'Independent bookstore owner', '独立書店の店主', '독립 서점 주인'][i])}${field('角色设定', ['喜欢阅读与咖啡，表达自然简洁。', '喜歡閱讀與咖啡，表達自然簡潔。', 'Loves books and coffee. Warm, thoughtful, and natural in conversation.', '読書とコーヒーが好き。自然で穏やかな会話を大切にしている。', '책과 커피를 좋아하고 자연스럽고 따뜻하게 대화한다.'][i], 'textarea')}</section>`).join('')+'</div>', button('保存草稿') + button('全部审核并发布', '', 'primary'), true, true],
  ['permissions', '角色权限', field('角色名称 *', '运营') + field('角色说明', '角色和内容运营') + '<h3 class="section">权限范围</h3><div class="grid two">'+['角色管理', '用户管理', '会员套餐', '模型配置', '提现审核', '操作审计'].map((x, i) => `<div class="panel"><h3 class="section">${x}</h3><label class="row"><input type="checkbox" ${i < 3 ? 'checked' : ''}>查看</label><label class="row"><input type="checkbox" ${i === 0 ? 'checked' : ''}>编辑</label><label class="row"><input type="checkbox">发布 / 审核</label></div>`).join('')+'</div>', button('保存权限', '', 'primary'), false, true],
  ['administrator', '编辑管理员', field('账号 *', 'operator') + field('昵称', '小林') + field('密码', '', 'password') + field('分配角色', '运营', 'select', ['超级管理员', '运营', '客服']) + '<div class="setting-row"><span>账号状态</span><span class="switch on" role="img" aria-label="启用"></span></div>', button('取消', 'admin-administrators.html') + button('保存', '', 'primary')],
  ['admin-roles', '分配角色', ['超级管理员', '运营', '客服'].map((name, i) => `<label class="setting-row"><span>${name}</span><input type="checkbox" ${i === 1 ? 'checked' : ''}></label>`).join(''), button('保存', '', 'primary')],
  ['disable', '停用管理员？', '<p>停用后，该管理员将无法继续使用后台。</p>', button('取消', 'admin-administrators.html') + button('确认停用', '', 'danger')],
  ['withdrawal-review', '处理提现申请', '<div class="setting-row"><span>申请人</span><strong>小予</strong></div><div class="setting-row"><span>申请金额</span><strong>200 星币</strong></div><div class="setting-row"><span>手续费</span><strong>20 星币</strong></div><div class="setting-row"><span>收款账号</span><small>xia***@example.test</small></div>' + field('审核意见', '', 'textarea'), button('驳回') + button('审核通过', 'admin-dialog-payment.html', 'primary')],
  ['payment', '登记人工打款', field('打款结果', '成功', 'select', ['成功', '失败']) + field('打款流水号', '') + '<div class="upload section">＋ 上传打款凭据</div>' + field('备注', '', 'textarea'), button('确认登记', '', 'primary')],
  ['publish', '发布角色？', '<p>发布后，用户可以在发现中看到该角色。</p>', button('取消', 'admin-characters.html') + button('确认发布', '', 'primary')],
];
for (const [id, title, body, footer, wide, drawer] of adminDialogs) page('admin-dialog-' + id, title, modal(title, body, footer, id.startsWith('model') ? 'admin-models.html' : 'admin-characters.html', true, wide, drawer), drawer ? '后台抽屉' : '后台弹窗', 'admin');

for (const [kind, title] of [['image', '文生图任务详情'],['image-edit','图生图任务详情'], ['video', '视频任务详情'], ['voice', '声音合成任务详情']]) {
  page('admin-dialog-task-'+kind, title, modal(title, '<div class="setting-row"><span>任务来源</span><strong>角色素材生成</strong></div><div class="setting-row"><span>状态</span>'+badge('已完成', 'success')+'</div><div class="setting-row"><span>执行耗时</span><strong>8.42 秒</strong></div><div class="setting-row"><span>消耗积分</span><span>—</span></div><h3 class="section" style="margin-top:22px">任务结果</h3>'+taskPreview(kind), '<button class="btn" disabled>重新入队</button>', 'admin-tasks-'+kind+'.html', true), '后台弹窗', 'admin');
}

// 输出组件可视规范，和静态页面共用设计变量。
function components(admin = false) {
  const swatches = admin ? [['背景', '#f3f5f9'], ['面板', '#ffffff'], ['主色', '#4263eb'], ['文字', '#25334a'], ['次级文字', '#8590a4'], ['分割线', '#e5e9f1']] : [['背景', '#111114'], ['面板', '#19191e'], ['浮层', '#24202c'], ['主色', '#b8a0ee'], ['会员色', '#e2c296'], ['文字', '#eeeaf3']];
  return `<div class="catalog"><div class="catalog-hero"><p class="eyebrow">AIP DESIGN SYSTEM · 01</p><h1>${admin ? '管理后台' : '客户端'} UI 组件规范</h1><p class="muted">同一套结构，两种视觉主题。以下组件与页面共用样式。</p><div class="tag-row">${button('页面目录', 'index.html')}${button(admin ? '客户端规范' : '后台规范', 'components-' + (admin ? 'client' : 'admin') + '.html')}</div></div><section class="component-block"><h2>01　颜色</h2><div class="grid">${swatches.map(([name, color]) => `<div><div class="swatch" style="background:${color}"></div><h3>${name}</h3><small>${color.toUpperCase()}</small></div>`).join('')}</div></section><section class="component-block"><h2>02　文字层级</h2><div class="component-demo stack"><h1>页面标题 28 / 40</h1><h2>区块标题 19 / 28</h2><h3>卡片标题 15 / 24</h3><p>正文 14 / 24，让信息简单、清楚、容易阅读。</p><small>辅助文字 12 / 20，用于规则和状态说明。</small></div></section><section class="component-block"><h2>03　按钮与操作</h2><div class="component-demo"><div class="row wrap">${button('主要操作', '', 'primary')}${button('次要操作')}${button('会员操作', '', 'gold')}${button('危险操作', '', 'danger')}<button class="btn" disabled>不可操作</button>${link('文字按钮', 'index.html')}<a class="btn" href="index.html" aria-label="设置">${icon('settings')}</a></div><p class="spec-label">同一区域只保留一个主要操作。文字操作统一带右箭头。</p></div></section><section class="component-block"><h2>04　表单与开关</h2><div class="component-demo"><div class="field-grid">${field('普通输入', '林间')}${field('下拉选择', '中国', 'select', ['中国', '日本', '韩国'])}${field('密码输入', '', 'password')}${field('数字输入', '10', 'number')}</div>${field('多行内容', '自然、简洁，像日常聊天一样。', 'textarea')}<div class="setting-row"><span>开启状态</span><span class="switch on" role="img" aria-label="开启"></span></div><div class="setting-row"><span>关闭状态</span><span class="switch" role="img" aria-label="关闭"></span></div><div class="notice error">请输入有效内容</div></div></section><section class="component-block"><h2>05　标签与状态</h2><div class="component-demo row wrap">${badge('默认')}${badge('已完成', 'success')}${badge('PLUS ×5', 'gold')}${badge('81.0%', 'primary')}<span class="online">● 在线</span><span class="muted">● 离线</span></div></section><section class="component-block"><h2>06　卡片与媒体</h2><div class="grid two"><div class="card stat"><small>心动券 <span class="hint-icon">?</span></small><strong class="number">10 <small>张</small></strong>${link('购买心动券', 'client-dialog-buy-tickets.html')}</div><div class="card row">${avatar('lin', true)}<div><h3>林间</h3><small>独立书店店主</small><p class="spec-label">图片与视频封面统一 3:4；头像保持方形或圆形。</p></div></div></div></section><section class="component-block"><h2>07　空状态与反馈</h2><div class="grid two"><div class="panel empty"><span style="font-size:32px">◇</span><strong>还没有心动瞬间</strong><p>去和 TA 留下一张照片吧。</p></div><div class="panel stack"><div class="notice">正在准备，请稍候…</div><div class="notice error">暂时没能完成，请稍后重试。</div>${badge('保存成功', 'success')}</div></div></section><section class="component-block"><h2>08　弹窗与布局</h2><div class="component-demo"><p>桌面弹窗 500px，宽弹窗 850px；后台编辑抽屉 820px。手机宽度占满可用空间，头部、内容和底部操作分区。</p><p class="spec-label">弹窗和抽屉的完整样式请查看页面目录；手机断点 767px，最小审阅宽度 360px。所有页面支持直接打开 HTML。</p></div></section></div>`;
}
const screenshotExample = readFileSync(new URL('../assets/examples/feedback-chat.jpg', import.meta.url)).toString('base64');
const clientComponentSamples = `<section class="component-block client-component-samples">
  <h2>09　Popover 与截图上传</h2>
  <div class="grid two">
    <div class="component-demo stack">
      <h3>Popover 气泡确认</h3>
      <div class="component-popover-example"><strong>购买「暖心咖啡」</strong><p class="row spread"><span>合计</span><strong>20 星币</strong></p>
        <div class="row wrap">${button('取消')}${button('确认购买', '', 'primary')}</div>
      </div>
      <div>${button('仅购买 · 20 星币')}</div>
    </div>
    <div class="component-demo stack">
      <h3>截图上传</h3>
      <label class="component-screenshot-target"><input type="file" accept="image/jpeg,image/png,image/webp" multiple aria-label="添加截图" />＋ 添加截图 <small>1 / 3</small></label>
      <small>支持 JPG、PNG、WebP，每张不超过 2 MB。支持粘贴截图。</small>
      <div class="component-screenshot-preview"><img src="data:image/jpeg;base64,${screenshotExample}" alt="聊天截图" /><button type="button" aria-label="移除截图">×</button></div>
    </div>
  </div>
</section>`;
page('components-client', '客户端 UI 组件规范', components() + clientComponentSamples, 'UI 组件规范');
page('components-admin', '管理后台 UI 组件规范', components(true)+'<section class="component-block"><h2>09　素材上传与选择</h2><div class="panel">'+button('上传图片')+' '+button('上传视频')+' '+button('上传音频')+' '+button('从素材库选择','admin-dialog-material-picker.html')+'<p class="spec-label">按业务类型限制选择范围；图片 2 MB，视频／音频 10 MB。单图输入最多一张，选择已有素材仅建立引用。</p></div></section>', 'UI 组件规范', 'admin');

// 输出文生图和单图编辑的测试表单，参考图入口复用上传／素材库选择规范。
for(const kind of ['image','image-edit']){
  const body=field('调用模型',kind==='image'?'FRWI · ponyxlv2':'FRWI · qwen-image21-edit','select',[kind==='image'?'FRWI · ponyxlv2':'FRWI · qwen-image21-edit'])+(kind==='image-edit'?'<div class="section"><h3>参考图片 <span class="required">*</span></h3>'+adminImageUpload()+'</div>':'')+field('图片描述','描述希望生成的画面','textarea')+field('负面提示词','填写希望避免出现的内容','textarea');
  page('admin-dialog-model-test-'+kind,kind==='image'?'文生图测试':'图生图测试',modal('模型测试',body,button('运行测试','','primary'),'admin-models-'+kind+'.html'),'后台弹窗','admin');
}
page('admin-dialog-material-picker','从素材库选择',modal('从素材库选择',field('类型','图片','select',['图片','视频','音频'])+field('文件名称','搜索名称')+'<div class="section"><img class="portrait" src="assets/portraits/lin.png" alt="图片素材"><p class="spec-label">图片、视频和音频按当前业务类型筛选；选择仅引用已有素材。</p></div>',button('确定','','primary'),'admin-models-image-edit.html'),'后台弹窗','admin');

// 输出全部页面及弹窗清单，作为静态原型唯一导航入口。
const groups = [...new Set(manifest.map((item) => item.group))];
const index = `<main class="catalog"><header class="catalog-hero"><p class="eyebrow">AIP · PRODUCT ATLAS</p><h1>把每一种心动，<br>放在看得见的地方。</h1><p class="muted">客户端 · 管理后台 · 功能弹窗 · UI 组件规范</p><div class="tag-row">${button('发现页', 'client-discover.html', 'primary')}${button('聊天页', 'client-chat.html')}${button('管理后台', 'admin-overview.html')}${button('UI 组件规范', 'components-client.html')}</div></header><nav class="tag-row">${groups.map((group, i) => `<a class="badge" href="#group-${i}">${group} · ${manifest.filter((item) => item.group === group).length}</a>`).join('')}</nav>${groups.map((group, i) => `<section class="catalog-section" id="group-${i}"><p class="eyebrow">${String(i + 1).padStart(2, '0')} / ${manifest.filter((item) => item.group === group).length} SCREENS</p><h2>${group}</h2><div class="grid">${manifest.filter((item) => item.group === group).map((item) => `<a class="catalog-link" href="${item.file}"><span>${item.title}</span><span class="muted">↗</span></a>`).join('')}</div></section>`).join('')}<footer class="spec-label">页面仅保留导航与原生表单展示；业务操作不提交、不扣费、不访问服务端。</footer></main>`;
writeFileSync(root + 'index.html', `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>AIP · 页面与弹窗目录</title><link rel="stylesheet" href="assets/style.css"></head><body>${index}</body></html>`);
writeFileSync(root + 'content/manifest.json', JSON.stringify(manifest, null, 2) + '\n');
console.log(`已生成 ${manifest.length} 个页面／弹窗／状态及 index.html，无前端脚本或接口依赖。`);

