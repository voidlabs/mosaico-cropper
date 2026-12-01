import { isHTMLElement } from '../utils/MinimalDomUtils.js';
import type { CropperOptions, CropperWidget, CropperInstance, ZoomState, CropMethod, Size, UrlAdapter, CropperUIFactory } from '../../types.js';
// Importa le nuove funzioni di gestione URL
import { urlAdapterFromSrc, urlAdapterToSrc } from '../utils/UrlHandler.js';
// Importa il modello di cropping
import { CropModel } from '../CropModel.js';
// Importa utility per preload immagini
import { ImagePreloader } from '../utils/ImagePreloader.js';
// Importa il gestore per le classi di movimento
import { MovingClassManager } from '../utils/MovingClassManager.js';
// Importa i componenti consolidati per il cropper
import type { InteractionState } from '../components/CropperComponent.js';
import { CropperDraggable } from '../components/CropperDraggable.js';
import { CropperResizer } from '../components/CropperResizer.js';
// Importa template e helper ottimizzati
import { CROPPER_TEMPLATE, createElementFromTemplate } from '../templates/CropperTemplate.js';

const containerUsers = new WeakMap<Element, { count: number; addedClass: boolean }>();

function retainContainer(container: Element) {
    let users = containerUsers.get(container);
    if (!users) {
        users = { count: 0, addedClass: !container.classList.contains('cropper-cropping') };
        containerUsers.set(container, users);
        if (users.addedClass) container.classList.add('cropper-cropping');
    }
    users.count++;
    return () => {
        if (--users.count === 0) {
            if (users.addedClass) container.classList.remove('cropper-cropping');
            containerUsers.delete(container);
        }
    };
}

// The main function is now exported and no longer requires jQuery
export function mosaicoCropper(imgEl: HTMLImageElement, options: CropperOptions = {}, widget: CropperWidget | null = null, uiFactory?: CropperUIFactory): CropperInstance | null {
    return prepareCropper(imgEl, options, widget, uiFactory)();
}

