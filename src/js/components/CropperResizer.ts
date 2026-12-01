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
        
        let startY: number, startHeight: number, originalOuterTop: number, originalMethod: CropMethod, maxHeight: number;
        
        // Event handler for resize start
        const resizeStartHandler = (event: Event) => {
            event.preventDefault();
            event.stopPropagation();
            
            startY = this.getEventCoords(event).y;
            startHeight = this.element.offsetHeight;
            
            rootEl.focus();
            movingClassManager.addMovingClass('handle');
            originalOuterTop = cropModel.getContainerTop();
            originalMethod = cropModel.getCurrentComputedMethod();
            maxHeight = cropModel.getScaledImageSize().height;
        };
        
        // Event handler for resize move
        const resizeMoveHandler = (moveEvent: Event) => {
            
            const currentY = this.getEventCoords(moveEvent).y;
            const deltaY = currentY - startY;
            const newHeight = Math.max(40, startHeight + deltaY);
            
            cropModel.updateCropHeightInternal(originalMethod, newHeight, startHeight, originalOuterTop, maxHeight);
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
