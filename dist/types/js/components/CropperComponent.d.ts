import type { MovingClassManager } from '../utils/MovingClassManager.js';
type Gesture = 'drag' | 'handle';
export interface InteractionState {
    mode: 'view' | 'idle' | Gesture;
}
export declare class CropperComponent {
    protected readonly element: HTMLElement;
    protected readonly interaction: InteractionState;
    private removers;
    private endGesture?;
    constructor(element: HTMLElement, componentName: string, interaction?: InteractionState);
    getEventCoords(input: Event): {
        x: number;
        y: number;
    };
    protected listen(target: EventTarget, type: string, handler: EventListener): void;
    protected bindGesture(target: HTMLElement, gesture: Gesture, moving: MovingClassManager, start: EventListener, move: (event: Event, dx: number, dy: number) => void, end?: () => void): void;
    cancelGesture(): void;
    destroy(): void;
}
export {};
