import type { CropperOptions, CropResult, CropMethod, UrlAdapter, ParsedUrl } from '../../types.js';
// src/js/url-adapters.js

// Definizione delle dipendenze
const _urlParserPatterns: Record<string, string> = {
    encodedUrlOriginal: '[^ &\\?]+',
    width: '[0-9]+',
    height: '[0-9]+',
    resizeWidth: '[0-9]+',
    resizeHeight: '[0-9]+',
    offsetX: '[0-9]+',
    offsetY: '[0-9]+',
    cropWidth: '[0-9]+',
    cropHeight: '[0-9]+',
    cropX: '[0-9]+',
    cropY: '[0-9]+',
    cropX2: '[0-9]+',
    cropY2: '[0-9]+',
};

const methods: CropMethod[] = [ 'original', 'resize', 'cover', 'cropresize', 'resizecrop' ];

function _urlParser(pattern: string, customPatterns: Record<string, string> | undefined, url: string): ParsedUrl | null {
    const matchNames: string[] = [];
    const regex = new RegExp('^'+pattern.replace(/\\.|(\((?!\?[!:=]))|\{([^:\}]+)(?::([^\}]+))?\}/g, function(match: string, braket: string, groupName: string, subPattern: string) {
        // console.log("X", match, braket, groupName, subPattern, offset, input_string);
        if (braket) {
            // existing regex match
            matchNames.push('');
            return match;
        } else if (groupName) {
            // named group
            matchNames.push(groupName);
            if (!subPattern) {
                if (_urlParserPatterns[groupName]) subPattern = _urlParserPatterns[groupName];
                else if (customPatterns !== undefined && customPatterns[groupName]) subPattern = customPatterns[groupName];
            }
            if (subPattern) {
                // deal with sub patterns matching groups
                subPattern.replace(/\\.|(\((?!\?[!:=]))/g, function(innerMatch, innerBraket) {
                    if (innerBraket) matchNames.push('');
                    return match;
                });
                return '('+subPattern+')';
            // encodedUrlOriginal may not have "http://" prefix
            }
            // else if (_urlParserPatterns[groupName]) return '('+_urlParserPatterns[groupName]+')';
            // else if (customPatterns !== undefined && customPatterns[groupName]) return '('+customPatterns[groupName]+')';
            else {
                console.error(pattern, url, customPatterns);
                throw "Uknown token "+groupName+", please use {"+groupName+":regex} or use a known pattern";
            }
        } else {
            // escaped char
            return match;
        }
    })+'$');

    const res = url.match(regex);

    let matches: ParsedUrl | null = null;
    if (res !== null) {
        if (res.length !== matchNames.length + 1) {
            // TODO improve error reporting
            console.log("ERROR parsing image url according to pattern!", pattern, matchNames, res);
        }
        matches = {};
        for (let i = 0; i < matchNames.length; i++) {
            if (matchNames[i] !== '' && res[i+1] !== undefined) {
                matches[matchNames[i]] = res[i+1];
            }
        }
    }
    // console.log("p", matches, pattern, url, matchNames, regex);
    return matches;
}

function _stringTemplate(string: string, obj: CropResult) {
    // if a token is in the {token:something} format, then ":something" is completely ignored
    return string.replace(/\{([^[\}:]+)(?::[^\}]+)?\}/g, function(match, contents, offset, input_string) {
        if (Object.prototype.hasOwnProperty.call(obj, contents)) {
            const value = obj[contents as keyof CropResult];
            return value !== undefined ? String(value) : '';
        } else {
            return match;
        }
    });
}

export class UrlHandler {
    options: UrlAdapter;
    constructor(options: UrlAdapter) {
        if (!options || typeof options !== 'object') {
            throw new Error('UrlHandler requires a valid options object');
        }
        this.options = options;
    }

