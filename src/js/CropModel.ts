import type { CropperOptions, Size, Position, CropMethod, CropResult } from '../types.js';
interface ModelEvents { scaleChanged: { scale: number; scaledSize: Size }; minScaleChanged: { minScale: number }; cropSizeChanged: Size; containerPositionChanged: Position; modelUpdated: { reason: string } }
/**
 * CropModel - Gestisce lo stato del modello di cropping separato dalla UI
 */
// Round the extent independently of the position so panning only translates the crop.
function sourceInterval(offset: number, length: number, resized: number, original: number,
                        extent = Math.max(1, Math.min(original, Math.round(length * original / resized)))) {
    const travel = resized - length;
    const start = travel > 0 ? Math.round(offset / travel * (original - extent)) : 0;
    return { start, length: extent };
}

export class CropModel {
    private restoredScale = 0;
    private restoredCrop?: Pick<CropResult, 'cropX' | 'cropY' | 'cropWidth' | 'cropHeight'>;
    state: { container: Position; crop: Size; scale: number; minScale: number };
    originalImageSize: Size;
    options: CropperOptions;
    processedOptions: CropperOptions;
    listeners: { [K in keyof ModelEvents]?: Array<(data: ModelEvents[K]) => void> };
    constructor(options: CropperOptions = {}, originalImageSize: Size) {
        if (!originalImageSize) {
            throw new Error('CropModel requires originalImageSize parameter');
        }
        
        this.state = {
            container: { left: 0, top: 0 },
            crop: { width: 0, height: 0 },
            scale: 1,
            minScale: 0
        };
        this.originalImageSize = originalImageSize;
        this.options = options;
        this.listeners = {};
        
        // Processed options - valori calcolati/modificati separati dalle options originali
        this.processedOptions = {
            width: options.width,
            height: options.height,
            resizeWidth: options.resizeWidth,
            resizeHeight: options.resizeHeight,
            offsetX: options.offsetX,
            offsetY: options.offsetY,
            cropX: options.cropX,
            cropY: options.cropY,
            cropWidth: options.cropWidth,
            cropHeight: options.cropHeight
        };
    }

    /** EVENT SYSTEM **/
    
    on<K extends keyof ModelEvents>(event: K, callback: (data: ModelEvents[K]) => void) {
        if (!this.listeners[event]) {
            this.listeners[event] = [];
        }
        this.listeners[event].push(callback);
    }

    emit<K extends keyof ModelEvents>(event: K, data: ModelEvents[K]) {
        if (this.listeners[event]) {
            this.listeners[event].forEach(callback => callback(data));
        }
    }

    /** GETTERS **/

    getCropHeight() {
        return this.state.crop.height;
    }

    getCropWidth() {
        return this.state.crop.width;
    }

    getScale() {
        return this.state.scale;
    }

    getMinScale() {
        return this.state.minScale;
    }

    getMaxScale() {
        return Math.max(this.restoredScale, this.state.minScale, this.options.maxScale ?? 2);
    }

    getContainerLeft() {
        return this.state.container.left;
    }

    getContainerTop() {
        return this.state.container.top;
    }

    getContainerPosition() {
        return {
            left: this.state.container.left,
            top: this.state.container.top
        };
    }

    getCropDimensions() {
        return {
            width: this.state.crop.width,
            height: this.state.crop.height
        };
    }

    getScaledImageSize(scale?: number) {
        return {
            width: Math.round(this.originalImageSize.width * (scale || this.state.scale)),
            height: Math.round(this.originalImageSize.height * (scale || this.state.scale))
        };
    }

    /** UTILITIES **/

    checkRange(value: number, min: number, max: number) {
        if (value < min) return min;
        if (value > max) return max;
        return value;
    }

    /** PURE CALCULATIONS **/

    getCurrentComputedMethod({ width, height } = this.getScaledImageSize()): CropMethod {
        if (this.restoredCrop) return 'cropresize';
        const { left, top } = this.state.container;
        const right = width - this.state.crop.width + left;
        const bottom = height - this.state.crop.height + top;
        if (Math.abs(-left - right) <= 1 && Math.abs(-top - bottom) <= 1 && (left === 0 || top === 0)) {
            if (left === 0 && top === 0) return this.state.scale === 1 ? 'original' : 'resize';
            return 'cover';
        }
        return this.processedOptions.resizeWidth !== undefined ? 'resizecrop' : 'cropresize';
    }

