<script setup lang="ts">
/**
 * Users, the collection: every identity in one table, the way the Lines
 * table holds lines.
 *
 * Grouping by group or by state puts aggregates in every member column of
 * the group row. A column blank on every identity leaves the table and the
 * header says the fact once; the most common state recedes so the exceptions
 * read first. A query that filters or sorts flattens the table, because the
 * operator asked for identities. Each row has one affordance, opening the
 * identity's panel, and one menu for the rest. The outcome of an action sits
 * under the row it changed, not at the top of a page the operator scrolled
 * away from.
 *
 * The column sort is the page's order and the query works on it: a `sort:`
 * term replaces it, and bare words rank the matches above it. A header click
 * takes the order back by dropping the query's `sort:` terms (withoutSorts),
 * as the console's tables do; while bare words rank the rows, which no
 * column order outranks, the click writes the column's `sort:` term into the
 * query instead, so the order on screen is always the one the header shows.
 */
import { computed, ref, watch } from "vue";
import { ChevronRight, Ellipsis, UserRound, X } from "@lucide/vue";
import { PcQueryBar, useListQuery } from "@latticenet/plugin-bridge/chassis";
import { withoutSorts } from "@latticenet/plugin-bridge/query";

import RowMenu, { type RowMenuItem } from "./RowMenu.vue";
import { linkBadge } from "./identityLinkModel";
import { USER_QUERY_EXAMPLES, usersQuerySchema } from "./querySchemas";
import { quotaState } from "./usageModel";
import {
  USERS_GROUP_BY,
  USER_SORT_KEYS,
  expiryOf,
  expiryRelative,
  formatDay,
  groupUsers,
  identityConditions,
  inView,
  isAttributed,
  isProblem,
  pageUserTable,
  rowsHoldUser,
  sortUsers,
  userColumns,
  usedLabel,
  usersSummary,
  viewSentence,
  type UserAggregate,
  type UserOutcome,
  type UserSort,
  type UserSortKey,
  type UsersGroupBy,
  type UsersView,
} from "./usersModel";
import { formatBytes, type VpnUser } from "./vpnModel";

const props = defineProps<{
  users: VpnUser[];
  now: number;
  view: UsersView;
  search: string;
  groupBy: UsersGroupBy;
  sort: UserSort;
  /** The identity whose panel is open, so its row reads as selected. */
  openUser?: string;
  outcome?: UserOutcome;
  can: { edit: boolean; rotate: boolean; bind: boolean; delete: boolean };
}>();
const emit = defineEmits<{
  "update:view": [value: UsersView];
  "update:search": [value: string];
  "update:groupBy": [value: UsersGroupBy];
  "update:sort": [value: UserSort];
  open: [user: VpnUser];
  edit: [user: VpnUser];
  rotate: [user: VpnUser];
  bindings: [user: VpnUser];
  delete: [user: VpnUser];
  dismiss: [];
}>();

const summary = computed(() => usersSummary(props.users, props.now));
const columns = computed(() => userColumns(props.users, props.now));
/* A column the grouping already states on the group row is not repeated on members. */
const show = computed(() => ({
  ...columns.value.show,
  group: columns.value.show.group && props.groupBy !== "group",
  status: columns.value.show.status && props.groupBy !== "status",
}));
const showMenu = computed(() => Object.values(props.can).some(Boolean));
const span = computed(() => 1 + [show.value.group, show.value.status, show.value.expires, show.value.quota, show.value.lines, show.value.used, showMenu.value].filter(Boolean).length);

/* The most common state recedes, so the exceptions are what the eye finds.
 * A problem never recedes: 121 identities with no line is still a warning,
 * however common, because the attention list says so. */
const commonState = computed(() => [...summary.value.states].filter((state) => !isProblem(state)).sort((a, b) => b.count - a.count)[0]?.key);

/* Identities in more than one condition: they count once per condition in
 * the head and once, under the worst, when the table is grouped by status. */
const multiCondition = computed(() => props.users.filter((user) => identityConditions(user, props.now).length > 1).length);

