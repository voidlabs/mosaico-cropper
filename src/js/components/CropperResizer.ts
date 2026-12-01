import type { CropModel } from '../CropModel.js';
import type { MovingClassManager } from '../utils/MovingClassManager.js';
import type { CropperWidget, CropMethod } from '../../types.js';
import { CropperComponent } from './CropperComponent.js';

/**
 * CropperResizer - Resize verticale compatto
 * Refactored per utilizzare JavaScript nativo invece di jQuery
 */
export class CropperResizer extends CropperComponent {
    handleElement: HTMLElement | null = null;

    constructor(frame: HTMLElement) {
        super(frame, 'CropperResizer');
    }

    initialize(cropModel: CropModel, rootEl: HTMLElement, movingClassManager: MovingClassManager, widget: CropperWidget | null = null) {
        // Create handle element using native DOM instead of jQuery
        this.handleElement = this.element.ownerDocument.createElement('div');
        this.handleElement.className = 'clip-handle vanilla-resizable-s';
        this.element.appendChild(this.handleElement);
        
        let startHeight: number, originalOuterTop: number, originalMethod: CropMethod, maxHeight: number;
        
        let anchorDeltaY: number, lastDeltaY: number, lastHeight: number, lastScale: number;
        const anchorResize = (height: number, deltaY: number) => {
            startHeight = height;
            anchorDeltaY = deltaY;
            originalOuterTop = cropModel.getContainerTop();
            originalMethod = cropModel.getCurrentComputedMethod();
            maxHeight = cropModel.getScaledImageSize().height;
        };

        const resizeStartHandler = (event: Event) => {
            event.preventDefault();
            event.stopPropagation();
            rootEl.focus();
            if (movingClassManager.isMoving) movingClassManager.removeMovingClass();
            movingClassManager.addMovingClass('handle');
            lastDeltaY = 0;
            lastHeight = cropModel.getCropHeight();
            lastScale = cropModel.getScale();
            anchorResize(lastHeight, lastDeltaY);
        };

        const resizeMoveHandler = (moveEvent: Event, _deltaX: number, deltaY: number) => {
            const height = cropModel.getCropHeight();
            if (height !== lastHeight || cropModel.getScale() !== lastScale) anchorResize(height, lastDeltaY);
            const minHeight = Math.min(40, startHeight);
            const newHeight = Math.max(minHeight, startHeight + (deltaY - anchorDeltaY));
            cropModel.updateCropHeightInternal(originalMethod, newHeight, startHeight, originalOuterTop, maxHeight);
            lastDeltaY = deltaY;
            lastHeight = cropModel.getCropHeight();
            lastScale = cropModel.getScale();
            // Trigger cropheight event - backward compatibility with widget pattern
            if (widget && typeof widget._trigger === 'function') {
                widget._trigger('cropheight', null, { value: cropModel.getCropHeight() });
            }
            
            moveEvent.preventDefault();
        };
        
        this.bindGesture(this.handleElement, resizeStartHandler, resizeMoveHandler, () => {
            movingClassManager.removeMovingClass();
        });
        this.listen(this.handleElement, 'dblclick', () => {
            cropModel.updateCropHeight(cropModel.getScaledImageSize().height);
        });
    }

    destroy() {
        super.destroy();
        this.handleElement?.remove();
        this.handleElement = null;
    }
}