    getCurrentComputedSizes() {
        const scaledSize = this.getScaledImageSize();

        const width = scaledSize.width,
            height = scaledSize.height,
            scale = this.state.scale;

        const l = -this.state.container.left,
            t = -this.state.container.top;

        // TODO should get this from an option, but maybe not the way 
        let ppp = 1;
        if (typeof this.options.ppp !== 'undefined') ppp = this.options.ppp;
        // TODO we should support non integer ppps too.
        if (ppp * scale > 1) ppp = Math.ceil(1 / scale);

        const crop = this.restoredCrop ?? this.sourceCrop(l, t, scaledSize);
        const res: CropResult = {
            method: this.getCurrentComputedMethod(scaledSize),
            resizeWidth: Math.round(width * ppp),
            resizeHeight: Math.round(height * ppp),
            offsetX: Math.round(Math.max(0, -this.state.container.left) * ppp),
            offsetY: Math.round(Math.max(0, -this.state.container.top) * ppp),
            ...crop,
            cropX2: crop.cropX + crop.cropWidth,
            cropY2: crop.cropY + crop.cropHeight,
            width: Math.round(this.state.crop.width * ppp),
            height: Math.round(this.state.crop.height * ppp),
            _scale: scale
        };

        return res;
    }

    private sourceCrop(left: number, top: number, scaled: Size) {
        const x = sourceInterval(left, this.state.crop.width, scaled.width, this.originalImageSize.width);
        const y = sourceInterval(top, this.state.crop.height, scaled.height, this.originalImageSize.height);
        return { cropX: x.start, cropY: y.start, cropWidth: x.length, cropHeight: y.length };
    }

    /** MODEL UPDATE METHODS **/

    updateScale(newScale: number, xp?: number, yp?: number) {
        if (!Number.isFinite(newScale)) return false;
        const scaledSize = this.getScaledImageSize();
        if (xp == undefined) xp = (this.state.crop.width / 2 - this.state.container.left) / scaledSize.width;
        if (yp == undefined) yp = (this.state.crop.height / 2 - this.state.container.top) / scaledSize.height;

        newScale = this.checkRange(newScale, this.state.minScale, this.getMaxScale());
        if (newScale !== this.state.scale) {
            const newScaledSize = this.getScaledImageSize(newScale),
                xd = Math.round((newScaledSize.width - scaledSize.width) * xp),
                yd = Math.round((newScaledSize.height - scaledSize.height) * yp),
                newLeft = this.state.container.left - xd,
                newTop = this.state.container.top - yd;

            this.updateCropContainerPanZoom(newLeft, newTop, newScale);
            return true;
        } else return false;
    }

    updateScaledImageSize(newScale: number) {
        if (this.state.scale !== newScale) {
            this.restoredCrop = undefined;
            this.state.scale = newScale;
            const scaledSize = this.getScaledImageSize();
            
            this.emit('scaleChanged', {
                scale: newScale,
                scaledSize: scaledSize
            });
            return true;
        } else return false;
    }

    updateCropperFrameSize(newCropHeight?: number, newCropWidth?: number) {
        let changed = false;
        
        if (newCropHeight !== undefined && Math.trunc(newCropHeight) !== this.state.crop.height) {
            this.state.crop.height = Math.trunc(newCropHeight);
            changed = true;
        }
        if (newCropWidth !== undefined && Math.trunc(newCropWidth) !== this.state.crop.width) {
            this.state.crop.width = Math.trunc(newCropWidth);
            changed = true;
        }

        if (changed) {
            this.restoredCrop = undefined;
            // Compute new minScale
            if (this.originalImageSize && this.processedOptions.width!) {
                const widthRatio = this.processedOptions.width! / this.originalImageSize.width,
                    heightRatio = this.state.crop.height / this.originalImageSize.height,
                    minScale = Math.max(widthRatio, heightRatio);
                if (minScale !== this.state.minScale) {
                    this.state.minScale = minScale;
                    this.emit('minScaleChanged', { minScale: minScale });
                }
            }

            this.emit('cropSizeChanged', {
                width: this.state.crop.width,
                height: this.state.crop.height
            });
        }
    }

