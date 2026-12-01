import { isHTMLElement } from '../utils/MinimalDomUtils.js';
export class CropperComponent {
    private removers: Array<() => void> = [];
    private endGesture?: () => void;

    constructor(protected readonly element: HTMLElement, componentName: string) {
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
        target.addEventListener(type, handler);
        this.removers.push(() => target.removeEventListener(type, handler));
    }

    protected bindGesture(target: HTMLElement, start: EventListener, move: EventListener, end: () => void) {
        const doc = target.ownerDocument;
        const begin = (event: Event) => {
            if (this.endGesture) return;
            const touch = event.type === 'touchstart';
            const moveType = touch ? 'touchmove' : 'mousemove';
            const endType = touch ? 'touchend' : 'mouseup';
            const finish = (event?: Event) => {
                doc.removeEventListener(moveType, move);
                doc.removeEventListener(endType, finish);
                if (touch) doc.removeEventListener('touchcancel', finish);
                this.endGesture = undefined;
                if (event?.cancelable) event.preventDefault();
                end();
            };

            this.endGesture = finish;
            doc.addEventListener(moveType, move, { passive: false });
            doc.addEventListener(endType, finish);
            if (touch) doc.addEventListener('touchcancel', finish);
            start(event);
        };
        this.listen(target, 'mousedown', begin);
        this.listen(target, 'touchstart', begin);
    }

    destroy() {
        this.endGesture?.();
        for (const remove of this.removers) remove();
        this.removers = [];
    }
}
