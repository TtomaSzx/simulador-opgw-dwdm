import type { FiberMedium } from './fiberMedia';
import type { RackDevice } from './rack';
import type { SwitchModel } from './equipment';

export type LayerViewMode = 'all' | 'opgw' | 'dwdm' | 'circuits';

export type LinkStatus = 'up' | 'degraded' | 'cut';

export type ProtectionType = '1+1' | 'unprotected';

export type ActivePathStatus = 'working' | 'protection' | 'maneuver' | 'down';

export type SwitchPortMode = 'access' | 'trunk';

export type PortStatus = 'up' | 'down';

export interface SwitchPort {
  id: string;
  name: string;
  speed: '1G' | '10G' | '100G';
  requestedSpeed?: SwitchPort['speed'];
  oltUplink?: boolean;
  useModelRate?: boolean;
  mode: SwitchPortMode;
  vlans: number[];
  status: PortStatus;
  connectedTo: string;
  dwdmChannelId?: string;
}

export interface OltPort {
  id: string;
  name: string;
  technology: 'GPON' | 'XGS-PON';
  status: PortStatus;
  txPowerDbm: number;
  rxOnuAvgDbm: number;
  splitterRatio: '1:16' | '1:32' | '1:64';
  onusOnline: number;
  onusTotal: number;
  serviceVlan: number;
  description: string;
}

export interface OltDevice {
  model: string;
  uplinkSpeed: string;
  ports: OltPort[];
}

export interface RouterInterface {
  id: string;
  name: string;
  ipAddress: string;
  vlan: number;
  status: PortStatus;
  ospfCost: number;
  description: string;
}

export interface BgpPeer {
  id: string;
  transportId?: string;
  disabled?: boolean;
  peerIp: string;
  peerSiteId: string;
  peerSiteName: string;
  asn: number;
  vrf: string;
  status: 'Established' | 'Down';
}

export interface RouterDevice {
  model: string;
  asn: number;
  loopbackIp: string;
  interfaces: RouterInterface[];
  bgpPeers: BgpPeer[];
}

export interface SiteNode {
  id: string;
  name: string;
  shortCode: string;
  role: string;
  substationVoltage?: string;
  x: number;
  y: number;
  opticalEquipment: string;
  switchModel?: SwitchModel;
  // Presence of a rack marks a user-defined POP, including an empty one.
  rack?: RackDevice[];
  rackUnits?: number;
  cables?: import('./cabling').Cable[];
  ports: SwitchPort[];
  olt?: OltDevice;
  router?: RouterDevice;
}

export type Amplification = 'none' | 'edfa' | 'raman' | 'hybrid';

export type { FiberMedium } from './fiberMedia';

export interface OpgwLink {
  medium?: FiberMedium;
  monitor?: import('./linkMonitor').MonitorSettings;
  amplification?: Amplification;
  opticalFailure?: boolean;
  id: string;
  name: string;
  transmissionLine: string;
  from: string;
  to: string;
  distanceKm: number;
  baseAttenuationDbPerKm: number;
  extraAttenuationDb: number;
  status: LinkStatus;
  maxChannels: number;
  /** Computed total attenuation in dB */
  totalAttenuationDb?: number;
  /** Computed OSNR estimate in dB */
  estimatedOsnrDb?: number;
}

export interface DwdmChannel {
  id: string;
  channelNumber: number;
  frequencyThz: number;
  wavelengthNm: number;
  rate: '10G' | '100G';
  color: string;
  txPowerDbm: number;
  label: string;
}

export interface ManeuverSession {
  circuitId: string;
  targetPath: string[];
  targetLinkIds?: string[];
  targetTransportLabel: string;
  step: 1 | 2 | 3 | 4;
  completed: boolean;
  validationOk: boolean;
  validationMessage: string;
}

export interface Circuit {
  sourcePort?: number;
  targetPort?: number;
  serviceIssue?: string;
  sourceDevice?: string;
  targetDevice?: string;
  switchedTransit?: boolean;
  id: string;
  name: string;
  client: string;
  bandwidth: '1G' | '10G' | '100G';
  vlan: number;
  dwdmChannelId: string;
  sourceSiteId: string;
  targetSiteId: string;
  // One physical link per hop. Legacy presets use the first link for each site pair.
  workingLinkIds?: string[];
  protectionLinkIds?: string[];
  currentLinkIds?: string[];
  maneuveredLinkIds?: string[];
  workingPath: string[];
  protectionPath: string[];
  protectionType: ProtectionType;
  activePath: ActivePathStatus;
  currentRoute: string[];
  latencyMs: number;
  switchoverTimeMs?: number;
  downReason?: string;
  /** Optional custom transport route after a completed maneuver */
  maneuveredPath?: string[];
}

export type LogSeverity = 'info' | 'warning' | 'critical' | 'success';

export interface NetworkLogEntry {
  id: string;
  timestamp: string;
  severity: LogSeverity;
  category: 'CIRCUITO' | 'OSPF' | 'MPLS' | 'POP' | 'FIBRA' | 'OPGW' | 'DWDM' | 'SWITCH' | 'OLT' | 'ROTEADOR' | 'PROTEÇÃO' | 'MANOBRA';
  message: string;
}

export interface NetworkState {
  protocols?: import('./protocols').ProtocolConfig;
  savedProtocols?: import('./protocols').ProtocolConfig;
  referenceSiteId?: string;
  mapView?: import('./mapView').MapView;
  sites: SiteNode[];
  links: OpgwLink[];
  channels: DwdmChannel[];
  circuits: Circuit[];
  logs: NetworkLogEntry[];
  activeManeuver: ManeuverSession | null;
}
