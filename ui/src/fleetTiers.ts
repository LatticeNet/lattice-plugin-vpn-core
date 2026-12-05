/**
 * fleetTiers.ts: Generic owner-slice & multi-tier fabric model for vpn-core.
 *
 * Classifies every node reporting lines into one of four universal proxy
 * architecture tiers without hard-coding machine names:
 *   1. "entry"  — Relay-only hubs / domestic or BGP ingress forwarders
 *   2. "hybrid" — Public stealth / XHTTP / REALITY relay hubs that also host
 *                 local fallback exits
 *   3. "exit"   — Downstream residential VDS / NAT / pure ISP egress targets
 *                 dialed by upstream relays
 *   4. "direct" — Standalone direct-exit nodes (e.g. Curvtrail/Transit or
 *                 single-hop nodes) that do not participate in a 2-hop chain
 */
import { lineRole } from "./fleetRows";
import { normalizeChainTopology } from "./chainTopology";
import { formatBytes, type LineChain, type LineGroup } from "./vpnModel";
import type { NodeTraffic } from "./trafficModel";

export type FabricTier = "entry" | "hybrid" | "exit" | "direct";

export interface FabricNodeCard {
  nodeId: string;
  label: string;
  owner: string;
  tier: FabricTier;
  protocols: string[];
  lineCount: number;
  relayLines: number;
  exitLines: number;
  bytes?: number;
  downstreamCount: number;
  upstreamCount: number;
}

export function extractOwnerPrefix(nameOrId: string): string {
  const m = /^\[([^\]]+)\]-/.exec(nameOrId.trim());
  return m ? m[1]!.trim() : "";
}

export function distinctOwners(groups: readonly LineGroup[]): string[] {
  const counts = new Map<string, number>();
  for (const g of groups) {
    const owner = extractOwnerPrefix(g.node_name || g.node_id);
    if (owner) counts.set(owner, (counts.get(owner) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([owner]) => owner);
}

export function filterLineGroupsByOwner(groups: readonly LineGroup[], owner: string): LineGroup[] {
  if (!owner) return [...groups];
  return groups.filter((g) => extractOwnerPrefix(g.node_name || g.node_id) === owner);
}

export function buildFabricTierSwimlanes(
  groups: readonly LineGroup[],
  chains: readonly LineChain[],
  byNode: ReadonlyMap<string, NodeTraffic>,
  usageKnown: boolean,
): Record<FabricTier, FabricNodeCard[]> {
  const topo = normalizeChainTopology(groups, chains);
  const outDegree = new Map<string, Set<string>>();
  const inDegree = new Map<string, Set<string>>();

  const lineNode = new Map<string, string>();
  for (const g of groups) {
    for (const l of g.lines) {
      if (l.line_uuid) lineNode.set(l.line_uuid, g.node_id);
    }
  }
  for (const edge of topo.edges) {
    const srcNode = lineNode.get(edge.from);
    const dstNode = edge.to ? lineNode.get(edge.to) : undefined;
    if (!srcNode || !dstNode || srcNode === dstNode) continue;
    if (!outDegree.has(srcNode)) outDegree.set(srcNode, new Set());
    outDegree.get(srcNode)!.add(dstNode);
    if (!inDegree.has(dstNode)) inDegree.set(dstNode, new Set());
    inDegree.get(dstNode)!.add(srcNode);
  }

  const lanes: Record<FabricTier, FabricNodeCard[]> = {
    entry: [],
    hybrid: [],
    exit: [],
    direct: [],
  };

  for (const g of groups) {
    if (!g.lines.length) continue;
    let relayLines = 0;
    let exitLines = 0;
    const protos = new Set<string>();
    for (const l of g.lines) {
      const role = lineRole(l);
      if (role === "relay") relayLines++;
      else if (role === "exit") exitLines++;
      const p = [l.type, l.transport, l.security].filter(Boolean).join("+").toLowerCase();
      if (p) protos.add(p);
    }
    const down = outDegree.get(g.node_id)?.size ?? 0;
    const up = inDegree.get(g.node_id)?.size ?? 0;

    let tier: FabricTier;
    if ((down > 0 || relayLines > 0) && exitLines === 0) {
      tier = "entry";
    } else if (down > 0 || relayLines > 0) {
      tier = "hybrid";
    } else if (up > 0) {
      tier = "exit";
    } else {
      tier = "direct";
    }

    const t = byNode.get(g.node_id);
    lanes[tier].push({
      nodeId: g.node_id,
      label: g.node_name || g.node_id,
      owner: extractOwnerPrefix(g.node_name || g.node_id),
      tier,
      protocols: [...protos].slice(0, 3),
      lineCount: g.lines.length,
      relayLines,
      exitLines,
      bytes: usageKnown ? (t?.total ?? 0) : undefined,
      downstreamCount: down,
      upstreamCount: up,
    });
  }

  for (const k of Object.keys(lanes) as FabricTier[]) {
    lanes[k].sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0) || b.lineCount - a.lineCount || a.label.localeCompare(b.label));
  }
  return lanes;
}

export function formatTierBytes(bytes: number | undefined): string {
  if (bytes === undefined) return "unknown";
  if (bytes === 0) return "0 B";
  return formatBytes(bytes);
}
