type Kid = Node | string | number | null | undefined | false | Kid[];
type Props = Record<string, unknown>;
/** Maakt een element. Tekst gaat altijd als tekst, nooit als HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); for (const k in props) { const v = props[k]; if (v === undefined || v === false || v === null) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener); else if (k === 'style') e.style.cssText = v as string; else if (k === 'class') e.className = v as string; else if (k === 'value') (e as HTMLInputElement).value = v as string; else e.setAttribute(k, v === true ? '' : String(v)); }
  const add = (l: Kid[]) => { for (const c of l) { if (Array.isArray(c)) add(c); else if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : String(c)); } }; add(kids); return e;
}
const S: Record<string, string> = {
  f: '<path d="M12 21V9" stroke="#6d8b3d"/><path d="M12 9c-4-1-5-4-4-7 3 1 5 3 4 7Zm0 5c-4 0-6-2-6-5 3 0 6 1 6 5Zm0 0c4 0 6-2 6-5-3 0-6 1-6 5Zm0 5c-4 0-6-2-6-5 3 0 6 1 6 5Zm0 0c4 0 6-2 6-5-3 0-6 1-6 5Z" fill="#e0b84a" stroke="none"/>',
  w: '<path d="M4 8h13v8H4z" fill="#8a5f3a" stroke="none"/><ellipse cx="17" cy="12" rx="3" ry="4" fill="#d9ae78" stroke="none"/><ellipse cx="17" cy="12" rx="1.3" ry="1.9" stroke="#8a5f3a" fill="none"/>',
  c: '<path d="m3 16 5-3 5 3v4H3z" fill="#a34e33" stroke="none"/><path d="m11 16 5-3 5 3v4H11z" fill="#c4623f" stroke="none"/><path d="m7 9 5-3 5 3v4H7z" fill="#d57c57" stroke="none"/>',
  s: '<path d="M3 20 12 5l9 15z" fill="#f4f1ea" stroke="none"/><path d="m12 5 9 15h-9z" fill="#c4d0d0" stroke="none"/>',
  pop: '<circle cx="12" cy="7" r="4" fill="#e0ad82" stroke="none"/><path d="M4 21c0-5 3-8 8-8s8 3 8 8z" fill="#7aa7ad" stroke="none"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>', geluid: '<path d="M4 9v6h4l5 4V5L8 9zM16 9c1.5 2 1.5 4 0 6M18.500 6.500c3 3.500 3 7.500 0 11"/>', stil: '<path d="M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6"/>',
  hulp: '<path d="M9 9c0-4 6-4 6 0 0 2.500-3 2.500-3 5M12 18v.5"/>', lui: '<path d="M4 18h16M6 18c0-6 3-8 6-8s6 2 6 8M14 4h4l-4 4h4"/>', aanval: '<path d="m5 19 10-10M13 4h7v7M5 14l5 5M4 20l2-2"/>', stop: '<path d="M7 7h10v10H7z"/>', sloop: '<path d="M6 6l12 12M18 6 6 18"/>', chat: '<path d="M4 5h16v11H10l-5 4v-4H4z"/>',
  tijd2: '<path d="M4 20h16M6 20V10l6-6 6 6v10" /><path d="M10 20v-5h4v5"/>', tijd3: '<path d="M9 21 10 8h4l1 13M8 8h8M12 2v3M6 4l1 1M18 4l-1 1"/>', sikkel: '<path d="M7 21l2-5c-5-5 1-14 10-13-7 2-9 7-6 12z"/>', dissel: '<path d="M7 21 15 5M12 4c4-2 7 0 8 4l-6-1z"/>', juk: '<path d="M3 8c6-4 12-4 18 0M5 8v6M19 8v6M3 14h4v5H3zM17 14h4v5h-4z"/>', spade: '<path d="M12 3v10M9 3h6M8 12h8v4c0 3-2 5-4 6-2-1-4-3-4-6z"/>',
  wapen1: '<path d="M5 19 18 6V3h-3L4 16zM4 14l6 6"/>', wapen2: '<path d="M5 19 18 6V3h-3L4 16zM4 14l6 6M19 13v6M16 16h6"/>', pantser1: '<path d="M12 3 5 6v6c0 5 3 7 7 9 4-2 7-4 7-9V6z"/>', pantser2: '<path d="M12 3 5 6v6c0 5 3 7 7 9 4-2 7-4 7-9V6zM12 8v7M8.500 11.500h7"/>',
};
export function svg(k: string, c = 'ic') { const e = document.createElement('span'); e.className = c; e.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${S[k] ?? ''}</svg>`; return e; }
export const hasSvg = (k: string) => k in S;
