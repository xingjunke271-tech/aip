import { album, portrait, type DemoCharacter, type DemoMessage, type DemoPhoto } from "./state";

// 等待留影资源可用，加载失败或超时由调用方退回预留的心动券。
export async function loadChatPhoto(characterId: string) {
  const url = portrait(characterId);
  await new Promise<void>((resolve, reject) => {
    const image = new Image();
    const timer = setTimeout(() => {
      image.onload = image.onerror = null;
      reject(new Error("留影加载超时"));
    }, 10_000);
    image.onload = () => { clearTimeout(timer); resolve(); };
    image.onerror = () => { clearTimeout(timer); reject(new Error("留影加载失败")); };
    image.src = url;
  });
  return url;
}

// 将同一张留影写入聊天消息和相册，每条消息只保存一份。
export function saveChatPhoto(character: DemoCharacter, message: DemoMessage, image: string) {
  message.image = image;
  if (album.some(photo => photo.characterId === character.id && photo.id === message.id)) return;
  album.unshift({
    id: message.id,
    characterId: character.id,
    name: character.name,
    image,
    createdAt: Date.now(),
  });
}

// 用角色和消息标识区分同一角色的不同留影文件。
export function chatPhotoFilename(photo: Pick<DemoPhoto, "characterId" | "id">) {
  return `${photo.characterId}-memory-${photo.id}.png`;
}