/** Resolve configuration and build the detached surface before replacing a live editor. */
export function prepareCropper(imgEl: HTMLImageElement, options: CropperOptions, widget: CropperWidget | null, uiFactory?: CropperUIFactory): () => CropperInstance | null {
    // Validate input element
    if (!isHTMLElement(imgEl)) {
        console.error('mosaicoCropper requires a valid HTMLElement as first parameter');
        return () => null;
    }
    
    const ownerDocument = imgEl.ownerDocument;
    const view = ownerDocument.defaultView ?? window;

    // Default mosaico URL adapter configuration
    let prefixPattern = '(?:https?://[^/]*)?/img';
    if (options.urlAdapter === undefined && options.urlPrefix !== undefined) {
        // Resolve exactly as the browser does when it sets img.src, including a query-only URL.
        const endpoint = new URL(options.urlPrefix + '?method=', imgEl.baseURI).href.split('?')[0];
        const literal = endpoint.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        prefixPattern = '(?:' + literal + '|' + prefixPattern + ')';
    }
    const defaultMosaicoAdapter: UrlAdapter = {
        defaultPrefix: '/img',
        fromSrc: {
            urlPrefix: prefixPattern,
        },
        toSrc: {
            resize: "{urlPrefix}?method=resize&params={width}&url={encodedUrlOriginal}",
            cover: "{urlPrefix}?method=cover&params={width},{height}&url={encodedUrlOriginal}",
            cropresize: "{urlPrefix}?method=cropresize&params={cropWidth},{cropHeight},{cropX},{cropY},{width},{height}&url={encodedUrlOriginal}",
        }
    };

    // Set default options using modern spread syntax
    options = {
        urlAdapter: defaultMosaicoAdapter, // Default adapter
        autoClose: true,
        shiftWheel: false,
        maxScale: 2,
        toolbar: false,
        editable: true, // Default to editable mode
        editTrigger: 'button', // 'button', 'click', 'none'
        ...options
    };

    // HTML template now imported from separate template file

    /** GETTERS **/


    function getCropHeight() {
        return cropModel.getCropHeight();
    }

    function getScale() {
        return cropModel.getScale();
    }



    /** UTILITIES **/

    // Safety function to ensure cropModel is initialized before use
    function getCropModel() {
        if (disposing) throw new Error('MosaicoCropper has been destroyed.');
        if (!cropModel) {
            throw new Error('MosaicoCropper is not ready yet. The image is still loading.');
        }
        return cropModel;
    }

    function fit() {
        getCropModel().updateSmartAutoResize();
    }

    function getZoomState() {
        const model = getCropModel();
        return { scale: model.getScale(), minScale: model.getMinScale(), maxScale: model.getMaxScale() };
    }

    let ui: { destroy(): void } | undefined;
    const zoomListeners = new Set<(state: ZoomState) => void>();
    let zoomReady = false;
    let zoomPending = false;
    let lastZoomState: ZoomState;

    // Model events can describe intermediate steps of fit/resize. Publish only
    // the settled state, once per synchronous batch, before the next paint.
    function scheduleZoomChange() {
        if (!zoomReady || disposing || zoomPending) return;
        zoomPending = true;
        Promise.resolve().then(() => {
            zoomPending = false;
            if (disposing) return;
            const state = getZoomState();
            if ((Object.keys(state) as Array<keyof ZoomState>).every(key => state[key] === lastZoomState[key])) return;
            lastZoomState = { ...state };
            for (const listener of [...zoomListeners]) {
                if (disposing) break;
                if (!zoomListeners.has(listener)) continue;
                try { listener({ ...state }); }
                catch (error) { console.error('Error in cropper zoom listener:', error); }
            }
            if (!disposing && widget && typeof widget._trigger === 'function') {
                widget._trigger('zoomchange', null, state);
            }
        });
    }


    /** INITIALIZATION METHODS */

    let resizer: CropperResizer | undefined;
    let draggable: CropperDraggable | undefined;
    const interaction: InteractionState = { mode: options.editable ? 'idle' : 'view' };

    function initializeEditingComponents() {
        if (draggable) return;
        resizer = new CropperResizer(cropperFrameEl, interaction);
        resizer.initialize(cropModel, rootEl, movingClassManager, widget);
        draggable = new CropperDraggable(imageCropContainerEl, { shiftWheel: options.shiftWheel }, interaction);
        draggable.initialize(cropModel, rootEl, movingClassManager);
    }

    const clickToEdit = options.editable === false && options.editTrigger === 'click';
    let returnFocus: HTMLElement | null = null;
    let spacePressed = false;

    function enableEditing() {
        if (disposing) return;
        if (interaction.mode === 'view') {
            const active = ownerDocument.activeElement;
            if (clickToEdit) returnFocus = rootEl;
            else if (isHTMLElement(active) && active !== ownerDocument.body) returnFocus = active;
            interaction.mode = 'idle';
            spacePressed = false;
            if (clickToEdit) {
                rootEl.tabIndex = -1;
                rootEl.removeAttribute('role');
                rootEl.removeAttribute('aria-label');
            }
        }
        if (!cropModel) return;
        initializeEditingComponents();
        rootEl.classList.remove('mosaico-cropper--view-mode');
        if (zoomReady) rootEl.focus({ preventScroll: true });
    }

    function disableEditing(restoreFocus = false) {
        const trigger = restoreFocus && rootEl.contains(ownerDocument.activeElement) ? returnFocus : null;
        returnFocus = null;
        draggable?.cancelGesture();
        resizer?.cancelGesture();
        movingClassManager.removeMovingClass();
        movingClassManager.setClickSelected(false);
        interaction.mode = 'view';
        if (clickToEdit) {
            rootEl.tabIndex = 0;
            rootEl.setAttribute('role', 'button');
            const name = imgEl.getAttribute('aria-label') || imgEl.alt;
            rootEl.setAttribute('aria-label', name ? `Edit crop: ${name}` : 'Edit crop');
        }
        rootEl.classList.add('mosaico-cropper--view-mode');
        if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    }

    function initialize() {
        // Use native classList instead of jQuery addClass
        if (containerEl) releaseContainer = retainContainer(containerEl);

        if (options.autoClose !== false) {
            // Use native addEventListener instead of jQuery focusout
            rootEl.addEventListener('focusout', function(a) {
                // On ie11 we have to use the contains method to check for real "focusout" events.
                // Non chiudere se stiamo già salvando/chiudendo
                if ((a.relatedTarget == null || !rootEl.contains(a.relatedTarget as Node)) && !('delegatedTarget' in a) && !disposing && !pendingApply) {
                    if (options.editable === false) {
                        // In temporary edit mode, clicking out should save and return to view mode
                        disableEditing();
                    } else {
                        // In normal editable mode, clicking out disposes the cropper
                        updateAndDispose();
                    }
                }
            });
        }

        cropModel.initializeSizes();
        updateCropperMethod();
        
        if (options.editable) {
            initializeEditingComponents();
        } else {
            if (interaction.mode !== 'view') enableEditing();
            else disableEditing();

            switch (options.editTrigger) {
                case 'none':
                    rootEl.classList.add('mosaico-cropper--no-trigger');
                    break;
                case 'click':
                    rootEl.classList.add('mosaico-cropper--trigger-click');
                    rootEl.classList.add('mosaico-cropper--no-trigger'); // Also hide button
                    break;
                case 'button':
                default:
                    // Default behavior, do nothing extra
                    break;
            }
        }

        const display = view.getComputedStyle(imgEl).display;
        originalInlineDisplay = { value: imgEl.style.display, priority: imgEl.style.getPropertyPriority('display') };
        imgEl.style.setProperty('display', 'none', 'important');
        rootEl.style.display = display === 'inline' ? 'inline-block' : display;
        rootEl.classList.remove("cropper-hidden");

        if (interaction.mode !== 'view') rootEl.focus({ preventScroll: true });

        // Trigger ready event - backward compatibility with widget pattern
        lastZoomState = getZoomState();
        zoomReady = true;
        ui = uiFactory?.(rootEl, api, options);
        if (widget && typeof widget._trigger === 'function') {
            widget._trigger('cropperready');
        }
    }

    let lastMethod: CropMethod;

    function updateCropperMethod() {
        const ccsMethod = cropModel.getCurrentComputedMethod();
        // console.log("CURRENT METHOD", ccs.method);
        if (lastMethod !== ccsMethod) {
            // Use native classList instead of jQuery removeClass/addClass
            if (lastMethod) rootEl.classList.remove("cropper-method-"+lastMethod);
            lastMethod = ccsMethod;
            if (ccsMethod) rootEl.classList.add("cropper-method-"+ccsMethod);
        }
    }

    function changed(reason?: string) {
        if (pendingApply && (reason === 'scaleChanged' || reason === 'containerPositionChanged' || reason === 'cropSizeChanged')) {
            pendingApply(new view.DOMException('Crop changed during apply', 'AbortError'));
        }
        updateCropperMethod();
        // Use native classList instead of jQuery addClass
        rootEl.classList.add("cropper-has-changes");
    }

    // NOTA: _stringTemplate è stato spostato in url-adapters.js


    function getCurrentComputedSizes() {
        return cropModel.getCurrentComputedSizes();
    }

    function updateAndDispose() {
        if (pendingApply || disposing || !cropModel) return;
        pendingApply = failed;

        function failed(error: unknown) {
            if (disposing || pendingApply !== failed) return;
            rootEl.classList.remove('cropper-loading');
            rootEl.classList.add('cropper-has-changes');
            pendingApply = undefined;
            widget?._trigger('croperror', null, { error });
        }

        try {
            const crop = getCurrentComputedSizes();
            const url = urlAdapterToSrc(options.urlAdapter!, options, crop);
            if (disposing || pendingApply !== failed) return;
            widget?._trigger('crop', null, { url, crop });
            if (disposing || pendingApply !== failed) return;

            rootEl.classList.add('cropper-loading');
            rootEl.classList.remove('cropper-has-changes');
            ImagePreloader.preload(url, (_img, src) => {
                if (disposing || pendingApply !== failed) return;
                imgEl.setAttribute('src', src);
                imgEl.removeAttribute('srcset');
                for (let sibling = imgEl.previousElementSibling; imgEl.parentElement?.localName === 'picture' && sibling; sibling = sibling.previousElementSibling) {
                    if (sibling.localName === 'source') sibling.removeAttribute('srcset');
                }
                dispose();
            }, (_src, error) => failed(error), ownerDocument);
        } catch (error) {
            failed(error);
        }
    }

    function dispose(noCallback?: boolean) {
        if (disposing) return;
        else disposing = true;
        ui?.destroy();
        zoomListeners.clear();
        resizer?.destroy();
        draggable?.destroy();
        movingClassManager.destroy();
        releaseContainer?.();

        // Use native remove instead of jQuery
        if (rootEl.parentNode) {
            rootEl.parentNode.removeChild(rootEl);
        }

        if (loadingClassAdded && options.imgLoadingClass) {
            imgEl.classList.remove(options.imgLoadingClass);
        }

        if (originalInlineDisplay) {
            imgEl.style.setProperty('display', originalInlineDisplay.value, originalInlineDisplay.priority);
        }

        // Trigger destroy event - backward compatibility with widget pattern
        if (!noCallback && widget && typeof widget.destroy === 'function') {
            widget.destroy();
        }
    }

    // preloadImage function removed - now using ImagePreloader class


    // Create root element using optimized template function
    const rootEl = createElementFromTemplate(CROPPER_TEMPLATE, ownerDocument);
    
    // Inizializza il MovingClassManager
    const movingClassManager = new MovingClassManager(rootEl);

    const picture = imgEl.parentElement?.localName === 'picture' ? imgEl.parentElement : null;
    const responsive = !!(imgEl.srcset || picture?.querySelector('source[srcset]'));
    const configuredOptions = options;
    function resolveOriginal(src: string) {
        options = { ...configuredOptions };
        Object.assign(options, urlAdapterFromSrc(options.urlAdapter!, options, src));
        const original = options.urlOriginal || (options.urlPrefix || '') + (options.urlPostfix || '');
        // Legacy adapters can return an unqualified host followed by an image path.
        const hostAndPath = /^(?:localhost|(?:[a-z0-9-]+\.)+[a-z0-9-]+|\[[0-9a-f:]+\])(?::\d+)?\//i;
        return new URL(hostAndPath.test(original) ? 'http://' + original : original, imgEl.baseURI).href;
    }
    const waitingForCandidate = responsive && !imgEl.currentSrc && !imgEl.complete;
    const fullOriginalImgUrl = waitingForCandidate ? null : resolveOriginal((responsive && imgEl.currentSrc) || imgEl.src);
    const
        // Use native querySelector instead of jQuery find
        clippedEl = rootEl.querySelector<HTMLElement>(".clipped")!,
        cropperFrameEl = rootEl.querySelector<HTMLElement>(".cropper-frame")!,
        imageCropContainerEl = rootEl.querySelector<HTMLElement>(".outer-image-container")!;
    let originalInlineDisplay: { value: string; priority: string } | undefined;

    if (clickToEdit) {
        // Check the mode before a toolbar click can finish editing and bubble back up.
        rootEl.addEventListener('click', () => {
            if (interaction.mode === 'view') enableEditing();
        }, true);
        rootEl.addEventListener('keydown', event => {
            if (interaction.mode !== 'view' || event.target !== rootEl || event.defaultPrevented || event.isComposing) return;
            if (event.key === ' ') {
                event.preventDefault();
                if (!event.repeat) spacePressed = true;
            } else if (event.key === 'Enter' && !event.repeat) {
                event.preventDefault();
                enableEditing();
            }
        });
        rootEl.addEventListener('keyup', event => {
            if (spacePressed && event.key === ' ' && event.target === rootEl) {
                event.preventDefault();
                enableEditing();
            }
        });
        rootEl.addEventListener('blur', () => { spacePressed = false; });
    }

    if (options.editable === false) {
        rootEl.addEventListener('keydown', event => {
            if (event.key === 'Escape' && interaction.mode !== 'view' && !event.defaultPrevented && !event.isComposing) {
                event.preventDefault();
                event.stopPropagation();
                disableEditing(true);
            }
        });
    }

    let disposing = false;
    let pendingApply: ((error: unknown) => void) | undefined;
    let loadingClassAdded = false;
    
    let originalImageSize: Size;


    let releaseContainer: (() => void) | undefined;
    let containerEl: Element | null = null;
    if (typeof options.containerSelector !== 'undefined') {
        // Use native querySelector instead of jQuery
        containerEl = imgEl.closest(options.containerSelector) ?? ownerDocument.querySelector(options.containerSelector);
    }

    // CropModel will be initialized later with complete data
    let cropModel: CropModel;

    function scale(): number;
    function scale(value: number): CropperInstance;
    function scale(value?: number): number | CropperInstance {
        if (value === undefined) return getCropModel().getScale();
        getCropModel().updateScale(value);
        return api;
    }
    const api: CropperInstance = {
        scale,
        fit: fit,
        onZoomChange(listener) {
            if (disposing) return () => {};
            zoomListeners.add(listener);
            return () => { zoomListeners.delete(listener); };
        },
        finishEdit: function() { if (options.editable === false) disableEditing(true); },
        getZoomState: getZoomState,
        getScale: function() { return getCropModel().getScale(); },
        updateScale: function(value: number, xp?: number, yp?: number) { return getCropModel().updateScale(value, xp, yp); },
        getCropHeight: function() { return getCropModel().getCropHeight(); },
        updateCropHeight: function(value: number) { return getCropModel().updateCropHeight(value); },
        dispose: dispose,
        finalizeCrop: function() { updateAndDispose(); },
        startEdit: function() {
            if (options.editable === false) {
                enableEditing();
            }
        },
    };

    function originalLoadFailed(url: string, error: unknown) {
        // Even a synchronous loader must let the factory finish registering the widget first.
        setTimeout(() => {
            if (disposing) return;
            try {
                widget?._trigger('loaderror', null, { url, error });
            } finally {
                dispose();
            }
        });
    }

    function originalLoaded(img: HTMLImageElement, src: string) {
        if (disposing) return;
        // Use native querySelectorAll and forEach instead of jQuery find and attr
        const originalSrcElements = rootEl.querySelectorAll('.original-src');
        originalSrcElements.forEach(element => {
            element.setAttribute('src', src);
        });
        originalImageSize = {
            width: img.naturalWidth,
            height: img.naturalHeight
        };
        
        if (!(img.naturalWidth > 0 && img.naturalHeight > 0)) {
            originalLoadFailed(src, new Error('Original image has no intrinsic dimensions'));
            return;
        }

        const aspect = img.naturalWidth / img.naturalHeight;
        const width = imgEl.width || (imgEl.height ? imgEl.height * aspect : Number(options.width) || img.naturalWidth);
        const height = imgEl.height || width / aspect;
        if (!options.width) {
            options.width = width;
            options.height ??= height;
        }
        options.ppp = options.width / width;
        const heightRatio = options.height ? options.height / height : options.ppp;
        if (Math.abs(options.ppp / heightRatio - 1) > 0.01) {
            console.error('Unexpected aspect ratio: ', options.width, options.height, width, height, options.ppp, heightRatio);
        }

        // Initialize the CropModel with complete data
        cropModel = new CropModel(options, originalImageSize);

        // Setup event handlers
        cropModel.on('scaleChanged', function(data) {
            scheduleZoomChange();
            // Use native style manipulation instead of jQuery css()
            const newWidth = data.scaledSize.width + "px";
            const newHeight = data.scaledSize.height + "px";
            
            clippedEl.style.width = newWidth;
            clippedEl.style.height = newHeight;
            imageCropContainerEl.style.width = newWidth;
            imageCropContainerEl.style.height = newHeight;
            
            changed("scaleChanged");
        });
        cropModel.on('containerPositionChanged', function(data) {
            // Use native style manipulation instead of jQuery css()
            const newLeft = data.left + "px";
            const newTop = data.top + "px";
            
            imageCropContainerEl.style.left = newLeft;
            imageCropContainerEl.style.top = newTop;
            clippedEl.style.left = newLeft;
            clippedEl.style.top = newTop;
            changed("containerPositionChanged");
        });
        cropModel.on('cropSizeChanged', function(data) {
            // Use native style manipulation instead of jQuery css()
            cropperFrameEl.style.height = data.height + "px";
            cropperFrameEl.style.width = data.width + "px";
            
            if (data.width !== undefined) {
                rootEl.style.width = data.width + "px";
            }
            changed("cropSizeChanged");
        });
        cropModel.on('minScaleChanged', function(data) {
            scheduleZoomChange();
            changed("minScaleChanged");
        });
        cropModel.on('modelUpdated', function(data) {
            changed(data.reason);
        });
        
        // initialize.call(thisVar);
        initialize();
    }

    if (options.imgLoadingClass && /[\t\n\f\r ]/.test(options.imgLoadingClass)) {
        throw new TypeError('imgLoadingClass must be a single CSS class');
    }

    return () => {
        try {
            const anchor = picture ?? imgEl;
            anchor.parentNode!.insertBefore(rootEl, anchor);
            if (options.imgLoadingClass && !imgEl.classList.contains(options.imgLoadingClass)) {
                imgEl.classList.add(options.imgLoadingClass);
                loadingClassAdded = true;
            }
            const preload = (url: string) => ImagePreloader.preload(url, originalLoaded, (_src, error) => originalLoadFailed(url, error), ownerDocument);
            if (fullOriginalImgUrl === null) {
                imgEl.decode().then(() => {
                    if (!disposing) preload(resolveOriginal(imgEl.currentSrc || imgEl.src));
                }).catch(error => originalLoadFailed(imgEl.currentSrc || imgEl.src, error));
            } else {
                preload(fullOriginalImgUrl);
            }
        } catch (error) {
            dispose(true);
            throw error;
        }

        return api;
    };
}