    updateCropContainerPanZoom(newLeft?: number, newTop?: number, newScale?: number) {
        let changed = false;

        if (newScale !== undefined) {
            changed = this.updateScaledImageSize(newScale);
        }

        const scaledSize = this.getScaledImageSize();
        
        // Constraints
        if (newLeft !== undefined) {
            newLeft = this.checkRange(newLeft, this.state.crop.width - scaledSize.width, 0);
            if (this.state.container.left !== newLeft) {
                if (this.restoredCrop) {
                    this.restoredCrop.cropX = sourceInterval(-newLeft, this.state.crop.width, scaledSize.width,
                        this.originalImageSize.width, this.restoredCrop.cropWidth).start;
                }
                this.state.container.left = newLeft;
                changed = true;
            }
        }

        if (newTop !== undefined) {
            newTop = this.checkRange(newTop, this.state.crop.height - scaledSize.height, 0);
            if (this.state.container.top !== newTop) {
                if (this.restoredCrop) {
                    this.restoredCrop.cropY = sourceInterval(-newTop, this.state.crop.height, scaledSize.height,
                        this.originalImageSize.height, this.restoredCrop.cropHeight).start;
                }
                this.state.container.top = newTop;
                changed = true;
            }
        }

        if (changed) {
            this.emit('containerPositionChanged', {
                left: this.state.container.left,
                top: this.state.container.top
            });
        }

        return changed;
    }

    updatePanZoomToFitCropContainer() {
        // TODO this code is similar to the initializeSizes, maybe we should merge them.
        let newScale, newLeft, newTop;
        newScale = this.state.minScale;
        const resizedSize = this.getScaledImageSize(newScale);
        newLeft = Math.round((this.state.crop.width - resizedSize.width) / 2);
        newTop = Math.round((this.state.crop.height - resizedSize.height) / 2);
        return this.updateCropContainerPanZoom(newLeft, newTop, newScale);
    }

    updateCropHeightInternal(method: CropMethod, newHeight: number, origHeight: number, originalOuterTop: number, maxHeight: number) {
        if (!Number.isFinite(newHeight) || Math.round(newHeight) < 1) return;
        // Containment. An alternative to "containment" would be auto-zooming when reaching the maxHeight (but de-zooming would be counter-intuitive)
        if (!this.options.autoZoom && newHeight > maxHeight) newHeight = maxHeight;

        newHeight = Math.round(newHeight);

        this.updateCropperFrameSize(newHeight);

        // If we are in a "basic" manipulation we want to be sure we stay in "cover" mode instead of cropresize.
        if (method == 'original' || method == 'cover' || method == 'resize') {
            this.updatePanZoomToFitCropContainer();
        // This deal with autozoom.
        } else if (newHeight > maxHeight) {
            const newScale = newHeight / this.originalImageSize.height;
            this.updateScale(newScale);
        } else {
            // Crop using vertical centering
            let newOuterTop = Math.round((newHeight - origHeight) / 2) + originalOuterTop;
            if (newOuterTop > 0) newOuterTop = 0;
            this.updateCropContainerPanZoom(undefined, newOuterTop);
        }
    }

    updateCropHeight(newHeight: number) {
        const origHeight = this.state.crop.height;
        this.updateCropHeightInternal(this.getCurrentComputedMethod(), newHeight, origHeight, this.state.container.top, this.getScaledImageSize().height);
        return origHeight !== this.state.crop.height;
    }

    updatePanZoomCropToFitWidthAndAspect() {
        if (!this.processedOptions.width!) return false;
        
        const newScale = this.processedOptions.width! / this.originalImageSize.width;
        const newHeight = Math.round(this.originalImageSize.height * newScale);
        // TODO maybe we could merge the updateScale in the updateCropHeight call.
        let changed = this.updateCropHeight(newHeight);
        changed = this.updateScale(newScale) || changed;
        return changed;
    }

    updateSmartAutoResize() {
        let done = this.updatePanZoomToFitCropContainer();
        if (!done) {
            // TODO: This step should be available only when resizer is available.
            done = this.updatePanZoomCropToFitWidthAndAspect();
            if (!done) {
                this.updateScale(1);
            }
        }
        this.emit('modelUpdated', { reason: 'autosize' });
    }

