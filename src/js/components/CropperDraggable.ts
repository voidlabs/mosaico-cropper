import type { CropModel } from '../CropModel.js';
import type { MovingClassManager } from '../utils/MovingClassManager.js';
import { CropperComponent, type InteractionState } from './CropperComponent.js';

/**
 * CropperDraggable - Drag/pan/zoom compatto
 * Refactored per utilizzare JavaScript nativo invece di jQuery
 */
export class CropperDraggable extends CropperComponent {
    shiftWheel: boolean;
    private dragReset?: ReturnType<typeof setTimeout>;
    hasDragged: boolean;
    constructor(element: HTMLElement, options: { shiftWheel?: boolean } = {}, interaction?: InteractionState) {
        super(element, 'CropperDraggable', interaction);
        
        this.shiftWheel = options.shiftWheel || false;
        this.hasDragged = false;
    }
    
    initialize(cropModel: CropModel, rootEl: HTMLElement, movingClassManager: MovingClassManager) {
        let drag: { left: number; top: number; deltaX: number; deltaY: number } | undefined;

        let applyingPan = false;
        cropModel.on('containerPositionChanged', ({ left, top }) => {
            if (!drag || applyingPan) return;
            // Keep the last pointer position anchored to the position applied by another operation.
            drag.left = left - drag.deltaX;
            drag.top = top - drag.deltaY;
        });
        
        // Event handler for drag start
        const dragStartHandler = (event: Event) => {
            event.preventDefault();
            clearTimeout(this.dragReset);
            this.hasDragged = false;
            
            drag = {
                left: cropModel.getContainerLeft(), top: cropModel.getContainerTop(),
                deltaX: 0, deltaY: 0
            };
            
            rootEl.focus();
        };
        
        // Event handler for drag move
        const dragMoveHandler = (moveEvent: Event, deltaX: number, deltaY: number) => {
            if (!drag) return;
            drag.deltaX = deltaX;
            drag.deltaY = deltaY;
            if (Math.abs(deltaX) > 2 || Math.abs(deltaY) > 2) {
                this.hasDragged = true;
            }
            
            applyingPan = true;
            try {
                cropModel.updateCropContainerPanZoom(Math.round(drag.left + deltaX), Math.round(drag.top + deltaY));
            } finally {
                applyingPan = false;
            }
            moveEvent.preventDefault();
        };
        
        // Event handler for drag end
        this.bindGesture(this.element, 'drag', movingClassManager, dragStartHandler, dragMoveHandler, () => {
            drag = undefined;
            if (this.hasDragged) {
                this.dragReset = setTimeout(() => { this.hasDragged = false; }, 100);
            }
        });

        // Event handler for wheel zoom
        const wheelHandler: EventListener = input => {
            const event = input as WheelEvent;
            if (this.shiftWheel && !event.shiftKey) return true;
            
            const delta = -event.deltaY || 0;
            rootEl.focus();
            
            if (delta !== 0) {
                if (this.interaction.mode === 'idle') {
                    movingClassManager.addMovingClass('wheel');
                    movingClassManager.setAutoRemoveTimeout(500);
                }
                
                const scaledSize = cropModel.getScaledImageSize();
                const xp = (event.offsetX || 0) / scaledSize.width;
                const yp = (event.offsetY || 0) / scaledSize.height;
                
                const newScale = delta > 0 ? cropModel.getScale() * 1.1 : cropModel.getScale() / 1.1;
                cropModel.updateScale(newScale, xp, yp);
            }
            
            event.preventDefault();
            return false;
        };
        
        // Event handler for double-click auto-resize
        const dblClickHandler = () => {
            cropModel.updateSmartAutoResize();
            return false;
        };
        
        // Event handler for click toggle
        const clickHandler = () => {
            if (this.hasDragged) return;
            rootEl.focus();
            movingClassManager.toggleMovingClass('click');
        };
        
        this.listen(this.element, 'wheel', wheelHandler);
        this.listen(this.element, 'dblclick', dblClickHandler);
        this.listen(this.element, 'click', clickHandler);
    }

    destroy() {
        super.destroy();
        clearTimeout(this.dragReset);
        this.hasDragged = false;
    }
}
