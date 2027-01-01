import { useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Maximize, Minimize, Minus, Plus, Scan } from 'lucide-react';
import { dimensions, fitsArea, type MapView } from '../engine/mapView';
import type { SiteNode } from '../engine/types';
import '../styles/map.css';

interface Props {
  sites: SiteNode[];
  selectedSiteId: string;
  view: MapView;
  change: (view: MapView) => void;
  legend: ReactNode;
  children: ReactNode;
}

export function MapViewport({ sites, selectedSiteId, view, change, legend, children }: Props) {
  const [full, setFull] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const pan = useRef<{ x: number; y: number; id: number } | null>(null);
  const center = useRef<{ x: number; y: number } | null>(null);
  const [bounds, setBounds] = useState({ width: 900, height: 420 });
  const size = dimensions(view.area);
  const fit = Math.min(bounds.width / size.width, bounds.height / size.height);
  const scale = view.zoom ? view.zoom / 100 : fit;
  const percent = Math.round(scale * 100);
  const scrollable = view.zoom > 0 && scale > fit;
  const getSelected = useEffectEvent(() => sites.find(s => s.id === selectedSiteId));

  useLayoutEffect(() => {
    const modal = dialog.current;
    if (full) modal?.showModal();
    const node = viewport.current!;
    const measure = () => setBounds({ width: node.clientWidth, height: node.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => {
      observer.disconnect();
      modal?.close();
    };
  }, [full]);

  // Keep the point under the center of the viewport fixed when changing zoom.
  useLayoutEffect(() => {
    const node = viewport.current!;
    const target = center.current ?? getSelected();
    center.current = null;
    if (target && view.zoom) {
      node.scrollLeft = target.x * scale - node.clientWidth / 2;
      node.scrollTop = target.y * scale - node.clientHeight / 2;
    }
    // Dragging a POP changes its coordinates, not the current view.
  }, [view.zoom, view.area, full, selectedSiteId, sites.length, scale]);

  function zoom(value: number) {
    const node = viewport.current!;
    if (scrollable && value !== view.zoom) {
      center.current = {
        x: (node.scrollLeft + node.clientWidth / 2) / scale,
        y: (node.scrollTop + node.clientHeight / 2) / scale,
      };
      if (node.clientWidth >= size.width * scale) center.current.x = size.width / 2;
      if (node.clientHeight >= size.height * scale) center.current.y = size.height / 2;
    }
    change({ ...view, zoom: value });
  }

  const contents = <>
    <div className="map-tools" role="group" aria-label="Visualização da topologia">
      <div className="zoom-tools">
        <button className="btn btn-sm" aria-label="Diminuir zoom" disabled={percent <= 10}
          onClick={() => zoom(Math.max(10, percent - 25))}><Minus size={15} /></button>
        <button className="btn btn-sm zoom-value" title="Voltar a 100%" onClick={() => zoom(100)}>{percent}%</button>
        <button className="btn btn-sm" aria-label="Aumentar zoom" disabled={percent >= 300}
          onClick={() => zoom(Math.min(300, percent + 25))}><Plus size={15} /></button>
        <button className="btn btn-sm" onClick={() => zoom(0)} aria-pressed={!view.zoom}>
          <Scan size={14} />Ajustar tudo
        </button>
      </div>
      <label>Área
        <select className="text-input" aria-label="Área de desenho" value={view.area}
          onChange={e => change({ ...view, area: Number(e.target.value), zoom: view.zoom || 100 })}>
          {Array.from({ length: Math.max(5, view.area + 2) }, (_, area) => {
            const d = dimensions(area);
            const fits = fitsArea(sites, area);
            return <option key={area} value={area} disabled={!fits}>
              {d.width} × {d.height}{!fits && ' · mover POPs antes'}
            </option>;
          })}
        </select>
      </label>
      {!full && <label>Altura
        <select className="text-input" aria-label="Altura do mapa" value={view.height}
          onChange={e => change({ ...view, height: Number(e.target.value) })}>
          {[250, 350, 500, 700, 900].map(h => <option key={h} value={h}>{h} px</option>)}
        </select>
      </label>}
      <button className="btn btn-sm" onClick={() => setFull(!full)}>
        {full ? <Minimize size={14} /> : <Maximize size={14} />}{full ? 'Sair da tela cheia' : 'Tela cheia'}
      </button>
    </div>
    <div className={'topology-canvas-wrap' + (scrollable ? ' pannable' : '')}
      ref={viewport} style={{ height: full ? undefined : view.height }}
      tabIndex={0} aria-label="Área navegável da topologia" role="region"
      onPointerDown={e => {
        if (!scrollable || e.pointerType === 'touch' || e.button !== 0 ||
            (e.target as Element).closest('[role="button"],[data-link-label]')) return;
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        pan.current = { id: e.pointerId, x: e.clientX + el.scrollLeft, y: e.clientY + el.scrollTop };
      }}
      onPointerMove={e => {
        const start = pan.current;
        if (start?.id !== e.pointerId) return;
        e.currentTarget.scrollLeft = start.x - e.clientX;
        e.currentTarget.scrollTop = start.y - e.clientY;
      }}
      onLostPointerCapture={() => { pan.current = null; }}>
      <div className="map-sheet" style={view.zoom ? { width: size.width * scale, height: size.height * scale } : undefined}>
        {children}
      </div>
    </div>
    {scrollable && <div className="map-pan-note">Arraste o fundo ou use as barras de rolagem para navegar. Use Ajustar tudo para ver a rede inteira.</div>}
    {legend}
  </>;

  return full
    ? <dialog className="map-modal" aria-label="Topologia em tela cheia" ref={dialog}
        onCancel={() => setFull(false)}>{contents}</dialog>
    : contents;
}
