"use client";

import HTMLFlipBook from "react-pageflip";
import Navbar from "@/components/navbar";
import { PAGE_COUNT, PageFlipProvider, SECTION_PAGES } from "@/components/page-flip-context";
import { useCallback, useEffect, useRef, useState } from "react";

type FlipApi = {
  flipNext: (corner?: "top" | "bottom") => void;
  flipPrev: (corner?: "top" | "bottom") => void;
  flip: (page: number, corner?: "top" | "bottom") => void;
  turnToPage: (page: number) => void;
  getCurrentPageIndex: () => number;
  getState: () => string;
  getFlipController?: () => { setState?: (state: string) => void };
};

type BookHandle = {
  pageFlip: () => FlipApi | null;
};

export default function SiteShell({ children }: { children: React.ReactNode }) {
  const book = useRef<BookHandle>(null);
  const apiRef = useRef<FlipApi | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const pageRef = useRef(0);
  const lock = useRef(false);
  const [page, setPage] = useState(0);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [desktop, setDesktop] = useState(false);
  // The page-flip book is mobile only. Tablets/desktops and users who prefer
  // reduced motion get the regular scrolling page.
  const reduce = reducedMotion || desktop;

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)");
    const sync = () => setDesktop(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (reduce) return;
    document.documentElement.classList.add("flip-lock");
    return () => document.documentElement.classList.remove("flip-lock");
  }, [reduce]);

  useEffect(() => {
    const node = stage.current;
    if (!node || reduce) return;
    const measure = () => {
      const w = node.clientWidth;
      const h = node.clientHeight;
      if (w < 1 || h < 1) return;
      setBox((current) => (current && current.w === w && current.h === h ? current : { w, h }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    window.visualViewport?.addEventListener("resize", measure);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.visualViewport?.removeEventListener("resize", measure);
      window.removeEventListener("resize", measure);
    };
  }, [reduce]);

  const remember = useCallback((index: number) => {
    pageRef.current = index;
    setPage(index);
    const hash = Object.entries(SECTION_PAGES).find(([, value]) => value === index)?.[0];
    const next = hash && hash.startsWith("#") ? hash : "/";
    if (`${window.location.pathname}${window.location.hash}` !== `${window.location.pathname}${next === "/" ? "" : next}`) {
      window.history.replaceState(null, "", next);
    }
  }, []);

  const alignTop = useRef(false);

  const showFromStart = useCallback((index: number) => {
    const hash = Object.entries(SECTION_PAGES).find(([, value]) => value === index)?.[0];
    const apply = () => {
      if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
      if (hash?.startsWith("#")) {
        document.querySelectorAll(`[id="${hash.slice(1)}"]`).forEach((el) => {
          const scroller = el.closest(".page-scroll");
          if (scroller instanceof HTMLElement) scroller.scrollTop = 0;
        });
        return;
      }
      document.querySelectorAll(".page-scroll").forEach((node) => {
        if (node instanceof HTMLElement) node.scrollTop = 0;
      });
    };
    apply();
    requestAnimationFrame(apply);
  }, []);

  const goTo = useCallback(
    (index: number) => {
      const next = Math.max(0, Math.min(PAGE_COUNT - 1, index));
      alignTop.current = true;
      showFromStart(next);
      const api = apiRef.current ?? book.current?.pageFlip();
      if (!api || reduce) {
        remember(next);
        const id = Object.entries(SECTION_PAGES).find(([, value]) => value === next)?.[0];
        if (id?.startsWith("#")) {
          document.getElementById(id.slice(1))?.scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
        } else {
          window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
        }
        return;
      }
      if (api.getState() !== "read") api.getFlipController?.()?.setState?.("read");
      api.turnToPage(next);
      remember(next);
      showFromStart(next);
    },
    [reduce, remember, showFromStart],
  );

  useEffect(() => {
    if (reduce) return;
    const release = window.setTimeout(() => {
      lock.current = false;
    }, 1000);
    return () => window.clearTimeout(release);
  }, [page, reduce]);

  useEffect(() => {
    if (reduce) return;
    let wheelDebt = 0;
    let touchStart = 0;
    let fromHeader = false;
    let gesture: { dir: number; at: number } | null = null;
    const lastTop = new WeakMap<HTMLElement, number>();

    const scrollerOf = (target: EventTarget | null) =>
      target instanceof Element ? (target.closest(".page-scroll") as HTMLElement | null) : null;

    const atEnd = (el: HTMLElement | null, direction: number) => {
      if (!el) return true;
      if (el.scrollHeight <= el.clientHeight + 2) return true;
      if (direction > 0) return el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
      return el.scrollTop <= 1;
    };

    const flipBy = (direction: number) => {
      const api = apiRef.current ?? book.current?.pageFlip();
      if (!api) return;
      if (api.getState() === "read") lock.current = false;
      if (lock.current || api.getState() !== "read") return;
      const current = api.getCurrentPageIndex();
      if (direction > 0 && current >= PAGE_COUNT - 1) return;
      if (direction < 0 && current <= 0) return;
      lock.current = true;
      if (direction > 0) api.flipNext("top");
      else api.flipPrev("top");
    };

    const inDialog = (target: EventTarget | null) =>
      target instanceof Element && Boolean(target.closest("[data-project-dialog]"));

    const inHeader = (target: EventTarget | null) =>
      target instanceof Element && Boolean(target.closest("header"));

    const onWheel = (event: WheelEvent) => {
      if (inDialog(event.target)) return;
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      const scroller = scrollerOf(event.target);
      if (!atEnd(scroller, event.deltaY)) {
        wheelDebt = 0;
        return;
      }
      event.preventDefault();
      wheelDebt += event.deltaY;
      if (Math.abs(wheelDebt) < 36) return;
      const direction = wheelDebt > 0 ? 1 : -1;
      wheelDebt = 0;
      flipBy(direction);
    };

    const phone = () => window.matchMedia("(max-width: 767px)").matches;

    const noteGesture = (dir: number) => {
      gesture = { dir, at: performance.now() };
    };

    const onTouchStart = (event: TouchEvent) => {
      fromHeader = inHeader(event.target);
      if (inDialog(event.target) || fromHeader) return;
      touchStart = event.changedTouches[0]?.clientY ?? 0;
      const scroller = scrollerOf(event.target);
      if (scroller) lastTop.set(scroller, scroller.scrollTop);
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!phone() || fromHeader || inDialog(event.target)) return;
      const y = event.touches[0]?.clientY ?? touchStart;
      const delta = touchStart - y;
      if (Math.abs(delta) < 8) return;
      noteGesture(delta > 0 ? 1 : -1);
    };

    const onTouchEnd = (event: TouchEvent) => {
      if (fromHeader) {
        fromHeader = false;
        return;
      }
      if (inDialog(event.target)) return;
      const end = event.changedTouches[0]?.clientY ?? touchStart;
      const delta = touchStart - end;
      if (Math.abs(delta) < 24) return;
      const scroller = scrollerOf(event.target);
      if (!atEnd(scroller, delta)) return;
      flipBy(delta > 0 ? 1 : -1);
    };

    const onScroll = (event: Event) => {
      if (!phone() || inDialog(event.target)) return;
      const el = event.target;
      if (!(el instanceof HTMLElement) || !el.classList.contains("page-scroll")) return;
      if (el.scrollHeight <= el.clientHeight + 2) return;
      const previous = lastTop.get(el) ?? el.scrollTop;
      const delta = el.scrollTop - previous;
      lastTop.set(el, el.scrollTop);
      if (!gesture || performance.now() - gesture.at > 900 || Math.abs(delta) < 0.5) return;
      const nearBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 16;
      const nearTop = el.scrollTop <= 8;
      if (gesture.dir > 0 && nearBottom) flipBy(1);
      else if (gesture.dir < 0 && nearTop) flipBy(-1);
    };

    window.addEventListener("wheel", onWheel, { passive: false, capture: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onTouchEnd);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("wheel", onWheel, true);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [reduce, box]);

  useEffect(() => {
    if (reduce) return;
    const onClick = (event: MouseEvent) => {
      const anchor = (event.target as Element | null)?.closest?.("a");
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (!href || !(href in SECTION_PAGES)) return;
      if (anchor.getAttribute("target") === "_blank") return;
      event.preventDefault();
      goTo(SECTION_PAGES[href]);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [goTo, reduce]);

  if (reduce) {
    return (
      <div>
        <Navbar />
        <div>{children}</div>
      </div>
    );
  }

  return (
    <PageFlipProvider value={{ page, goTo }}>
      <Navbar />
      <div ref={stage} className="page-stage fixed inset-0 z-0 overflow-hidden bg-white">
        {box && (
          <HTMLFlipBook
            key={`${box.w}x${box.h}`}
            width={box.w}
            height={box.h}
            size="stretch"
            minWidth={box.w}
            maxWidth={box.w}
            minHeight={box.h}
            maxHeight={box.h}
            drawShadow
            flippingTime={900}
            usePortrait
            startZIndex={1}
            autoSize={false}
            maxShadowOpacity={0.55}
            showCover={false}
            mobileScrollSupport
            clickEventForward
            useMouseEvents={false}
            swipeDistance={30}
            showPageCorners={false}
            disableFlipByClick={false}
            startPage={pageRef.current}
            renderOnlyPageLengthChange
            className="page-book"
            style={{ width: "100%", height: "100%" }}
            onInit={(event: { object?: FlipApi }) => {
              if (event.object) apiRef.current = event.object;
              event.object?.turnToPage(pageRef.current);
            }}
            onFlip={(event: { data?: number; object?: FlipApi }) => {
              if (event.object) apiRef.current = event.object;
              if (typeof event.data === "number") remember(event.data);
              lock.current = false;
              if (alignTop.current) {
                alignTop.current = false;
                showFromStart(typeof event.data === "number" ? event.data : pageRef.current);
              }
            }}
            onChangeState={(event: { data?: string; object?: FlipApi }) => {
              if (event.object) apiRef.current = event.object;
              if (event.data === "read") {
                lock.current = false;
                if (alignTop.current) showFromStart(pageRef.current);
              }
            }}
          >
            {children}
          </HTMLFlipBook>
        )}
      </div>
    </PageFlipProvider>
  );
}
