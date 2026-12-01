import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createMosaicoCropper, getMosaicoCropper } from '../src/core.ts';
import { createTestOptions, createTestContainer } from './utils/testHelpers.js';
import { createMosaicoCropper as createFull, MosaicoCropperPlugin } from '../src/package.ts';
import { ImagePreloader } from '../src/js/utils/ImagePreloader.ts';
vi.mock('../src/js/utils/ImagePreloader.ts');

describe('Core-only entry', () => {
    let container, image, cropper, load;
    beforeEach(() => {
        container = createTestContainer(); image = container.querySelector('img');
        ImagePreloader.preload.mockImplementation((url, success) => { load = () => success({ naturalWidth: 800, naturalHeight: 600 }, url); });
        cropper = createMosaicoCropper(image, createTestOptions({ autoClose: false }));
        load();
    });
    afterEach(() => { cropper.destroy(); container.remove(); vi.restoreAllMocks(); });
    it('omits all built-in controls while retaining the crop surface and resize gesture', () => {
        expect(container.querySelector('.mo-cropper')).not.toBeNull();
        expect(container.querySelector('.clip-handle')).not.toBeNull();
        expect(container.querySelector('button, input, .toolbar')).toBeNull();
        expect(getMosaicoCropper(image)).toBe(cropper);
    });
    it('reuses one plugin across selectors, factories and option updates', () => {
        image.id = 'shared-cropper';
        cropper.scale(1.5);
        expect(createMosaicoCropper('#shared-cropper')).toBe(cropper);
        expect(cropper.scale()).toBe(1.5);
        expect(createFull(image, { maxScale: 3 })).toBe(cropper);
        load();
        expect(cropper.getZoomState().maxScale).toBe(3);
        expect(container.querySelectorAll('.mo-cropper')).toHaveLength(1);
        expect(() => new MosaicoCropperPlugin(image)).toThrow(/already has a cropper/);
        cropper.destroy();
        const replacement = createFull(image, { autoClose: false });
        load();
        expect(createFull(image)).toBe(replacement);
        cropper.destroy();
        expect(getMosaicoCropper(image)).toBe(replacement);
        replacement.destroy();
        expect(image.style.display).not.toBe('none');
    });

    it.each([
        ['/assets/photo.jpg', 'https://site.test/assets/photo.jpg'],
        ['photo.jpg', 'https://site.test/mail/templates/photo.jpg'],
        ['../photos/a.jpg', 'https://site.test/mail/photos/a.jpg'],
        ['//cdn.test/a.jpg', 'https://cdn.test/a.jpg'],
        ['cdn.test:8080/a.jpg', 'http://cdn.test:8080/a.jpg'],
        ['data:image/png;base64,AAAA', 'data:image/png;base64,AAAA']
    ])('preloads the decoded Mosaico original %s', (original, expected) => {
        cropper.destroy();
        const base = document.createElement('base');
        base.href = 'https://site.test/mail/templates/';
        document.head.prepend(base);
        try {
            image.src = '/img?method=resize&params=400&url=' + encodeURIComponent(original);
            cropper = createMosaicoCropper(image);
            expect(ImagePreloader.preload.mock.lastCall[0]).toBe(expected);
        } finally {
            base.remove();
        }
    });

    it('returns display control to the stylesheet after editing', () => {
        cropper.destroy();
        const style = document.createElement('style');
        style.textContent = '.test-photo { display: block } .test-photo.hidden { display: none }';
        document.head.append(style);
        try {
            image.className = 'test-photo';
            cropper = createMosaicoCropper(image);
            load();
            expect(container.querySelector('.mo-cropper').style.display).toBe('block');
            cropper.destroy();
            expect(image.style.display).toBe('');
            image.classList.add('hidden');
            expect(getComputedStyle(image).display).toBe('none');
        } finally {
            style.remove();
        }
    });

    it('preserves the inline display and priority set during preload', () => {
        cropper.destroy();
        cropper = createMosaicoCropper(image);
        image.style.setProperty('display', 'inline-block', 'important');
        load();
        cropper.finalizeCrop();
        load();
        expect(image.style.display).toBe('inline-block');
        expect(image.style.getPropertyPriority('display')).toBe('important');
    });

    it.each([[0, 800, 600], [400, 400, 300]])('measures the image after preload (rendered width %i)', (width, expectedWidth, expectedHeight) => {
        cropper.destroy();
        image.removeAttribute('width');
        image.removeAttribute('height');
        const onCrop = vi.fn();
        cropper = createMosaicoCropper(image, { autoClose: false, onCrop });
        if (width) image.width = width;
        load();
        expect(cropper.scale()).toBe(expectedWidth / 800);
        cropper.finalizeCrop();
        expect(onCrop.mock.lastCall[1].crop).toMatchObject({ width: expectedWidth, height: expectedHeight });
    });

    it('rejects invalid crop heights without changing geometry and accepts one pixel', () => {
        cropper.scale(1.5);
        const zoom = cropper.getZoomState();
        const height = cropper.cropHeight();
        for (const invalid of [-10, 0, 0.49, NaN, Infinity, -Infinity]) {
            expect(cropper.cropHeight(invalid)).toBe(cropper);
            expect(cropper.cropHeight()).toBe(height);
            expect(cropper.getZoomState()).toEqual(zoom);
        }
        cropper.cropHeight(0.5);
        expect(cropper.cropHeight()).toBe(1);
    });

    it('reports the offending method when a pattern map receives a function', () => {
        cropper.destroy();
        expect(() => createMosaicoCropper(image, {
            urlAdapter: { fromSrc: { urlPrefix: '.*' }, toSrc: { resize: () => '/image' } }
        })).toThrow(/string URL template for resize/);
        expect(getMosaicoCropper(image)).toBeNull();
    });

    it('uses the explicit original for preload and apply when the preview URL has no transform', () => {
        cropper.destroy();
        image.src = '/preview.jpg';
        cropper = createMosaicoCropper(image, { urlOriginal: '/full.jpg', autoClose: false });
        expect(ImagePreloader.preload.mock.lastCall[0]).toBe(new URL('/full.jpg', image.baseURI).href);
        load();
        cropper.finalizeCrop();
        expect(new URL(ImagePreloader.preload.mock.lastCall[0], image.baseURI).searchParams.get('url')).toBe('/full.jpg');
    });

    it('ignores non-finite zooms and preserves the crop coordinates on apply', () => {
        cropper.scale(1.5);
        const snapshot = cropper.getZoomState();
        for (const invalid of [NaN, Infinity, -Infinity]) {
            expect(cropper.scale(invalid)).toBe(cropper);
            expect(cropper.getZoomState()).toEqual(snapshot);
        }
        const onCrop = vi.fn();
        image.addEventListener('mosaicocroppercrop', onCrop);
        cropper.scale(1).finalizeCrop();
        expect(onCrop.mock.lastCall[0].detail.data.crop).toMatchObject({ cropX: 200, cropY: 150 });
    });

    it.each([
        [{}, 0, 0],
        [{ offsetX: 40 }, 40, 0],
        [{ offsetY: 30 }, 0, 30]
    ])('defaults only missing resizecrop offsets for %j', (offsets, x, y) => {
        cropper.destroy();
        const onCrop = vi.fn();
        cropper = createMosaicoCropper(image, createTestOptions({
            resizeWidth: 800, resizeHeight: 600, ...offsets, onCrop, autoClose: false,
            urlAdapter: { fromSrc: () => ({ urlOriginal: image.src }), toSrc: c => `/img?x=${c.offsetX}&y=${c.offsetY}` }
        }));
        load();
        cropper.finalizeCrop();
        expect(onCrop.mock.lastCall[1].crop).toMatchObject({ method: 'resizecrop', offsetX: x, offsetY: y });
    });

    it('releases the shared class only after its last initialized cropper closes', () => {
        container.id = 'shared-container';
        const options = { containerSelector: '#shared-container', autoClose: false };
        cropper.updateOptions(options);
        load();
        const secondImage = image.cloneNode();
        container.append(secondImage);
        const pending = createMosaicoCropper(secondImage, options);
        pending.destroy();
        expect(container.classList.contains('cropper-cropping')).toBe(true);
        const second = createMosaicoCropper(secondImage, options);
        load();
        cropper.destroy();
        expect(container.classList.contains('cropper-cropping')).toBe(true);
        second.destroy();
        expect(container.classList.contains('cropper-cropping')).toBe(false);
        container.classList.add('cropper-cropping');
        cropper = createMosaicoCropper(image, options);
        load();
        cropper.destroy();
        expect(container.classList.contains('cropper-cropping')).toBe(true);
    });

    it.each([
        { containerSelector: '[' },
        { imgLoadingClass: 'two classes' },
        { urlAdapter: 'unknown' },
        { urlOriginal: 'https://[', urlAdapter: { defaultPrefix: '/img', fromSrc: () => null, toSrc: '/img' } }
    ])('keeps the active editor when configuration preparation fails', invalid => {
        cropper.scale(1.5);
        const root = container.querySelector('.mo-cropper');
        const options = cropper.getOptions();
        expect(() => createMosaicoCropper(image, invalid)).toThrow();
        expect(getMosaicoCropper(image)).toBe(cropper);
        expect(container.querySelector('.mo-cropper')).toBe(root);
        expect(cropper.getOptions()).toEqual(options);
        expect(cropper.scale()).toBe(1.5);
        cropper.finalizeCrop();
        load();
        expect(getMosaicoCropper(image)).toBeNull();
    });

    it.each([
        [800, 40, 30, '400,300,40,30,400,300'],
        [401, 1, 1, '798,598,2,2,400,300'],
        [533, 0, 100, '600,450,0,150,400,300']
    ])('applies resizecrop via the default Mosaico adapter at width %i', (resizeWidth, offsetX, offsetY, params) => {
        cropper.destroy();
        cropper = createMosaicoCropper(image, { autoClose: false, resizeWidth, offsetX, offsetY });
        load();
        cropper.finalizeCrop();
        const url = new URL(ImagePreloader.preload.mock.lastCall[0], image.baseURI);
        expect(url.searchParams.get('method')).toBe('cropresize');
        expect(url.searchParams.get('params')).toBe(params);
        load();
        expect(image.src).toBe(url.href);
    });

    it('uses the selected responsive candidate and retires candidates only after success', () => {
        cropper.destroy();
        const picture = document.createElement('picture');
        const source = document.createElement('source');
        source.srcset = '/art.jpg';
        container.append(picture);
        picture.append(source, image);
        image.srcset = '/large.jpg 2x';
        Object.defineProperty(image, 'currentSrc', { value: new URL('/art.jpg', image.baseURI).href });
        cropper = createMosaicoCropper(image, { autoClose: false });
        expect(ImagePreloader.preload.mock.lastCall[0]).toBe(image.currentSrc);
        load();
        cropper.finalizeCrop();
        const [url, , fail] = ImagePreloader.preload.mock.lastCall;
        fail(url, new Event('error'));
        expect(source.srcset).toBe('/art.jpg');
        expect(image.srcset).toBe('/large.jpg 2x');
        cropper.finalizeCrop();
        load();
        expect(image.srcset).toBe('');
        expect(source.srcset).toBe('');
        expect(image.getAttribute('src')).toBe(url);
    });

    it('uses the owner document for iframe controls, container, events and preloads', () => {
        const iframe = document.createElement('iframe');
        container.append(iframe);
        const doc = iframe.contentDocument;
        doc.body.innerHTML = '<section class="frame"><img src="/photo.jpg" width="400" height="300"></section>';
        const frameImage = doc.querySelector('img');
        const ready = vi.fn();
        frameImage.addEventListener('mosaicocroppercropperready', ready);
        const plugin = createFull(frameImage, { containerSelector: '.frame', autoClose: false });
        expect(ImagePreloader.preload.mock.lastCall[3]).toBe(doc);
        load();
        expect(doc.querySelector('.frame.cropper-cropping')).toBeTruthy();
        expect(doc.querySelector('.toolbar button')).toBeInstanceOf(iframe.contentWindow.HTMLButtonElement);
        expect(ready.mock.lastCall[0]).toBeInstanceOf(iframe.contentWindow.CustomEvent);
        plugin.finalizeCrop();
        expect(ImagePreloader.preload.mock.lastCall[3]).toBe(doc);
        load();
        expect(doc.querySelector('.mo-cropper, .cropper-cropping')).toBeNull();
    });

    it('focuses an editable cropper without scrolling when its image becomes ready', () => {
        cropper.destroy();
        cropper = createMosaicoCropper(image, { editable: true });
        const root = container.querySelector('.mo-cropper');
        const focus = vi.spyOn(root, 'focus');
        load();
        expect(document.activeElement).toBe(root);
        expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    });

    it('does not steal focus or apply another editor when a view-only image becomes ready', () => {
        const onCrop = vi.fn();
        cropper.updateOptions({ autoClose: true, onCrop });
        load();
        cropper.scale(1.5);
        const firstRoot = document.activeElement;
        const secondImage = document.createElement('img');
        secondImage.src = image.src;
        secondImage.width = image.width;
        secondImage.height = image.height;
        container.append(secondImage);
        const viewer = createFull(secondImage, { editable: false });
        try {
            load();
            expect(document.activeElement).toBe(firstRoot);
            expect(onCrop).not.toHaveBeenCalled();
            expect(cropper.scale()).toBe(1.5);
            viewer.startEdit();
            expect(document.activeElement).toBe(secondImage.previousElementSibling);
            expect(onCrop).toHaveBeenCalledOnce();
        } finally {
            viewer.destroy();
        }
    });

    it.each([
        [undefined, '/img'],
        ['/custom-image-service', '/custom-image-service'],
        ['', '']
    ])('uses the configured prefix on fallback (%j)', (urlPrefix, expected) => {
        cropper.destroy();
        image.src = '/preview.jpg';
        cropper = createMosaicoCropper(image, { autoClose: false, urlPrefix, urlOriginal: '/full.jpg' });
        load();
        cropper.finalizeCrop();
        const [url] = ImagePreloader.preload.mock.lastCall;
        expect(url.split('?')[0]).toBe(expected);
        expect(new URL(url, image.baseURI).searchParams.get('url')).toBe('/full.jpg');
    });

    it.each(['destroy', 'apply'])('only removes a loading class the cropper added on %s', operation => {
        cropper.destroy();
        for (const preexisting of [false, true]) {
            image.classList.toggle('app-loading', preexisting);
            cropper = createMosaicoCropper(image, { autoClose: false, imgLoadingClass: 'app-loading' });
            expect(image.classList.contains('app-loading')).toBe(true);
            load();
            if (operation === 'apply') {
                cropper.finalizeCrop();
                load();
            } else {
                cropper.destroy();
            }
            expect(image.classList.contains('app-loading')).toBe(preexisting);
        }
    });

    it.each(['/custom.v2/image', 'proxy/image', '', 'https://cdn.test/image'])('reopens and reapplies a Mosaico URL on prefix %j', prefix => {
        cropper.destroy();
        const original = image.src;
        const crops = [];
        const options = { autoClose: false, urlPrefix: prefix, onCrop: (_, data) => crops.push(data.crop) };
        cropper = createMosaicoCropper(image, options);
        load();
        cropper.scale(2).finalizeCrop();
        load();
        const first = image.src;
        cropper = createMosaicoCropper(image, options);
        expect(ImagePreloader.preload.mock.lastCall[0]).toBe(original);
        load();
        expect(cropper.scale()).toBe(2);
        cropper.finalizeCrop();
        load();
        expect(image.src).toBe(first);
        expect(crops[1]).toMatchObject({ cropX: crops[0].cropX, cropY: crops[0].cropY, urlOriginal: original });
    });

    it('keeps a fractional-scale cropresize within the bottom-right source boundaries', () => {
        cropper.destroy();
        const onCrop = vi.fn();
        cropper = createMosaicoCropper(image, { autoClose: false, onCrop });
        load();
        cropper.scale(401 / 800);
        const surface = container.querySelector('.outer-image-container');
        surface.dispatchEvent(new MouseEvent('mousedown', { clientX: 10, clientY: 10 }));
        document.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: 0, clientY: 0 }));
        document.dispatchEvent(new MouseEvent('mouseup'));
        cropper.finalizeCrop();
        expect(onCrop.mock.lastCall[1].crop).toMatchObject({
            method: 'cropresize', cropX: 2, cropY: 2, cropWidth: 798, cropHeight: 598, cropX2: 800, cropY2: 600
        });
    });

    it('reports the original load failure exactly once and disposes the failed widget', async () => {
        cropper.destroy();
        const onLoaderror = vi.fn(), onCropperready = vi.fn(), onCroperror = vi.fn();
        const listener = vi.fn();
        image.addEventListener('mosaicocropperloaderror', listener);
        cropper = createMosaicoCropper(image, { urlOriginal: '/missing', onLoaderror, onCropperready, onCroperror });
        const [url, , fail] = ImagePreloader.preload.mock.lastCall;
        const error = new Event('error');
        fail(url, error);
        await vi.waitFor(() => expect(getMosaicoCropper(image)).toBeNull());
        expect(listener).toHaveBeenCalledOnce();
        expect(onLoaderror).toHaveBeenCalledWith(listener.mock.lastCall[0], { url: new URL('/missing', image.baseURI).href, error });
        expect(onCropperready).not.toHaveBeenCalled();
        expect(onCroperror).not.toHaveBeenCalled();
        expect(container.querySelector('.mo-cropper')).toBeNull();
    });

    it('ignores a queued load failure from a replaced editor', async () => {
        const onLoaderror = vi.fn();
        cropper.updateOptions({ onLoaderror });
        const [url, , fail] = ImagePreloader.preload.mock.lastCall;
        fail(url, new Event('error'));
        cropper.updateOptions({ urlOriginal: '/replacement' });
        load();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(onLoaderror).not.toHaveBeenCalled();
        expect(getMosaicoCropper(image)).toBe(cropper);
    });

    it('keeps restored zoom available in the slider and the API until the session ends', () => {
        cropper.destroy();
        cropper = createFull(image, { autoClose: false, maxScale: 4 });
        load();
        cropper.scale(4).finalizeCrop();
        load();
        const saved = image.src;
        cropper = createFull(image, { autoClose: false });
        load();
        expect(cropper.getZoomState()).toEqual({ scale: 4, minScale: 0.5, maxScale: 4 });
        const slider = container.querySelector('input[type=range]');
        expect(Math.exp(Number(slider.value))).toBeCloseTo(4);
        expect(Math.exp(Number(slider.max))).toBeCloseTo(4);
        cropper.scale(cropper.scale());
        expect(cropper.scale()).toBe(4);
        cropper.scale(2).scale(5);
        expect(cropper.scale()).toBe(4);
        cropper.finalizeCrop();
        load();
        expect(image.src).toBe(saved);
    });

    it('uses the nearest matching wrapper and still supports an external container', () => {
        cropper.destroy();
        container.innerHTML = '<div class="wrap" id="external"></div><section class="wrap"><div class="wrap"><img src="/photo.jpg" width="400" height="300"></div></section>';
        image = container.querySelector('img');
        cropper = createMosaicoCropper(image, { autoClose: false, containerSelector: '.wrap' });
        load();
        expect([...container.querySelectorAll('.cropper-cropping')]).toEqual([image.parentElement]);
        cropper.updateOptions({ containerSelector: '#external' });
        load();
        expect([...container.querySelectorAll('.cropper-cropping')]).toEqual([container.querySelector('#external')]);
        cropper.destroy();
        expect(container.querySelector('.cropper-cropping')).toBeNull();
    });

    it('keeps the identical crop URL across two saves at fractional zoom until geometry changes', () => {
        cropper.destroy();
        const open = () => {
            cropper = createMosaicoCropper(image, { autoClose: false });
            load();
        };
        const save = () => {
            cropper.finalizeCrop();
            load();
            return image.src;
        };
        open();
        cropper.scale(0.507);
        const surface = container.querySelector('.outer-image-container');
        surface.dispatchEvent(new MouseEvent('mousedown', { clientX: 30, clientY: 20 }));
        document.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: 0, clientY: 0 }));
        document.dispatchEvent(new MouseEvent('mouseup'));
        const first = save();
        expect(new URL(first).searchParams.get('params')).toBe('788,592,12,8,400,300');

        open();
        cropper.scale(cropper.scale()).cropHeight(cropper.cropHeight());
        expect(save()).toBe(first);

        open();
        cropper.scale(1);
        const edited = save();
        expect(new URL(edited).searchParams.get('params').split(',').slice(0, 2)).toEqual(['400', '300']);
    });

    it('translates a reopened crop between opposite edges without resizing it', () => {
        cropper.destroy();
        image.src = '/img?method=cropresize&params=788,592,12,8,400,300&url=%2Fphoto.jpg';
        for (const [dx, dy, x, y] of [[100, 0, 0, 8], [0, 100, 0, 0], [-100, -100, 12, 8]]) {
            cropper = createMosaicoCropper(image, { autoClose: false });
            load();
            container.querySelector('.outer-image-container').dispatchEvent(new MouseEvent('mousedown'));
            document.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: dx, clientY: dy }));
            document.dispatchEvent(new MouseEvent('mouseup'));
            cropper.finalizeCrop();
            load();
            expect(new URL(image.src).searchParams.get('params')).toBe(`788,592,${x},${y},400,300`);
        }
    });

    it.each([
        ['drag', false], ['drag', true], ['handle', false], ['handle', true]
    ])('keeps %s styling until mouseup (wheel before gesture: %s)', (gesture, wheelBeforeGesture) => {
        vi.useFakeTimers();
        try {
            const root = container.querySelector('.mo-cropper');
            const surface = root.querySelector('.outer-image-container');
            const wheel = () => surface.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, shiftKey: true }));
            const target = gesture === 'drag' ? surface : root.querySelector('.clip-handle');
            if (wheelBeforeGesture) wheel();
            target.dispatchEvent(new MouseEvent('mousedown'));
            document.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: 10, clientY: 10 }));
            const scale = cropper.scale();
            wheel();
            expect(cropper.scale()).toBeGreaterThan(scale);
            vi.advanceTimersByTime(600);
            expect(root.classList.contains(`cropper-moving-${gesture}`)).toBe(true);
            expect(root.classList.contains('cropper-moving-wheel')).toBe(false);
            document.dispatchEvent(new MouseEvent('mouseup'));
            expect(root.classList.contains('cropper-moving')).toBe(false);
            wheel();
            expect(root.classList.contains('cropper-moving-wheel')).toBe(true);
            vi.advanceTimersByTime(500);
            expect(root.classList.contains('cropper-moving')).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });

    it.each(['pan', 'resize'])('lets only the initiating touch control an active %s', operation => {
        cropper.scale(1.5);
        const root = container.querySelector('.mo-cropper');
        const surface = root.querySelector('.outer-image-container');
        const handle = root.querySelector('.clip-handle');
        const pan = operation === 'pan';
        const first = pan ? surface : handle;
        const second = pan ? handle : surface;
        const activeClass = pan ? 'cropper-moving-drag' : 'cropper-moving-handle';
        const geometry = () => [surface.style.left, cropper.cropHeight(), cropper.scale()];
        const a = { identifier: 1, clientX: 100, clientY: 100 };
        const b = { identifier: 2, clientX: 200, clientY: 200 };
        const touch = (target, type, contact, touches) => target.dispatchEvent(
            new TouchEvent(type, { changedTouches: [contact], touches, bubbles: true, cancelable: true })
        );

        touch(first, 'touchstart', a, [a]);
        const before = geometry();
        touch(second, 'touchstart', b, [a, b]);
        const moved = { ...b, clientX: 220, clientY: 220 };
        touch(second, 'touchmove', moved, [a, moved]);
        touch(second, 'touchend', moved, [a]);
        surface.click();
        for (const target of [surface, handle]) target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        expect(geometry()).toEqual(before);
        expect(root.classList.contains(activeClass)).toBe(true);

        const owner = { ...a, clientX: 110, clientY: 110 };
        touch(first, 'touchmove', owner, [owner]);
        expect(geometry()).not.toEqual(before);
        touch(first, 'touchcancel', owner, []);
        expect(root.classList.contains('cropper-moving')).toBe(false);
        touch(second, 'touchstart', b, [b]);
        expect(root.classList.contains(pan ? 'cropper-moving-handle' : 'cropper-moving-drag')).toBe(true);
        touch(second, 'touchend', b, []);
    });

    it('ignores editing surface events in view mode after finishEdit', () => {
        cropper.updateOptions({ editable: false, editTrigger: 'none' });
        load();
        cropper.startEdit().scale(1.5);
        cropper.finishEdit();
        const root = container.querySelector('.mo-cropper');
        const surface = root.querySelector('.outer-image-container');
        const height = cropper.cropHeight();
        for (const target of [surface, root.querySelector('.clip-handle')]) {
            target.dispatchEvent(new MouseEvent('mousedown'));
            document.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: 20, clientY: 20 }));
            document.dispatchEvent(new MouseEvent('mouseup'));
            target.dispatchEvent(new MouseEvent('dblclick'));
        }
        surface.click();
        surface.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, shiftKey: true }));
        expect(cropper.scale()).toBe(1.5);
        expect(cropper.cropHeight()).toBe(height);
        expect(root.classList.contains('cropper-moving')).toBe(false);
    });

    it.each(['.outer-image-container', '.clip-handle'])('recovers from a missed mouseup on %s', selector => {
        cropper.scale(1.5);
        const root = container.querySelector('.mo-cropper');
        const target = root.querySelector(selector);
        const geometry = () => [root.querySelector('.outer-image-container').style.left, cropper.cropHeight()];
        const move = buttons => document.dispatchEvent(new MouseEvent('mousemove', { buttons, clientX: 20, clientY: 20 }));
        for (const reason of ['blur', 'no buttons', 'secondary only']) {
            const before = geometry();
            target.dispatchEvent(new MouseEvent('mousedown'));
            expect(root.classList.contains('cropper-moving')).toBe(true);
            if (reason === 'blur') window.dispatchEvent(new Event('blur'));
            else move(reason === 'no buttons' ? 0 : 2);
            move(1);
            expect(geometry()).toEqual(before);
            expect(root.classList.contains('cropper-moving')).toBe(false);
        }
        target.dispatchEvent(new MouseEvent('mousedown'));
        move(1);
        expect(root.classList.contains('cropper-moving')).toBe(true);
        document.dispatchEvent(new MouseEvent('mouseup'));
    });

    it('toggles click selection across complete mouse gestures and clears it in view mode', () => {
        cropper.updateOptions({ editable: false });
        load();
        cropper.startEdit();
        const root = container.querySelector('.mo-cropper');
        const surface = root.querySelector('.outer-image-container');
        for (const selected of [true, false, true]) {
            surface.dispatchEvent(new MouseEvent('mousedown'));
            document.dispatchEvent(new MouseEvent('mouseup'));
            surface.click();
            expect(root.classList.contains('cropper-moving-click')).toBe(selected);
            expect(root.classList.contains('cropper-moving')).toBe(selected);
        }
        cropper.finishEdit();
        expect(root.classList.contains('cropper-moving-click')).toBe(false);
        expect(root.classList.contains('cropper-moving')).toBe(false);
    });

    it('takes focus without scrolling when a pan starts', () => {
        cropper.scale(1.5);
        const other = document.createElement('button');
        container.append(other);
        other.focus();
        const root = container.querySelector('.mo-cropper');
        const surface = root.querySelector('.outer-image-container');
        const focus = vi.spyOn(root, 'focus');
        const left = parseFloat(surface.style.left);
        surface.dispatchEvent(new MouseEvent('mousedown', { clientX: 100, cancelable: true }));
        expect(document.activeElement).toBe(root);
        expect(focus).toHaveBeenCalledWith({ preventScroll: true });
        document.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: 101 }));
        expect(parseFloat(surface.style.left)).toBe(left + 1);
        document.dispatchEvent(new MouseEvent('mouseup'));
    });

    it('takes focus without scrolling when a resize handle drag starts', () => {
        cropper.scale(1.5);
        const other = document.createElement('button');
        container.append(other);
        other.focus();
        const root = container.querySelector('.mo-cropper');
        const focus = vi.spyOn(root, 'focus');
        const height = cropper.cropHeight();
        root.querySelector('.clip-handle').dispatchEvent(new MouseEvent('mousedown', { clientY: 100, cancelable: true }));
        expect(document.activeElement).toBe(root);
        expect(focus).toHaveBeenCalledWith({ preventScroll: true });
        document.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientY: 101 }));
        expect(cropper.cropHeight()).toBe(height + 1);
        document.dispatchEvent(new MouseEvent('mouseup'));
    });

    it('takes focus without scrolling on the first wheel zoom', () => {
        const other = document.createElement('button');
        container.append(other);
        other.focus();
        const root = container.querySelector('.mo-cropper');
        const focus = vi.spyOn(root, 'focus');
        const scale = cropper.scale();
        const wheel = new WheelEvent('wheel', { deltaY: -10, cancelable: true });
        root.querySelector('.outer-image-container').dispatchEvent(wheel);
        expect(document.activeElement).toBe(root);
        expect(focus).toHaveBeenCalledWith({ preventScroll: true });
        expect(wheel.defaultPrevented).toBe(true);
        expect(cropper.scale()).toBeGreaterThan(scale);
    });

    it.each(['idle', 'drag', 'handle'])('leaves horizontal wheel scrolling to the browser during %s', mode => {
        cropper.scale(1);
        const root = container.querySelector('.mo-cropper');
        const surface = root.querySelector('.outer-image-container');
        if (mode !== 'idle') {
            const target = mode === 'drag' ? surface : root.querySelector('.clip-handle');
            target.dispatchEvent(new MouseEvent('mousedown'));
        }
        const focus = vi.spyOn(root, 'focus');
        const before = root.className;
        const horizontal = new WheelEvent('wheel', { deltaX: 120, deltaY: 0, bubbles: true, cancelable: true });
        expect(surface.dispatchEvent(horizontal)).toBe(true);
        expect(focus).not.toHaveBeenCalled();
        expect(root.className).toBe(before);
        expect(cropper.scale()).toBe(1);

        const diagonal = new WheelEvent('wheel', { deltaX: 120, deltaY: -10, cancelable: true });
        expect(surface.dispatchEvent(diagonal)).toBe(false);
        expect(cropper.scale()).toBeGreaterThan(1);
        document.dispatchEvent(new MouseEvent('mouseup'));
    });

    it.each(['wheel', 'scale()', 'cropHeight()'])('continues a drag from the updated position after %s', source => {
        cropper.scale(1.5);
        const surface = container.querySelector('.outer-image-container');
        const position = () => [parseFloat(surface.style.left), parseFloat(surface.style.top)];
        const move = (x, y) => document.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: x, clientY: y }));
        surface.dispatchEvent(new MouseEvent('mousedown', { clientX: 100, clientY: 100 }));
        move(120, 110);
        let x = 120, y = 110;
        for (const deltaY of [-100, 100]) {
            const before = position();
            if (source === 'wheel') {
                const wheel = new WheelEvent('wheel', { deltaY, shiftKey: true });
                Object.defineProperties(wheel, { offsetX: { value: 250 }, offsetY: { value: 150 } });
                surface.dispatchEvent(wheel);
            } else if (source === 'cropHeight()') {
                cropper.cropHeight(deltaY < 0 ? 360 : 320);
            } else {
                cropper.scale(deltaY < 0 ? 1.8 : 1.2);
            }
            const zoomed = position();
            expect(zoomed).not.toEqual(before);
            move(x, y);
            expect(position()).toEqual(zoomed);
            move(++x, --y);
            expect(position()).toEqual([zoomed[0] + 1, zoomed[1] - 1]);
        }
        document.dispatchEvent(new MouseEvent('mouseup'));
    });

    it('supports bidirectional zoom, fit and finalization through public API', async () => {
        const updates = vi.fn();
        const unsubscribe = cropper.onZoomChange(updates);
        cropper.scale(1);
        await Promise.resolve();
        expect(updates).toHaveBeenLastCalledWith(cropper.getZoomState());
        container.querySelector('.outer-image-container').dispatchEvent(new WheelEvent('wheel', { deltaY: -100 }));
        await Promise.resolve();
        expect(updates).toHaveBeenCalledTimes(2);
        expect(updates).toHaveBeenLastCalledWith(cropper.getZoomState());
        cropper.fit(); await Promise.resolve();
        expect(cropper.scale()).toBe(0.5);
        unsubscribe(); cropper.scale(1.5); await Promise.resolve();
        expect(updates).toHaveBeenCalledTimes(3);
        cropper.finalizeCrop(); load();
        expect(container.querySelector('.mo-cropper')).toBeNull();
    });
    it('ignores stale apply callbacks after further edits, including during a retry', () => {
        const original = image.src;
        const errors = vi.fn();
        image.addEventListener('mosaicocroppercroperror', errors);
        cropper.scale(1).finalizeCrop();
        const [oldUrl, oldSuccess, oldFailure] = ImagePreloader.preload.mock.lastCall;
        cropper.scale(1.5);
        expect(errors.mock.calls[0][0].detail.data.error.name).toBe('AbortError');
        cropper.finalizeCrop();
        const [newUrl, newSuccess] = ImagePreloader.preload.mock.lastCall;
        oldFailure(oldUrl, new Event('error'));
        oldSuccess({}, oldUrl);
        expect(errors).toHaveBeenCalledOnce();
        expect(image.src).toBe(original);
        expect(cropper.scale()).toBe(1.5);
        expect(container.querySelector('.cropper-loading')).toBeTruthy();
        newSuccess({}, newUrl);
        expect(image.getAttribute('src')).toBe(newUrl);
        expect(getMosaicoCropper(image)).toBeNull();
    });

    it('preserves the crop after a failed apply and accepts a retry', () => {
        const original = image.src;
        const crops = vi.fn();
        const errors = vi.fn();
        image.addEventListener('mosaicocroppercrop', crops);
        image.addEventListener('mosaicocroppercroperror', errors);
        cropper.scale(1.5).finalizeCrop();
        const [url, , fail] = ImagePreloader.preload.mock.lastCall;
        fail(url, new Event('error'));
        expect(errors).toHaveBeenCalledOnce();
        expect(image.src).toBe(original);
        expect(getMosaicoCropper(image)).toBe(cropper);
        expect(cropper.scale()).toBe(1.5);
        expect(container.querySelector('.cropper-has-changes')).toBeTruthy();
        expect(container.querySelector('.cropper-loading')).toBeNull();
        cropper.finalizeCrop();
        load();
        expect(crops).toHaveBeenCalledTimes(2);
        expect(image.getAttribute('src')).toBe(url);
        expect(getMosaicoCropper(image)).toBeNull();
    });

    it.each(['Enter', ' '])('activates the named click trigger with %j and restores it after Apply', key => {
        cropper.destroy();
        image.alt = 'Mountain lake';
        cropper = createFull(image, { editable: false, editTrigger: 'click' });
        load();
        const root = container.querySelector('.mo-cropper');
        const apply = root.querySelector('.tool-crop');
        expect(root.tabIndex).toBe(0);
        expect(root.getAttribute('role')).toBe('button');
        expect(root.getAttribute('aria-label')).toContain(image.alt);
        root.focus();
        const down = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        root.dispatchEvent(down);
        expect(down.defaultPrevented).toBe(true);
        if (key === ' ') {
            expect(root.tabIndex).toBe(0);
            root.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
        }
        expect(root.tabIndex).toBe(-1);
        expect(root.hasAttribute('role')).toBe(false);
        apply.focus();
        apply.click();
        expect(root.tabIndex).toBe(0);
        expect(document.activeElement).toBe(root);
        expect(root.classList.contains('mosaico-cropper--view-mode')).toBe(true);
    });

    it('cancels a pending Space on blur and leaves external focus alone on autoClose', () => {
        cropper.updateOptions({ editable: false, editTrigger: 'click', autoClose: true });
        load();
        const root = container.querySelector('.mo-cropper');
        const other = document.createElement('button');
        container.append(other);
        root.focus();
        root.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
        other.focus();
        root.focus();
        root.dispatchEvent(new KeyboardEvent('keyup', { key: ' ' }));
        expect(root.tabIndex).toBe(0);
        root.click();
        expect(root.tabIndex).toBe(-1);
        other.focus();
        expect(root.tabIndex).toBe(0);
        expect(document.activeElement).toBe(other);
    });

    it('can leave a core editor without a toolbar or autoClose using Escape', () => {
        cropper.updateOptions({ editable: false, editTrigger: 'click', toolbar: false, autoClose: false });
        load();
        const root = container.querySelector('.mo-cropper');
        const onCrop = vi.fn();
        image.addEventListener('mosaicocroppercrop', onCrop);
        root.focus();
        root.click();
        cropper.scale(1.5);
        const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        root.dispatchEvent(escape);
        expect(escape.defaultPrevented).toBe(true);
        expect(root.tabIndex).toBe(0);
        expect(document.activeElement).toBe(root);
        expect(cropper.scale()).toBe(1.5);
        expect(onCrop).not.toHaveBeenCalled();
    });

    it.each(['button', 'none'])('returns keyboard focus to the %s mode opener on finishEdit', editTrigger => {
        cropper.destroy();
        cropper = createFull(image, { editable: false, editTrigger });
        load();
        const root = container.querySelector('.mo-cropper');
        const opener = editTrigger === 'button' ? root.querySelector('.mosaico-cropper-edit-trigger') : document.createElement('button');
        if (editTrigger === 'none') container.append(opener);
        expect(root.tabIndex).toBe(-1);
        opener.focus();
        if (editTrigger === 'button') opener.click();
        else cropper.startEdit();
        root.querySelector('.tool-crop').focus();
        cropper.finishEdit();
        expect(document.activeElement).toBe(opener);
        expect(root.tabIndex).toBe(-1);
    });

    it('supports startEdit/finishEdit with externally owned controls', () => {
        cropper.updateOptions({ editable: false, editTrigger: 'none' }); load();
        const root = container.querySelector('.mo-cropper');
        cropper.startEdit();
        expect(root.classList.contains('mosaico-cropper--view-mode')).toBe(false);
        cropper.finishEdit();
        expect(root.classList.contains('mosaico-cropper--view-mode')).toBe(true);
        expect(root.querySelector('button, input')).toBeNull();
    });
    it('continues a handle drag from the height applied by cropHeight()', () => {
        cropper.scale(1.5);
        const frame = container.querySelector('.cropper-frame');
        Object.defineProperty(frame, 'offsetHeight', { get: () => cropper.cropHeight() });
        const top = () => container.querySelector('.outer-image-container').style.top;
        const move = y => document.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientY: y }));
        frame.querySelector('.clip-handle').dispatchEvent(new MouseEvent('mousedown', { clientY: 100 }));
        move(110);
        expect(cropper.cropHeight()).toBe(310);

        cropper.cropHeight(360);
        const resizedTop = top();
        move(110);
        expect(cropper.cropHeight()).toBe(360);
        expect(top()).toBe(resizedTop);
        move(111);
        expect(cropper.cropHeight()).toBe(361);

        cropper.cropHeight(1000);
        expect(cropper.cropHeight()).toBe(900);
        move(110);
        expect(cropper.cropHeight()).toBe(899);
        cropper.cropHeight(25);
        move(111);
        expect(cropper.cropHeight()).toBe(26);
        document.dispatchEvent(new MouseEvent('mouseup'));
    });

    it('updates the handle limit after external zoom changes with autoZoom disabled', () => {
        cropper.updateOptions({ autoZoom: false });
        load();
        cropper.scale(1.5);
        const handle = container.querySelector('.clip-handle');
        const move = y => document.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientY: y }));
        handle.dispatchEvent(new MouseEvent('mousedown', { clientY: 100 }));
        move(110);
        expect(cropper.cropHeight()).toBe(310);

        cropper.scale(0.75);
        move(650);
        expect(cropper.cropHeight()).toBe(450);
        expect(cropper.scale()).toBe(0.75);

        cropper.scale(1.2);
        move(651);
        expect(cropper.cropHeight()).toBe(451);
        move(1000);
        expect(cropper.cropHeight()).toBe(720);
        expect(cropper.scale()).toBe(1.2);
        document.dispatchEvent(new MouseEvent('mouseup'));
    });

    it.each(['.outer-image-container', '.clip-handle'])('ends the active gesture on %s when editing finishes', selector => {
        cropper.updateOptions({ editable: false, autoClose: false });
        load();
        cropper.startEdit();
        cropper.scale(1.5);
        const root = container.querySelector('.mo-cropper');
        const surface = root.querySelector('.outer-image-container');
        Object.defineProperty(root.querySelector('.cropper-frame'), 'offsetHeight', { get: () => cropper.cropHeight() });
        const start = () => root.querySelector(selector).dispatchEvent(new MouseEvent('mousedown'));
        const move = delta => document.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: delta, clientY: delta }));
        const geometry = () => [surface.style.left, cropper.cropHeight()];

        start();
        move(10);
        expect(root.classList.contains('cropper-moving')).toBe(true);
        const stopped = geometry();
        cropper.finishEdit();
        expect(root.classList.contains('cropper-moving')).toBe(false);
        move(20);
        expect(geometry()).toEqual(stopped);
        cropper.startEdit();
        move(30);
        expect(geometry()).toEqual(stopped);
        document.dispatchEvent(new MouseEvent('mouseup'));
        start();
        move(10);
        expect(geometry()).not.toEqual(stopped);
        document.dispatchEvent(new MouseEvent('mouseup'));
    });

    it('starts editing after preload and pans with the loaded model', () => {
        cropper.updateOptions({ editable: false });
        cropper.startEdit();
        expect(container.querySelector('.clip-handle')).toBeNull();
        load();
        const root = container.querySelector('.mo-cropper');
        expect(root.classList.contains('mosaico-cropper--view-mode')).toBe(false);
        expect(root.querySelectorAll('.clip-handle')).toHaveLength(1);
        cropper.scale(1);
        const surface = root.querySelector('.outer-image-container');
        const left = parseFloat(surface.style.left);
        surface.dispatchEvent(new MouseEvent('mousedown', { clientX: 10 }));
        document.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: 35 }));
        document.dispatchEvent(new MouseEvent('mouseup'));
        expect(parseFloat(surface.style.left)).toBe(left + 25);
    });

    it('can cancel a pending edit before preload completes', () => {
        cropper.updateOptions({ editable: false });
        cropper.startEdit().finishEdit();
        load();
        expect(container.querySelector('.mosaico-cropper--view-mode')).toBeTruthy();
        expect(container.querySelector('.clip-handle')).toBeNull();
    });

    it('keeps scale, position and zoom limits consistent for small originals', () => {
        cropper.updateOptions({ maxScale: 2, shiftWheel: true });
        const [url, success] = ImagePreloader.preload.mock.lastCall;
        success({ naturalWidth: 100, naturalHeight: 75 }, url);
        expect(cropper.getZoomState()).toEqual({ scale: 4, minScale: 4, maxScale: 4 });
        cropper.scale(cropper.scale());
        const surface = container.querySelector('.outer-image-container');
        expect([cropper.scale(), surface.style.left, surface.style.top]).toEqual([4, '0px', '0px']);
    });

    it('leaves no registration or markup after a synchronous setup failure', () => {
        cropper.destroy();
        expect(() => createMosaicoCropper(image, { urlAdapter: 'cloudimage', imgLoadingClass: 'loading' })).toThrow();
        expect(getMosaicoCropper(image)).toBeNull();
        expect(container.querySelector('.mo-cropper')).toBeNull();
        expect(image.classList.contains('loading')).toBe(false);
        cropper = createMosaicoCropper(image);
        load();
        expect(getMosaicoCropper(image)).toBe(cropper);
    });

    it('isolates snapshots and clears subscriptions on destroy and reinitialize', async () => {
        cropper.onZoomChange(state => { state.scale = 99; });
        const listener = vi.fn(); cropper.onZoomChange(listener);
        cropper.scale(1); await Promise.resolve();
        expect(listener).toHaveBeenLastCalledWith({ scale: 1, minScale: 0.5, maxScale: 2 });
        cropper.scale(1.5); cropper.updateOptions({ maxScale: 3 }); load();
        await Promise.resolve();
        expect(listener).toHaveBeenCalledOnce();
        cropper.onZoomChange(listener); cropper.scale(2); cropper.destroy();
        await Promise.resolve();
        expect(listener).toHaveBeenCalledOnce();
    });
});
