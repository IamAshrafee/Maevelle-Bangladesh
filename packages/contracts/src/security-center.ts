export type SecurityClassification =
  'honeypot_trip' | 'vulnerability_probe' | 'broken_link' | 'general_404';
export type SecurityView = 'paths' | 'sources' | 'activity' | 'blocks' | 'audit';

export interface SecuritySummary {
  blocked: number;
  spikes: number;
  honeypots: number;
  auth: number;
  dropped: number;
  activeBlocks: number;
  lockdownUntil: string | null;
  probeThreshold: number;
  probeBlockSeconds: number;
  lastObserved: string | null;
  canManage: boolean;
  currentIp: string | null;
}

export interface SecurityRow {
  key: string;
  classification: string;
  lastSeen: string;
  hits: number;
  details: string | null;
  ip: string | null;
  uniqueIps: number;
  country: string | null;
  asn: string | null;
  agent: string | null;
  blockId: string | null;
  expiresAt: string | null;
}
