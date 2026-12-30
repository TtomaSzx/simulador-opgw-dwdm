import React from 'react';
import { Zap } from 'lucide-react';
import { PRESET_SCENARIOS, type PresetScenario, type ScenarioId } from '../engine/scenarios';

interface ScenariosBarProps {
  activeScenarioId: ScenarioId | null;
  onRunScenario: (scenario: PresetScenario) => void;
}

export const ScenariosBar: React.FC<ScenariosBarProps> = ({
  activeScenarioId,
  onRunScenario,
}) => {
  return (
    <section className="scenarios-bar" aria-label="Cenários prontos de falha e manutenção">
      <div className="scenarios-label">
        <Zap size={14} />
        <span>Cenários Rápidos:</span>
      </div>
      <div className="scenarios-list">
        {PRESET_SCENARIOS.map((sc) => (
          <button
            key={sc.id}
            type="button"
            className={`btn btn-sm ${activeScenarioId === sc.id ? 'btn-warning' : ''}`}
            onClick={() => onRunScenario(sc)}
            title={sc.description}
          >
            {sc.label}
          </button>
        ))}
      </div>
    </section>
  );
};
