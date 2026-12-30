import { useEffect, useState } from 'react';
import { BookOpen, Moon, Network, RotateCcw, Sun } from 'lucide-react';
import { createInitialNetworkState } from './engine/initialTopology';
import {
  addCircuit,
  addOpgwLink,
  adjustRouterOspfCost,
  advanceManeuverStep,
  cancelManeuver,
  cycleOltSplitter,
  getAvailableRoutesForCircuit,
  recalculateNetworkState,
  setLinkStatus,
  startManeuver,
  toggleOltPortStatus,
  togglePortVlan,
  toggleRouterInterfaceStatus,
  toggleSwitchPortStatus,
  type AddCircuitInput,
  type AddOpgwLinkInput,
} from './engine/networkSimulation';
import {
  applyPresetScenario,
  type PresetScenario,
  type ScenarioId,
} from './engine/scenarios';
import type { LayerViewMode, NetworkState } from './engine/types';
import { TopologyMap } from './components/TopologyMap';
import { InspectorPanel, type InspectorTab } from './components/InspectorPanel';
import { ManeuverPanel } from './components/ManeuverPanel';
import { EventLog } from './components/EventLog';
import { GuidedTourBanner } from './components/GuidedTourBanner';
import { ScenariosBar } from './components/ScenariosBar';

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('simulador-theme');
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('simulador-theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const [network, setNetwork] = useState<NetworkState>(() =>
    recalculateNetworkState(createInitialNetworkState())
  );
  const [layerMode, setLayerMode] = useState<LayerViewMode>('all');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('circuits');
  const [selectedSiteId, setSelectedSiteId] = useState<string>('sp');
  const [selectedLinkId, setSelectedLinkId] = useState<string>('opgw-sp-cps');
  const [selectedCircuitId, setSelectedCircuitId] = useState<string | null>('cir-banco');
  const [tourOpen, setTourOpen] = useState<boolean>(true);
  const [tourChapter, setTourChapter] = useState<number>(1);
  const [activeScenarioId, setActiveScenarioId] = useState<ScenarioId | null>(null);

  const activeCircuitsCount = network.circuits.filter((c) => c.activePath !== 'down').length;
  const switchedCount = network.circuits.filter((c) => c.activePath === 'protection').length;
  const healthyLinksCount = network.links.filter((l) => l.status === 'up').length;

  const handleReset = () => {
    setNetwork(recalculateNetworkState(createInitialNetworkState()));
    setLayerMode('all');
    setSelectedCircuitId('cir-banco');
    setSelectedLinkId('opgw-sp-cps');
    setSelectedSiteId('sp');
    setActiveScenarioId(null);
  };

  const handleRunScenario = (scenario: PresetScenario) => {
    setNetwork(applyPresetScenario(scenario.id));
    setActiveScenarioId(scenario.id);
    setLayerMode('all');
    setInspectorTab(scenario.focusTab);
    if (scenario.focusSiteId) setSelectedSiteId(scenario.focusSiteId);
    if (scenario.focusLinkId) setSelectedLinkId(scenario.focusLinkId);
    if (scenario.focusCircuitId) setSelectedCircuitId(scenario.focusCircuitId);
  };

  const handleAddCircuit = (input: AddCircuitInput): string | undefined => {
    const res = addCircuit(network, input);
    if (res.error) return res.error;
    setNetwork(res.state);
    const created = res.state.circuits[res.state.circuits.length - 1];
    if (created) setSelectedCircuitId(created.id);
    setActiveScenarioId(null);
    return undefined;
  };

  const handleAddOpgwLink = (input: AddOpgwLinkInput): string | undefined => {
    const res = addOpgwLink(network, input);
    if (res.error) return res.error;
    setNetwork(res.state);
    const created = res.state.links[res.state.links.length - 1];
    if (created) setSelectedLinkId(created.id);
    setActiveScenarioId(null);
    return undefined;
  };

  const handleSelectSite = (siteId: string) => {
    setSelectedSiteId(siteId);
    if (inspectorTab !== 'switches' && inspectorTab !== 'olt_router') {
      setInspectorTab('switches');
    }
  };

  const handleSelectLink = (linkId: string) => {
    setSelectedLinkId(linkId);
    setInspectorTab('optical');
  };

  const handleStartManeuverForCircuit = (circuitId: string) => {
    const circuit = network.circuits.find((c) => c.id === circuitId);
    if (!circuit) return;
    const routes = getAvailableRoutesForCircuit(network, circuitId);
    const alternate = routes.find(
      (r) => JSON.stringify(r.path) !== JSON.stringify(circuit.currentRoute)
    );
    if (!alternate) return;
    setNetwork((prev) => startManeuver(prev, circuitId, alternate.path, alternate.label));
  };

  const handleRunChapterDemo = (chapterId: number) => {
    if (chapterId === 1) {
      setLayerMode('opgw');
      setInspectorTab('optical');
      setSelectedLinkId('opgw-sp-cps');
    } else if (chapterId === 2) {
      setLayerMode('dwdm');
      setInspectorTab('optical');
      setSelectedLinkId('opgw-sp-cps');
    } else if (chapterId === 3) {
      setLayerMode('circuits');
      setInspectorTab('switches');
      setSelectedSiteId('sp');
      setSelectedCircuitId('cir-banco');
    } else if (chapterId === 4) {
      setLayerMode('all');
      setInspectorTab('circuits');
      setSelectedCircuitId('cir-banco');
      setNetwork((prev) => setLinkStatus(prev, 'opgw-sp-cps', 'cut'));
    } else if (chapterId === 5) {
      const fresh = recalculateNetworkState(createInitialNetworkState());
      setNetwork(
        startManeuver(
          fresh,
          'cir-banco',
          ['sp', 'sts', 'rj'],
          'Transporte Sul (OPGW Anel Litoral)'
        )
      );
      setLayerMode('all');
      setSelectedCircuitId('cir-banco');
      setInspectorTab('circuits');
    } else if (chapterId === 6) {
      setLayerMode('all');
      setInspectorTab('olt_router');
      setSelectedSiteId('sp');
      setSelectedCircuitId('cir-ftth');
    }
  };

  return (
    <div className="app-shell">
      <header className="top-header">
        <div className="brand-block">
          <div className="brand-icon" aria-hidden="true">
            <Network size={20} />
          </div>
          <div>
            <h1 className="brand-title">Simulador de Transporte Óptico &amp; Dados</h1>
            <p className="brand-subtitle">
              OPGW · DWDM · Switches · OLTs GPON · Roteadores L3/BGP
            </p>
          </div>
        </div>

        <div className="header-metrics">
          <span
            className={`metric-pill ${
              activeCircuitsCount === network.circuits.length ? 'ok' : 'crit'
            }`}
          >
            Circuitos: {activeCircuitsCount}/{network.circuits.length}
          </span>
          <span
            className={`metric-pill ${
              healthyLinksCount === network.links.length ? 'ok' : 'warn'
            }`}
          >
            OPGW: {healthyLinksCount}/{network.links.length}
          </span>
          {switchedCount > 0 && (
            <span className="metric-pill warn">Proteção 1+1: {switchedCount}</span>
          )}
        </div>

        <div className="header-actions">
          <button
            type="button"
            className="btn"
            onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            aria-label={theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo noturno'}
            title={theme === 'dark' ? 'Alternar para Modo Claro' : 'Alternar para Modo Noturno'}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            {theme === 'dark' ? 'Modo Claro' : 'Modo Noturno'}
          </button>
          <button
            type="button"
            className={`btn ${tourOpen ? 'btn-primary' : ''}`}
            onClick={() => setTourOpen((v) => !v)}
          >
            <BookOpen size={15} />
            Apresentação
          </button>
          <button type="button" className="btn" onClick={handleReset}>
            <RotateCcw size={15} />
            Resetar
          </button>
        </div>
      </header>

      {tourOpen && (
        <GuidedTourBanner
          activeChapterId={tourChapter}
          onSelectChapter={setTourChapter}
          onRunChapterDemo={handleRunChapterDemo}
          onClose={() => setTourOpen(false)}
        />
      )}

      <main className="workspace-grid">
        <div className="left-column">
          <ScenariosBar
            activeScenarioId={activeScenarioId}
            onRunScenario={handleRunScenario}
          />
          <TopologyMap
            sites={network.sites}
            links={network.links}
            channels={network.channels}
            circuits={network.circuits}
            layerMode={layerMode}
            onChangeLayerMode={setLayerMode}
            selectedSiteId={selectedSiteId}
            selectedLinkId={selectedLinkId}
            selectedCircuitId={selectedCircuitId}
            onSelectSite={handleSelectSite}
            onSelectLink={handleSelectLink}
            onSelectCircuit={setSelectedCircuitId}
          />

          <div className="bottom-grid">
            <ManeuverPanel
              state={network}
              selectedCircuitId={selectedCircuitId}
              onSelectCircuit={setSelectedCircuitId}
              onStartManeuver={(cid, path, label) =>
                setNetwork((prev) => startManeuver(prev, cid, path, label))
              }
              onAdvanceStep={() => setNetwork((prev) => advanceManeuverStep(prev))}
              onCancelManeuver={() => setNetwork((prev) => cancelManeuver(prev))}
            />
            <EventLog logs={network.logs} />
          </div>
        </div>

        <InspectorPanel
          activeTab={inspectorTab}
          onChangeTab={setInspectorTab}
          sites={network.sites}
          links={network.links}
          channels={network.channels}
          circuits={network.circuits}
          selectedSiteId={selectedSiteId}
          selectedLinkId={selectedLinkId}
          selectedCircuitId={selectedCircuitId}
          onSelectCircuit={setSelectedCircuitId}
          onSelectLink={handleSelectLink}
          onSelectSite={setSelectedSiteId}
          onSetLinkStatus={(linkId, status) =>
            setNetwork((prev) => setLinkStatus(prev, linkId, status))
          }
          onTogglePortStatus={(siteId, portId) =>
            setNetwork((prev) => toggleSwitchPortStatus(prev, siteId, portId))
          }
          onTogglePortVlan={(siteId, portId, vlan) =>
            setNetwork((prev) => togglePortVlan(prev, siteId, portId, vlan))
          }
          onToggleOltPortStatus={(siteId, oltPortId) =>
            setNetwork((prev) => toggleOltPortStatus(prev, siteId, oltPortId))
          }
          onCycleOltSplitter={(siteId, oltPortId) =>
            setNetwork((prev) => cycleOltSplitter(prev, siteId, oltPortId))
          }
          onToggleRouterInterfaceStatus={(siteId, ifaceId) =>
            setNetwork((prev) => toggleRouterInterfaceStatus(prev, siteId, ifaceId))
          }
          onAdjustRouterOspfCost={(siteId, ifaceId, delta) =>
            setNetwork((prev) => adjustRouterOspfCost(prev, siteId, ifaceId, delta))
          }
          onStartManeuverForCircuit={handleStartManeuverForCircuit}
          onAddCircuit={handleAddCircuit}
          onAddOpgwLink={handleAddOpgwLink}
        />
      </main>
      <footer className="sim-disclaimer">
        Simulação didática em memória: OSNR, tempos de comutação (~18 ms), cutover, OSPF e BGP são
        aproximações educativas para demonstração — não representam validação óptica ou conexão com
        equipamentos reais.
      </footer>
    </div>
  );
}

export default App;
