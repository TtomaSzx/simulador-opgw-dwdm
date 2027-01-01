import type { SiteNode } from './types';

export interface MapView {
  area: number;
  height: number;
  zoom: number; // zero fits the entire drawing
}

export const defaultView: MapView = { area: 0, height: 350, zoom: 0 };

export function dimensions(area: number) {
  return { width: 900 + area * 450, height: 420 + area * 210 };
}

export function fitsArea(sites: SiteNode[], area: number) {
  const { width, height } = dimensions(area);
  return sites.every(s => s.x <= width - 80 && s.y <= height - 70);
}
