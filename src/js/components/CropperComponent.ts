import { isHTMLElement } from '../utils/MinimalDomUtils.js';
import type { MovingClassManager } from '../utils/MovingClassManager.js';

type Gesture = 'drag' | 'handle';
export interface InteractionState {
    mode: 'view' | 'idle' | Gesture;
}

export class CropperComponent {
    private removers: Array<() => void> = [];
    private endGesture?: () => void;

    constructor(protected readonly element: HTMLElement, componentName: string,
                protected readonly interaction: InteractionState = { mode: 'idle' }) {
        if (!isHTMLElement(element)) throw new Error(componentName + ' requires a valid HTMLElement');
    }

    getEventCoords(input: Event) {
        const event = input as Event & Partial<MouseEvent & TouchEvent> & { originalEvent?: Partial<MouseEvent & TouchEvent> };
        if (event.type?.indexOf('touch') === 0) {
            const touch = event.originalEvent?.touches?.[0] || event.touches?.[0];
            return touch ? { x: touch.clientX, y: touch.clientY } : { x: 0, y: 0 };
        }
        return { 
            x: event.clientX || event.originalEvent?.clientX || 0,
            y: event.clientY || event.originalEvent?.clientY || 0
        };
    }
    
    protected listen(target: EventTarget, type: string, handler: EventListener) {
        const guarded: EventListener = event => {
            const { mode } = this.interaction;
            if (mode === 'idle' || (type === 'wheel' && mode !== 'view')) handler(event);
        };
        target.addEventListener(type, guarded);
        this.removers.push(() => target.removeEventListener(type, guarded));
    }

    protected bindGesture(target: HTMLElement, gesture: Gesture, moving: MovingClassManager,
                          start: EventListener, move: (event: Event, dx: number, dy: number) => void, end?: () => void) {
        const doc = target.ownerDocument;
        const begin = (event: Event) => {
            const touch = event.type === 'touchstart';
            if (!touch && (event as MouseEvent).button !== 0) return;
            const moveType = touch ? 'touchmove' : 'mousemove';
            const endType = touch ? 'touchend' : 'mouseup';
            const finger = touch ? (event as TouchEvent).changedTouches[0] : undefined;
            if (touch && !finger) return;
            const origin = finger ? { x: finger.clientX, y: finger.clientY } : this.getEventCoords(event);
            const changedFinger = (event: Event) => Array.from((event as TouchEvent).changedTouches)
                .find(contact => contact.identifier === finger?.identifier);
            // Snapshot the component border box before dragging moves it or resizing changes its height.
            const bounds = this.element.getBoundingClientRect();
            const localX = bounds.width && this.element.offsetWidth ? this.element.offsetWidth / bounds.width : 1;
            const localY = bounds.height && this.element.offsetHeight ? this.element.offsetHeight / bounds.height : 1;
            const cancel = () => finish();
            const onMove = (event: Event) => {
                if (!touch && ((event as MouseEvent).buttons & 1) === 0) {
                    cancel();
                    return;
                }
                const contact = finger && changedFinger(event);
                if (finger && !contact) return;
                const point = contact ? { x: contact.clientX, y: contact.clientY } : this.getEventCoords(event);
                move(event, (point.x - origin.x) * localX, (point.y - origin.y) * localY);
            };
            const finish = (event?: Event) => {
                if (event && finger && !changedFinger(event)) return;
                if (event && !touch && (event as MouseEvent).button !== 0) return;
                doc.removeEventListener(moveType, onMove);
                doc.removeEventListener(endType, finish);
                if (touch) doc.removeEventListener('touchcancel', finish);
                else doc.defaultView?.removeEventListener('blur', cancel);
                this.endGesture = undefined;
                if (event?.cancelable) event.preventDefault();
                this.interaction.mode = 'idle';
                moving.removeMovingClass();
                end?.();
            };

            this.interaction.mode = gesture;
            this.endGesture = finish;
            if (moving.isMoving) moving.removeMovingClass();
            moving.addMovingClass(gesture);
            doc.addEventListener(moveType, onMove, { passive: false });
            doc.addEventListener(endType, finish);
            if (touch) doc.addEventListener('touchcancel', finish);
            else doc.defaultView?.addEventListener('blur', cancel);
            start(event);
        };
        this.listen(target, 'mousedown', begin);
        this.listen(target, 'touchstart', begin);
    }

    cancelGesture() {
        this.endGesture?.();
    }

    destroy() {
        this.cancelGesture();
        for (const remove of this.removers) remove();
        this.removers = [];
    }
}
