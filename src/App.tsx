import { RackDialog } from './components/RackDialog';
import { circuitPath, pin } from './engine/cabling';
import { ProtocolLab } from './components/ProtocolLab';
import { protocolFlow } from './engine/protocols';
import { NetworkTelemetry } from './components/NetworkTelemetry';
import { popConnectivity } from './engine/connectivity';
import { LinkMonitor } from './components/LinkMonitor';
import { TopologyBar, TopologyDialog, type EditorMode, type EditorRequest } from './components/TopologyEditor';
import { addEquipment, blankTopology, moveSite, updateRack, type RackAction } from './engine/topologyEditor';
import { contentDelivery, initialPolicy, rate, type ContentPolicy } from './engine/contentDelivery';
import { PeeringLab } from './components/PeeringLab';
import { NorthLab } from './components/NorthLab';
import { bestNorthRoute } from './engine/north';
import './styles/lab.css';
import { useEffect, useState } from 'react';
import { BookOpen, Moon, Network, RotateCcw, Sun } from 'lucide-react';
import { createInitialNetworkState } from './engine/initialTopology';
import {
  createLogEntry,
  configureProtocols,
  addCircuit,
  addOpgwLink,
  adjustRouterOspfCost,
  advanceManeuverStep,
  cancelManeuver,
  cycleOltSplitter,
  getAvailableRoutesForCircuit, routeIds, sameLinks, getRouteLinks, linkCode,
  recalculateNetworkState,
  setLinkStatus,
  setAmplification,
  setSwitchModel,
  startManeuver,
  toggleOltPortStatus,
  togglePortVlan,
  toggleRouterInterfaceStatus,
  toggleSwitchPortStatus,
  toggleTransportSession,
  type AddCircuitInput,
  type AddOpgwLinkInput,
} from './engine/networkSimulation';
import {
  applyPresetScenario,
  PRESET_SCENARIOS,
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

const demoName = 'Cenários prontos';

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

  const north = activeScenarioId === 'north' || activeScenarioId === 'peering';
  const [policy, setPolicy] = useState(() => initialPolicy(false));
  const [rackPin, setRackPin] = useState<string>();
  const selectedRack = network.sites.find(s => s.rack && s.id === selectedSiteId) ?? network.sites.find(s => s.rack);
  const [rackUnit, setRackUnit] = useState<number>();
  const [editor, setEditor] = useState<EditorMode | null>(null);
  const [mapName, setMapName] = useState(demoName);
  const custom = mapName !== demoName;
  const snapshot = { network, policy, activeScenarioId, layerMode, inspectorTab,
    selectedSiteId, selectedLinkId, selectedCircuitId, tourOpen };
  const [maps, setMaps] = useState(() => new Map<string, typeof snapshot>());
  const names = Array.from(new Set([demoName, ...maps.keys(), mapName]));

  const switchMap = (name: string, next = maps.get(name)) => {
    if (!next || name === mapName) return;
    setMaps(prev => new Map(prev).set(mapName, snapshot));
    setMapName(name);
    setNetwork(next.network);
    setPolicy(next.policy);
    setActiveScenarioId(next.activeScenarioId);
    setLayerMode(next.layerMode);
    setInspectorTab(next.inspectorTab);
    setSelectedSiteId(next.selectedSiteId);
    setSelectedLinkId(next.selectedLinkId);
    setSelectedCircuitId(next.selectedCircuitId);
    setTourOpen(next.tourOpen);
  };

  const changeRack = (id: string, action: RackAction) => {
    const result = updateRack(network, id, action);
    if (!result.error) setNetwork(result.state);
    return result.error;
  };

  const createMapOrEquipment = ({ map, pop, siteId, device }: EditorRequest) => {
    const fresh = map !== mapName;
    let next = fresh ? blankTopology() : network;
    if (pop) {
      const result = addEquipment(next, pop);
      if (result.error) return result.error;
      siteId = result.site?.id;
      next = result.state;
    }
    if (device && siteId) {
      const result = updateRack(next, siteId, { type: 'install', spec: device });
      if (result.error) return result.error;
      next = result.state;
    }
    if (fresh) {
      switchMap(map, {
        network: next, policy: initialPolicy(false), activeScenarioId: null,
        layerMode: 'all', inspectorTab: 'switches', selectedSiteId: siteId ?? '', selectedLinkId: '',
        selectedCircuitId: null, tourOpen: false,
      });
    } else {
      setNetwork(next);
      setSelectedSiteId(siteId ?? '');
      setInspectorTab('switches');
      setTourOpen(false);
    }
    requestAnimationFrame(() => {
      document.querySelector('.inspector-body')?.scrollTo(0, 0);
      if (siteId && window.innerWidth <= 1120) {
        document.querySelector('.inspector-card')?.scrollIntoView({ block: 'start' });
      }
    });
    return undefined;
  };

  const monitored = network.links.find(l => l.id === selectedLinkId) ?? network.links[0];
  const adssCircuit = activeScenarioId === 'adss' ? network.circuits[0] : undefined;
  const flow = contentDelivery(network, policy);
  const protocols = protocolFlow(network);
  const handlePolicy = (patch: Partial<ContentPolicy>) => {
    const next = { ...policy, ...patch };
    setPolicy(next);
    const result = contentDelivery(network, next);
    const entry = createLogEntry(result.lost ? 'warning' : 'info', 'ROTEADOR',
      'Origem via ' + (result.upstream ?? 'nenhuma rota') + ' · cache ' + rate(result.local) +
      ' Gb/s · backbone ' + rate(result.remote) + ' Gb/s · sem entrega ' + rate(result.lost) + ' Gb/s.');
    setNetwork(prev => ({ ...prev, logs: [entry, ...prev.logs].slice(0, 60) }));
  };
  const best = bestNorthRoute(network);
  const activeCircuitsCount = network.circuits.filter((c) => c.activePath !== 'down').length;
  const switchedCount = network.circuits.filter((c) => c.activePath === 'protection').length;
  const pops = popConnectivity(network);
  const isolated = [...pops.values()].filter(p => p.status === 'isolated').length;
  const healthyLinksCount = network.links.filter(l => l.status !== 'cut' && !l.opticalFailure).length;

  const showPeering = () => {
    setInspectorTab('circuits');
    requestAnimationFrame(() => {
      document.querySelector('.inspector-body')?.scrollTo(0, 0);
      document.querySelector('.inspector-card')?.scrollIntoView({ block: 'nearest' });
    });
  };

  const handleReset = () => {
    setNetwork(recalculateNetworkState(createInitialNetworkState()));
    setLayerMode('all');
    setInspectorTab('circuits');
    setSelectedCircuitId('cir-banco');
    setSelectedLinkId('opgw-sp-cps');
    setSelectedSiteId('sp');
    setActiveScenarioId(null);
  };

  const handleRunScenario = (scenario: PresetScenario) => {
    if (scenario.id === 'protocols' || scenario.id === 'rack') setTourOpen(false);

    setPolicy(initialPolicy(scenario.id === 'peering'));
    const next = applyPresetScenario(scenario.id);
    if (scenario.id === 'rack') setRackPin(circuitPath(next.sites[0], next.circuits[0])[0].key);
    setNetwork(next);
    setActiveScenarioId(scenario.id);
    setLayerMode('all');
    setInspectorTab(scenario.focusTab);
    setSelectedSiteId(scenario.focusSiteId ?? 'sp');
    setSelectedLinkId(scenario.focusLinkId ?? 'opgw-sp-cps');
    if (scenario.focusCircuitId) setSelectedCircuitId(scenario.focusCircuitId);
  };

  const handleAddCircuit = (input: AddCircuitInput): string | undefined => {
    const res = addCircuit(network, input);
    if (res.error) return res.error;
    setNetwork(res.state);
    const created = res.state.circuits[res.state.circuits.length - 1];
    if (created) setSelectedCircuitId(created.id);
    if (!north) setActiveScenarioId(null);
    return undefined;
  };

  const handleAddOpgwLink = (input: AddOpgwLinkInput): string | undefined => {
    const res = addOpgwLink(network, input);
    if (res.error) return res.error;
    setNetwork(res.state);
    const created = res.state.links[res.state.links.length - 1];
    if (created) setSelectedLinkId(created.id);
    if (!north) setActiveScenarioId(null);
    return undefined;
  };

  const handleSelectSite = (siteId: string) => {
    setSelectedSiteId(siteId);
    if (network.sites.find(s => s.id === siteId)?.rack || inspectorTab !== 'olt_router') {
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
      (r) => r.isHealthy && !sameLinks(r.linkIds, routeIds(circuit.currentRoute, network.links, circuit.currentLinkIds))
    );
    if (!alternate) {
      const entry = createLogEntry('warning', 'MANOBRA', 'Não há outra rota para ' + circuit.name +
        '. Adicione enlaces para formar um caminho alternativo.');
      setNetwork(prev => ({ ...prev, logs: [entry, ...prev.logs].slice(0, 60) }));
      return;
    }
    setNetwork((prev) => startManeuver(prev, circuitId, alternate.path, alternate.label, alternate.linkIds));
  };

  const handleRunChapterDemo = (chapterId: number) => {
    const chapterScenarios: Partial<Record<number, ScenarioId>> = {
      4: 'single_cut', 7: 'hybrid', 8: 'north', 9: 'fiber_attenuation', 10: 'peering', 11: 'protocols',
    };
    const demo = PRESET_SCENARIOS.find(s => s.id === chapterScenarios[chapterId]);
    if (demo) {
      handleRunScenario(demo);
      return;
    }
    if (north || !network.sites.some(s => s.id === 'sp') || chapterId === 5) handleReset();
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
              OPGW · DWDM · Editor de POPs · FiberHome · DATACOM · BGP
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
            Enlaces: {healthyLinksCount}/{network.links.length}
          </span>
          {network.circuits.some(c => c.serviceIssue) &&
            <span className="metric-pill crit">Serviços restritos: {network.circuits.filter(c => c.serviceIssue).length}</span>}
          {isolated > 0 && <span role="status" className="metric-pill crit">POPs isolados: {isolated}</span>}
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
          {!custom && <>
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
          </>}
        </div>
      </header>

      {rackPin !== undefined && selectedRack && <RackDialog key={selectedRack.id} initial={rackPin}
        site={selectedRack} sites={network.sites} circuits={network.circuits} change={changeRack}
        close={() => setRackPin(undefined)}
        selectSite={(id, key) => { setSelectedSiteId(id); setRackPin(key ?? ''); setInspectorTab('switches'); }}
        install={unit => { setSelectedSiteId(selectedRack.id); setRackUnit(unit); setEditor('equipment'); }} />}
      <TopologyBar openRack={selectedRack ? () => setRackPin('') : undefined} current={mapName} names={names} onSwitch={switchMap} onOpen={setEditor} />
      {editor && <TopologyDialog initialUnit={rackUnit} current={mapName} names={names} mode={editor} sites={network.sites} selected={selectedSiteId}
        close={() => { setRackUnit(undefined); setEditor(null); }} onCreate={createMapOrEquipment} />}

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
          {!custom && <ScenariosBar
            activeScenarioId={activeScenarioId}
            onRunScenario={handleRunScenario}
          />}
          {north && <NorthLab state={network} flow={flow} showPolicy={showPeering}
            toggleSession={id => setNetwork(prev => toggleTransportSession(prev, id))}
            adjust={(id, delta) => setNetwork(prev => adjustRouterOspfCost(prev, 'sp', id, delta))}
            fault={(id, cut) => {
              handleSelectLink(id);
              setNetwork(prev => setLinkStatus(prev, id, cut ? 'cut' : 'up'));
            }} />}
          {adssCircuit && <section className="card lab north-lab">
            <strong>Backbone ADSS · POP A → POP B</strong>
            <span>Rompa o ADSS de 140 km na aba Enlaces. Confira o tráfego em SUB-02 e ESP-03 via POP C.
              Depois, rompa uma dessas fibras para testar a perda dos dois caminhos.</span>
            <b>Rota ativa · {getRouteLinks(adssCircuit.currentRoute, network.links, adssCircuit.currentLinkIds)
              .map(linkCode).join(' → ') || 'Serviço interrompido'}</b>
          </section>}
          {activeScenarioId === 'rack' && <section className="card lab north-lab">
            <strong>Datacenter · Simulação de serviços</strong>
            <span>No rack, selecione Firewall 01 e bloqueie HTTPS. Compare a entrega da aplicação com o banco de dados e o backup. A fibra continua ativa.</span>
            <div className="lab-row">
              {network.circuits.map(c => <button key={c.id} className="btn btn-sm" onClick={() => {
                const origin = network.sites.find(s => s.id === c.sourceSiteId)!;
                setSelectedSiteId(origin.id);
                setRackPin(circuitPath(origin, c)[0]?.key ?? '');
              }}>{c.name} · {c.activePath === 'down' ? 'DOWN' : c.serviceIssue ?? 'UP'}</button>)}
            </div>
          </section>}
          {activeScenarioId !== 'rack' && (custom || network.sites.some(s => s.rack)) && !north &&
            <ProtocolLab state={network} flow={protocols}
              change={(config, message) => setNetwork(prev => configureProtocols(prev, config, message))}
              inspect={handleSelectLink} />}
          <NetworkTelemetry protocols={protocols} key={JSON.stringify([mapName, activeScenarioId])} state={network} delivery={north ? flow : undefined}>
            {(samples, paused, setPaused) => <>
              <TopologyMap
                protocols={protocols}
                samples={samples}
                pops={pops}
                reference={network.referenceSiteId}
                onReference={referenceSiteId => setNetwork(prev => ({ ...prev, referenceSiteId }))}
                view={network.mapView}
                onView={mapView => setNetwork(prev => ({ ...prev, mapView }))}
                onMove={(id, x, y) => setNetwork(prev => moveSite(prev, id, x, y))}
                onAdd={() => setEditor('pop')}
                delivery={north ? flow : undefined}
                sites={network.sites}
                links={network.links}
                channels={network.channels}
                circuits={network.circuits}
                layerMode={layerMode}
                onChangeLayerMode={setLayerMode}
                selectedSiteId={selectedSiteId}
                selectedLinkId={selectedLinkId}
                selectedCircuitId={north ? best?.id ?? null : selectedCircuitId}
                onSelectSite={handleSelectSite}
                onSelectLink={handleSelectLink}
                onSelectCircuit={setSelectedCircuitId}
              />

              {monitored && <LinkMonitor state={network} link={monitored} sample={samples.get(monitored.id)!}
                fixed={protocols?.edges.length === network.circuits.length}
                paused={paused} setPaused={setPaused}
                select={handleSelectLink}
                change={monitor => setNetwork(prev => ({
                  ...prev, links: prev.links.map(l => l.id === monitored.id ? { ...l, monitor } : l),
                }))} />}

            </>}
          </NetworkTelemetry>

          {network.links.length > 0 && <div className={north || !network.circuits.length ? 'log-wrap' : 'bottom-grid'}>
            {!north && network.circuits.length > 0 && <ManeuverPanel
              state={network}
              selectedCircuitId={selectedCircuitId}
              onSelectCircuit={setSelectedCircuitId}
              onStartManeuver={(cid, path, label, ids) =>
                setNetwork((prev) => startManeuver(prev, cid, path, label, ids))
              }
              onAdvanceStep={() => setNetwork((prev) => advanceManeuverStep(prev))}
              onCancelManeuver={() => setNetwork((prev) => cancelManeuver(prev))}
            />}
            <EventLog logs={network.logs} />
          </div>}
        </div>

        <InspectorPanel
          key={JSON.stringify([mapName, activeScenarioId, network.sites.length])}
          custom={custom || network.sites.every(s => s.rack)}
          onAddPop={() => setEditor('pop')}
          onRack={changeRack}
          openRack={(id, index) => setRackPin(pin(id, index))}
          onAddEquipment={unit => { setRackUnit(unit); setEditor('equipment'); }}
          north={north}
          peeringPanel={north && <PeeringLab policy={policy} flow={flow} change={handlePolicy} />}
          onSwitchModel={(id, model) => setNetwork(prev => setSwitchModel(prev, id, model))}
          onAmplification={(id, mode) => setNetwork(prev => setAmplification(prev, id, mode))}
          activeTab={inspectorTab}
          onChangeTab={setInspectorTab}
          sites={network.sites}
          links={network.links}
          channels={network.channels}
          circuits={network.circuits}
          selectedSiteId={selectedSiteId}
          selectedLinkId={selectedLinkId}
          selectedCircuitId={north ? best?.id ?? null : selectedCircuitId}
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
