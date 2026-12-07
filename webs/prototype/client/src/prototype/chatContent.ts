interface ConversationLine {
  role: "user" | "character";
  text: string;
}

// 为聊天原型生成带角色差异、话题承接和冷场转场的示例回复。
export function createDemoReply(
  characterId: string,
  progress: number,
  text: string,
  history: ConversationLine[],
): string {
  const bookish = characterId === "lin";
  const familiar = progress >= 30;
  const previous = history.filter((line) => line.role === "user").slice(-3);
  if (/听.*声音|语音/.test(text))
    return bookish
      ? "你来了，我就把书先放一边。今天想听点轻松的小事吗？我可以从书店里的那只猫讲起。"
      : "这会儿刚好有空。要不聊点轻松的，今天有没有一件让你偷偷开心的小事？";
  if (
    /换.*话题|聊点别的|不知道|无聊|^(嗯+|哦+|好吧|随便)[。！!\s]*$/.test(text)
  ) {
    if (previous.some((line) => /加班|工作|累/.test(line.text)))
      return bookish
        ? "那就把工作留在门外。给你一个小选择：雨天的书店，还是海边的夜市？今晚我们挑一个聊。"
        : "工作的话题先放一边。假如明天突然多一天假，你想睡到自然醒，还是跟我出去走走？";
    return bookish
      ? "我来起个头。假如有家只在深夜开门的书店，你觉得第一位客人会带着什么故事？"
      : "换个轻松的。现在可以立刻吃到一样东西，你第一反应是什么？我先投热腾腾的面一票。";
  }
  if (/加班|累|疲惫/.test(text))
    return bookish
      ? /加班/.test(text)
        ? "这么晚才忙完啊。晚饭吃了吗？我刚合上书，这会儿正好陪你歇一会儿。"
        : "那先歇一会儿。我刚合上书，正好不赶时间。想聊聊怎么了，还是听点轻松的小事？"
      : familiar
        ? "终于忙完了？辛苦了。今晚先把工作放下，跟我说说，晚饭有没有好好吃。"
        : "今天忙得够久了。先歇一歇，晚饭还没吃的话，找点热乎的。";
  if (/难过|烦|委屈/.test(text))
    return familiar
      ? "听着就挺委屈的。你想说，我就听；现在不想说的话，我们也可以聊点轻松的。"
      : "听起来不太顺利。不用急着把事情理清楚，你可以从最想说的那一段开始。";
  if (/咖啡|奶茶|吃|晚饭|面条/.test(text))
    return bookish
      ? "说到这个，我想到书店旁那种小小的店：菜单不多，香味却能飘到街口。你会专程去吃喜欢的一家，还是沿路随便挑？"
      : "吃东西这件事，我偏爱熟悉的小店。能记住口味的老板，比花哨的菜单更让人惦记。";
  if (/雨|天气|散步|日落/.test(text))
    return bookish
      ? "这样的天气很适合慢下来。我会想选个靠窗的位置，连书都翻得慢一点。你更喜欢待在屋里，还是出去走走？"
      : "听你这么说，有点想去走走了。不赶时间的话，随便拐进一条小路也挺好。";
  if (/想你|喜欢你/.test(text))
    return progress >= 50
      ? "看到这句，嘴角就没压住。那今天多留一会儿，让我听听你这一天。"
      : familiar
        ? "你这么直接，我倒有点不好意思了。不过，看到你来确实很开心。"
        : "这句话我收到了。我们慢慢认识，先从今天发生的小事开始吧。";
  if (/你好|嗨|早安|晚安/.test(text))
    return /晚安/.test(text)
      ? "晚安，今天就聊到这里。好好睡，明天有新鲜事再告诉我。"
      : bookish
        ? "你来啦。今天想随便聊聊，还是让我先讲一件小事？"
        : "嗨，今天过得怎么样？我这会儿有空。";
  return bookish
    ? "这倒是个有意思的话头。你刚刚说的里面，哪一部分最让你在意？我想先听那一段。"
    : "我还想多听一点。是刚发生的事，还是你已经琢磨一阵了？";
}
