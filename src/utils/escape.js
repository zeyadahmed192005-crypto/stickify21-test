/**
 * STICKIFY 21 - XSS Sanitization & Safe Encoding Utilities
 */

/**
 * Escapes HTML entities to prevent Cross-Site Scripting (XSS).
 * @param {string|number|null|undefined} str
 * @returns {string} Safe HTML string
 */
export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  const s = String(str);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}


const LOCAL_IMAGE = /^(?:\.\/|\/)?(?:[a-z0-9_-]+\/)*[a-z0-9_-][a-z0-9_.-]*\.(?:jpe?g|png|webp|avif|gif|svg)$/i;
const RASTER_DATA = /^data:image\/(?:png|jpe?g|webp|avif|gif);base64,([a-z0-9+/]+={0,2})$/i;
const SVG_DATA = /^data:image\/svg\+xml(;base64|;utf8|;charset=utf-8)?,(.*)$/is;

export function sanitizeUrl(url) {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (LOCAL_IMAGE.test(trimmed)) return trimmed;
  const raster = RASTER_DATA.exec(trimmed);
  if (raster && raster[1].length % 4 === 0) return trimmed;

  const svg = trimmed.length <= 1024 * 1024 && SVG_DATA.exec(trimmed);
  if (!svg) return '';
  try {
    const source = svg[1]?.toLowerCase() === ';base64'
      ? new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(svg[2]), char => char.charCodeAt(0)))
      : decodeURIComponent(svg[2]);
    const clean = sanitizeSvg(source);
    return clean ? 'data:image/svg+xml,' + encodeURIComponent(clean) : '';
  } catch {
    return '';
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
const SVG_TAGS = new Set(('svg g defs symbol use title desc path rect circle ellipse line polyline polygon text tspan textPath '
  + 'linearGradient radialGradient stop pattern clipPath mask marker').split(' '));
const SVG_ATTRS = new Set(('id viewBox preserveAspectRatio x y x1 x2 y1 y2 dx dy cx cy r rx ry fx fy fr width height d points '
  + 'transform opacity fill-opacity fill-rule stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-dasharray '
  + 'stroke-dashoffset stroke-miterlimit clip-rule gradientUnits gradientTransform spreadMethod offset stop-opacity '
  + 'patternUnits patternContentUnits patternTransform clipPathUnits maskUnits maskContentUnits markerUnits markerWidth '
  + 'markerHeight refX refY orient font-family font-size font-weight font-style text-anchor dominant-baseline textLength '
  + 'lengthAdjust startOffset letter-spacing vector-effect').split(' '));
const SVG_PAINT = new Set(['fill', 'stroke', 'stop-color', 'color', 'clip-path', 'mask', 'marker-start', 'marker-mid', 'marker-end']);
const REFERENCE_TAGS = new Set(['use', 'textPath', 'linearGradient', 'radialGradient', 'pattern']);
const LOCAL_REF = /^#[a-z_][\w.-]*$/i;
const SAFE_PAINT = /^(?:[a-z]+|#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla)\([\d\s.,%+-]+\)|url\(#[a-z_][\w.-]*\))$/i;

export function sanitizeSvg(raw) {
  if (typeof raw !== 'string' || typeof DOMParser === 'undefined' || /<!DOCTYPE/i.test(raw)) return '';
  const parsed = new DOMParser().parseFromString(raw, 'image/svg+xml');
  const root = parsed.documentElement;
  if (root.localName !== 'svg' || (root.namespaceURI && root.namespaceURI !== SVG_NS) || parsed.querySelector('parsererror')) return '';

  // Rebuild the drawing so the preview contains only supported SVG content.
  const doc = parsed.implementation.createDocument(SVG_NS, 'svg');
  const output = doc.documentElement;
  output.setAttribute('class', 'w-full h-full');
  const pending = [[root, output]];
  while (pending.length) {
    const [source, target] = pending.pop();
    for (const attr of source.attributes) {
      const value = attr.value.trim();
      if (attr.localName === 'href' && (!attr.namespaceURI || attr.namespaceURI === XLINK_NS)
          && REFERENCE_TAGS.has(source.localName) && LOCAL_REF.test(value)) {
        target.setAttribute('href', value);
      } else if (!attr.namespaceURI && (SVG_ATTRS.has(attr.name) || SVG_PAINT.has(attr.name) && SAFE_PAINT.test(value))) {
        target.setAttribute(attr.name, value);
      }
    }
    for (const child of source.childNodes) {
      if (child.nodeType === 3 || child.nodeType === 4) {
        target.append(doc.createTextNode(child.nodeValue));
      } else if (child.nodeType === 1 && (!child.namespaceURI || child.namespaceURI === SVG_NS) && SVG_TAGS.has(child.localName)) {
        const clean = doc.createElementNS(SVG_NS, child.localName);
        target.append(clean);
        pending.push([child, clean]);
      }
    }
  }
  return new XMLSerializer().serializeToString(output);
}
