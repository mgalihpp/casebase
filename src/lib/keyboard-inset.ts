// iOS Safari tidak mendukung `interactive-widget`, jadi keyboard menutupi
// elemen `fixed`. Ukur tinggi keyboard dari visualViewport, lalu angkat panel
// dan batasi tingginya ke area di atas keyboard.
export function trackKeyboardInset(el: HTMLElement): () => void {
  const vv = window.visualViewport;
  if (!vv) return () => {};

  const update = () => {
    const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    el.style.bottom = `${inset}px`;
    el.style.maxHeight = `${Math.min(vv.height * 0.88, vv.height - 16)}px`;
    const active = document.activeElement;
    if (inset > 0 && active instanceof HTMLElement && el.contains(active)) {
      active.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  };

  vv.addEventListener("resize", update);
  vv.addEventListener("scroll", update);
  update();
  return () => {
    vv.removeEventListener("resize", update);
    vv.removeEventListener("scroll", update);
    el.style.bottom = "";
    el.style.maxHeight = "";
  };
}
