<script setup lang="ts">
import { computed } from "vue";
import { buildFabricTierSwimlanes, formatTierBytes, type FabricTier } from "./fleetTiers";
import type { NodeTraffic } from "./trafficModel";
import type { LineChain, LineGroup } from "./vpnModel";

const props = defineProps<{
  groups: readonly LineGroup[];
  chains: readonly LineChain[];
  byNode: ReadonlyMap<string, NodeTraffic>;
  usageKnown: boolean;
}>();

const emit = defineEmits<{ node: [nodeID: string] }>();

const lanes = computed(() =>
  buildFabricTierSwimlanes(props.groups, props.chains, props.byNode, props.usageKnown),
);

const TIER_META: Array<{ key: FabricTier; title: string; subtitle: string; accent: string }> = [
  {
    key: "entry",
    title: "Tier 1 · Pure Entry / Transit Relays",
    subtitle: "Ingress forwarders (realm / XHTTP / port-hop) dialing next-hop hubs",
    accent: "var(--tone-info)",
  },
  {
    key: "hybrid",
    title: "Tier 2 · Stealth Relay + Fallback Hubs",
    subtitle: "REALITY / XHTTP hubs forwarding to ISP exits with local fallback",
    accent: "var(--primary)",
  },
  {
    key: "exit",
    title: "Tier 3 · Chained Residential & NAT Exits",
    subtitle: "Clean-ASN residential VDS & port-mapped NAT targets behind relays",
    accent: "var(--tone-ok)",
  },
  {
    key: "direct",
    title: "Tier 4 · Standalone Direct Endpoints",
    subtitle: "Single-hop direct egress nodes (independent of 2-hop relay chains)",
    accent: "var(--muted-foreground)",
  },
];

const visibleTiers = computed(() => TIER_META.filter((t) => lanes.value[t.key].length > 0));
</script>

<template>
  <div v-if="visibleTiers.length > 0" class="fabric-board">
    <div
      v-for="tier in visibleTiers"
      :key="tier.key"
      class="fabric-lane"
      :style="{ '--lane-accent': tier.accent }"
    >
      <header class="fabric-lane-head">
        <div>
          <strong>{{ tier.title }}</strong>
          <small>{{ tier.subtitle }}</small>
        </div>
        <span class="badge">{{ lanes[tier.key].length }}</span>
      </header>
      <div class="fabric-cards">
        <button
          v-for="card in lanes[tier.key]"
          :key="card.nodeId"
          type="button"
          class="fabric-card"
          @click="emit('node', card.nodeId)"
        >
          <div class="fabric-card-top">
            <strong :title="card.label">{{ card.label }}</strong>
            <span class="mono fabric-bytes">{{ formatTierBytes(card.bytes) }}</span>
          </div>
          <div class="fabric-card-meta">
            <span>{{ card.lineCount }} {{ card.lineCount === 1 ? "line" : "lines" }}</span>
            <span v-if="card.protocols.length" class="mono">· {{ card.protocols.join(", ") }}</span>
            <span v-if="card.downstreamCount > 0">· &rarr; {{ card.downstreamCount }} hop(s)</span>
            <span v-if="card.upstreamCount > 0">· &larr; {{ card.upstreamCount }} hub(s)</span>
          </div>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.fabric-board {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: 12px;
  margin-top: 12px;
}
.fabric-lane {
  border: 1px solid var(--border);
  border-top: 3px solid var(--lane-accent);
  border-radius: 6px;
  background: var(--surface-subtle, rgba(128, 128, 128, 0.04));
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.fabric-lane-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.fabric-lane-head strong {
  display: block;
  font-size: 12px;
}
.fabric-lane-head small {
  display: block;
  font-size: 11px;
  color: var(--muted-foreground);
  line-height: 1.35;
  margin-top: 2px;
}
.fabric-cards {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 320px;
  overflow-y: auto;
}
.fabric-card {
  text-align: left;
  border: 1px solid var(--border);
  border-radius: 5px;
  background: var(--card, transparent);
  padding: 7px 9px;
  cursor: pointer;
  color: inherit;
  transition: border-color 140ms ease;
}
.fabric-card:hover {
  border-color: var(--primary);
}
.fabric-card-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
}
.fabric-card-top strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fabric-bytes {
  font-size: 11px;
  color: var(--muted-foreground);
  flex-shrink: 0;
}
.fabric-card-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 3px;
  font-size: 11px;
  color: var(--muted-foreground);
}
</style>
