import type { ContinentId, TerritoryId } from '@/domain/board/types';
import type { ArmyColor } from '@/domain/model/rules';

export type TerritoryPointerKind = 'click' | 'hover' | 'leave';
export type TerritoryHighlight = 'none' | 'selected' | 'attackTarget' | 'fortifyTarget';
export type GraphicsQuality = 'quality' | 'performance';
export type Unsubscribe = () => void;

export interface TerritoryVisualState {
  readonly ownerColor: ArmyColor;
  readonly armies: number;
  readonly highlight: TerritoryHighlight;
  readonly dimmed: boolean;
}

export interface MapViewModel {
  readonly territories: Readonly<Record<TerritoryId, TerritoryVisualState>>;
  readonly selectedTerritoryId: TerritoryId | null;
  readonly focusedContinentId?: ContinentId | null;
  readonly colorblindMode?: boolean;
}

export type MapEffect =
  | { readonly type: 'attack'; readonly from: TerritoryId; readonly to: TerritoryId }
  | { readonly type: 'conquest'; readonly territoryId: TerritoryId; readonly color: ArmyColor }
  | { readonly type: 'reinforce'; readonly territoryId: TerritoryId; readonly color: ArmyColor };

export interface MapRendererPort {
  mount(container: HTMLElement): Promise<void>;
  update(view: MapViewModel): void;
  onTerritoryPointer(
    callback: (event: {
      readonly id: TerritoryId;
      readonly kind: TerritoryPointerKind;
      readonly shiftKey?: boolean;
    }) => void
  ): Unsubscribe;
  playEffect(effect: MapEffect): void;
  setGraphicsQuality?(quality: GraphicsQuality): void;
  resetCamera(): void;
  dispose(): void;
}

