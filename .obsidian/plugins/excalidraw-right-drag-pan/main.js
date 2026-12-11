const { Plugin } = require("obsidian");

const DRAG_THRESHOLD = 4; // 像素，超过即视为拖动而非单击

module.exports = class ExcalidrawRightDragPan extends Plugin {
  onload() {
    this.state = null;       // 当前右键按下状态
    this.suppressMenu = false;

    const findApi = (target) => {
      for (const leaf of this.app.workspace.getLeavesOfType("excalidraw")) {
        const view = leaf.view;
        if (view && view.containerEl && view.containerEl.contains(target) && view.excalidrawAPI) {
          return view.excalidrawAPI;
        }
      }
      return null;
    };

    const onDown = (e) => {
      if (e.button !== 2) return;
      const t = e.target;
      if (!(t instanceof Element) || !t.closest(".excalidraw canvas")) return;
      const api = findApi(t);
      if (!api) return;
      const st = api.getAppState();
      this.state = {
        api, startX: e.clientX, startY: e.clientY,
        scrollX: st.scrollX, scrollY: st.scrollY,
        zoom: (st.zoom && st.zoom.value) || 1,
        dragging: false,
      };
      this.suppressMenu = false;
      e.stopImmediatePropagation();
    };

    const onMove = (e) => {
      const s = this.state;
      if (!s) return;
      if (!(e.buttons & 2)) { this.state = null; return; }
      const dx = e.clientX - s.startX;
      const dy = e.clientY - s.startY;
      if (!s.dragging && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      s.dragging = true;
      document.body.style.cursor = "grabbing";
      s.api.updateScene({
        appState: { scrollX: s.scrollX + dx / s.zoom, scrollY: s.scrollY + dy / s.zoom },
      });
      e.stopImmediatePropagation();
      e.preventDefault();
    };

    const onUp = (e) => {
      if (e.button !== 2 || !this.state) return;
      this.suppressMenu = this.state.dragging;
      this.state = null;
      document.body.style.cursor = "";
      e.stopImmediatePropagation();
    };

    const onContextMenu = (e) => {
      // 拖动过则屏蔽右键菜单；单击则照常弹出
      if (this.suppressMenu || (this.state && this.state.dragging)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.suppressMenu = false;
      }
    };

    const opts = { capture: true };
    this.registerDomEvent(window, "pointerdown", onDown, opts);
    this.registerDomEvent(window, "pointermove", onMove, opts);
    this.registerDomEvent(window, "pointerup", onUp, opts);
    this.registerDomEvent(window, "contextmenu", onContextMenu, opts);
  }

  onunload() {
    document.body.style.cursor = "";
  }
};
