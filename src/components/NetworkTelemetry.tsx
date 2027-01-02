import type { ProtocolFlow } from '../engine/protocols';
import { useEffect, useState, type ReactNode } from 'react';
import type { Delivery } from '../engine/contentDelivery';
import { measureLink, type LinkSample } from '../engine/linkMonitor';
import type { NetworkState } from '../engine/types';

interface Props {
  state: NetworkState;
  delivery?: Delivery;
  protocols?: ProtocolFlow;
  children: (samples: Map<string, LinkSample>, paused: boolean, setPaused: (value: boolean) => void) => ReactNode;
}

// Um relógio para o mapa e o monitor, sem redesenhar o editor a cada amostra.
export function NetworkTelemetry({ state, delivery, protocols, children }: Props) {
  const [tick, setTick] = useState(0);
  const [paused, setPaused] = useState(false);
  const running = !paused && state.circuits.some(c => !c.switchedTransit && !protocols?.loads.has(c.id) && c.activePath !== 'down');
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setTick(t => t + 1), 2000);
    return () => window.clearInterval(timer);
  }, [running]);

  const samples = new Map(state.links.map(link => [link.id, measureLink(state, link, delivery, tick, protocols)]));
  return children(samples, paused, setPaused);
}