    decodeSrc(urlData: CropperOptions, src: string) {
        let fromSrc = this.options.fromSrc;
        if (typeof fromSrc == 'object') {
            const toSrc = this.options.toSrc;
            if (!toSrc || typeof toSrc !== 'object') throw new Error('Pattern maps require method-specific URL templates');
            const patterns = [];
            for (const [method, template] of Object.entries(toSrc)) {
                if (typeof template !== 'string') {
                    throw new TypeError('Pattern maps require a string URL template for ' + method);
                }
                // Escape regexp special characters except token braces.
                patterns.push(template.replace(/[.*+?^$()|[\]\\]/g, '\\$&'));
            }
            const composedPattern = "("+patterns.join("|")+")";
            const origFromSrc = fromSrc;
            fromSrc = _urlParser.bind(undefined, composedPattern, origFromSrc);
        }
        if (typeof fromSrc == 'string') {
            fromSrc = _urlParser.bind(undefined, fromSrc, undefined);
        }
        const urlAdapterResult = fromSrc(src);

        if (!urlAdapterResult) {
            const prefix = urlData.urlPrefix ?? this.options.defaultPrefix;
            if (prefix !== undefined) {
                urlData.urlOriginal ||= src;
                urlData.urlPrefix = prefix;
                urlData.urlPostfix = src;
            } else {
                // TODO handle bad parameters, log it and fails the initialization!
                console.error("FAILED PARSING", src);
            }
        } else {
            if (urlAdapterResult.encodedUrlOriginal) {
                urlAdapterResult.urlOriginal = decodeURIComponent(urlAdapterResult.encodedUrlOriginal);
            }
            // Set the method based on parsed parameters
            if (urlAdapterResult.resizeWidth !== undefined) {
                urlAdapterResult.method = 'resizecrop';
            } else if (urlAdapterResult.cropX !== undefined || urlAdapterResult.cropX2 !== undefined) {
                urlAdapterResult.method = 'cropresize';
            } else if (urlAdapterResult.height !== undefined) {
                urlAdapterResult.method = 'cover';
            } else if (urlAdapterResult.width !== undefined) {
                urlAdapterResult.method = 'resize';
            } else {
                urlAdapterResult.method = 'original';
            }
        }

        return urlAdapterResult;
    }

    encodeSrc(urlData: CropperOptions, res: CropResult) {
        // TODO TEMP
        // console.log("computedSize", res.method, res._scale, res);

        res.urlPrefix = urlData.urlPrefix;
        res.urlPostfix = urlData.urlPostfix;
        res.urlOriginal = urlData.urlOriginal;
        res.encodedUrlOriginal = encodeURIComponent(urlData.urlOriginal!);

        let toSrc = this.options.toSrc;
        if (typeof toSrc == 'object') {
            const toSrcMap = toSrc;
            const method = methods.slice(methods.indexOf(res.method)).find(method => toSrcMap[method] !== undefined);
            if (method) {
                toSrc = toSrcMap[method]!;
            } else if (res.method === 'resizecrop' && toSrcMap.cropresize !== undefined) {
                toSrc = toSrcMap.cropresize;
                res = { ...res, method: 'cropresize' };
            }
        }
        if (typeof toSrc == 'string') {
            toSrc = _stringTemplate.bind(undefined, toSrc);
            // console.log("Mapping method string to function", toSrc);
        }
        if (typeof toSrc !== 'function') throw new Error('No URL template for ' + res.method);
        return toSrc(res);
    }
}

// Backward compatibility exports
export function urlAdapterFromSrc(urlAdapter: UrlAdapter, urlData: CropperOptions, src: string) {
    const handler = new UrlHandler(urlAdapter);
    return handler.decodeSrc(urlData, src);
}

export function urlAdapterToSrc(urlAdapter: UrlAdapter, urlData: CropperOptions, res: CropResult) {
    const handler = new UrlHandler(urlAdapter);
    return handler.encodeSrc(urlData, res);
}