    initializeSizes() {
        let newCropHeight, newLeft, newTop, newScale, newWidth;

        // resizeWith, resizeHeight, offsetX, offestY, width and height must be manipulated according to "ppp"
        // crop* instead must not be changed.
        if (typeof this.options.ppp !== 'undefined') {
            // console.log("ppp", this.options.ppp, this.options.width, Math.round(this.options.width! / this.options.ppp));
            // Process values with ppp and store in processedOptions instead of modifying original options
            if (typeof this.processedOptions.width !== 'undefined') this.processedOptions.width = Math.round(this.processedOptions.width! / this.options.ppp);
            if (typeof this.processedOptions.height !== 'undefined') this.processedOptions.height = Math.round(this.processedOptions.height! / this.options.ppp);
            if (typeof this.processedOptions.resizeWidth !== 'undefined') this.processedOptions.resizeWidth = Math.round(this.processedOptions.resizeWidth / this.options.ppp);
            if (typeof this.processedOptions.resizeHeight !== 'undefined') this.processedOptions.resizeHeight = Math.round(this.processedOptions.resizeHeight / this.options.ppp);
            if (typeof this.processedOptions.offsetX !== 'undefined') this.processedOptions.offsetX = Math.round(this.processedOptions.offsetX! / this.options.ppp);
            if (typeof this.processedOptions.offsetY !== 'undefined') this.processedOptions.offsetY = Math.round(this.processedOptions.offsetY! / this.options.ppp);
        }

        if (typeof this.processedOptions.resizeWidth !== 'undefined') {
            // resizecrop
            newScale = this.processedOptions.resizeWidth / this.originalImageSize.width;
            newCropHeight = this.processedOptions.height;
            newWidth = this.processedOptions.width;
            newLeft = -(this.processedOptions.offsetX ?? 0);
            newTop = -(this.processedOptions.offsetY ?? 0);
        } else if (typeof this.options.cropX2 !== 'undefined' || typeof this.options.cropWidth !== 'undefined') {
            // cropresize
            // TODO error reporting for missing mandatory parameters.
            this.processedOptions.cropX ??= 0;
            this.processedOptions.cropY ??= 0;
            this.processedOptions.cropWidth ??= this.options.cropX2! - this.processedOptions.cropX;
            this.processedOptions.cropHeight ??= this.options.cropY2! - this.processedOptions.cropY;
            newScale = this.processedOptions.width! / this.processedOptions.cropWidth;
            newCropHeight = this.processedOptions.height || this.processedOptions.cropHeight! * newScale;
            newWidth = this.processedOptions.width;
            newLeft = Math.round(-this.processedOptions.cropX! * newScale);
            newTop = Math.round(-this.processedOptions.cropY! * newScale);
        } else if (typeof this.processedOptions.height !== 'undefined') {
            // cover
            newScale = Math.max(this.processedOptions.width! / this.originalImageSize.width, this.processedOptions.height! / this.originalImageSize.height);
            newWidth = Math.min(this.processedOptions.width!, Math.round(this.originalImageSize.width * newScale));
            newCropHeight = Math.min(this.processedOptions.height, Math.round(this.originalImageSize.height * newScale));
            const resizedSize = this.getScaledImageSize(newScale);
            newLeft = Math.round((newWidth - resizedSize.width) / 2);
            newTop = Math.round((newCropHeight - resizedSize.height) / 2);
        } else if (this.processedOptions.width !== undefined) {
            // resize
            newScale = this.processedOptions.width! / this.originalImageSize.width;
            newCropHeight = Math.round(this.originalImageSize.height * newScale);
            newWidth = this.processedOptions.width;
            newLeft = 0;
            newTop = 0;
        } else {
            throw new Error('CropModel requires a target width');
        }

        if (this.processedOptions.resizeWidth !== undefined || this.processedOptions.cropWidth !== undefined) {
            this.restoredScale = newScale;
        }
        this.updateCropperFrameSize(newCropHeight, newWidth);
        this.updateCropContainerPanZoom(newLeft, newTop, newScale);
        // Source pixels are exact; a rounded preview cannot reconstruct them on a no-op save.
        const { resizeWidth, cropX, cropY, cropWidth, cropHeight } = this.processedOptions;
        if (resizeWidth === undefined && cropWidth !== undefined) {
            const x = Number(cropX), y = Number(cropY), w = Number(cropWidth), h = Number(cropHeight);
            if ([x, y, w, h].every(Number.isInteger) && x >= 0 && y >= 0 && w > 0 && h > 0 &&
                x + w <= this.originalImageSize.width && y + h <= this.originalImageSize.height) {
                this.restoredCrop = { cropX: x, cropY: y, cropWidth: w, cropHeight: h };
            }
        }
    }
}