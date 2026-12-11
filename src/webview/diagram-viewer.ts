import { t } from "./i18n";
import { decodeSource } from "../shared/md-utils";

interface View { x: number; y: number; scale: number }
const step = 60, minScale = 0.5, maxScale = 5;

type Action = "expand" | "copy" | "up" | "down" | "left" | "right" | "zoom-in" | "zoom-out" | "reset";
const labels: Record<Action, string> = {
  expand: "Diyagramı büyüt", copy: "Diyagram kaynağını kopyala",
  up: "Yukarı kaydır", down: "Aşağı kaydır", left: "Sola kaydır", right: "Sağa kaydır",
  "zoom-in": "Yakınlaştır", "zoom-out": "Uzaklaştır", reset: "Diyagramı sıfırla",
};
const icons: Record<Action, string> = {
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  up: '<path d="M6 15l6-6 6 6"/>', down: '<path d="M6 9l6 6 6-6"/>',
  left: '<path d="M15 6l-6 6 6 6"/>', right: '<path d="M9 6l6 6-6 6"/>',
  "zoom-in": '<circle cx="11" cy="11" r="6"/><path d="M8 11h6M11 8v6M20 20l-4.5-4.5"/>',
  "zoom-out": '<circle cx="11" cy="11" r="6"/><path d="M8 11h6M20 20l-4.5-4.5"/>',
  reset: '<path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v5h5"/>',
};

function button(action: Action): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.dataset.diagramAction = action;
  element.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[action]}</svg>`;
  return element;
}

function controls(): HTMLDivElement {
  const box = document.createElement("div");
  box.className = "diagram-controls";
  box.contentEditable = "false";
  const top = document.createElement("div");
  top.className = "diagram-controls-top";
  top.append(button("expand"), button("copy"));
  // GitHub-like pad: arrows around reset, zoom on the right.
  const pad = document.createElement("div");
  pad.className = "diagram-controls-pad";
  const cells: (Action | null)[] = [null, "up", "zoom-in", "left", "reset", "right", null, "down", "zoom-out"];
  for (const action of cells) pad.append(action ? button(action) : document.createElement("span"));
  box.append(top, pad);
  return box;
}

/** A standalone, sized copy of the diagram for the enlarged preview. */
function svgUrl(svg: SVGSVGElement): string {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const box = svg.viewBox.baseVal;
  const width = box?.width || svg.getBoundingClientRect().width, height = box?.height || svg.getBoundingClientRect().height;
  copy.removeAttribute("style");
  copy.setAttribute("width", String(Math.ceil(width)));
  copy.setAttribute("height", String(Math.ceil(height)));
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  // Keep the diagram's own background so dark-theme text stays readable.
  const background = getComputedStyle(svg.closest(".mermaid") ?? svg).backgroundColor;
  if (background) copy.style.backgroundColor = background;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(copy));
}

export function attachDiagramViewer(roots: HTMLElement[], options: {
  preview(url: string, title: string, trigger: HTMLElement): void;
  copy(text: string): Promise<void>;
}) {
  const views = new WeakMap<HTMLElement, View>();
  const feedback = document.createElement("span");
  feedback.className = "code-copy-feedback";
  feedback.setAttribute("role", "status");
  document.body.append(feedback);
  let feedbackTimer: ReturnType<typeof setTimeout>;

  function apply(diagram: HTMLElement): void {
    const view = views.get(diagram) ?? { x: 0, y: 0, scale: 1 };
    const svg = diagram.querySelector<SVGSVGElement>(":scope > svg");
    if (!svg) return;
    const moved = view.x !== 0 || view.y !== 0 || view.scale !== 1;
    svg.style.transform = moved ? `translate(${view.x}px, ${view.y}px) scale(${view.scale})` : "";
    diagram.classList.toggle("diagram-moved", moved);
    const zoomIn = diagram.querySelector<HTMLButtonElement>('[data-diagram-action="zoom-in"]');
    const zoomOut = diagram.querySelector<HTMLButtonElement>('[data-diagram-action="zoom-out"]');
    if (zoomIn) zoomIn.disabled = view.scale >= maxScale;
    if (zoomOut) zoomOut.disabled = view.scale <= minScale;
  }

  function localize(box: ParentNode): void {
    box.querySelectorAll<HTMLButtonElement>("[data-diagram-action]").forEach(element => {
      const message = t(labels[element.dataset.diagramAction as Action]);
      element.title = message;
      element.setAttribute("aria-label", message);
    });
  }

  function decorate(root: HTMLElement): void {
    root.querySelectorAll<HTMLElement>("div.mermaid[data-done]:not(.mermaid-err)").forEach(diagram => {
      if (!diagram.querySelector(":scope > svg") || diagram.querySelector(":scope > .diagram-controls")) return;
      const box = controls();
      localize(box);
      diagram.append(box);
      diagram.classList.add("diagram-viewer");
      apply(diagram);
    });
  }

  async function act(diagram: HTMLElement, action: Action, trigger: HTMLElement): Promise<void> {
    const view = views.get(diagram) ?? { x: 0, y: 0, scale: 1 };
    const svg = diagram.querySelector<SVGSVGElement>(":scope > svg");
    if (!svg) return;
    if (action === "expand") { options.preview(svgUrl(svg), t("Diyagram önizleme"), trigger); return; }
    if (action === "copy") {
      try { await options.copy(decodeSource(diagram.dataset.source ?? "")); feedback.textContent = t("Kopyalandı"); }
      catch { feedback.textContent = t("Kopyalanamadı. Tekrar deneyin."); }
      clearTimeout(feedbackTimer);
      feedbackTimer = setTimeout(() => { feedback.textContent = ""; }, 2500);
      return;
    }
    if (action === "reset") Object.assign(view, { x: 0, y: 0, scale: 1 });
    // Arrows move the view the way GitHub does: "up" shows what is above.
    if (action === "up") view.y += step;
    if (action === "down") view.y -= step;
    if (action === "left") view.x += step;
    if (action === "right") view.x -= step;
    if (action === "zoom-in" || action === "zoom-out") {
      const scale = Math.min(maxScale, Math.max(minScale, view.scale * (action === "zoom-in" ? 1.25 : 0.8)));
      // Zoom around the middle of the box: keep its centre point in place.
      view.x *= scale / view.scale; view.y *= scale / view.scale; view.scale = scale;
    }
    views.set(diagram, view);
    apply(diagram);
  }

  for (const root of roots) {
    // Buttons must not move the editor's selection or open the source dialog.
    for (const type of ["mousedown", "dblclick"]) root.addEventListener(type, event => {
      if ((event.target as Element).closest?.(".diagram-controls")) { event.preventDefault(); event.stopPropagation(); }
    }, true);
    root.addEventListener("click", event => {
      const trigger = (event.target as Element).closest?.<HTMLButtonElement>("[data-diagram-action]");
      const diagram = trigger?.closest<HTMLElement>("div.mermaid");
      if (!trigger || !diagram || trigger.disabled) return;
      event.preventDefault();
      event.stopPropagation();
      void act(diagram, trigger.dataset.diagramAction as Action, trigger);
    }, true);
    decorate(root);
    let frame = 0;
    new MutationObserver(() => {
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; decorate(root); });
    }).observe(root, { childList: true, subtree: true });
  }
  return { localize: () => roots.forEach(root => localize(root)) };
}
