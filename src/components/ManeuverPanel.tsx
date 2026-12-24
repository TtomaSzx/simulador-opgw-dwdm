import React from 'react';
import { ArrowRightLeft, CheckCircle2, Play, RotateCcw, ShieldAlert } from 'lucide-react';
import type { NetworkState } from '../engine/types';
import { getAvailableRoutesForCircuit } from '../engine/networkSimulation';

interface ManeuverPanelProps {
  state: NetworkState;
  selectedCircuitId: string | null;
  onSelectCircuit: (id: string) => void;
  onStartManeuver: (circuitId: string, targetPath: string[], label: string) => void;
  onAdvanceStep: () => void;
  onCancelManeuver: () => void;
}

const STEP_LABELS = [
  '1. Validar Viabilidade',
  '2. Pré-provisionar Canal',
  '3. Cutover (Sem Perda)',
  '4. Liberar Antigo',
];

export const ManeuverPanel: React.FC<ManeuverPanelProps> = ({
  state,
  selectedCircuitId,
  onSelectCircuit,
  onStartManeuver,
  onAdvanceStep,
  onCancelManeuver,
}) => {
  const activeCircuit =
    state.circuits.find((c) => c.id === (state.activeManeuver?.circuitId ?? selectedCircuitId)) ??
    state.circuits[0];

  const routes = activeCircuit ? getAvailableRoutesForCircuit(state, activeCircuit.id) : [];
  const maneuver = state.activeManeuver;

  return (
    <section className="card" aria-label="Assistente de Manobras entre Transportes">
      <div className="card-header">
        <h2 className="card-title">
          <ArrowRightLeft size={16} />
          Manobra Programada entre Transportes
        </h2>
        <span className="badge badge-info">Make-Before-Break</span>
      </div>

      <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {!maneuver ? (
          <>
            <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              Diferente da comutação automática (que reage a falhas), a <strong>manobra programada</strong> permite migrar um circuito entre rotas/transportes com segurança para manutenção em torres OPGW ou equipamentos.
            </p>

            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <label htmlFor="maneuver-circuit-select" style={{ fontSize: '0.78rem', fontWeight: 600 }}>
                Circuito:
              </label>
              <select
                id="maneuver-circuit-select"
                value={activeCircuit?.id ?? ''}
                onChange={(e) => onSelectCircuit(e.target.value)}
                style={{
                  padding: '6px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-strong)',
                  fontSize: '0.8rem',
                  background: '#ffffff',
                }}
              >
                {state.circuits.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.bandwidth})
                  </option>
                ))}
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Escolha o transporte de destino para manobrar:
              </span>
              {routes.map((route) => {
                const isCurrent =
                  JSON.stringify(route.path) === JSON.stringify(activeCircuit?.currentRoute);
                return (
                  <div
                    key={route.label}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-subtle)',
                      background: isCurrent ? 'var(--bg-subtle)' : '#ffffff',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>{route.label}</div>
                      <div className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                        {route.path.join(' → ').toUpperCase()} · {route.distanceKm} km
                      </div>
                    </div>
                    {isCurrent ? (
                      <span className="badge badge-neutral">Rota Atual</span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() =>
                          onStartManeuver(activeCircuit.id, route.path, route.label)
                        }
                      >
                        <Play size={12} />
                        Iniciar Manobra
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <strong style={{ fontSize: '0.86rem' }}>{activeCircuit?.name}</strong>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                  Destino: <strong>{maneuver.targetTransportLabel}</strong>
                </div>
              </div>
              <button type="button" className="btn btn-sm" onClick={onCancelManeuver}>
                <RotateCcw size={12} />
                Fechar
              </button>
            </div>

            <div className="stepper-list">
              {STEP_LABELS.map((label, idx) => {
                const stepNum = idx + 1;
                const isDone = maneuver.completed || maneuver.step > stepNum;
                const isCurrent = !maneuver.completed && maneuver.step === stepNum;
                return (
                  <div
                    key={label}
                    className={`step-pill ${isDone ? 'done' : isCurrent ? 'current' : ''}`}
                  >
                    {label}
                  </div>
                );
              })}
            </div>

            <div
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                background: maneuver.validationOk ? 'var(--status-ok-bg)' : 'var(--status-crit-bg)',
                color: maneuver.validationOk ? 'var(--status-ok)' : 'var(--status-crit)',
                fontSize: '0.78rem',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              {maneuver.validationOk ? <CheckCircle2 size={15} /> : <ShieldAlert size={15} />}
              <span>{maneuver.validationMessage}</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              {!maneuver.completed ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!maneuver.validationOk}
                  onClick={onAdvanceStep}
                >
                  {maneuver.step === 1 && 'Avançar: Pré-provisionar Transporte'}
                  {maneuver.step === 2 && 'Executar Cutover de Tráfego'}
                  {maneuver.step === 3 && 'Finalizar e Liberar Trecho Antigo'}
                </button>
              ) : (
                <button type="button" className="btn btn-success" onClick={onCancelManeuver}>
                  <CheckCircle2 size={14} />
                  Manobra Concluída — Voltar
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
};
