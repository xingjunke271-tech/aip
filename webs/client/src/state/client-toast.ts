import { shallowRef } from 'vue';

export type ClientToastTone = 'info' | 'success' | 'error';
export const clientToastNotice = shallowRef<{ text: string; tone: ClientToastTone }>();
export const clientToastLayer = shallowRef<HTMLElement | null>(null);
const dialogLayers: HTMLElement[] = [];

/** 在当前页面或最上层弹窗展示操作提示。 */
export function showClientToast(text: string, tone: ClientToastTone = 'info') {
  clientToastNotice.value = { text, tone };
}

/** 登记已打开的弹窗，并在退场后还原提示层。 */
export function registerClientToastLayer(dialog: HTMLElement) {
  dialogLayers.push(dialog);
  clientToastLayer.value = dialog;
  return () => {
    const index = dialogLayers.indexOf(dialog);
    if (index < 0) return;
    dialogLayers.splice(index, 1);
    clientToastLayer.value = dialogLayers[dialogLayers.length - 1] ?? null;
  };
}
