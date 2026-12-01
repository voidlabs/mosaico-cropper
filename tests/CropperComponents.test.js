import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { CropperComponent } from '../src/js/components/CropperComponent.ts';
import { CropperDraggable } from '../src/js/components/CropperDraggable.ts';
import { CropperResizer } from '../src/js/components/CropperResizer.ts';
import { 
    createMockCropModel, 
    createMockMovingClassManager, 
    createMockWidget,
    createMockElement 
} from './utils/testHelpers.js';

const getEventCoords = event => new CropperComponent(document.createElement('div'), 'test').getEventCoords(event);

function dispatchTouch(target, type, changedTouches, touches) {
    target.dispatchEvent(new TouchEvent(type, { changedTouches, touches, cancelable: true }));
}

describe('CropperComponents', () => {
    let mockCropModel, mockRootEl, mockMovingClassManager, mockWidget;
    
    beforeEach(() => {
        mockCropModel = createMockCropModel();
        mockRootEl = { focus: vi.fn() };
        mockMovingClassManager = createMockMovingClassManager();
        mockWidget = createMockWidget();
        
        vi.clearAllMocks();
    });
    
    it.each([
        [CropperDraggable, 'updateCropContainerPanZoom'],
        [CropperResizer, 'updateCropHeightInternal']
    ])('ends touch gestures on cancellation and destruction', (Component, update) => {
        const frame = document.createElement('div');
        const component = new Component(frame);
        component.initialize(mockCropModel, mockRootEl, mockMovingClassManager, mockWidget);
        const target = component.handleElement ?? frame;
        const finger = { identifier: 0, clientX: 10, clientY: 10 };
        dispatchTouch(target, 'touchstart', [finger], [finger]);
        dispatchTouch(document, 'touchmove', [finger], [finger]);
        dispatchTouch(document, 'touchcancel', [finger], []);
        dispatchTouch(document, 'touchmove', [finger], [finger]);
        expect(mockCropModel[update]).toHaveBeenCalledTimes(1);
        expect(mockMovingClassManager.removeMovingClass).toHaveBeenCalledTimes(1);
        dispatchTouch(target, 'touchstart', [finger], [finger]);
        component.destroy();
        dispatchTouch(document, 'touchmove', [finger], [finger]);
        expect(mockCropModel[update]).toHaveBeenCalledTimes(1);
        expect(mockMovingClassManager.removeMovingClass).toHaveBeenCalledTimes(2);
    });

    it.each([[0.5, 0.5], [2, 2], [2, 0.5]])('converts rendered motion to local pan and resize at scale %s × %s', (sx, sy) => {
        const frame = document.createElement('div');
        Object.defineProperties(frame, { offsetWidth: { value: 400 }, offsetHeight: { value: 200 } });
        vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue({ width: 400 * sx, height: 200 * sy });
        const drag = new CropperDraggable(frame);
        const resize = new CropperResizer(frame);
        drag.initialize(mockCropModel, mockRootEl, mockMovingClassManager);
        resize.initialize(mockCropModel, mockRootEl, mockMovingClassManager);
        for (const target of [frame, resize.handleElement]) {
            target.dispatchEvent(new MouseEvent('mousedown', { clientX: 10, clientY: 10 }));
            document.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: 50, clientY: 50 }));
            document.dispatchEvent(new MouseEvent('mouseup'));
        }
        expect(mockCropModel.updateCropContainerPanZoom).toHaveBeenCalledWith(100 + 40 / sx, 50 + 40 / sy);
        expect(mockCropModel.updateCropHeightInternal).toHaveBeenCalledWith('resize', 200 + 40 / sy, 200, 50, 300);
        drag.destroy();
        resize.destroy();
    });

    it.each([
        [CropperDraggable, 'updateCropContainerPanZoom'],
        [CropperResizer, 'updateCropHeightInternal']
    ])('accepts only primary mouse starts and releases', (Component, update) => {
        const element = document.createElement('div');
        const component = new Component(element);
        component.initialize(mockCropModel, mockRootEl, mockMovingClassManager);
        const target = component.handleElement ?? element;
        const mouse = (target, type, button) => target.dispatchEvent(new MouseEvent(type, { button, buttons: type === 'mousemove' ? 1 : 0, cancelable: true }));
        for (const button of [1, 2]) {
            expect(mouse(target, 'mousedown', button)).toBe(true);
            mouse(document, 'mousemove', 0);
            mouse(document, 'mouseup', button);
        }
        expect(mockRootEl.focus).not.toHaveBeenCalled();
        expect(mockCropModel[update]).not.toHaveBeenCalled();
        mouse(target, 'mousedown', 0);
        mouse(document, 'mouseup', 2);
        mouse(document, 'mousemove', 0);
        expect(mockCropModel[update]).toHaveBeenCalledTimes(1);
        mouse(document, 'mouseup', 0);
        mouse(document, 'mousemove', 0);
        expect(mockCropModel[update]).toHaveBeenCalledTimes(1);
        component.destroy();
    });

    describe('CropperDraggable', () => {
        let draggable, mockElement;
        
        beforeEach(() => {
            // Create real DOM element for native component
            mockElement = document.createElement('div');
            mockElement.className = 'cropper-draggable';
            document.body.appendChild(mockElement);
            draggable = new CropperDraggable(mockElement, { shiftWheel: true });
        });
        
        afterEach(() => {
            draggable?.destroy();
            if (mockElement && mockElement.parentNode) {
                mockElement.parentNode.removeChild(mockElement);
            }
        });
        
        it('should initialize correctly', () => {
            draggable.initialize(mockCropModel, mockRootEl, mockMovingClassManager);
            
            expect(draggable.hasDragged).toBe(false);
        });
        
        it('should handle options correctly', () => {
            expect(draggable.shiftWheel).toBe(true);
        });
        
        it('should cleanup on destroy', () => {
            draggable.initialize(mockCropModel, mockRootEl, mockMovingClassManager);
            draggable.destroy();
            
            expect(draggable.hasDragged).toBe(false);
        });

        it('should handle mouse drag sequence and track drag state', () => {
            vi.useFakeTimers();
            
            draggable.initialize(mockCropModel, mockRootEl, mockMovingClassManager);
            
            // Initially hasDragged should be false
            expect(draggable.hasDragged).toBe(false);
            
            // Simulate mousedown
            const mousedownEvent = new MouseEvent('mousedown', { clientX: 100, clientY: 50 });
            mockElement.dispatchEvent(mousedownEvent);
            
            expect(mockCropModel.getContainerLeft).toHaveBeenCalled();
            expect(mockCropModel.getContainerTop).toHaveBeenCalled();
            expect(mockRootEl.focus).toHaveBeenCalled();
            expect(mockMovingClassManager.addMovingClass).toHaveBeenCalledWith('drag');
            
            // Simulate mousemove (significant movement)
            const mousemoveEvent = new MouseEvent('mousemove', { buttons: 1, clientX: 150, clientY: 80 });
            document.dispatchEvent(mousemoveEvent);
            
            expect(mockCropModel.updateCropContainerPanZoom).toHaveBeenCalled();
            // After significant movement, hasDragged should be true
            expect(draggable.hasDragged).toBe(true);
            
            // Simulate mouseup
            const mouseupEvent = new MouseEvent('mouseup', { clientX: 150, clientY: 80 });
            document.dispatchEvent(mouseupEvent);
            
            expect(mockMovingClassManager.removeMovingClass).toHaveBeenCalled();
            
            // Advance timers to trigger the setTimeout that resets hasDragged
            vi.advanceTimersByTime(100);
            expect(draggable.hasDragged).toBe(false);
            
            vi.useRealTimers();
        });

        it.each(['touchend', 'touchcancel'])('continues panning after %s for another finger', release => {
            draggable.initialize(mockCropModel, mockRootEl, mockMovingClassManager);
            const first = { identifier: 0, clientX: 20, clientY: 30 };
            const second = { identifier: 1, clientX: 300, clientY: 400 };
            const moved = { ...first, clientX: 35, clientY: 40 };
            const update = mockCropModel.updateCropContainerPanZoom;

            dispatchTouch(mockElement, 'touchstart', [first], [first]);
            dispatchTouch(mockElement, 'touchstart', [second], [second, first]);
            dispatchTouch(document, 'touchmove', [second], [second, first]);
            expect(update).not.toHaveBeenCalled();
            dispatchTouch(document, 'touchmove', [first], [second, first]);
            expect(update).toHaveBeenLastCalledWith(100, 50);
            dispatchTouch(document, release, [second], [first]);
            dispatchTouch(document, 'touchmove', [moved], [moved]);
            expect(update).toHaveBeenLastCalledWith(115, 60);
            expect(mockMovingClassManager.removeMovingClass).not.toHaveBeenCalled();

            dispatchTouch(document, release, [moved], []);
            dispatchTouch(document, 'touchmove', [second], [second]);
            expect(update).toHaveBeenCalledTimes(2);
            expect(mockMovingClassManager.removeMovingClass).toHaveBeenCalledOnce();
        });

        it('should handle wheel zoom event', () => {
            
            // Create draggable WITHOUT shiftWheel requirement
            draggable.destroy();
            if (mockElement.parentNode) {
                mockElement.parentNode.removeChild(mockElement);
            }
            mockElement = document.createElement('div');
            document.body.appendChild(mockElement);
            draggable = new CropperDraggable(mockElement, { shiftWheel: false });
            draggable.initialize(mockCropModel, mockRootEl, mockMovingClassManager);
            
            // Test wheel zoom in
            const wheelEvent = new WheelEvent('wheel', { 
                deltaY: -100, 
                offsetX: 200, 
                offsetY: 150 
            });
            mockElement.dispatchEvent(wheelEvent);
            
            expect(mockRootEl.focus).toHaveBeenCalled();
            expect(mockMovingClassManager.addMovingClass).toHaveBeenCalledWith('wheel');
            expect(mockMovingClassManager.setAutoRemoveTimeout).toHaveBeenCalledWith(500);
            expect(mockCropModel.getScaledImageSize).toHaveBeenCalled();
            expect(mockCropModel.updateScale).toHaveBeenCalled();
        });

        it('should respect shiftWheel option', () => {
            draggable.initialize(mockCropModel, mockRootEl, mockMovingClassManager);
            
            // Test wheel without shift key when shiftWheel is true
            const wheelEventNoShift = new WheelEvent('wheel', { 
                deltaY: -100, 
                offsetX: 200, 
                offsetY: 150,
                shiftKey: false 
            });
            mockElement.dispatchEvent(wheelEventNoShift);
            
            // Should not handle because shiftWheel is true but no shift pressed
            expect(mockCropModel.updateScale).not.toHaveBeenCalled();
        });

        it('should handle dblclick for smart auto-resize', () => {
            draggable.initialize(mockCropModel, mockRootEl, mockMovingClassManager);
            
            const dblClickEvent = new MouseEvent('dblclick');
            mockElement.dispatchEvent(dblClickEvent);
            
            expect(mockCropModel.updateSmartAutoResize).toHaveBeenCalled();
        });

        it('should handle click without drag', () => {
            draggable.initialize(mockCropModel, mockRootEl, mockMovingClassManager);
            
            // Click without drag (hasDragged should be false)
            draggable.hasDragged = false;
            const clickEvent = new MouseEvent('click');
            mockElement.dispatchEvent(clickEvent);
            
            expect(mockRootEl.focus).toHaveBeenCalled();
            expect(mockMovingClassManager.toggleMovingClass).toHaveBeenCalledWith('click');
        });

        it('should ignore click after drag', () => {
            draggable.initialize(mockCropModel, mockRootEl, mockMovingClassManager);
            
            // Click after drag (hasDragged should be true)
            draggable.hasDragged = true;
            const clickEvent = new MouseEvent('click');
            mockElement.dispatchEvent(clickEvent);
            
            expect(mockMovingClassManager.toggleMovingClass).not.toHaveBeenCalled();
        });

        it('should handle wheel zoom with shift key when shiftWheel is enabled', () => {
            draggable.initialize(mockCropModel, mockRootEl, mockMovingClassManager);
            
            // Test wheel WITH shift key when shiftWheel is true
            const wheelEventWithShift = new WheelEvent('wheel', { 
                deltaY: -100, 
                offsetX: 200, 
                offsetY: 150,
                shiftKey: true 
            });
            mockElement.dispatchEvent(wheelEventWithShift);
            
            expect(mockCropModel.updateScale).toHaveBeenCalled();
        });

        it('should handle wheel zoom out', () => {
            
            // Create draggable WITHOUT shiftWheel requirement
            draggable.destroy();
            if (mockElement.parentNode) {
                mockElement.parentNode.removeChild(mockElement);
            }
            mockElement = document.createElement('div');
            document.body.appendChild(mockElement);
            draggable = new CropperDraggable(mockElement, { shiftWheel: false });
            draggable.initialize(mockCropModel, mockRootEl, mockMovingClassManager);
            
            // Test wheel zoom out (positive delta)
            const wheelEvent = new WheelEvent('wheel', { 
                deltaY: 100, 
                offsetX: 200, 
                offsetY: 150 
            });
            mockElement.dispatchEvent(wheelEvent);
            
            expect(mockCropModel.updateScale).toHaveBeenCalled();
        });

        it('should handle wheel event with zero delta', () => {
            
            draggable.destroy();
            if (mockElement.parentNode) {
                mockElement.parentNode.removeChild(mockElement);
            }
            mockElement = document.createElement('div');
            document.body.appendChild(mockElement);
            draggable = new CropperDraggable(mockElement, { shiftWheel: false });
            draggable.initialize(mockCropModel, mockRootEl, mockMovingClassManager);
            
            // Test wheel with zero delta
            const wheelEvent = new WheelEvent('wheel', { 
                deltaY: 0, 
                offsetX: 200, 
                offsetY: 150 
            });
            mockElement.dispatchEvent(wheelEvent);
            
            expect(mockCropModel.updateScale).not.toHaveBeenCalled();
            expect(mockMovingClassManager.addMovingClass).not.toHaveBeenCalledWith('wheel');
        });




    });
    
    describe('CropperResizer', () => {
        let resizer, mockElement;
        
        beforeEach(() => {
            // Create real DOM element for native component
            mockElement = document.createElement('div');
            mockElement.className = 'cropper-frame';
            mockElement.style.height = '200px';
            document.body.appendChild(mockElement);
            resizer = new CropperResizer(mockElement);
        });
        
        afterEach(() => {
            resizer?.destroy();
            if (mockElement && mockElement.parentNode) {
                mockElement.parentNode.removeChild(mockElement);
            }
        });
        
        it('should initialize correctly', () => {
            resizer.initialize(mockCropModel, mockRootEl, mockMovingClassManager, mockWidget);
            
            expect(resizer.handleElement).toBeTruthy();
            expect(resizer.handleElement.className).toContain('clip-handle');
            expect(mockElement.contains(resizer.handleElement)).toBe(true);
        });
        
        it('should cleanup on destroy', () => {
            resizer.initialize(mockCropModel, mockRootEl, mockMovingClassManager);
            resizer.destroy();
            
            expect(resizer.handleElement).toBe(null);
        });

        it('should handle basic resize initialization', () => {
            resizer.initialize(mockCropModel, mockRootEl, mockMovingClassManager, mockWidget);
            
            // Simulate mousedown on handle
            const mousedownEvent = new MouseEvent('mousedown', { clientX: 100, clientY: 200 });
            resizer.handleElement.dispatchEvent(mousedownEvent);
            
            expect(mockRootEl.focus).toHaveBeenCalled();
            expect(mockMovingClassManager.addMovingClass).toHaveBeenCalledWith('handle');
            expect(mockCropModel.getContainerTop).toHaveBeenCalled();
            expect(mockCropModel.getCurrentComputedMethod).toHaveBeenCalled();
            expect(mockCropModel.getScaledImageSize).toHaveBeenCalled();
        });

        it('should handle dblclick for auto-resize', () => {
            resizer.initialize(mockCropModel, mockRootEl, mockMovingClassManager);
            
            const dblclickEvent = new MouseEvent('dblclick');
            resizer.handleElement.dispatchEvent(dblclickEvent);
            
            expect(mockCropModel.updateCropHeight).toHaveBeenCalledWith(mockCropModel.getScaledImageSize().height);
        });






    });

    describe('EventCoords', () => {
        it('should extract coordinates from mouse events', () => {
            const mouseEvent = {
                clientX: 150,
                clientY: 200,
                type: 'mousedown'
            };
            
            const coords = getEventCoords(mouseEvent);
            expect(coords).toEqual({ x: 150, y: 200 });
        });

        it('should extract coordinates from touch events', () => {
            const touchEvent = {
                touches: [{ clientX: 100, clientY: 150 }],
                type: 'touchstart'
            };
            
            const coords = getEventCoords(touchEvent);
            expect(coords).toEqual({ x: 100, y: 150 });
        });

        it('should handle touch events with multiple touches', () => {
            const touchEvent = {
                touches: [
                    { clientX: 100, clientY: 150 },
                    { clientX: 200, clientY: 250 }
                ],
                type: 'touchmove'
            };
            
            // Should return first touch coordinates
            const coords = getEventCoords(touchEvent);
            expect(coords).toEqual({ x: 100, y: 150 });
        });

        it('should handle empty touch events', () => {
            const touchEvent = {
                touches: [],
                type: 'touchend'
            };
            
            const coords = getEventCoords(touchEvent);
            expect(coords).toEqual({ x: 0, y: 0 });
        });

        it('should extract coordinates from originalEvent for mouse events', () => {
            const mouseEvent = {
                originalEvent: {
                    clientX: 300,
                    clientY: 400
                },
                type: 'mousedown'
            };
            
            const coords = getEventCoords(mouseEvent);
            expect(coords).toEqual({ x: 300, y: 400 });
        });

        it('should prioritize direct properties over originalEvent for mouse events', () => {
            const mouseEvent = {
                clientX: 150,
                clientY: 200,
                originalEvent: {
                    clientX: 300,
                    clientY: 400
                },
                type: 'mousedown'
            };
            
            const coords = getEventCoords(mouseEvent);
            expect(coords).toEqual({ x: 150, y: 200 });
        });

        it('should extract coordinates from originalEvent.touches for touch events', () => {
            const touchEvent = {
                originalEvent: {
                    touches: [{ clientX: 250, clientY: 350 }]
                },
                type: 'touchstart'
            };
            
            const coords = getEventCoords(touchEvent);
            expect(coords).toEqual({ x: 250, y: 350 });
        });

        it('should prioritize originalEvent.touches over touches for touch events', () => {
            const touchEvent = {
                touches: [{ clientX: 100, clientY: 150 }],
                originalEvent: {
                    touches: [{ clientX: 250, clientY: 350 }]
                },
                type: 'touchstart'
            };
            
            const coords = getEventCoords(touchEvent);
            expect(coords).toEqual({ x: 250, y: 350 });
        });

        it('should handle mouse events without clientX/clientY', () => {
            const mouseEvent = {
                type: 'mousedown'
                // no clientX/clientY properties
            };
            
            const coords = getEventCoords(mouseEvent);
            expect(coords).toEqual({ x: 0, y: 0 });
        });

        it('should handle events without type property', () => {
            const event = {
                clientX: 150,
                clientY: 200
                // no type property
            };
            
            const coords = getEventCoords(event);
            expect(coords).toEqual({ x: 150, y: 200 });
        });

        it('should handle touch events with null touches arrays', () => {
            const touchEvent = {
                touches: null,
                originalEvent: {
                    touches: null
                },
                type: 'touchstart'
            };
            
            const coords = getEventCoords(touchEvent);
            expect(coords).toEqual({ x: 0, y: 0 });
        });

        it('should handle touch events where originalEvent is null', () => {
            const touchEvent = {
                originalEvent: null,
                type: 'touchstart'
            };
            
            const coords = getEventCoords(touchEvent);
            expect(coords).toEqual({ x: 0, y: 0 });
        });
    });
});