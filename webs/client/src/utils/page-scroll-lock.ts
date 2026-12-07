let locks = 0;
let restore: (() => void) | undefined;

/** 锁定页面滚动，最后一个弹窗关闭后恢复原来的页面位置。 */
export function lockPageScroll() {
  if (locks++ === 0) {
    const root = document.documentElement;
    const body = document.body;
    const { scrollX, scrollY } = window;
    const gutter = Math.max(0, window.innerWidth - root.clientWidth);
    const padding = Number.parseFloat(getComputedStyle(body).paddingRight) || 0;
    const previousBody = {
      position: body.style.position, top: body.style.top, left: body.style.left,
      width: body.style.width, paddingRight: body.style.paddingRight,
    };
    const previousOverflow = root.style.overflow;
    const previousBehavior = root.style.scrollBehavior;

    root.style.overflow = 'hidden';
    // 固定 body 也能阻止旧版 iOS 在遮罩上滑动背景。
    Object.assign(body.style, {
      position: 'fixed', top: `-${scrollY}px`, left: `-${scrollX}px`,
      width: '100%', paddingRight: `${padding + gutter}px`,
    });

    restore = () => {
      Object.assign(body.style, previousBody);
      root.style.overflow = previousOverflow;
      root.style.scrollBehavior = 'auto';
      window.scrollTo(scrollX, scrollY);
      root.style.scrollBehavior = previousBehavior;
    };
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--locks === 0) {
      restore?.();
      restore = undefined;
    }
  };
}
