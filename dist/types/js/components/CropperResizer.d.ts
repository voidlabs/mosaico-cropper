import type { CropModel } from '../CropModel.js';
import type { MovingClassManager } from '../utils/MovingClassManager.js';
import type { CropperWidget } from '../../types.js';
import { CropperComponent, type InteractionState } from './CropperComponent.js';
/**
 * CropperResizer - Resize verticale compatto
 * Refactored per utilizzare JavaScript nativo invece di jQuery
 */
export declare class CropperResizer extends CropperComponent {
    handleElement: HTMLElement | null;
    constructor(frame: HTMLElement, interaction?: InteractionState);
    initialize(cropModel: CropModel, rootEl: HTMLElement, movingClassManager: MovingClassManager, widget?: CropperWidget | null): void;
    destroy(): void;
}