const inScope = computed(() => props.users.filter((user) => inView(user, props.view, props.now)));
/* The column sort is the page's order; the query keeps it unless it sorts. */
const ordered = computed(() => sortUsers(inScope.value, props.sort, props.now));
const query = useListQuery(ordered, usersQuerySchema(() => props.now), computed(() => props.search));
/* The query asks for something: a filter, a bare word or a sort. */
const searching = computed(() => query.filtering.value);
const matched = computed(() => query.rows.value);
const flat = computed(() => searching.value || props.groupBy === "none");
const groups = computed(() => (flat.value ? [] : groupUsers(matched.value, props.groupBy, props.now)));

/* Groups open by default; the operator folds what they are done with. */
const folded = ref(new Set<string>());
function toggle(key: string): void {
  const next = new Set(folded.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  folded.value = next;
}
const allFolded = computed(() => groups.value.length > 0 && groups.value.every((group) => folded.value.has(group.key)));
function foldAll(): void {
  folded.value = allFolded.value ? new Set() : new Set(groups.value.map((group) => group.key));
}

/* 50 identities a page, grouped or not. */
const PAGE = 50;
const page = ref(1);
watch(() => [props.search, props.groupBy, props.view, props.sort.key, props.sort.reverse], () => { page.value = 1; });
const table = computed(() => pageUserTable(flat.value ? { flat: matched.value } : { groups: groups.value }, page.value, PAGE, folded.value));
/* While the query does not read, the rows answer an earlier one, so the panel
 * is dimmed and inert and nobody acts on a row for a query they cannot see.
 * Only while it shows rows: when the last query that read kept none, the
 * panel holds the no-match state, and its Clear the query must stay live. */
const stale = computed(() => query.invalid.value && table.value.rows.length > 0);

/* A panel opened from a link, or from an attention item, shows its row: turn
 * to the page that holds it, and unfold its group. */
watch(() => props.openUser, (id) => {
  if (!id || rowsHoldUser(table.value.rows, id)) return;
  const holder = groups.value.find((group) => group.users.some((user) => user.id === id));
  if (holder && folded.value.has(holder.key)) toggle(holder.key);
  for (let candidate = 1; candidate <= table.value.pages; candidate += 1) {
    if (rowsHoldUser(pageUserTable(flat.value ? { flat: matched.value } : { groups: groups.value }, candidate, PAGE, folded.value).rows, id)) {
      page.value = candidate;
      return;
    }
  }
}, { immediate: true });

/* Where the outcome goes: under its anchor row, or over the table when that row is not on this page. */
const outcomeAfter = computed(() => {
  const outcome = props.outcome;
  if (!outcome) return undefined;
  return outcome.anchor && rowsHoldUser(table.value.rows, outcome.anchor) ? outcome.anchor : "";
});

// ── sorting ──────────────────────────────────────────────────────────────
/* Each column as a query field, with the column's natural direction. */
const COLUMN_SORT: Record<UserSortKey, { field: string; desc: boolean }> = {
  identity: { field: "email", desc: false },
  group: { field: "group", desc: false },
  status: { field: "status", desc: false },
  expires: { field: "expires", desc: false },
  quota: { field: "quota", desc: true },
  lines: { field: "lines", desc: true },
  used: { field: "traffic", desc: true },
};
/* Bare words rank the matches; a column order only breaks their ties. */
const ranked = computed(() => !!query.active.value.score);
/* The order on screen as a column: the query's first `sort:` term when it
 * names a column, none when the query orders some other way, else the
 * page's column sort. */
const shownSort = computed<UserSort | undefined>(() => {
  if (!query.sorted.value && !ranked.value) return props.sort;
  const first = query.active.value.sorts[0];
  const key = first && USER_SORT_KEYS.find((candidate) => COLUMN_SORT[candidate].field === first.field.key);
  return key ? { key, reverse: first.desc !== COLUMN_SORT[key].desc } : undefined;
});

function sortBy(key: UserSortKey): void {
  const current = shownSort.value;
  const next: UserSort = current?.key === key ? { key, reverse: !current.reverse } : { key, reverse: false };
  if (ranked.value) {
    const { field, desc } = COLUMN_SORT[key];
    emit("update:search", `${withoutSorts(props.search)} sort:${desc !== next.reverse ? "-" : ""}${field}`.trim());
    return;
  }
  if (query.sorted.value) emit("update:search", withoutSorts(props.search));
  emit("update:sort", next);
}
/* The plugin's sort marks: both ways until chosen, then the direction. */
function mark(key: UserSortKey): string {
  const sort = shownSort.value;
  if (sort?.key !== key) return "\u2195";
  return sort.reverse ? "\u2193" : "\u2191";
}
function ariaSort(key: UserSortKey): "ascending" | "descending" | "none" {
  const sort = shownSort.value;
  if (sort?.key !== key) return "none";
  return sort.reverse ? "descending" : "ascending";
}

// ── cells ────────────────────────────────────────────────────────────────
function identityRoleBadge(user: VpnUser): { label: string; tone: string } | null {
  const handle = `${user.email || ""} ${user.name || ""}`.toLowerCase();
  if (/^u-(direct|att|frontier|isp|exit)/.test(handle)) {
    return { label: "UUID route-split", tone: "info" };
  }
  if (/^p\d{4}\b/.test(handle) || handle.includes("relay-map")) {
    return { label: "Relay exit-pin", tone: "info" };
  }
  if (user.link) {
    return { label: "Subscriber", tone: "ok" };
  }
  return null;
}

function subline(user: VpnUser): string {
  const protocols = (user.credentials ?? []).map((credential) => credential.protocol).join(", ") || "no credential";
  const activeCount = (user.bindings ?? []).filter((b) => b.enabled).length;
  const bindPart = activeCount > 0 ? ` · ${activeCount} active` : "";
  return `${user.name || user.id} · ${protocols}${bindPart}`;
}
function expiryCell(user: VpnUser): { text: string; note: string; tone?: string } {
  const expiry = expiryOf(user, props.now);
  if (!expiry.at) return { text: "never", note: "" };
  const tone = !user.enabled ? undefined : expiry.kind === "expired" ? "error" : expiry.kind === "soon" ? "warning" : undefined;
  return { text: formatDay(expiry.at), note: expiry.kind === "expired" ? `expired ${expiryRelative(expiry)}` : expiryRelative(expiry), tone };
}
function quotaOf(user: VpnUser) {
  return quotaState(user.used_period_bytes ?? 0, user.quota_bytes);
}
function boundLines(user: VpnUser): number {
  return (user.bindings ?? []).filter((binding) => binding.enabled).length;
}
function seen(user: VpnUser): string {
  if (!user.last_seen_at) return "";
  const date = new Date(user.last_seen_at);
  return Number.isNaN(date.getTime()) ? "" : `seen ${formatDay(date)}`;
}

function aggState(agg: UserAggregate): string {
  if (agg.uniformState) return `${agg.worst.count} ${agg.worst.label}`;
  return `${agg.worst.count} ${agg.worst.label} of ${agg.count}`;
}
function aggExpiry(agg: UserAggregate): { text: string; tone?: string } {
  if (agg.expired) return { text: `${agg.expired} expired`, tone: "error" };
  if (agg.expiring) return { text: `${agg.expiring} within 30 days`, tone: "warning" };
  if (agg.nextExpiry) return { text: `next ${formatDay(agg.nextExpiry)}` };
  return { text: "none" };
}
function aggQuota(agg: UserAggregate): string {
  if (!agg.withQuota) return "none";
  return agg.overQuota ? `${agg.withQuota} with a quota, ${agg.overQuota} over` : `${agg.withQuota} with a quota`;
}
function aggLines(agg: UserAggregate): string {
  if (!agg.bindings) return "none";
  return `${agg.bindings} ${agg.bindings === 1 ? "line" : "lines"}`;
}
function aggUsed(agg: UserAggregate): string {
  return agg.attributed ? formatBytes(agg.usedBytes) : "none";
}

// ── the row menu ─────────────────────────────────────────────────────────
const rowMenu = ref<InstanceType<typeof RowMenu>>();
function items(user: VpnUser): RowMenuItem[] {
  const denied = "this session cannot do this";
  return [
    { label: "Edit identity", run: () => emit("edit", user), disabled: !props.can.edit, reason: denied },
    {
      label: "Rotate a credential", run: () => emit("rotate", user),
      disabled: !props.can.rotate || !(user.credentials ?? []).length,
      reason: props.can.rotate ? "this identity holds no credential" : denied,
    },
    { label: "Line bindings", run: () => emit("bindings", user), disabled: !props.can.bind, reason: denied },
    { label: "Delete identity", run: () => emit("delete", user), danger: true, disabled: !props.can.delete, reason: denied },
  ];
}
function openMenu(event: MouseEvent, user: VpnUser): void {
  void rowMenu.value?.open(event, user.id, user.email, items(user));
}

/** The identity listed above this one on the page, "" when it is the first:
 *  where a delete's outcome goes once the row is gone. */
function anchorBefore(id: string): string {
  const rows = table.value.rows;
  const index = rows.findIndex((row) => row.kind === "user" && row.user.id === id);
  for (let at = index - 1; at >= 0; at -= 1) {
    const row = rows[at];
    if (row.kind === "user") return row.user.id;
  }
  return "";
}
defineExpose({ anchorBefore });
</script>

<template>
  <!-- Outside the panel: the panel clips its overflow, and the field's menu and help hang below it. -->
  <div v-if="users.length" class="query-toolbar">
    <PcQueryBar
      :model-value="search"
      :query="query"
      :count="{ shown: matched.length, total: inScope.length }"
      label="Search, filter and sort identities"
      placeholder="Search, or status:expiring sort:expires"
      storage-key="vpn-core.users"
      :examples="USER_QUERY_EXAMPLES"
      @update:model-value="(value: string) => emit('update:search', value)"
    />
  </div>
  <section class="data-panel users-panel" aria-labelledby="users-title" :data-stale="stale ? 'true' : undefined" :inert="stale || undefined">
    <header class="panel-header lines-header">
      <div>
        <h2 id="users-title">Identities</h2>
        <p v-if="users.length" class="lines-state" :title="multiCondition ? 'An identity in two conditions counts in both.' : undefined">
          <template v-if="summary.states.length === 1"><strong>{{ summary.states[0].count }} {{ summary.states[0].label }}</strong></template>
          <template v-else>
            <span v-for="state in summary.states" :key="state.key" class="status-dot" :data-tone="state.tone" :data-common="state.key === commonState || undefined">{{ state.count }} {{ state.label }}</span>
          </template>
        </p>
        <p v-if="columns.notes.length" class="users-notes">{{ columns.notes.join(' · ') }}</p>
      </div>
      <div v-if="users.length" class="lines-controls">
        <div class="segmented" role="group" aria-label="Group identities by">
          <span class="segmented-label">Group by</span>
          <button v-for="value in USERS_GROUP_BY" :key="value" type="button" class="segmented-option" :aria-pressed="groupBy === value" :disabled="searching" @click="emit('update:groupBy', value)">{{ value }}</button>
        </div>
      </div>
    </header>
    <p v-if="view !== 'all'" class="panel-inline-note" data-tone="neutral">
      <span>{{ viewSentence(view, inScope.length) }} Only they are listed.</span>
      <button class="button button-secondary button-compact" type="button" @click="emit('update:view', 'all')">Show all {{ users.length }}</button>
    </p>
    <p v-if="searching && matched.length" class="panel-inline-note" data-tone="neutral">{{ matched.length }} of {{ inScope.length }} identities match<template v-if="groupBy !== 'none'">, listed flat. Clear the query to group them again</template>.</p>
    <p v-else-if="groupBy === 'status' && multiCondition" class="panel-inline-note" data-tone="neutral">{{ multiCondition }} {{ multiCondition === 1 ? 'identity is' : 'identities are' }} in two conditions and {{ multiCondition === 1 ? 'is' : 'are' }} listed under the worse one.</p>

    <div v-if="outcome && outcomeAfter === ''" class="outcome-note" :data-tone="outcome.tone" role="status">
      <span>{{ outcome.text }}</span>
      <button v-if="outcome.undo" class="button button-secondary button-compact" type="button" @click="outcome.undo()">Undo</button>
      <button class="icon-button" type="button" aria-label="Dismiss" @click="emit('dismiss')"><X :size="14" /></button>
    </div>

    <div v-if="table.rows.length" class="table-wrap">
      <table class="lines-table users-table" :data-flat="flat ? 'true' : undefined">
        <thead><tr>
          <th class="sticky-first line-col" :aria-sort="ariaSort('identity')">
            <button v-if="!flat" class="fold-all" type="button" :aria-pressed="allFolded" @click="foldAll">{{ allFolded ? 'Open all' : 'Fold all' }}</button>
            <button class="sort-button" type="button" @click="sortBy('identity')">Identity <span class="sort-mark" aria-hidden="true">{{ mark('identity') }}</span></button>
          </th>
          <th v-if="show.group" :aria-sort="ariaSort('group')"><button class="sort-button" type="button" @click="sortBy('group')">Group <span class="sort-mark" aria-hidden="true">{{ mark('group') }}</span></button></th>
          <th v-if="show.status" :aria-sort="ariaSort('status')"><button class="sort-button" type="button" @click="sortBy('status')">Status <span class="sort-mark" aria-hidden="true">{{ mark('status') }}</span></button></th>
          <th v-if="show.expires" :aria-sort="ariaSort('expires')"><button class="sort-button" type="button" @click="sortBy('expires')">Expires <span class="sort-mark" aria-hidden="true">{{ mark('expires') }}</span></button></th>
          <th v-if="show.quota" :aria-sort="ariaSort('quota')"><button class="sort-button" type="button" @click="sortBy('quota')">Quota <span class="sort-mark" aria-hidden="true">{{ mark('quota') }}</span></button></th>
          <th v-if="show.lines" class="num" :aria-sort="ariaSort('lines')"><button class="sort-button" type="button" @click="sortBy('lines')">Lines <span class="sort-mark" aria-hidden="true">{{ mark('lines') }}</span></button></th>
          <th v-if="show.used" class="num" :aria-sort="ariaSort('used')"><button class="sort-button" type="button" @click="sortBy('used')">Used <span class="sort-mark" aria-hidden="true">{{ mark('used') }}</span></button></th>
          <th v-if="showMenu" class="menu-cell"><span class="sr-only">Actions</span></th>
        </tr></thead>
        <tbody>
          <template v-for="row in table.rows" :key="row.kind === 'group' ? `g:${row.group.key}:${row.continued}` : row.user.id">
            <tr v-if="row.kind === 'group'" class="group-row">
              <td class="sticky-first line-col">
                <button class="node-toggle" type="button" :aria-expanded="!folded.has(row.group.key)" @click="toggle(row.group.key)">
                  <ChevronRight class="node-chevron" :size="14" aria-hidden="true" />
                  <strong :title="row.group.label">{{ row.group.label }}</strong>
                </button>
                <small>{{ row.group.agg.count }} {{ row.group.agg.count === 1 ? 'identity' : 'identities' }} · {{ row.group.agg.enabled }} enabled<template v-if="row.continued"> · continued</template></small>
              </td>
              <td v-if="show.group">{{ row.group.agg.groups }} {{ row.group.agg.groups === 1 ? 'group' : 'groups' }}</td>
              <td v-if="show.status"><span class="status-dot" :data-tone="row.group.agg.worst.tone">{{ aggState(row.group.agg) }}</span></td>
              <td v-if="show.expires" :class="{ 'warn-text': aggExpiry(row.group.agg).tone === 'warning', 'error-text': aggExpiry(row.group.agg).tone === 'error' }">{{ aggExpiry(row.group.agg).text }}</td>
              <td v-if="show.quota">{{ aggQuota(row.group.agg) }}</td>
              <td v-if="show.lines" class="num">{{ aggLines(row.group.agg) }}</td>
              <td v-if="show.used" class="num mono" :data-unknown="!row.group.agg.attributed || undefined">{{ aggUsed(row.group.agg) }}<small v-if="row.group.agg.attributed">{{ row.group.agg.attributed }} counted</small></td>
              <td v-if="showMenu" class="menu-cell" />
            </tr>
            <template v-else>
              <tr class="line-row clickable-row" :data-selected="openUser === row.user.id || undefined" @click="emit('open', row.user)">
                <td class="sticky-first line-col">
                  <button class="row-open" type="button" :data-user-open="row.user.id" @click.stop="emit('open', row.user)"><strong :title="row.user.email">{{ row.user.email }}</strong></button>
                  <small :title="subline(row.user)">
                    {{ subline(row.user) }}
                    <span v-if="identityRoleBadge(row.user)" class="badge link-badge" :data-tone="identityRoleBadge(row.user)!.tone">{{ identityRoleBadge(row.user)!.label }}</span>
                    <span v-if="linkBadge(row.user.link, now)" class="badge link-badge" :data-tone="linkBadge(row.user.link, now)!.tone" :title="`Subscription link /sub/${row.user.link!.slug}/…; open the identity for what it serves`">{{ linkBadge(row.user.link, now)!.text }}</span>
                  </small>
                </td>
                <td v-if="show.group"><span class="cell-text" :title="row.user.group || undefined" :data-unknown="!row.user.group || undefined">{{ row.user.group || 'none' }}</span></td>
                <td v-if="show.status"><span class="conditions"><span v-for="state in identityConditions(row.user, now)" :key="state.key" class="status-dot" :data-tone="state.tone" :data-common="state.key === commonState || undefined">{{ state.label }}</span></span></td>
                <td v-if="show.expires" :data-unknown="!expiryOf(row.user, now).at || undefined">
                  <span :class="{ 'warn-text': expiryCell(row.user).tone === 'warning', 'error-text': expiryCell(row.user).tone === 'error' }">{{ expiryCell(row.user).text }}</span>
                  <small v-if="expiryCell(row.user).note">{{ expiryCell(row.user).note }}</small>
                </td>
                <td v-if="show.quota">
                  <div v-if="quotaOf(row.user).hasQuota" class="quota-meter" :data-tone="quotaOf(row.user).tone">
                    <div class="quota-bar" aria-hidden="true"><span :style="{ width: `${quotaOf(row.user).percent}%` }" /></div>
                    <small>{{ quotaOf(row.user).percent }}% of {{ formatBytes(row.user.quota_bytes) }}<span v-if="row.user.quota_period === 'monthly'"> / monthly</span></small>
                  </div>
                  <span v-else data-unknown="true">none</span>
                </td>
                <td v-if="show.lines" class="num mono" :data-unknown="!boundLines(row.user) || undefined">{{ boundLines(row.user) || 'none' }}</td>
                <td v-if="show.used" class="num mono" :data-unknown="!isAttributed(row.user) || undefined">
                  {{ isAttributed(row.user) ? usedLabel(row.user, formatBytes) : 'none' }}
                  <small v-if="seen(row.user)">{{ seen(row.user) }}</small>
                </td>
                <td v-if="showMenu" class="menu-cell">
                  <button class="icon-button" type="button" :aria-label="`Actions for ${row.user.email}`" :aria-expanded="rowMenu?.openKey === row.user.id" aria-haspopup="menu" @click.stop="openMenu($event, row.user)"><Ellipsis :size="15" aria-hidden="true" /></button>
                </td>
              </tr>
              <tr v-if="outcome && outcomeAfter === row.user.id" class="outcome-row">
                <td :colspan="span">
                  <div class="outcome-note" :data-tone="outcome.tone" role="status">
                    <span>{{ outcome.text }}</span>
                    <button v-if="outcome.undo" class="button button-secondary button-compact" type="button" @click="outcome.undo()">Undo</button>
                    <button class="icon-button" type="button" aria-label="Dismiss" @click="emit('dismiss')"><X :size="14" /></button>
                  </div>
                </td>
              </tr>
            </template>
          </template>
        </tbody>
      </table>
    </div>
    <div v-else-if="searching" class="empty-state">
      <UserRound :size="26" aria-hidden="true" />
      <strong>No identity matches this query</strong>
      <p>Nothing in {{ inScope.length }} identities matches <span class="mono">{{ query.active.value.source.trim() }}</span>. A bare word searches email, name, group, comment, protocol and id; the field's help lists the fields to filter and sort by.</p>
      <div class="empty-actions"><button class="button button-secondary" type="button" @click="emit('update:search', '')">Clear the query</button></div>
    </div>
    <div v-else-if="view !== 'all'" class="empty-state">
      <UserRound :size="26" aria-hidden="true" />
      <strong>Nothing left in this view</strong>
      <p>{{ viewSentence(view, 0) }}</p>
      <div class="empty-actions"><button class="button button-secondary" type="button" @click="emit('update:view', 'all')">Show all {{ users.length }}</button></div>
    </div>
    <slot v-else name="empty" />
    <footer v-if="table.pages > 1" class="table-pagination" aria-label="Identities pagination">
      <span v-if="table.from">Identities {{ table.from }} to {{ table.to }} of {{ table.total }}</span>
      <button class="button button-secondary button-compact" type="button" :disabled="table.page === 1" @click="page = table.page - 1">Previous</button>
      <span>Page {{ table.page }} of {{ table.pages }}</span>
      <button class="button button-secondary button-compact" type="button" :disabled="table.page === table.pages" @click="page = table.page + 1">Next</button>
    </footer>
  </section>

  <RowMenu ref="rowMenu" />
</template>
