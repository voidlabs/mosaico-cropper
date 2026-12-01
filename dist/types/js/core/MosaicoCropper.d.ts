import type { CropperOptions, CropperWidget, CropperInstance, CropperUIFactory } from '../../types.js';
export declare function mosaicoCropper(imgEl: HTMLImageElement, options?: CropperOptions, widget?: CropperWidget | null, uiFactory?: CropperUIFactory): CropperInstance | null;
/** Resolve configuration and build the detached surface before replacing a live editor. */
export declare function prepareCropper(imgEl: HTMLImageElement, options: CropperOptions, widget: CropperWidget | null, uiFactory?: CropperUIFactory): () => CropperInstance | null;
