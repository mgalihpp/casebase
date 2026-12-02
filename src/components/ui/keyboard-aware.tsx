"use client";

import { useEffect } from "react";

const EDITABLE =
  "input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select, [contenteditable=true]";

const MARGIN = 16;

// Geser halaman agar seluruh form (termasuk tombol submit) terlihat di atas
// keyboard. Bila form lebih tinggi dari area itu, utamakan input yang fokus.
function revealActive() {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement) || !el.matches(EDITABLE)) return;

  // Di dalam sheet (fixed) window tidak bisa di-scroll; geser container
  // scroll terdekat. Tinggi sheet sudah dibatasi ke area di atas keyboard.
  if (el.closest("[role=dialog]")) {
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    return;
  }

  const vv = window.visualViewport;
  const visibleTop = vv ? vv.offsetTop : 0;
  const visibleBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
  const visibleHeight = visibleBottom - visibleTop;

  // Mode keyboard menimpa halaman: beri ruang scroll di bawah konten.
  const overlay = Math.max(0, window.innerHeight - visibleBottom);
  document.body.style.paddingBottom = overlay > 0 ? `${overlay}px` : "";

  const container = el.closest("form") ?? el;
  const rect = container.getBoundingClientRect();
  const fieldRect = el.getBoundingClientRect();

  let delta =
    rect.height + MARGIN * 2 <= visibleHeight
      ? rect.bottom + MARGIN - visibleBottom
      : fieldRect.top - visibleTop - MARGIN * 3;
  // Pastikan input tetap terlihat walau form dinaikkan.
  delta = Math.min(delta, fieldRect.top - visibleTop - MARGIN);

  if (delta > 1) {
    window.scrollBy({ top: delta, behavior: "smooth" });
  } else if (fieldRect.bottom > visibleBottom - MARGIN) {
    window.scrollBy({
      top: fieldRect.bottom - visibleBottom + MARGIN,
      behavior: "smooth",
    });
  }
}

function resetPadding() {
  document.body.style.paddingBottom = "";
}

// Saat keyboard mobile muncul, browser tidak selalu men-scroll input yang
// fokus ke area yang terlihat. Scroll manual setelah viewport selesai berubah.
export function KeyboardAware() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = (delay: number) => {
      clearTimeout(timer);
      timer = setTimeout(revealActive, delay);
    };

    const onFocusIn = (e: FocusEvent) => {
      if (e.target instanceof HTMLElement && e.target.matches(EDITABLE)) {
        schedule(350);
      }
    };
    const onViewportResize = () => {
      const vv = window.visualViewport;
      if (vv && window.innerHeight - vv.height < 1) resetPadding();
      schedule(50);
    };
    const onFocusOut = () =>
      setTimeout(() => {
        if (!document.activeElement?.matches?.(EDITABLE)) resetPadding();
      }, 100);

    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    window.visualViewport?.addEventListener("resize", onViewportResize);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      resetPadding();
      window.visualViewport?.removeEventListener("resize", onViewportResize);
    };
  }, []);

  return null;
}
