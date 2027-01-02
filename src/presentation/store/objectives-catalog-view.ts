import type { PlayerView } from '@/application/protocol/messages';
import type { Objective } from '@/domain/model/entities';
import type { ArmyColor } from '@/domain/model/rules';
import { DOMINATION_OBJECTIVE, createOfficialObjectiveDeck } from '@/domain/rules/objectives';
import { describeObjective } from '@/presentation/i18n/pt-BR';
import { tr } from '@/presentation/i18n/translations';

export type ObjectiveDestroyStatus = 'active' | 'eliminated' | 'surrendered' | 'absent';

export interface ObjectiveCatalogEntry {
  readonly id: string;
  readonly kind: Objective['type'];
  readonly text: string;
  readonly targetColor?: ArmyColor;
  readonly destroyStatus?: ObjectiveDestroyStatus;
}

export interface ObjectiveCatalogGroup {
  readonly id: 'domination' | 'continents' | 'territories' | 'destroy';
  readonly title: string;
  readonly subtitle: string;
  readonly items: readonly ObjectiveCatalogEntry[];
}

const DESTROY_SORT_ORDER: Readonly<Record<ObjectiveDestroyStatus, number>> = {
  active: 0,
  eliminated: 1,
  surrendered: 2,
  absent: 3,
};

function resolveDestroyStatus(color: ArmyColor, view: PlayerView): ObjectiveDestroyStatus {
  const player = view.players.find((p) => p.color === color);
  if (!player) return 'absent';
  if (player.surrendered) return 'surrendered';
  if (!player.alive) return 'eliminated';
  return 'active';
}

// RN-80: Uses strictly public rules and player alive/surrendered metadata; never exposes objective ownership.
export function buildObjectivesCatalogGroups(
  view: PlayerView | null
): readonly ObjectiveCatalogGroup[] {
  const deck = createOfficialObjectiveDeck();

  const continentItems: ObjectiveCatalogEntry[] = [];
  const territoryItems: ObjectiveCatalogEntry[] = [];
  const destroyItems: ObjectiveCatalogEntry[] = [];

  for (const obj of deck) {
    if (obj.type === 'continents' || obj.type === 'continentsPlusOne') {
      continentItems.push({
        id: obj.id,
        kind: obj.type,
        text: describeObjective(obj),
      });
    } else if (obj.type === 'territories') {
      territoryItems.push({
        id: obj.id,
        kind: obj.type,
        text: describeObjective(obj),
      });
    } else if (obj.type === 'destroy') {
      const destroyStatus = view ? resolveDestroyStatus(obj.targetColor, view) : undefined;
      destroyItems.push({
        id: obj.id,
        kind: obj.type,
        text: describeObjective(obj),
        targetColor: obj.targetColor,
        ...(destroyStatus !== undefined ? { destroyStatus } : {}),
      });
    }
  }

  if (view) {
    destroyItems.sort((a, b) => {
      const rankA = a.destroyStatus ? DESTROY_SORT_ORDER[a.destroyStatus] : 0;
      const rankB = b.destroyStatus ? DESTROY_SORT_ORDER[b.destroyStatus] : 0;
      return rankA - rankB;
    });
  }

  const isDominationMode = view?.rules.victoryMode === 'domination';

  const dominationGroup: ObjectiveCatalogGroup = {
    id: 'domination',
    title: tr('Dominação Total', 'Total Domination'),
    subtitle: isDominationMode
      ? tr('Modo ativo desta sala', 'Active mode for this room')
      : tr('Vitória universal em qualquer modo', 'Always wins in any mode'),
    items: [
      {
        id: DOMINATION_OBJECTIVE.id,
        kind: DOMINATION_OBJECTIVE.type,
        text: tr(
          'Dominação Total: conquistar todos os 42 territórios do mapa ou ser o último sobrevivente.',
          'Total Domination: conquer all 42 territories on the map or be the last player standing.'
        ),
      },
    ],
  };

  const continentsGroup: ObjectiveCatalogGroup = {
    id: 'continents',
    title: tr('Conquista de Continentes', 'Continent Control'),
    subtitle: tr(
      'Cartas de domínio regional',
      'Regional domination objective cards'
    ),
    items: continentItems,
  };

  const territoriesGroup: ObjectiveCatalogGroup = {
    id: 'territories',
    title: tr('Conquista de Territórios', 'Territory Count'),
    subtitle: tr(
      'Metas de expansão numérica',
      'Numerical expansion objective cards'
    ),
    items: territoryItems,
  };

  const destroyGroup: ObjectiveCatalogGroup = {
    id: 'destroy',
    title: tr('Destruir Império', 'Destroy Empire'),
    subtitle: tr(
      'Se o alvo não estiver ativo ou for eliminado por outro, sorteia-se novo objetivo',
      'If target is absent or eliminated by another, a new objective is assigned'
    ),
    items: destroyItems,
  };

  if (isDominationMode) {
    return [dominationGroup, continentsGroup, territoriesGroup, destroyGroup];
  }

  return [continentsGroup, territoriesGroup, destroyGroup, dominationGroup];
}

