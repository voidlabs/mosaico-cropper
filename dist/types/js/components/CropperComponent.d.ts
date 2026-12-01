export declare class CropperComponent {
    protected readonly element: HTMLElement;
    private removers;
    private endGesture?;
    constructor(element: HTMLElement, componentName: string);
    getEventCoords(input: Event): {
        x: number;
        y: number;
    };
    protected listen(target: EventTarget, type: string, handler: EventListener): void;
    protected bindGesture(target: HTMLElement, start: EventListener, move: (event: Event, dx: number, dy: number) => void, end: () => void): void;
    cancelGesture(): void;
    destroy(): void;
}
