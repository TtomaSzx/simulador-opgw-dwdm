import { useState } from 'react';
import { BookOpen, Network, RotateCcw } from 'lucide-react';
import { createInitialNetworkState } from './engine/initialTopology';
import {
  advanceManeuverStep,
  cancelManeuver,
  recalculateNetworkState,
  setLinkStatus,
  startManeuver,
  togglePortVlan,
  toggleSwitchPortStatus,
} from './engine/networkSimulation';
import type { LayerViewMode, NetworkState } from './engine/types';
import { TopologyMap } from './components/TopologyMap';
import { InspectorPanel, type InspectorTab } from './components/InspectorPanel';
import { ManeuverPanel } from './components/ManeuverPanel';
import { EventLog } from './components/EventLog';
import { GuidedTourBanner } from './components/GuidedTourBanner';

export function App() {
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

  const activeCircuitsCount = network.circuits.filter((c) => c.activePath !== 'down').length;
  const switchedCount = network.circuits.filter((c) => c.activePath === 'protection').length;
  const healthyLinksCount = network.links.filter((l) => l.status === 'up').length;

  const handleReset = () => {
    setNetwork(recalculateNetworkState(createInitialNetworkState()));
    setLayerMode('all');
    setSelectedCircuitId('cir-banco');
    setSelectedLinkId('opgw-sp-cps');
    setSelectedSiteId('sp');
  };

  const handleSelectSite = (siteId: string) => {
    setSelectedSiteId(siteId);
    setInspectorTab('switches');
  };

  const handleSelectLink = (linkId: string) => {
    setSelectedLinkId(linkId);
    setInspectorTab('optical');
  };

  const handleStartManeuverForCircuit = (circuitId: string) => {
    const circuit = network.circuits.find((c) => c.id === circuitId);
    if (!circuit) return;
    if (circuit.sourceSiteId === 'sp' && circuit.targetSiteId === 'rj') {
      const targetPath =
        JSON.stringify(circuit.currentRoute) === JSON.stringify(['sp', 'sts', 'rj'])
          ? ['sp', 'cps', 'sjc', 'rj']
          : ['sp', 'sts', 'rj'];
      const label =
        targetPath.length === 3
          ? 'Transporte Sul (OPGW Anel Litoral)'
          : 'Transporte Norte (OPGW Vale 500kV)';
      setNetwork((prev) => startManeuver(prev, circuitId, targetPath, label));
    }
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
              OPGW · Canais DWDM · Switches L2/L3 · Comutação 1+1 &amp; Manobras
            </p>
          </div>
        </div>

        <div className="header-metrics">
          <span
            className={`metric-pill ${
              activeCircuitsCount === network.circuits.length ? 'ok' : 'crit'
            }`}
          >
            Circuitos Ativos: {activeCircuitsCount}/{network.circuits.length}
          </span>
          <span
            className={`metric-pill ${
              healthyLinksCount === network.links.length ? 'ok' : 'warn'
            }`}
          >
            Enlaces OPGW Íntegros: {healthyLinksCount}/{network.links.length}
          </span>
          {switchedCount > 0 && (
            <span className="metric-pill warn">Em Proteção 1+1: {switchedCount}</span>
          )}
        </div>

        <div className="header-actions">
          <button
            type="button"
            className={`btn ${tourOpen ? 'btn-primary' : ''}`}
            onClick={() => setTourOpen((v) => !v)}
          >
            <BookOpen size={15} />
            Modo Apresentação
          </button>
          <button type="button" className="btn" onClick={handleReset}>
            <RotateCcw size={15} />
            Resetar Rede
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
          onSelectLink={setSelectedLinkId}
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
          onStartManeuverForCircuit={handleStartManeuverForCircuit}
        />
      </main>
    </div>
  );
}

export default App;
