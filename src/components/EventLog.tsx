import React from 'react';
import { Terminal } from 'lucide-react';
import type { NetworkLogEntry } from '../engine/types';

interface EventLogProps {
  logs: NetworkLogEntry[];
}

export const EventLog: React.FC<EventLogProps> = ({ logs }) => {
  return (
    <section className="card" aria-label="Registro de Eventos NOC">
      <div className="card-header">
        <h2 className="card-title">
          <Terminal size={16} />
          Log de Eventos &amp; Alarmes (NOC)
        </h2>
        <span className="badge badge-neutral">{logs.length} eventos</span>
      </div>
      <div className="log-list">
        {logs.map((entry) => (
          <div key={entry.id} className={`log-entry ${entry.severity}`}>
            <span className="mono" style={{ fontSize: '0.7rem', color: 'var(--text-muted)', flexShrink: 0 }}>
              {entry.timestamp}
            </span>
            <span className="badge badge-neutral" style={{ fontSize: '0.66rem', padding: '1px 6px' }}>
              {entry.category}
            </span>
            <span style={{ color: 'var(--text-primary)' }}>{entry.message}</span>
          </div>
        ))}
      </div>
    </section>
  );
};
