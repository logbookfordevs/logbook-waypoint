// Small popover card anchored to target element
// Tabbed design toolbar: Font, Spacing, Layout, Border, Colors, Raw CSS.
// Edit mode with pre-filled text + delete button.
// Element-aware tabs: text elements get typography, containers get layout/spacing/border.

var WaypointAnnotationPopover = (() => {
  let currentPopover = null;
  let currentTargetHighlights = [];
  let highlightRafId = null;
  let escHandler = null;
  let activeElement = null;
  let activeExistingAnnotation = null;
  let activeElType = null;
  let activeRawCssOriginals = null; // Map of kebab-prop → original value, for dismiss cleanup
  let activeOriginalText = null; // Original textContent for revert on cancel
  let activeTextDirty = false; // Whether user actually edited text content
  let activeOriginalCssText = null; // Original inline style for revert on cancel
  let activeCssRulesStyleEl = null; // Companion <style> tag for CSS rules live preview

  // All design properties — used for dismiss/revert
  const ALL_DESIGN_PROPS = [
    'fontSize','fontWeight','lineHeight','textAlign',
    'paddingTop','paddingRight','paddingBottom','paddingLeft',
    'marginTop','marginRight','marginBottom','marginLeft',
    'display','flexDirection','flexWrap','gap','columnGap','rowGap','justifyContent','alignItems',
    'gridTemplateColumns','gridTemplateRows',
    'borderWidth','borderRadius','borderStyle',
    'width','minWidth','maxWidth','height','minHeight','maxHeight',
    'color','backgroundColor','borderColor'
  ];

  const TEXT_ELEMENTS = new Set([
    'p','h1','h2','h3','h4','h5','h6','span','a','label',
    'li','td','th','dt','dd','figcaption','legend','summary',
    'blockquote','q','cite','em','strong','small','b','i','u',
    'mark','code','pre','abbr','time','caption'
  ]);
  const BOTH_ELEMENTS = new Set(['button']);

  const BLOCK_DISPLAYS = new Set([
    'block','flex','inline-flex','grid','inline-grid','table','list-item'
  ]);

  function classifyElement(el) {
    const tag = typeof el === 'string' ? el : el.tagName.toLowerCase();
    if (BOTH_ELEMENTS.has(tag)) return 'both';
    if (TEXT_ELEMENTS.has(tag)) return 'text';
    // For non-semantic containers (div, section, etc.), check if content is text-like:
    // has meaningful text and no block-level children
    if (typeof el !== 'string' && isTextLike(el)) return 'text';
    return 'container';
  }

  function isTextLike(el) {
    // Must have direct text node children with non-whitespace content
    let hasDirectText = false;
    for (const node of el.childNodes) {
      if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) {
        hasDirectText = true;
        break;
      }
    }
    if (!hasDirectText) return false;
    // No block-level children
    for (const child of el.children) {
      const d = getComputedStyle(child).display;
      if (BLOCK_DISPLAYS.has(d)) return false;
    }
    return true;
  }

  const ICONS = {
    close: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    trash: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>',
    chevron: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>',
    warning: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    reset: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>',
    // Text toolbar icons
    typeSize: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 7 4 4 20 4 20 7"/><line x1="12" y1="4" x2="12" y2="20"/><line x1="8" y1="20" x2="16" y2="20"/></svg>',
    typeWeight: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h8a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z"/><path d="M6 12h9a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z"/></svg>',
    typeLeading: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="8 18 12 22 16 18"/><polyline points="8 6 12 2 16 6"/><line x1="12" y1="2" x2="12" y2="22"/></svg>',
    alignLeft: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="15" y2="12"/><line x1="3" y1="18" x2="18" y2="18"/></svg>',
    alignCenter: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="6" y1="12" x2="18" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/></svg>',
    alignRight: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="9" y1="12" x2="21" y2="12"/><line x1="6" y1="18" x2="21" y2="18"/></svg>',
    // Container toolbar icons
    paddingV: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="3" x2="12" y2="21"/><polyline points="8 7 12 3 16 7"/><polyline points="8 17 12 21 16 17"/></svg>',
    paddingH: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="12" x2="21" y2="12"/><polyline points="7 8 3 12 7 16"/><polyline points="17 8 21 12 17 16"/></svg>',
    split: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="12" y1="3" x2="12" y2="21"/><line x1="3" y1="12" x2="21" y2="12"/></svg>',
    merge: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="3" width="18" height="18" rx="2"/></svg>',
    // Display mode icons (Figma-style)
    displayBlock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="4" y="6" width="16" height="12" rx="2"/></svg>',
    displayVFlex: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="4" y="3" width="16" height="7" rx="1.5"/><rect x="4" y="14" width="16" height="7" rx="1.5"/></svg>',
    displayHFlex: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="3" y="4" width="7" height="16" rx="1.5"/><rect x="14" y="4" width="7" height="16" rx="1.5"/></svg>',
    displayGrid: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
    // Margin icons
    marginV: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="6" y="6" width="12" height="12" rx="1" stroke-dasharray="3 2"/><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/></svg>',
    marginH: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="6" y="6" width="12" height="12" rx="1" stroke-dasharray="3 2"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/></svg>',
    gapV: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="7" x2="21" y2="7"/><line x1="6" y1="12" x2="18" y2="12"/><line x1="3" y1="17" x2="21" y2="17"/></svg>',
    gapH: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="7" y1="3" x2="7" y2="21"/><line x1="12" y1="6" x2="12" y2="18"/><line x1="17" y1="3" x2="17" y2="21"/></svg>',
    borderW: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><line x1="3" y1="12" x2="21" y2="12"/></svg>',
    borderR: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 9V5a2 2 0 0 1 2-2h4"/><path d="M3 15v4a2 2 0 0 0 2 2h4"/><path d="M15 3h4a2 2 0 0 1 2 2v4"/><path d="M15 21h4a2 2 0 0 0 2-2v-4"/></svg>',
    textContent: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 6.1H3"/><path d="M21 12.1H3"/><path d="M15.1 18H3"/></svg>',
    droplet: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/></svg>',
    // Device icons for viewport indicator
    phone: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>',
    tablet: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="2" width="16" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>',
    monitor: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>',
    attachment: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>',
    dimension: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M16 3h3a2 2 0 0 1 2 2v3"/><path d="M8 21H5a2 2 0 0 1-2-2v-3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/><path d="M8 12h8"/><path d="m10 10-2 2 2 2"/><path d="m14 10 2 2-2 2"/></svg>',
    spacing: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="5" width="14" height="14" rx="2"/><path d="M9 2v3"/><path d="M15 2v3"/><path d="M9 19v3"/><path d="M15 19v3"/></svg>',
    layout: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M9 21V9"/></svg>',
    code: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m8 9-3 3 3 3"/><path d="m16 9 3 3-3 3"/><path d="m14 5-4 14"/></svg>',
    variants: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="12" cy="18" r="2"/><path d="M8 7.2 11 16"/><path d="m16 7.2-3 8.8"/></svg>',
    sparkles: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.4 3.6L7 8l3.6 1.4L12 13l1.4-3.6L17 8l-3.6-1.4Z"/><path d="m19 14-.9 2.1L16 17l2.1.9L19 20l.9-2.1L22 17l-2.1-.9Z"/><path d="m5 14-.7 1.3L3 16l1.3.7L5 18l.7-1.3L7 16l-1.3-.7Z"/></svg>',
  };

  const EDIT_CATEGORY_CATALOG = {
    content: { label: 'Content', icon: ICONS.textContent, description: 'Rewrite what the Target says' },
    font: { label: 'Typography', icon: ICONS.typeSize, description: 'Shape how the text reads' },
    sizing: { label: 'Dimensions', icon: ICONS.dimension, description: 'Control the Target footprint' },
    spacing: { label: 'Spacing', icon: ICONS.spacing, description: 'Tune space inside and around it' },
    layout: { label: 'Layout', icon: ICONS.layout, description: 'Arrange children and alignment' },
    appearance: { label: 'Appearance', icon: ICONS.droplet, description: 'Tune surface, border, and color' },
    'raw-css': { label: 'Advanced CSS', icon: ICONS.code, description: 'Add a precise override' },
  };

  const EDIT_CATEGORY_KEYS = {
    text: ['content', 'font', 'sizing', 'spacing', 'raw-css'],
    container: ['sizing', 'spacing', 'layout', 'appearance', 'raw-css'],
    both: ['content', 'font', 'sizing', 'spacing', 'layout', 'appearance', 'raw-css'],
  };

  const EDIT_PROPERTY_CATEGORIES = {
    copyChange: 'content',
    fontSize: 'font',
    fontWeight: 'font',
    lineHeight: 'font',
    textAlign: 'font',
    color: 'font',
    width: 'sizing',
    minWidth: 'sizing',
    maxWidth: 'sizing',
    height: 'sizing',
    minHeight: 'sizing',
    maxHeight: 'sizing',
    paddingTop: 'spacing',
    paddingRight: 'spacing',
    paddingBottom: 'spacing',
    paddingLeft: 'spacing',
    marginTop: 'spacing',
    marginRight: 'spacing',
    marginBottom: 'spacing',
    marginLeft: 'spacing',
    display: 'layout',
    flexDirection: 'layout',
    flexWrap: 'layout',
    gap: 'layout',
    columnGap: 'layout',
    rowGap: 'layout',
    justifyContent: 'layout',
    alignItems: 'layout',
    gridTemplateColumns: 'layout',
    gridTemplateRows: 'layout',
    backgroundColor: 'appearance',
    borderColor: 'appearance',
    borderWidth: 'appearance',
    borderRadius: 'appearance',
    borderStyle: 'appearance',
  };

  const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
  const kbdHint = isMac ? '\u2318\u21A9' : 'Ctrl+Enter';
  const MAX_IMAGE_ATTACHMENT_BYTES = 1024 * 1024;
  const MAX_IMAGE_ATTACHMENT_DATA_URL_LENGTH = 1_400_000;
  const MAX_IMAGE_ATTACHMENTS = 3;
  const IMAGE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

  // --- Prop configs per element type ---

  const TEXT_PROP_CONFIG = {
    fontSize:   { step: 1, shiftStep: 10, min: 1, max: 999, unit: 'px' },
    fontWeight: { step: 100, shiftStep: 100, min: 100, max: 900, unit: '' },
    lineHeight: { step: 1, shiftStep: 10, min: 1, max: 999, unit: 'px' },
  };

  const CONTAINER_PROP_CONFIG = {
    paddingTop:    { step: 1, shiftStep: 10, min: 0, max: 999, unit: 'px' },
    paddingRight:  { step: 1, shiftStep: 10, min: 0, max: 999, unit: 'px' },
    paddingBottom: { step: 1, shiftStep: 10, min: 0, max: 999, unit: 'px' },
    paddingLeft:   { step: 1, shiftStep: 10, min: 0, max: 999, unit: 'px' },
    marginTop:     { step: 1, shiftStep: 10, min: -999, max: 999, unit: 'px' },
    marginRight:   { step: 1, shiftStep: 10, min: -999, max: 999, unit: 'px' },
    marginBottom:  { step: 1, shiftStep: 10, min: -999, max: 999, unit: 'px' },
    marginLeft:    { step: 1, shiftStep: 10, min: -999, max: 999, unit: 'px' },
    gap:           { step: 1, shiftStep: 10, min: 0, max: 999, unit: 'px' },
    borderWidth:   { step: 1, shiftStep: 1,  min: 0, max: 20,  unit: 'px' },
    borderRadius:  { step: 1, shiftStep: 10, min: 0, max: 999, unit: 'px' },
  };

  function init() {
    WaypointEvents.on('inspection:elementClicked', onElementClicked);
    WaypointEvents.on('annotation:edit', onEditRequested);
    WaypointEvents.on('multi-target:compose', onMultiTargetCompose);
  }

  function getTabsForType(elType) {
    return EDIT_CATEGORY_KEYS[elType].map(key => ({ key, ...EDIT_CATEGORY_CATALOG[key] }));
  }

  function getSavedEditCategories(annotation, tabs) {
    const availableCategories = new Set(tabs.map(tab => tab.key));
    const savedCategories = new Set();
    for (const property of Object.keys(annotation?.pending_changes || {})) {
      const category = EDIT_PROPERTY_CATEGORIES[property];
      savedCategories.add(availableCategories.has(category) ? category : 'raw-css');
    }
    if (typeof annotation?.css === 'string' && annotation.css.trim()) savedCategories.add('raw-css');
    return savedCategories;
  }

  // Raw CSS properties to show — expanded computed styles
  const RAW_CSS_PROPS = [
    { css: 'display', js: 'display' },
    { css: 'position', js: 'position', skip: v => v === 'static' },
    { css: 'font-size', js: 'fontSize' },
    { css: 'font-weight', js: 'fontWeight' },
    { css: 'line-height', js: 'lineHeight' },
    { css: 'text-align', js: 'textAlign' },
    { css: 'color', js: 'color' },
    { css: 'background-color', js: 'backgroundColor', skip: v => v === 'rgba(0, 0, 0, 0)' },
    { css: 'padding-top', js: 'paddingTop' },
    { css: 'padding-right', js: 'paddingRight' },
    { css: 'padding-bottom', js: 'paddingBottom' },
    { css: 'padding-left', js: 'paddingLeft' },
    { css: 'margin-top', js: 'marginTop' },
    { css: 'margin-right', js: 'marginRight' },
    { css: 'margin-bottom', js: 'marginBottom' },
    { css: 'margin-left', js: 'marginLeft' },
    { css: 'gap', js: 'gap', skip: v => v === 'normal' || v === '0px' },
    { css: 'flex-direction', js: 'flexDirection', skip: (v, s) => s.display !== 'flex' && s.display !== 'inline-flex' },
    { css: 'flex-wrap', js: 'flexWrap', skip: (v, s) => s.display !== 'flex' && s.display !== 'inline-flex' },
    { css: 'justify-content', js: 'justifyContent', skip: (v, s) => s.display !== 'flex' && s.display !== 'inline-flex' },
    { css: 'align-items', js: 'alignItems', skip: (v, s) => s.display !== 'flex' && s.display !== 'inline-flex' },
    { css: 'grid-template-columns', js: 'gridTemplateColumns', skip: (v, s) => s.display !== 'grid' },
    { css: 'grid-template-rows', js: 'gridTemplateRows', skip: (v, s) => s.display !== 'grid' },
    { css: 'border-width', js: 'borderTopWidth' },
    { css: 'border-radius', js: 'borderRadius' },
    { css: 'border-style', js: 'borderStyle', skip: v => v === 'none' },
    { css: 'border-color', js: 'borderColor', skip: (v, s) => s.borderStyle === 'none' },
    { css: 'width', js: 'width' },
    { css: 'min-width', js: 'minWidth', skip: v => v === '0px' },
    { css: 'max-width', js: 'maxWidth', skip: v => v === 'none' },
    { css: 'height', js: 'height' },
    { css: 'min-height', js: 'minHeight', skip: v => v === '0px' },
    { css: 'max-height', js: 'maxHeight', skip: v => v === 'none' }
  ];

  function buildRawCssContent(context) {
    const s = window.getComputedStyle(context._element || document.body);
    const lines = [];
    for (const prop of RAW_CSS_PROPS) {
      const val = s[prop.js];
      if (prop.skip && prop.skip(val, s)) continue;
      lines.push(`${prop.css}: ${val};`);
    }
    // Add dimensions
    const pos = context.position || {};
    if (pos.width != null) {
      lines.push(`width: ${Math.round(pos.width)}px;`);
      lines.push(`height: ${Math.round(pos.height)}px;`);
    }
    return lines.join('\n');
  }

  function kebabToCamel(str) {
    return str.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  }

  async function onElementClicked({ element, clientX, clientY, shiftKey = false }) {
    if (globalThis.WaypointJournal?.isActive()) return;
    if (WaypointMultiTargetSelection.shouldHandle(shiftKey)) return;
    const context = await WaypointElementContext.generate(element);
    return show(element, context, null, clientX, clientY);
  }

  function onMultiTargetCompose({ selections, draft }) {
    if (globalThis.WaypointJournal?.isActive()) return;
    const first = selections[0];
    return show(first.element, first.context, null, first.clientX, first.clientY, { selections, draft });
  }

  async function onEditRequested({ annotation, element, targetElements, targetIndex = 0 }) {
    if (globalThis.WaypointTextNotes?.handles(annotation)) {
      dismiss();
      WaypointTextNotes.edit(annotation, element);
      return;
    }
    WaypointInspectionMode.tempDisable();
    if (WaypointVariantPicker.handles(annotation)) {
      dismiss();
      WaypointVariantPicker.show(annotation, element);
      return;
    }
    const context = await WaypointElementContext.generate(element);
    return show(element, context, annotation, null, null, { targetElements, targetIndex });
  }

  // --- Show popover ---

  async function show(targetElement, context, existingAnnotation, clickX, clickY, options = {}) {
    dismiss();

    const root = WaypointShadowHost.getRoot();
    if (!root) return;

    const isEdit = !!existingAnnotation;
    const existingTargets = isEdit ? WaypointAnnotationTargets.get(existingAnnotation) : [];
    const selections = options.selections || [];
    const isMultiTarget = existingTargets.length > 1 || selections.length > 1;
    const targetElements = selections.length
      ? selections.map(selection => selection.element)
      : options.targetElements || [targetElement];
    let focusedTargetIndex = options.targetIndex || 0;
    const lifecycleLocked = isEdit && existingAnnotation.status !== 'pending';
    const presentationLocked = lifecycleLocked || WaypointVariantPicker.locksPresentation(existingAnnotation);
    const isHistorical = ['resolved', 'discarded'].includes(existingAnnotation?.status);
    const tabsLocked = presentationLocked && !isHistorical;
    const isFile = WaypointAPI.isFileProtocol();
    const elType = classifyElement(targetElement);
    const showDesignActions = !!existingAnnotation?.design_intent || await WaypointAPI.getShowDesignActions();

    // Target highlight
    positionTargetHighlights(targetElements, focusedTargetIndex);

    // Anchor wrapper (full viewport, catches outside clicks)
    const anchor = document.createElement('div');
    anchor.className = 'waypoint-popover-anchor';
    root.appendChild(anchor);

    // Popover card
    const popover = document.createElement('div');
    popover.className = `waypoint-popover${isMultiTarget ? ' waypoint-popover-multi-target' : ''}`;

    // Warning bar (file protocol only — server status is shown in toolbar/settings)
    let warningHTML = '';
    if (isFile) {
      warningHTML = `<div class="waypoint-warning">${ICONS.warning}<span>Local file mode</span></div>`;
    }
    const workNotice = existingAnnotation?.status === 'pending' ? existingAnnotation.work_notice : null;
    const workNoticeTitle = workNotice?.code === 'workflow_unavailable'
      ? 'Design workflow unavailable'
      : 'Design workflow needs attention';
    const workNoticeGuidance = workNotice?.code === 'workflow_unavailable'
      ? 'Set up Impeccable, then claim this Annotation again.'
      : 'Review the notice, then claim this Annotation to retry.';
    const workNoticeHTML = workNotice ? `
      <div class="waypoint-work-notice" role="status">
        <div class="waypoint-work-notice-copy">
          <strong>${workNoticeTitle}</strong>
          <span>${escapeHTML(workNotice.summary)}</span>
          <span>${workNoticeGuidance}</span>
        </div>
        <button class="waypoint-work-notice-dismiss" type="button">Dismiss</button>
      </div>
    ` : '';
    const historicalStatus = isHistorical ? existingAnnotation.status : null;
    const readOnlyNoticeHTML = isHistorical ? `
      <div class="waypoint-readonly-notice" id="waypoint-readonly-notice" role="note">
        <strong>Read-only history</strong>
        <span>This annotation was ${historicalStatus} and can no longer be edited.</span>
      </div>
    ` : '';

    // Original computed values — use pending_changes.*.original when editing
    const pc = isEdit ? existingAnnotation.pending_changes : null;
    const s = context.styles;

    // Build panel HTML based on element type
    const hasText = elType === 'text' || elType === 'both';
    const textParts = hasText ? buildTextToolbarHTML(pc, s) : null;
    const containerParts = (elType === 'container' || elType === 'both') ? buildContainerToolbarHTML(pc, s) : null;
    const sizingParts = buildSizingToolbarHTML(pc, s);

    // Assemble panel content
    const panelContent = {};
    if (hasText) panelContent.content = buildContentToolbarHTML(targetElement, pc);
    if (textParts) panelContent.font = textParts.font;
    panelContent.sizing = sizingParts.sizing;
    panelContent.spacing = sizingParts.spacing;
    if (containerParts) panelContent.layout = containerParts.layout;
    if (containerParts) panelContent.appearance = containerParts.border + containerParts.colorRows;

    // Store element reference for Raw CSS computed style reading
    context._element = targetElement;
    const rawCssInitial = buildRawCssContent(context);
    const hasCssRules = !!(existingAnnotation?.css);
    panelContent['raw-css'] = `
      <div class="waypoint-raw-css-section">
        <button class="waypoint-raw-css-toggle" type="button">
          <span class="waypoint-raw-css-chevron${hasCssRules ? '' : ' open'}">${ICONS.chevron}</span>
          <span class="waypoint-raw-css-label">Inline overrides</span>
        </button>
        <div class="waypoint-raw-css-collapsible" style="display:${hasCssRules ? 'none' : ''}">
          <textarea class="waypoint-raw-css" spellcheck="false">${escapeHTML(rawCssInitial)}</textarea>
        </div>
      </div>
      <div class="waypoint-raw-css-section">
        <button class="waypoint-raw-css-toggle" type="button">
          <span class="waypoint-raw-css-chevron${hasCssRules ? ' open' : ''}">${ICONS.chevron}</span>
          <span class="waypoint-raw-css-label">CSS rules <span class="waypoint-raw-css-hint">:hover, ::before, @media…</span></span>
        </button>
        <div class="waypoint-raw-css-collapsible" style="display:${hasCssRules ? '' : 'none'}">
          <textarea class="waypoint-css-rules" spellcheck="false" placeholder="${escapeHTML(context.selector)} {\n  \n}">${escapeHTML(existingAnnotation?.css || '')}</textarea>
        </div>
      </div>`;

    // Build tabs — cold start: no active tab, all panels hidden
    const tabs = getTabsForType(elType);
    const savedEditCategories = getSavedEditCategories(existingAnnotation, tabs);
    const tabBarHTML = tabs.map(t => {
      const hasSavedChanges = savedEditCategories.has(t.key);
      const savedChangesAttributes = hasSavedChanges
        ? ` data-saved-changes="true" aria-label="${t.label}, contains saved changes"`
        : ` aria-label="${t.label}"`;
      const savedChangesDot = hasSavedChanges
        ? '<span class="waypoint-tab-saved-dot" aria-hidden="true"></span>'
        : '';
      return `<button class="waypoint-tab" id="waypoint-edit-${t.key}-control" data-tab="${t.key}" type="button" aria-expanded="false" aria-controls="waypoint-edit-${t.key}-panel" title="${t.label}"${savedChangesAttributes} ${tabsLocked ? 'disabled' : ''}>${savedChangesDot}<span class="waypoint-tab-icon">${t.icon}</span><span class="waypoint-tab-label">${t.label}</span></button>`;
    }).join('');
    const panelsHTML = tabs.map(t =>
      `<div class="waypoint-tab-panel" id="waypoint-edit-${t.key}-panel" data-tab-panel="${t.key}" role="region" aria-labelledby="waypoint-edit-${t.key}-control" style="display:none"><div class="waypoint-tab-panel-heading"><strong>${t.label}</strong><span>${t.description}</span></div>${panelContent[t.key] || ''}</div>`
    ).join('');

    // Build short selector label for title
    const selectorLabel = isMultiTarget
      ? `${existingTargets.length || selections.length} Targets`
      : context.classes.length
      ? `${context.tag}.${context.classes[0]}`
      : context.tag;
    const resolutionRecord = existingAnnotation?.resolution_record;
    const targetCount = existingTargets.length || selections.length;
    const targetNavigatorHTML = isMultiTarget ? `
      <nav class="waypoint-target-navigator" aria-label="Preview Annotation Targets">
        <div class="waypoint-target-navigator-copy">
          <strong>Preview Targets</strong>
          <span class="waypoint-shared-annotation-note">One annotation applies to all ${targetCount} Targets</span>
        </div>
        <div class="waypoint-target-navigator-controls">
          <button class="waypoint-target-previous" type="button" aria-label="Preview previous available Target">${ICONS.chevron}</button>
          <span class="waypoint-target-steps" aria-hidden="true">
            ${Array.from({ length: targetCount }, (_, index) => `<span class="waypoint-target-step${index === focusedTargetIndex ? ' active' : ''}${targetElements[index]?.isConnected ? '' : ' unavailable'}">${String.fromCharCode(97 + index)}</span>`).join('')}
          </span>
          <span class="waypoint-target-position" aria-live="polite">Target ${String.fromCharCode(97 + focusedTargetIndex)} of ${targetCount}</span>
          <button class="waypoint-target-next" type="button" aria-label="Preview next available Target">${ICONS.chevron}</button>
        </div>
      </nav>
    ` : '';
    const resolutionHTML = resolutionRecord ? `
      <section class="waypoint-resolution-record" aria-label="Resolution history">
        <div class="waypoint-resolution-label">Resolution</div>
        <p class="waypoint-resolution-summary">${escapeHTML(resolutionRecord.summary)}</p>
        <div class="waypoint-resolution-label">Verification</div>
        <ul class="waypoint-resolution-verification">
          ${resolutionRecord.verification.map(item => `<li>${escapeHTML(item)}</li>`).join('')}
        </ul>
      </section>
    ` : '';

    popover.innerHTML = `
      <div class="waypoint-drag-handle"></div>
      <div class="waypoint-popover-title">
        <span>${isHistorical ? `Viewing ${historicalStatus} annotation` : 'Editing'} <code>${escapeHTML(selectorLabel)}</code></span>
        <button class="waypoint-design-reset" type="button" title="${presentationLocked ? 'Finalized Variant presentation' : 'Reset all'}" ${presentationLocked ? 'disabled' : ''}>${ICONS.reset}</button>
      </div>
      ${targetNavigatorHTML}
      ${warningHTML}
      ${workNoticeHTML}
      ${readOnlyNoticeHTML}
      <div class="waypoint-popover-body">
        ${resolutionHTML}
        <div class="waypoint-input-wrap">
          <textarea class="waypoint-textarea" placeholder="What should change?" maxlength="1000" ${isHistorical ? 'readonly aria-describedby="waypoint-readonly-notice"' : ''}>${escapeHTML(isEdit ? existingAnnotation.comment : options.draft?.comment || '')}</textarea>
          ${isHistorical ? '' : `<span class="waypoint-kbd-hint">${kbdHint} to save</span>`}
        </div>
        <section class="waypoint-element-edits" aria-labelledby="waypoint-element-edits-title">
          <div class="waypoint-element-edits-heading">
            <span>
              <strong id="waypoint-element-edits-title">Element edits</strong>
              <small>Preview precise changes on the page</small>
            </span>
          </div>
          <div class="waypoint-tab-bar" role="group" aria-label="Element edit categories">${tabBarHTML}</div>
          <div class="waypoint-design-toolbar">${panelsHTML}</div>
        </section>
        <div class="waypoint-annotation-options" role="group" aria-label="Annotation options">
          <div class="waypoint-annotation-attachments">
            <label class="waypoint-attachment-button">
              <input class="waypoint-image-attachment-input" type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple>
              <span class="waypoint-attachment-button-icon">${ICONS.attachment}</span>
              <span class="waypoint-attachment-button-label">Add image</span>
            </label>
            <span class="waypoint-attachment-status" aria-live="polite"></span>
          </div>
          <section class="waypoint-agent-direction waypoint-design-actions waypoint-design-intent-row" aria-labelledby="waypoint-agent-direction-title">
            <div class="waypoint-agent-direction-heading">
              <strong id="waypoint-agent-direction-title">Agent direction</strong>
              <span>Optional guided workflow</span>
            </div>
            <div class="waypoint-agent-direction-choices">
              <label class="waypoint-variant-intent-label">
                <span class="waypoint-agent-direction-icon">${ICONS.variants}</span>
                <span class="waypoint-variant-intent-title">Variants</span>
                <input class="waypoint-variant-intent" type="checkbox" ${existingAnnotation?.variant_intent ? 'checked' : ''} ${isHistorical ? 'disabled' : ''}>
              </label>
              ${showDesignActions ? `
              <label class="waypoint-variant-intent-label waypoint-design-intent-label">
                <span class="waypoint-agent-direction-icon">${ICONS.sparkles}</span>
                <span class="waypoint-variant-intent-title">Design Actions</span>
                <input class="waypoint-variant-intent waypoint-design-intent" type="checkbox" aria-label="Use Design Actions" ${existingAnnotation?.design_intent ? 'checked' : ''} ${isHistorical ? 'disabled' : ''}>
              </label>
              ` : ''}
            </div>
            <div class="waypoint-variant-intent-note" ${existingAnnotation?.variant_intent ? '' : 'hidden'}>
              ${ICONS.variants}<span>3 by default · Ask for 2–6 in your brief.</span>
            </div>
            ${showDesignActions ? `
              <div class="waypoint-design-action-catalog" ${existingAnnotation?.design_intent ? '' : 'hidden'}>
                <div class="waypoint-design-action-heading">
                  <span class="waypoint-design-action-state" aria-live="polite"></span>
                  <a class="waypoint-design-action-dependency waypoint-design-intent-dependency" href="https://github.com/pbakaus/impeccable" target="_blank" rel="noopener">Requires Impeccable</a>
                </div>
                <div class="waypoint-design-action-grid" role="group" aria-label="Choose one Design Action">
                  ${WaypointDesignIntent.catalog.map(item => `
                    <button class="waypoint-design-action" type="button" data-action="${item.action}" aria-pressed="${existingAnnotation?.design_intent?.action === item.action}" ${isHistorical ? 'disabled' : ''}>${item.label}</button>
                  `).join('')}
                </div>
                <span class="waypoint-design-action-description" role="status" aria-live="polite"></span>
              </div>
            ` : ''}
          </section>
        </div>
      </div>
      <div class="waypoint-popover-footer">
        <div class="waypoint-footer-left">
          ${isEdit ? `<button class="waypoint-btn-icon waypoint-delete-btn" title="Delete">${ICONS.trash}</button>` : ''}
          ${isMultiTarget && !isEdit ? '<button class="waypoint-btn waypoint-btn-secondary waypoint-edit-selection-btn" type="button">Edit selection</button>' : ''}
          ${isMultiTarget ? '' : `<span class="waypoint-viewport-info">${getDeviceIcon(window.innerWidth)} ${window.innerWidth}w</span>`}
        </div>
        <div class="waypoint-footer-right">
          <button class="waypoint-btn waypoint-btn-secondary waypoint-cancel-btn">${isHistorical ? 'Close' : 'Cancel'}</button>
          <button class="waypoint-btn waypoint-btn-primary waypoint-save-btn">${isEdit ? 'Save' : 'Save as pointer'}</button>
        </div>
      </div>
    `;

    anchor.appendChild(popover);
    currentPopover = anchor;

    // Position
    positionPopover(anchor, targetElement, clickX, clickY);
    if (isMultiTarget && !isEdit) {
      popover.style.top = 'auto';
      popover.style.bottom = '84px';
      popover.style.left = '50%';
      popover.style.transform = 'translateX(-50%)';
    }

    // Wire drag handle
    const dragHandle = popover.querySelector('.waypoint-drag-handle');
    wireDragHandle(dragHandle, popover);

    // Wire up
    const textarea = popover.querySelector('.waypoint-textarea');
    const saveBtn = popover.querySelector('.waypoint-save-btn');
    const cancelBtn = popover.querySelector('.waypoint-cancel-btn');
    const deleteBtn = popover.querySelector('.waypoint-delete-btn');
    const resetBtn = popover.querySelector('.waypoint-design-reset');
    const imageInput = popover.querySelector('.waypoint-image-attachment-input');
    const attachmentStatus = popover.querySelector('.waypoint-attachment-status');
    const attachmentButtonLabel = popover.querySelector('.waypoint-attachment-button-label');
    const variantIntentInput = popover.querySelector('.waypoint-variant-intent');
    const designIntentInput = popover.querySelector('.waypoint-design-intent');
    const workNoticeDismiss = popover.querySelector('.waypoint-work-notice-dismiss');
    const targetPosition = popover.querySelector('.waypoint-target-position');
    let attachments = Array.isArray(existingAnnotation?.attachments)
      ? existingAnnotation.attachments.filter(isImageAttachmentMetadata)
      : Array.isArray(options.draft?.attachments) ? options.draft.attachments.filter(isImageAttachmentMetadata) : [];
    const originalAttachments = JSON.stringify(attachments);

    // Track active element for revert-on-dismiss
    activeElement = targetElement;
    activeOriginalCssText = targetElement.style.cssText;
    activeExistingAnnotation = existingAnnotation;
    activeElType = elType;

    function focusTarget(direction) {
      if (!isMultiTarget || targetElements.length < 2) return;
      let candidate = focusedTargetIndex;
      for (let attempts = 0; attempts < targetElements.length; attempts++) {
        candidate = (candidate + direction + targetElements.length) % targetElements.length;
        if (targetElements[candidate]?.isConnected) break;
      }
      if (!targetElements[candidate]?.isConnected) return;
      focusedTargetIndex = candidate;
      currentTargetHighlights.forEach((entry, index) => {
        entry.highlight.classList.toggle('waypoint-target-highlight-focused', index === focusedTargetIndex);
      });
      targetPosition.textContent = `Target ${String.fromCharCode(97 + focusedTargetIndex)} of ${targetCount}`;
      popover.querySelectorAll('.waypoint-target-step').forEach((step, index) => {
        step.classList.toggle('active', index === focusedTargetIndex);
      });
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      targetElements[focusedTargetIndex].scrollIntoView?.({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
    }
    popover.querySelector('.waypoint-target-previous')?.addEventListener('click', () => focusTarget(-1));
    popover.querySelector('.waypoint-target-next')?.addEventListener('click', () => focusTarget(1));

    if (lifecycleLocked) {
      if (!isHistorical) textarea.disabled = true;
      designIntentInput?.setAttribute('disabled', '');
      variantIntentInput?.setAttribute('disabled', '');
      imageInput.disabled = true;
      popover.querySelectorAll('.waypoint-design-action').forEach(button => {
        button.disabled = true;
      });
    }

    workNoticeDismiss?.addEventListener('click', async () => {
      workNoticeDismiss.disabled = true;
      try {
        await WaypointAPI.dismissWorkNotice(existingAnnotation.id);
        popover.querySelector('.waypoint-work-notice')?.remove();
        delete activeExistingAnnotation.work_notice;
      } catch {
        workNoticeDismiss.disabled = false;
        workNoticeDismiss.textContent = 'Try again';
      }
    });

    // Tab switching — cold start: toolbar hidden, no active tab. Reclick deselects.
    const tabBtns = popover.querySelectorAll('.waypoint-tab');
    const tabPanels = popover.querySelectorAll('.waypoint-tab-panel');
    const designToolbar = popover.querySelector('.waypoint-design-toolbar');
    designToolbar.style.display = 'none'; // hidden until a tab is clicked
    tabBtns.forEach(tab => {
      tab.addEventListener('click', () => {
        const wasActive = tab.classList.contains('active');
        tabBtns.forEach(t => {
          t.classList.remove('active');
          t.setAttribute('aria-expanded', 'false');
        });
        if (wasActive) {
          // Deselect — back to cold start
          designToolbar.style.display = 'none';
          tabPanels.forEach(p => p.style.display = 'none');
        } else {
          tab.classList.add('active');
          tab.setAttribute('aria-expanded', 'true');
          designToolbar.style.display = '';
          tabPanels.forEach(p => p.style.display = p.dataset.tabPanel === tab.dataset.tab ? '' : 'none');
          // Auto-resize content textarea when switching to Content tab
          if (tab.dataset.tab === 'content') {
            const contentInput = popover.querySelector('.waypoint-content-input');
            if (contentInput) requestAnimationFrame(() => autoResizeContentInput(contentInput));
          }
          // Refresh raw CSS textarea when switching to it
          if (tab.dataset.tab === 'raw-css') {
            const rawTA = popover.querySelector('.waypoint-raw-css');
            if (rawTA && !rawTA._userEdited) {
              rawTA.value = buildRawCssContent(context);
            }
            // No auto-refresh for CSS rules — user content only
          }
        }
      });
    });

    // --- Collapsible toggles in CSS panel ---
    popover.querySelectorAll('.waypoint-raw-css-toggle').forEach(btn => {
      btn.addEventListener('click', () => {
        const section = btn.closest('.waypoint-raw-css-section');
        const body = section.querySelector('.waypoint-raw-css-collapsible');
        const chevron = btn.querySelector('.waypoint-raw-css-chevron');
        const isOpen = body.style.display !== 'none';
        body.style.display = isOpen ? 'none' : '';
        chevron.classList.toggle('open', !isOpen);
      });
    });

    // --- Raw CSS panel wiring ---
    const rawCssTextarea = popover.querySelector('.waypoint-raw-css');
    const rawCssOriginals = new Map();
    // Parse initial content into originals map
    rawCssInitial.split('\n').forEach(line => {
      const m = line.match(/^\s*([\w-]+)\s*:\s*(.+?)\s*;?\s*$/);
      if (m) rawCssOriginals.set(m[1], m[2]);
    });
    activeRawCssOriginals = rawCssOriginals;

    if (rawCssTextarea) {
      rawCssTextarea.addEventListener('input', () => {
        rawCssTextarea._userEdited = true;
        // Parse and apply live
        const lines = rawCssTextarea.value.split('\n');
        const seen = new Set();
        for (const line of lines) {
          const m = line.match(/^\s*([\w-]+)\s*:\s*(.+?)\s*;?\s*$/);
          if (!m) continue;
          const [, prop, val] = m;
          seen.add(prop);
          const camel = kebabToCamel(prop);
          targetElement.style[camel] = val;
        }
        // Revert props that were removed from textarea
        for (const [prop] of rawCssOriginals) {
          if (!seen.has(prop)) {
            targetElement.style[kebabToCamel(prop)] = '';
          }
        }
        popover._updateResetVisibility?.();
        popover._updateSave?.();
      });
    }

    // --- CSS Rules panel wiring ---
    const cssRulesTextarea = popover.querySelector('.waypoint-css-rules');
    const cssRulesOriginal = existingAnnotation?.css || '';
    let cssRulesPreviewStyle = null;

    if (cssRulesTextarea) {
      // Create companion <style> for live preview
      cssRulesPreviewStyle = document.createElement('style');
      cssRulesPreviewStyle.setAttribute('data-waypoint-css-preview', 'true');
      if (cssRulesOriginal) cssRulesPreviewStyle.textContent = cssRulesOriginal;
      document.head.appendChild(cssRulesPreviewStyle);
      activeCssRulesStyleEl = cssRulesPreviewStyle;

      cssRulesTextarea.addEventListener('input', () => {
        cssRulesTextarea._userEdited = true;
        cssRulesPreviewStyle.textContent = cssRulesTextarea.value;
        popover._updateResetVisibility?.();
        popover._updateSave?.();
      });
    }

    // Wire type-specific toolbar and get buildPendingChanges function
    const bpcFns = [];
    if (hasText) {
      bpcFns.push(wireContentToolbar(popover, targetElement, pc, resetBtn));
    }
    if (elType === 'text' || elType === 'both') {
      bpcFns.push(wireTextToolbar(popover, targetElement, pc, s, resetBtn));
    }
    if (elType === 'container' || elType === 'both') {
      bpcFns.push(wireContainerToolbar(popover, targetElement, pc, s, resetBtn));
    }
    bpcFns.push(wireSizingToolbar(popover, targetElement, pc, s, resetBtn));
    wireScrubbableSizingLabels(popover);

    // Raw CSS buildPendingChanges
    function buildRawCssPC() {
      if (!rawCssTextarea?._userEdited) return null;
      const changes = {};
      const lines = rawCssTextarea.value.split('\n');
      for (const line of lines) {
        const m = line.match(/^\s*([\w-]+)\s*:\s*(.+?)\s*;?\s*$/);
        if (!m) continue;
        const [, prop, val] = m;
        const orig = rawCssOriginals.get(prop);
        if (orig !== undefined && val !== orig) {
          changes[kebabToCamel(prop)] = { original: orig, value: val };
        }
      }
      return Object.keys(changes).length ? changes : null;
    }

    function buildPendingChanges() {
      const merged = {};
      for (const fn of bpcFns) {
        const result = fn();
        if (result) Object.assign(merged, result);
      }
      // Raw CSS changes — tab-specific changes take priority (already in merged)
      const rawChanges = buildRawCssPC();
      if (rawChanges) {
        for (const [k, v] of Object.entries(rawChanges)) {
          if (!merged[k]) merged[k] = v;
        }
      }
      return Object.keys(merged).length ? merged : null;
    }

    // Raw CSS reset — piggyback on resetBtn alongside text/container reset handlers
    resetBtn.addEventListener('click', () => {
      if (rawCssTextarea) {
        rawCssTextarea.value = rawCssInitial;
        rawCssTextarea._userEdited = false;
        // Revert any raw CSS inline styles
        for (const [prop] of rawCssOriginals) {
          targetElement.style[kebabToCamel(prop)] = '';
        }
      }
      // Reset CSS rules textarea
      if (cssRulesTextarea) {
        cssRulesTextarea.value = cssRulesOriginal;
        cssRulesTextarea._userEdited = false;
        if (cssRulesPreviewStyle) cssRulesPreviewStyle.textContent = cssRulesOriginal;
      }
    });

    function updateResetVisibility() {
      resetBtn.style.visibility = buildPendingChanges() ? 'visible' : 'hidden';
    }

    function updateAttachmentStatus(message = '') {
      attachmentStatus.textContent = message || (attachments.length ? `${attachments.length} image${attachments.length === 1 ? '' : 's'} attached` : 'PNG, JPEG, WebP or GIF · 1 MB each');
      attachmentButtonLabel.textContent = attachments.length ? 'Add another' : 'Add image';
      if (message) attachmentStatus.setAttribute('role', 'alert');
      else attachmentStatus.removeAttribute('role');
    }

    async function addImageAttachments(files) {
      const available = MAX_IMAGE_ATTACHMENTS - attachments.length;
      if (available <= 0) {
        updateAttachmentStatus('Up to three images can be attached.');
        return;
      }
      const selected = [...files].slice(0, available);
      if (!selected.length) return;
      try {
        const nextAttachments = await Promise.all(selected.map(readImageAttachment));
        attachments = [...attachments, ...nextAttachments];
        updateAttachmentStatus();
        updateSave();
      } catch (error) {
        updateAttachmentStatus(error.message || 'Unable to add this image.');
      }
    }

    // Apply saved pending_changes on open (edit mode)
    if (pc) {
      for (const prop of ALL_DESIGN_PROPS) {
        if (pc[prop]) targetElement.style[prop] = pc[prop].value;
      }
      if (pc.copyChange) targetElement.textContent = pc.copyChange.value;
    }
    updateResetVisibility();

    // Enable/disable save
    const updateSave = () => {
      if (lifecycleLocked) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Read only';
        return;
      }
      const text = textarea.value.trim();

      // Server status is informational only — annotations save to chrome.storage
      // regardless of server state, so never block the save button.
      if (isEdit) {
        const commentChanged = text !== (existingAnnotation.comment || '');
        const savedPC = existingAnnotation.pending_changes || null;
        const designChanged = JSON.stringify(buildPendingChanges()) !== JSON.stringify(savedPC);
        const cssRulesVal = cssRulesTextarea ? cssRulesTextarea.value : '';
        const cssRulesChanged = cssRulesVal !== cssRulesOriginal;
        const attachmentsChanged = JSON.stringify(attachments) !== originalAttachments;
        const nextDesignIntent = designIntentInput?.checked ? WaypointDesignIntent.create(selectedDesignAction) : null;
        const designIntentChanged = JSON.stringify(nextDesignIntent) !== JSON.stringify(existingAnnotation.design_intent || null);
        const nextVariantIntent = getExplicitVariantIntent(variantIntentInput);
        const savedVariantIntent = existingAnnotation.variant_intent || null;
        const variantIntentChanged = nextVariantIntent?.requested !== savedVariantIntent?.requested
          || nextVariantIntent?.default_count !== savedVariantIntent?.default_count;
        saveBtn.disabled = !commentChanged && !designChanged && !cssRulesChanged && !attachmentsChanged && !designIntentChanged && !variantIntentChanged;
        saveBtn.textContent = 'Save';
      } else {
        const cssRulesVal = cssRulesTextarea ? cssRulesTextarea.value.trim() : '';
        saveBtn.disabled = !hasMeaningfulAnnotationContent(text, buildPendingChanges(), cssRulesVal, attachments);
        saveBtn.textContent = 'Save annotation';
      }
    };
    textarea.addEventListener('input', () => {
      autoResizeCommentInput(textarea);
      updateSave();
    });
    textarea.addEventListener('paste', event => {
      const files = getPastedImageFiles(event.clipboardData);
      if (!files.length) return;
      event.preventDefault();
      addImageAttachments(files);
    });
    imageInput.addEventListener('change', () => {
      addImageAttachments(imageInput.files || []);
      imageInput.value = '';
    });
    const designActionCatalog = popover.querySelector('.waypoint-design-action-catalog');
    const designActionState = popover.querySelector('.waypoint-design-action-state');
    const designActionDescription = popover.querySelector('.waypoint-design-action-description');
    const designActionButtons = [...popover.querySelectorAll('.waypoint-design-action')];
    const variantIntentNote = popover.querySelector('.waypoint-variant-intent-note');
    variantIntentInput.checked = Boolean(existingAnnotation?.variant_intent || options.draft?.variant_intent);
    const updateVariantIntentPresentation = () => {
      variantIntentNote.hidden = !variantIntentInput.checked;
    };
    variantIntentInput.addEventListener('change', () => {
      updateVariantIntentPresentation();
      updateSave();
    });
    let selectedDesignAction = existingAnnotation?.design_intent?.action || options.draft?.design_intent?.action || null;
    if (designIntentInput) designIntentInput.checked = Boolean(existingAnnotation?.design_intent || options.draft?.design_intent);
    const updateDesignActions = () => {
      if (!designIntentInput) return;
      if (!designIntentInput.checked) selectedDesignAction = null;
      designActionCatalog.hidden = !designIntentInput.checked;
      const selectedItem = WaypointDesignIntent.catalog.find(item => item.action === selectedDesignAction);
      designActionState.textContent = selectedItem
        ? `Design Action · ${selectedItem.label}`
        : 'Design Actions · Freeform';
      designActionDescription.textContent = selectedItem?.description || '';
      designActionButtons.forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.action === selectedDesignAction));
      });
    };
    designIntentInput?.addEventListener('change', () => {
        updateDesignActions();
        updateSave();
      });
    designActionButtons.forEach(button => {
      button.addEventListener('click', () => {
        selectedDesignAction = selectedDesignAction === button.dataset.action ? null : button.dataset.action;
        updateDesignActions();
        updateSave();
      });
    });
    updateVariantIntentPresentation();
    updateDesignActions();

    // Expose updateSave and updateResetVisibility to toolbar wiring
    popover._updateSave = updateSave;
    popover._updateResetVisibility = updateResetVisibility;
    updateAttachmentStatus();
    updateSave();
    if (isHistorical) {
      popover.querySelectorAll(`
        .waypoint-design-toolbar input,
        .waypoint-design-toolbar select,
        .waypoint-design-toolbar textarea,
        .waypoint-design-toolbar button:not(.waypoint-raw-css-toggle),
        .waypoint-annotation-options input,
        .waypoint-annotation-options button,
        .waypoint-design-reset
      `).forEach(control => {
        control.disabled = true;
      });
      popover.querySelector('.waypoint-attachment-button')?.classList.add('waypoint-control-readonly');
      popover.querySelectorAll('.waypoint-variant-intent-label').forEach(label => label.classList.add('waypoint-control-readonly'));
      saveBtn.remove();
    }
    requestAnimationFrame(() => autoResizeCommentInput(textarea));

    // Focus textarea ASAP — temporarily block blur/focusout so framework doesn't react
    const prevActive = document.activeElement;
    const blurBlocker = (e) => {
      if (e.target === prevActive) {
        e.stopImmediatePropagation();
        e.stopPropagation();
      }
    };
    document.addEventListener('blur', blurBlocker, true);
    document.addEventListener('focusout', blurBlocker, true);
    if (lifecycleLocked) cancelBtn.focus();
    else {
      textarea.focus();
      if (isEdit) textarea.select();
    }
    document.removeEventListener('blur', blurBlocker, true);
    document.removeEventListener('focusout', blurBlocker, true);

    // Ensure click-to-focus works even if a framework capture-handler cancelled pointerdown
    textarea.addEventListener('pointerdown', () => textarea.focus());

    const draftSnapshot = () => ({
      comment: textarea.value,
      attachments,
      design_intent: designIntentInput?.checked ? WaypointDesignIntent.create(selectedDesignAction) : null,
      variant_intent: getExplicitVariantIntent(variantIntentInput),
    });
    const returnToSelection = () => {
      WaypointEvents.emit('multi-target:edit-selection', draftSnapshot());
      dismiss(false);
    };

    // Cancel / close
    const close = () => isMultiTarget && !isEdit ? returnToSelection() : dismiss(true);
    cancelBtn.addEventListener('click', close);
    popover.querySelector('.waypoint-edit-selection-btn')?.addEventListener('click', returnToSelection);

    // Click outside
    anchor.addEventListener('pointerdown', (e) => {
      if (e.target === anchor) close();
    });

    // ESC / Cmd+Enter
    escHandler = (e) => {
      if (e.key === 'Escape') {
        close();
      } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !saveBtn.disabled) {
        e.preventDefault();
        saveBtn.click();
      }
    };
    document.addEventListener('keydown', escHandler);

    // Delete — always revert changes (dismiss with saved=false)
    // Clear activeExistingAnnotation so dismiss doesn't re-apply old pending_changes
    if (deleteBtn && isEdit) {
      deleteBtn.addEventListener('click', async () => {
        const skip = await WaypointAPI.getSkipDeleteConfirm();
        if (skip) {
          await WaypointAPI.deleteAnnotation(existingAnnotation.id);
          WaypointEvents.emit('annotation:deleted', { id: existingAnnotation.id, annotation: existingAnnotation });
          activeExistingAnnotation = null;
          dismiss(true, true);
          return;
        }
        const confirmed = await showConfirm(root, 'Delete annotation?', 'This cannot be undone.');
        if (confirmed) {
          await WaypointAPI.deleteAnnotation(existingAnnotation.id);
          WaypointEvents.emit('annotation:deleted', { id: existingAnnotation.id, annotation: existingAnnotation });
          activeExistingAnnotation = null;
          dismiss(true, true);
        }
      });
    }

    // Save
    saveBtn.addEventListener('click', async () => {
      const comment = textarea.value.trim();
      const pendingChanges = presentationLocked ? existingAnnotation.pending_changes : buildPendingChanges();
      const cssRulesVal = cssRulesTextarea ? cssRulesTextarea.value.trim() : '';
      const cssField = cssRulesVal || null;

      if (!isEdit && !hasMeaningfulAnnotationContent(comment, pendingChanges, cssField, attachments)) return;

      if (isEdit) {
        const updates = WaypointVariantPicker.buildAnnotationUpdates(existingAnnotation, comment, pendingChanges, cssField);
        updates.attachments = attachments;
        updates.design_intent = designIntentInput?.checked ? WaypointDesignIntent.create(selectedDesignAction) : null;
        updates.variant_intent = getExplicitVariantIntent(variantIntentInput);
        await WaypointAPI.updateAnnotation(existingAnnotation.id, updates);
        WaypointEvents.emit('annotation:updated', {
          id: existingAnnotation.id,
          comment,
          pending_changes: presentationLocked ? existingAnnotation.pending_changes : pendingChanges,
          css: presentationLocked ? existingAnnotation.css : cssField,
          attachments,
          design_intent: updates.design_intent,
          variant_intent: updates.variant_intent,
        });
      } else {
        const targetInputs = selections.length
          ? selections
          : [{ element: targetElement, context, clientX: clickX, clientY: clickY }];
        const annotation = buildAnnotation(context, comment, isMultiTarget ? null : pendingChanges, targetInputs);
        if (cssField) annotation.css = cssField;
        if (attachments.length) annotation.attachments = attachments;
        const variantIntent = getExplicitVariantIntent(variantIntentInput);
        if (variantIntent) annotation.variant_intent = variantIntent;
        if (designIntentInput?.checked) annotation.design_intent = WaypointDesignIntent.create(selectedDesignAction);
        await WaypointAPI.saveAnnotation(annotation);
        WaypointEvents.emit('annotation:saved', { annotation, element: targetElement });
        if (isMultiTarget) WaypointEvents.emit('multi-target:saved');
      }

      dismiss(true, true);
    });
  }

  // --- Content (text edit) toolbar HTML + wiring ---

  function buildContentToolbarHTML(targetElement, pc) {
    const currentText = pc?.copyChange ? pc.copyChange.value : targetElement.textContent;
    return `
      <div class="waypoint-design-row waypoint-content-row">
        <span class="waypoint-design-icon waypoint-content-icon" title="Text content">${ICONS.textContent}</span>
        <textarea class="waypoint-content-input" spellcheck="false">${escapeHTML(currentText)}</textarea>
      </div>`;
  }

  function autoResizeContentInput(el) {
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 'px';
  }

  function autoResizeCommentInput(el) {
    el.style.height = 'auto';
    el.style.height = `${Math.max(el.scrollHeight, 48)}px`;
  }

  function hasMeaningfulAnnotationContent(comment, pendingChanges, css, attachments) {
    if (comment) return true;
    if (pendingChanges && Object.keys(pendingChanges).length > 0) return true;
    if (css) return true;
    return attachments.length > 0;
  }

  function isImageAttachmentMetadata(attachment) {
    return attachment
      && typeof attachment === 'object'
      && IMAGE_MIME_TYPES.has(attachment.mime_type)
      && (typeof attachment.data_url === 'string' || typeof attachment.id === 'string');
  }

  function getPastedImageFiles(clipboardData) {
    if (!clipboardData) return [];
    const items = [...(clipboardData.items || [])]
      .filter(item => item.kind === 'file' && IMAGE_MIME_TYPES.has(item.type))
      .map(item => item.getAsFile())
      .filter(Boolean);
    if (items.length) return items;
    return [...(clipboardData.files || [])].filter(file => IMAGE_MIME_TYPES.has(file.type));
  }

  function readImageAttachment(file) {
    if (!file || !IMAGE_MIME_TYPES.has(file.type)) {
      return Promise.reject(new Error('Choose a PNG, JPEG, GIF, or WebP image.'));
    }
    if (!Number.isFinite(file.size) || file.size > MAX_IMAGE_ATTACHMENT_BYTES) {
      return Promise.reject(new Error('Images must be 1 MB or smaller.'));
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Unable to read this image.'));
      reader.onload = () => {
        const dataUrl = reader.result;
        if (typeof dataUrl !== 'string' || !dataUrl.startsWith(`data:${file.type};base64,`)) {
          reject(new Error('Unable to encode this image.'));
          return;
        }
        if (dataUrl.length > MAX_IMAGE_ATTACHMENT_DATA_URL_LENGTH) {
          reject(new Error('Encoded image payload exceeds the limit.'));
          return;
        }
        resolve({
          name: String(file.name || 'image').slice(0, 160),
          mime_type: file.type,
          size_bytes: file.size,
          data_url: dataUrl,
        });
      };
      reader.readAsDataURL(file);
    });
  }

  function getExplicitVariantIntent(input) {
    return input?.checked === true ? { requested: true, default_count: 3 } : null;
  }

  function wireContentToolbar(popover, targetElement, pc, resetBtn) {
    const origText = pc?.copyChange ? pc.copyChange.original : targetElement.textContent;
    activeOriginalText = origText;
    const input = popover.querySelector('.waypoint-content-input');
    if (!input) return () => null;

    // Note: initial auto-size deferred to tab activation (panel starts hidden)

    // Focus + select all on first click
    input.addEventListener('focus', () => input.select());

    // Live-apply on input + auto-resize
    input.addEventListener('input', () => {
      activeTextDirty = true;
      targetElement.textContent = input.value;
      autoResizeContentInput(input);
      popover._updateResetVisibility?.();
      popover._updateSave?.();
    });

    // Reset handler
    resetBtn.addEventListener('click', () => {
      input.value = origText;
      targetElement.textContent = origText;
      autoResizeContentInput(input);
    });

    // Return buildPendingChanges for copy
    return function buildPendingChanges() {
      const cur = input.value;
      if (cur !== origText) {
        return { copyChange: { original: origText, value: cur } };
      }
      return null;
    };
  }

  // --- Text toolbar HTML + wiring ---

  function buildTextToolbarHTML(pc, s) {
    const origFS = pc?.fontSize ? parseFloat(pc.fontSize.original) : (parseFloat(s.fontSize) || 16);
    const origFW = pc?.fontWeight ? parseInt(pc.fontWeight.original) : (parseInt(s.fontWeight) || 400);
    const origLH = pc?.lineHeight ? parseFloat(pc.lineHeight.original) : (parseFloat(s.lineHeight) || Math.round(origFS * 1.2));
    const origTA = pc?.textAlign ? pc.textAlign.original : normalizeTextAlign(s.textAlign);
    const origColor = pc?.color ? pc.color.original : (s.color || 'rgb(0,0,0)');

    const curFS = pc?.fontSize ? parseFloat(pc.fontSize.value) : origFS;
    const curFW = pc?.fontWeight ? parseInt(pc.fontWeight.value) : origFW;
    const curLH = pc?.lineHeight ? parseFloat(pc.lineHeight.value) : origLH;
    const curTA = pc?.textAlign ? pc.textAlign.value : origTA;
    const curColor = pc?.color ? pc.color.value : origColor;
    const curColorHex = toHex(curColor);

    return {
      font: `
        <div class="waypoint-design-row">
          <span class="waypoint-design-icon" title="Font size">${ICONS.typeSize}</span>
          <div class="waypoint-stepper">
            <input class="waypoint-stepper-input" data-prop="fontSize" type="number" min="1" max="999" value="${Math.round(curFS)}">
            <span class="waypoint-stepper-unit">px</span>
          </div>
          <div class="waypoint-prop-spacer"></div>
          <span class="waypoint-design-icon" title="Font weight">${ICONS.typeWeight}</span>
          <div class="waypoint-stepper">
            <input class="waypoint-stepper-input" data-prop="fontWeight" type="number" min="100" max="900" step="100" value="${Math.round(curFW)}">
          </div>
          <div class="waypoint-prop-spacer"></div>
          <span class="waypoint-design-icon" title="Line height">${ICONS.typeLeading}</span>
          <div class="waypoint-stepper">
            <input class="waypoint-stepper-input" data-prop="lineHeight" type="number" min="1" max="999" value="${Math.round(curLH)}">
            <span class="waypoint-stepper-unit">px</span>
          </div>
        </div>
        <div class="waypoint-design-row">
          <span class="waypoint-design-icon" title="Text color">${ICONS.droplet}</span>
          <button class="waypoint-color-swatch" data-color-prop="color" type="button" style="background:${curColorHex}"></button>
          <input class="waypoint-color-input waypoint-color-input-inline" data-color-prop="color" type="text" value="${curColorHex}" placeholder="#000000">
          <div class="waypoint-prop-spacer"></div>
          <div class="waypoint-align-group">
            <button class="waypoint-align-btn ${curTA === 'left' ? 'active' : ''}" data-align="left" type="button" title="Align left">${ICONS.alignLeft}</button>
            <button class="waypoint-align-btn ${curTA === 'center' ? 'active' : ''}" data-align="center" type="button" title="Align center">${ICONS.alignCenter}</button>
            <button class="waypoint-align-btn ${curTA === 'right' ? 'active' : ''}" data-align="right" type="button" title="Align right">${ICONS.alignRight}</button>
          </div>
        </div>`
    };
  }

  function wireTextToolbar(popover, targetElement, pc, s, resetBtn) {
    const origFS = pc?.fontSize ? parseFloat(pc.fontSize.original) : (parseFloat(s.fontSize) || 16);
    const origFW = pc?.fontWeight ? parseInt(pc.fontWeight.original) : (parseInt(s.fontWeight) || 400);
    const origLH = pc?.lineHeight ? parseFloat(pc.lineHeight.original) : (parseFloat(s.lineHeight) || Math.round(origFS * 1.2));
    const origTA = pc?.textAlign ? pc.textAlign.original : normalizeTextAlign(s.textAlign);
    const origColor = pc?.color ? pc.color.original : (s.color || 'rgb(0,0,0)');

    const PROP_CONFIG = {
      fontSize:   { ...TEXT_PROP_CONFIG.fontSize, orig: origFS },
      fontWeight: { ...TEXT_PROP_CONFIG.fontWeight, orig: origFW },
      lineHeight: { ...TEXT_PROP_CONFIG.lineHeight, orig: origLH },
    };

    const alignBtns = popover.querySelectorAll('.waypoint-align-btn');
    let currentTextAlign = pc?.textAlign ? pc.textAlign.value : origTA;

    // Color state
    const colorState = { color: { orig: origColor, value: pc?.color?.value || origColor, variable: pc?.color?.variable || null } };

    // Wire numeric stepper inputs
    wireStepperInputs(popover, targetElement, PROP_CONFIG);

    // Wire text-align toggle
    alignBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        currentTextAlign = btn.dataset.align;
        targetElement.style.textAlign = currentTextAlign;
        alignBtns.forEach(b => b.classList.toggle('active', b.dataset.align === currentTextAlign));
        popover._updateResetVisibility?.();
        popover._updateSave?.();
      });
    });

    // Wire color picker
    wireColorPicker(popover, targetElement, colorState, 'color');

    // Reset handler
    resetBtn.addEventListener('click', () => {
      popover.querySelectorAll('.waypoint-stepper-input').forEach(input => {
        const cfg = PROP_CONFIG[input.dataset.prop];
        if (!cfg) return;
        input.value = Math.round(cfg.orig);
        targetElement.style[input.dataset.prop] = '';
      });
      currentTextAlign = origTA;
      targetElement.style.textAlign = '';
      alignBtns.forEach(b => b.classList.toggle('active', b.dataset.align === origTA));
      resetColorPicker(popover, targetElement, colorState, 'color', origColor);
      popover._updateResetVisibility?.();
      popover._updateSave?.();
    });

    // Return buildPendingChanges
    return function buildPendingChanges() {
      const changes = {};
      popover.querySelectorAll('.waypoint-stepper-input').forEach(input => {
        const prop = input.dataset.prop;
        const cfg = PROP_CONFIG[prop];
        if (!cfg) return;
        const cur = Math.round(parseFloat(input.value) || 0);
        if (cur !== Math.round(cfg.orig)) {
          changes[prop] = { original: Math.round(cfg.orig) + cfg.unit, value: cur + cfg.unit };
        }
      });
      if (currentTextAlign !== origTA) {
        changes.textAlign = { original: origTA, value: currentTextAlign };
      }
      // Color
      if (colorState.color.value !== colorState.color.orig) {
        const entry = { original: colorState.color.orig, value: colorState.color.value };
        if (colorState.color.variable) entry.variable = colorState.color.variable;
        changes.color = entry;
      }
      return Object.keys(changes).length ? changes : null;
    };
  }

  // --- Container toolbar HTML + wiring ---

  // Detect current display mode from computed/pending values
  function detectDisplayMode(display, flexDir) {
    const d = normalizeDisplay(display);
    if (d === 'grid') return 'grid';
    if (d === 'flex') return (flexDir === 'column' || flexDir === 'column-reverse') ? 'vflex' : 'hflex';
    return 'block';
  }

  function isReversedDir(flexDir) {
    return flexDir === 'row-reverse' || flexDir === 'column-reverse';
  }

  // 3×3 matrix: justify (cols) × align (rows) — mapped contextually by flex direction
  const JUSTIFY_3 = ['flex-start', 'center', 'flex-end'];
  const ALIGN_3 = ['flex-start', 'center', 'flex-end'];

  // Human-readable alignment label: row/col → vertical/horizontal position words
  // For hflex: justify = horizontal (left/center/right), align = vertical (top/center/bottom)
  // For vflex: justify = vertical (top/center/bottom), align = horizontal (left/center/right)
  const ALIGN_WORDS = { 'flex-start': ['top','left'], 'start': ['top','left'], 'center': ['center','center'], 'flex-end': ['bottom','right'], 'end': ['bottom','right'], 'stretch': ['top','left'], 'normal': ['top','left'], 'space-between': ['top','left'], 'space-around': ['center','center'], 'space-evenly': ['center','center'] };
  // Mini 3×3 dot grid SVG — active position gets accent color
  function alignMiniDots(jc, ai, isVert) {
    const posMap = { 'flex-start': 0, 'start': 0, 'center': 1, 'flex-end': 2, 'end': 2 };
    const activeCol = isVert ? (posMap[ai] ?? 0) : (posMap[jc] ?? 0);
    const activeRow = isVert ? (posMap[jc] ?? 0) : (posMap[ai] ?? 0);
    let dots = '';
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const isActive = r === activeRow && c === activeCol;
        const cx = 4 + c * 5;
        const cy = 4 + r * 5;
        dots += `<circle cx="${cx}" cy="${cy}" r="1.4" fill="${isActive ? 'var(--waypoint-accent-ink)' : 'currentColor'}" opacity="${isActive ? '1' : '0.35'}"/>`;
      }
    }
    return `<svg width="14" height="14" viewBox="0 0 18 18" class="waypoint-align-dots">${dots}</svg>`;
  }

  function alignLabel(jc, ai, isVert) {
    const vEntry = ALIGN_WORDS[isVert ? jc : ai] || ['top','left'];
    const hEntry = ALIGN_WORDS[isVert ? ai : jc] || ['left','left'];
    const vWord = vEntry[0];
    const hWord = hEntry[1];
    let pos;
    if (vWord === 'center' && hWord === 'center') pos = 'center';
    else if (vWord === 'center') pos = hWord;
    else if (hWord === 'center') pos = vWord;
    else pos = vWord + ' ' + hWord;
    return 'Align ' + pos;
  }

  function buildContainerToolbarHTML(pc, s) {
    // Display / layout mode
    const curDisplayRaw = normalizeDisplay(pc?.display ? pc.display.value : s.display);
    const curFlexDir = pc?.flexDirection ? pc.flexDirection.value : (s.flexDirection || 'row');
    const mode = detectDisplayMode(curDisplayRaw, curFlexDir);
    const reversed = isReversedDir(curFlexDir);
    const curFlexWrap = pc?.flexWrap ? pc.flexWrap.value : (s.flexWrap || 'nowrap');
    const isWrapped = curFlexWrap === 'wrap' || curFlexWrap === 'wrap-reverse';

    const origGap = pc?.gap ? parseFloat(pc.gap.original) : (parseFloat(s.gap) || 0);
    const curGap = pc?.gap ? parseFloat(pc.gap.value) : origGap;

    const curJC = pc?.justifyContent ? pc.justifyContent.value : (s.justifyContent || 'flex-start');
    const curAI = pc?.alignItems ? pc.alignItems.value : (s.alignItems || 'stretch');

    const curGTC = pc?.gridTemplateColumns ? pc.gridTemplateColumns.value : (s.gridTemplateColumns || '1fr');
    const curGTR = pc?.gridTemplateRows ? pc.gridTemplateRows.value : (s.gridTemplateRows || 'auto');

    // Border
    const origBW = pc?.borderWidth ? parseFloat(pc.borderWidth.original) : (parseFloat(s.borderTopWidth) || 0);
    const curBW = pc?.borderWidth ? parseFloat(pc.borderWidth.value) : origBW;
    const origBR = pc?.borderRadius ? parseFloat(pc.borderRadius.original) : (parseFloat(s.borderRadius) || 0);
    const curBR = pc?.borderRadius ? parseFloat(pc.borderRadius.value) : origBR;

    // Colors
    const origBgColor = pc?.backgroundColor ? pc.backgroundColor.original : (s.backgroundColor || 'rgba(0,0,0,0)');
    const curBgColor = pc?.backgroundColor ? pc.backgroundColor.value : origBgColor;
    const curBgHex = toHex(curBgColor);
    const origBorderColor = pc?.borderColor ? pc.borderColor.original : (s.borderColor || 'rgb(0,0,0)');
    const curBorderColor = pc?.borderColor ? pc.borderColor.value : origBorderColor;
    const curBorderHex = toHex(curBorderColor);

    const isFlex = mode === 'vflex' || mode === 'hflex';
    const isGrid = mode === 'grid';

    // Parse grid column/row counts from template values
    const gridCols = parseGridCount(curGTC);
    const gridRows = parseGridCount(curGTR);

    // Parse column-gap / row-gap from gap shorthand or individual props
    const curColGap = pc?.columnGap ? parseFloat(pc.columnGap.value) : (parseFloat(s.columnGap) || curGap);
    const curRowGap = pc?.rowGap ? parseFloat(pc.rowGap.value) : (parseFloat(s.rowGap) || curGap);

    // 3×3 alignment matrix — for vflex, swap axes so columns=H(align), rows=V(justify)
    const isVert = mode === 'vflex';
    let matrixHTML = '';
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        const jc = isVert ? JUSTIFY_3[row] : JUSTIFY_3[col];
        const ai = isVert ? ALIGN_3[col] : ALIGN_3[row];
        const isActive = curJC === jc && curAI === ai;
        const label = alignLabel(jc, ai, isVert);
        matrixHTML += `<button class="waypoint-matrix-cell ${isActive ? 'active' : ''}" data-jc="${jc}" data-ai="${ai}" type="button" title="${label}"><span class="waypoint-matrix-dot"></span></button>`;
      }
    }
    return {
      layout: `
        <div class="waypoint-design-row">
          <div class="waypoint-toggle-group waypoint-flow-group">
            <button class="waypoint-toggle-btn ${mode === 'block' ? 'active' : ''}" data-mode="block" type="button" title="Block">${ICONS.displayBlock}</button>
            <button class="waypoint-toggle-btn ${mode === 'vflex' ? 'active' : ''}" data-mode="vflex" type="button" title="Vertical flex">${ICONS.displayVFlex}</button>
            <button class="waypoint-toggle-btn ${mode === 'hflex' ? 'active' : ''}" data-mode="hflex" type="button" title="Horizontal flex">${ICONS.displayHFlex}</button>
            <button class="waypoint-toggle-btn ${mode === 'grid' ? 'active' : ''}" data-mode="grid" type="button" title="CSS Grid">${ICONS.displayGrid}</button>
          </div>
        </div>
        <div class="waypoint-flex-options" ${isFlex ? '' : 'style="display:none"'}>
          <div class="waypoint-layout-split">
            <div class="waypoint-layout-left">
              <div class="waypoint-align-matrix" data-direction="${mode}">${matrixHTML}</div>
            </div>
            <div class="waypoint-layout-right">
              <label class="waypoint-check-label">
                <input type="checkbox" class="waypoint-reverse-check" ${reversed ? 'checked' : ''}>
                <span>Reverse order</span>
              </label>
              <label class="waypoint-check-label">
                <input type="checkbox" class="waypoint-wrap-check" ${isWrapped ? 'checked' : ''}>
                <span>Wrap items</span>
              </label>
            </div>
          </div>
          <div class="waypoint-layout-split waypoint-gap-row">
            <div class="waypoint-layout-left">
              <div class="waypoint-design-row waypoint-gap-input-row ${curJC === 'space-between' ? 'disabled' : ''}">
                <span class="waypoint-gap-label">Gap space</span>
                <div class="waypoint-stepper waypoint-stepper-grow">
                  <input class="waypoint-stepper-input" data-prop="gap" type="number" min="0" max="999" value="${Math.round(curGap)}" ${curJC === 'space-between' ? 'disabled' : ''}>
                  <span class="waypoint-stepper-unit">px</span>
                </div>
              </div>
            </div>
            <div class="waypoint-layout-right">
              <label class="waypoint-check-label">
                <input type="checkbox" class="waypoint-space-auto-check" ${curJC === 'space-between' ? 'checked' : ''}>
                <span>Space auto</span>
              </label>
            </div>
          </div>
        </div>
        <div class="waypoint-grid-options" ${isGrid ? '' : 'style="display:none"'}>
          <div class="waypoint-design-row">
            <span class="waypoint-design-icon-label waypoint-design-icon-label-wide" title="Columns">Cols</span>
            <div class="waypoint-stepper waypoint-stepper-sm">
              <input class="waypoint-stepper-input waypoint-grid-cols" type="number" min="1" max="24" value="${gridCols}">
            </div>
            <div class="waypoint-prop-spacer"></div>
            <span class="waypoint-design-icon" title="Column gap">${ICONS.gapH}</span>
            <div class="waypoint-stepper waypoint-stepper-sm">
              <input class="waypoint-stepper-input waypoint-grid-col-gap" type="number" min="0" max="999" value="${Math.round(curColGap)}">
              <span class="waypoint-stepper-unit">px</span>
            </div>
          </div>
          <div class="waypoint-design-row">
            <span class="waypoint-design-icon-label waypoint-design-icon-label-wide" title="Rows">Rows</span>
            <div class="waypoint-stepper waypoint-stepper-sm">
              <input class="waypoint-stepper-input waypoint-grid-rows" type="number" min="1" max="24" value="${gridRows}">
            </div>
            <div class="waypoint-prop-spacer"></div>
            <span class="waypoint-design-icon" title="Row gap">${ICONS.gapV}</span>
            <div class="waypoint-stepper waypoint-stepper-sm">
              <input class="waypoint-stepper-input waypoint-grid-row-gap" type="number" min="0" max="999" value="${Math.round(curRowGap)}">
              <span class="waypoint-stepper-unit">px</span>
            </div>
          </div>
        </div>`,
      border: `
        <div class="waypoint-section-header"><span class="waypoint-section-label">Border</span></div>
        <div class="waypoint-design-row">
          <span class="waypoint-design-icon" title="Border radius">${ICONS.borderR}</span>
          <div class="waypoint-stepper waypoint-stepper-sm">
            <input class="waypoint-stepper-input" data-prop="borderRadius" type="number" min="0" max="999" value="${Math.round(curBR)}">
            <span class="waypoint-stepper-unit">px</span>
          </div>
          <div class="waypoint-prop-spacer"></div>
          <span class="waypoint-design-icon" title="Border width">${ICONS.borderW}</span>
          <div class="waypoint-stepper waypoint-stepper-sm">
            <input class="waypoint-stepper-input" data-prop="borderWidth" type="number" min="0" max="20" value="${Math.round(curBW)}">
            <span class="waypoint-stepper-unit">px</span>
          </div>
          <div class="waypoint-prop-spacer"></div>
          <span class="waypoint-design-icon" title="Border color">${ICONS.droplet}</span>
          <button class="waypoint-color-swatch" data-color-prop="borderColor" type="button" style="background:${curBorderHex}"></button>
          <input class="waypoint-color-input" data-color-prop="borderColor" type="text" value="${curBorderHex}" placeholder="#000000">
        </div>`,
      colorRows: `
        <div class="waypoint-section-header"><span class="waypoint-section-label">Background</span></div>
        <div class="waypoint-design-row waypoint-color-row">
          <span class="waypoint-design-icon" title="Background">${ICONS.droplet}</span>
          <button class="waypoint-color-swatch" data-color-prop="backgroundColor" type="button" style="background:${curBgHex}"></button>
          <input class="waypoint-color-input" data-color-prop="backgroundColor" type="text" value="${curBgHex}" placeholder="#000000">
        </div>`
    };
  }

  function wireContainerToolbar(popover, targetElement, pc, s, resetBtn) {
    // --- Original values ---
    const origDisplayRaw = normalizeDisplay(pc?.display ? pc.display.original : s.display);
    const origFlexDir = pc?.flexDirection ? pc.flexDirection.original : (s.flexDirection || 'row');
    const origGap = pc?.gap ? parseFloat(pc.gap.original) : (parseFloat(s.gap) || 0);
    const origJC = pc?.justifyContent ? pc.justifyContent.original : (s.justifyContent || 'flex-start');
    const origAI = pc?.alignItems ? pc.alignItems.original : (s.alignItems || 'stretch');
    const origFlexWrap = pc?.flexWrap ? pc.flexWrap.original : (s.flexWrap || 'nowrap');
    const origGTC = pc?.gridTemplateColumns ? pc.gridTemplateColumns.original : (s.gridTemplateColumns || 'none');
    const origGTR = pc?.gridTemplateRows ? pc.gridTemplateRows.original : (s.gridTemplateRows || 'none');
    const origBW = pc?.borderWidth ? parseFloat(pc.borderWidth.original) : (parseFloat(s.borderTopWidth) || 0);
    const origBR = pc?.borderRadius ? parseFloat(pc.borderRadius.original) : (parseFloat(s.borderRadius) || 0);
    const origBS = pc?.borderStyle ? pc.borderStyle.original : (s.borderStyle || 'none');
    const origBgColor = pc?.backgroundColor ? pc.backgroundColor.original : (s.backgroundColor || 'rgba(0,0,0,0)');
    const origBorderColor = pc?.borderColor ? pc.borderColor.original : (s.borderColor || 'rgb(0,0,0)');
    const origMode = detectDisplayMode(origDisplayRaw, origFlexDir);

    const PROP_CONFIG = {
      gap: { ...CONTAINER_PROP_CONFIG.gap, orig: origGap },
      borderWidth: { ...CONTAINER_PROP_CONFIG.borderWidth, orig: origBW },
      borderRadius: { ...CONTAINER_PROP_CONFIG.borderRadius, orig: origBR }
    };

    // --- State ---
    const initFlexDir = pc?.flexDirection ? pc.flexDirection.value : origFlexDir;
    let currentMode = detectDisplayMode(
      normalizeDisplay(pc?.display ? pc.display.value : s.display),
      initFlexDir
    );
    let currentReversed = isReversedDir(initFlexDir);
    let currentJC = pc?.justifyContent ? pc.justifyContent.value : origJC;
    let currentAI = pc?.alignItems ? pc.alignItems.value : origAI;
    let currentFlexWrap = pc?.flexWrap ? pc.flexWrap.value : (s.flexWrap || 'nowrap');
    let currentGTC = pc?.gridTemplateColumns ? pc.gridTemplateColumns.value : (s.gridTemplateColumns || '1fr');
    let currentGTR = pc?.gridTemplateRows ? pc.gridTemplateRows.value : (s.gridTemplateRows || 'auto');

    const colorState = {
      backgroundColor: { orig: origBgColor, value: pc?.backgroundColor?.value || origBgColor, variable: pc?.backgroundColor?.variable || null },
      borderColor: { orig: origBorderColor, value: pc?.borderColor?.value || origBorderColor, variable: pc?.borderColor?.variable || null }
    };

    const notify = () => { popover._updateResetVisibility?.(); popover._updateSave?.(); };

    wireStepperInputs(popover, targetElement, PROP_CONFIG);

    // --- Display mode selector ---
    const modeBtns = popover.querySelectorAll('[data-mode]');
    const flexOptions = popover.querySelector('.waypoint-flex-options');
    const gridOptions = popover.querySelector('.waypoint-grid-options');

    function getFlexDir(mode, rev) {
      if (mode === 'vflex') return rev ? 'column-reverse' : 'column';
      if (mode === 'hflex') return rev ? 'row-reverse' : 'row';
      return '';
    }

    function applyMode(mode) {
      currentMode = mode;
      modeBtns.forEach(b => b.classList.toggle('active', b.dataset.mode === mode));

      if (mode === 'block') {
        targetElement.style.display = 'block';
        targetElement.style.flexDirection = '';
        targetElement.style.flexWrap = '';
        targetElement.style.justifyContent = '';
        targetElement.style.alignItems = '';
        targetElement.style.gridTemplateColumns = '';
        targetElement.style.gridTemplateRows = '';
      } else if (mode === 'vflex' || mode === 'hflex') {
        targetElement.style.display = 'flex';
        targetElement.style.flexDirection = getFlexDir(mode, currentReversed);
        targetElement.style.flexWrap = currentFlexWrap;
        targetElement.style.justifyContent = currentJC;
        targetElement.style.alignItems = currentAI;
        targetElement.style.gridTemplateColumns = '';
        targetElement.style.gridTemplateRows = '';
      } else if (mode === 'grid') {
        targetElement.style.display = 'grid';
        targetElement.style.flexDirection = '';
        targetElement.style.flexWrap = '';
        targetElement.style.justifyContent = '';
        targetElement.style.alignItems = '';
        targetElement.style.gridTemplateColumns = currentGTC;
        targetElement.style.gridTemplateRows = currentGTR;
      }

      flexOptions.style.display = (mode === 'vflex' || mode === 'hflex') ? '' : 'none';
      gridOptions.style.display = mode === 'grid' ? '' : 'none';
      notify();
    }

    modeBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        applyMode(btn.dataset.mode);
        rebuildMatrix(btn.dataset.mode);
      });
    });

    // --- 3×3 alignment matrix (inline) ---
    const matrixContainer = popover.querySelector('.waypoint-align-matrix');

    function rebuildMatrix(newMode) {
      if (!matrixContainer) return;
      const isVert = newMode === 'vflex';
      matrixContainer.dataset.direction = newMode;
      let html = '';
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3; col++) {
          const jc = isVert ? JUSTIFY_3[row] : JUSTIFY_3[col];
          const ai = isVert ? ALIGN_3[col] : ALIGN_3[row];
          const isActive = currentJC === jc && currentAI === ai;
          const label = alignLabel(jc, ai, isVert);
          html += `<button class="waypoint-matrix-cell ${isActive ? 'active' : ''}" data-jc="${jc}" data-ai="${ai}" type="button" title="${label}"><span class="waypoint-matrix-dot"></span></button>`;
        }
      }
      matrixContainer.innerHTML = html;
      wireMatrixCells();
    }

    function wireMatrixCells() {
      const cells = popover.querySelectorAll('.waypoint-matrix-cell');
      cells.forEach(cell => {
        cell.addEventListener('click', () => {
          currentJC = cell.dataset.jc;
          currentAI = cell.dataset.ai;
          targetElement.style.justifyContent = currentJC;
          targetElement.style.alignItems = currentAI;
          cells.forEach(c => c.classList.toggle('active', c.dataset.jc === currentJC && c.dataset.ai === currentAI));
          // Uncheck space-auto when user picks from matrix
          if (spaceAutoCheck && spaceAutoCheck.checked) {
            spaceAutoCheck.checked = false;
            updateSpaceAutoState(false);
          }
          jcBeforeSpaceAuto = currentJC;
          notify();
        });
      });
    }
    // --- Space auto checkbox ---
    const spaceAutoCheck = popover.querySelector('.waypoint-space-auto-check');
    const gapInputRow = popover.querySelector('.waypoint-gap-input-row');
    const gapInput = popover.querySelector('.waypoint-flex-options [data-prop="gap"]');
    let jcBeforeSpaceAuto = currentJC !== 'space-between' ? currentJC : 'flex-start';

    function updateSpaceAutoState(isAuto) {
      if (gapInputRow) gapInputRow.classList.toggle('disabled', isAuto);
      if (gapInput) gapInput.disabled = isAuto;
    }

    wireMatrixCells();

    // --- Reverse checkbox ---
    const reverseCheck = popover.querySelector('.waypoint-reverse-check');
    if (reverseCheck) {
      reverseCheck.addEventListener('change', () => {
        currentReversed = reverseCheck.checked;
        targetElement.style.flexDirection = getFlexDir(currentMode, currentReversed);
        notify();
      });
    }

    // --- Wrap checkbox ---
    const wrapCheck = popover.querySelector('.waypoint-wrap-check');
    if (wrapCheck) {
      wrapCheck.addEventListener('change', () => {
        currentFlexWrap = wrapCheck.checked ? 'wrap' : 'nowrap';
        targetElement.style.flexWrap = currentFlexWrap;
        notify();
      });
    }

    if (spaceAutoCheck) {
      spaceAutoCheck.addEventListener('change', () => {
        if (spaceAutoCheck.checked) {
          jcBeforeSpaceAuto = currentJC;
          currentJC = 'space-between';
        } else {
          currentJC = jcBeforeSpaceAuto;
        }
        targetElement.style.justifyContent = currentJC;
        updateSpaceAutoState(spaceAutoCheck.checked);
        rebuildMatrix(currentMode);
        notify();
      });
    }

    // --- Grid numeric inputs (columns/rows count + per-axis gap) ---
    const gridColsInput = popover.querySelector('.waypoint-grid-cols');
    const gridRowsInput = popover.querySelector('.waypoint-grid-rows');
    const gridColGapInput = popover.querySelector('.waypoint-grid-col-gap');
    const gridRowGapInput = popover.querySelector('.waypoint-grid-row-gap');

    function applyGridCols() {
      const n = parseInt(gridColsInput?.value) || 1;
      currentGTC = gridCountToTemplate(n);
      targetElement.style.gridTemplateColumns = currentGTC;
      notify();
    }
    function applyGridRows() {
      const n = parseInt(gridRowsInput?.value) || 1;
      currentGTR = gridCountToTemplate(n);
      targetElement.style.gridTemplateRows = currentGTR;
      notify();
    }
    function applyGridGaps() {
      const cg = Math.round(parseFloat(gridColGapInput?.value) || 0);
      const rg = Math.round(parseFloat(gridRowGapInput?.value) || 0);
      targetElement.style.columnGap = cg + 'px';
      targetElement.style.rowGap = rg + 'px';
      notify();
    }
    if (gridColsInput) { gridColsInput.addEventListener('input', applyGridCols); wireNumArrowKeys(gridColsInput, applyGridCols, 1, 24); }
    if (gridRowsInput) { gridRowsInput.addEventListener('input', applyGridRows); wireNumArrowKeys(gridRowsInput, applyGridRows, 1, 24); }
    if (gridColGapInput) { gridColGapInput.addEventListener('input', applyGridGaps); wireNumArrowKeys(gridColGapInput, applyGridGaps, 0, 999); }
    if (gridRowGapInput) { gridRowGapInput.addEventListener('input', applyGridGaps); wireNumArrowKeys(gridRowGapInput, applyGridGaps, 0, 999); }

    // --- Border width special ---
    const bwInput = popover.querySelector('[data-prop="borderWidth"]');
    if (bwInput) {
      bwInput.addEventListener('input', () => {
        const bw = parseFloat(bwInput.value) || 0;
        if (bw > 0) { targetElement.style.borderStyle = 'solid'; }
        else { targetElement.style.borderStyle = ''; targetElement.style.borderWidth = ''; }
      });
    }

    wireColorPicker(popover, targetElement, colorState, 'backgroundColor');
    wireColorPicker(popover, targetElement, colorState, 'borderColor');

    // --- Reset ---
    resetBtn.addEventListener('click', () => {
      popover.querySelectorAll('.waypoint-stepper-input').forEach(input => {
        const cfg = PROP_CONFIG[input.dataset.prop];
        if (!cfg) return;
        input.value = Math.round(cfg.orig);
        targetElement.style[input.dataset.prop] = '';
      });
      // Display mode
      currentMode = origMode;
      targetElement.style.display = '';
      targetElement.style.flexDirection = '';
      targetElement.style.flexWrap = '';
      targetElement.style.justifyContent = '';
      targetElement.style.alignItems = '';
      targetElement.style.gridTemplateColumns = '';
      targetElement.style.gridTemplateRows = '';
      targetElement.style.gap = '';
      modeBtns.forEach(b => b.classList.toggle('active', b.dataset.mode === origMode));
      flexOptions.style.display = (origMode === 'vflex' || origMode === 'hflex') ? '' : 'none';
      gridOptions.style.display = origMode === 'grid' ? '' : 'none';
      // Justify / align / wrap
      currentJC = origJC; currentAI = origAI;
      currentReversed = isReversedDir(origFlexDir);
      currentFlexWrap = origFlexWrap;
      if (reverseCheck) reverseCheck.checked = currentReversed;
      if (wrapCheck) wrapCheck.checked = (origFlexWrap === 'wrap' || origFlexWrap === 'wrap-reverse');
      jcBeforeSpaceAuto = origJC !== 'space-between' ? origJC : 'flex-start';
      if (spaceAutoCheck) { spaceAutoCheck.checked = (origJC === 'space-between'); updateSpaceAutoState(origJC === 'space-between'); }
      rebuildMatrix(origMode);
      // Grid templates
      currentGTC = origGTC; currentGTR = origGTR;
      if (gridColsInput) gridColsInput.value = parseGridCount(origGTC);
      if (gridRowsInput) gridRowsInput.value = parseGridCount(origGTR);
      if (gridColGapInput) gridColGapInput.value = 0;
      if (gridRowGapInput) gridRowGapInput.value = 0;
      targetElement.style.columnGap = '';
      targetElement.style.rowGap = '';
      // Border
      targetElement.style.borderStyle = '';
      targetElement.style.borderWidth = '';
      targetElement.style.borderRadius = '';
      resetColorPicker(popover, targetElement, colorState, 'backgroundColor', origBgColor);
      resetColorPicker(popover, targetElement, colorState, 'borderColor', origBorderColor);
      notify();
    });

    // --- buildPendingChanges ---
    return function buildPendingChanges() {
      const changes = {};

      // Display mode
      const modeDisplay = currentMode === 'grid' ? 'grid' : (currentMode === 'vflex' || currentMode === 'hflex') ? 'flex' : 'block';
      const modeFlexDir = (currentMode === 'vflex' || currentMode === 'hflex') ? getFlexDir(currentMode, currentReversed) : origFlexDir;

      if (modeDisplay !== origDisplayRaw) {
        changes.display = { original: origDisplayRaw, value: modeDisplay };
      }
      if (currentMode === 'vflex' || currentMode === 'hflex') {
        if (modeFlexDir !== origFlexDir) changes.flexDirection = { original: origFlexDir, value: modeFlexDir };
        if (currentJC !== origJC) changes.justifyContent = { original: origJC, value: currentJC };
        if (currentAI !== origAI) changes.alignItems = { original: origAI, value: currentAI };
        if (currentFlexWrap !== origFlexWrap) changes.flexWrap = { original: origFlexWrap, value: currentFlexWrap };
      }

      // Gap — flex uses single gap, grid uses column-gap/row-gap
      if (currentMode === 'vflex' || currentMode === 'hflex') {
        const gapInput = popover.querySelector('.waypoint-flex-options [data-prop="gap"]');
        const gapVal = Math.round(parseFloat(gapInput?.value) || 0);
        if (gapVal !== Math.round(origGap)) changes.gap = { original: Math.round(origGap) + 'px', value: gapVal + 'px' };
      }

      // Grid
      if (currentMode === 'grid') {
        if (currentGTC !== origGTC) changes.gridTemplateColumns = { original: origGTC, value: currentGTC };
        if (currentGTR !== origGTR) changes.gridTemplateRows = { original: origGTR, value: currentGTR };
        const cg = Math.round(parseFloat(gridColGapInput?.value) || 0);
        const rg = Math.round(parseFloat(gridRowGapInput?.value) || 0);
        const origCG = Math.round(parseFloat(s.columnGap) || origGap);
        const origRG = Math.round(parseFloat(s.rowGap) || origGap);
        if (cg !== origCG) changes.columnGap = { original: origCG + 'px', value: cg + 'px' };
        if (rg !== origRG) changes.rowGap = { original: origRG + 'px', value: rg + 'px' };
      }

      // Border
      const curBW = Math.round(parseFloat(popover.querySelector('[data-prop="borderWidth"]')?.value) || 0);
      const curBR = Math.round(parseFloat(popover.querySelector('[data-prop="borderRadius"]')?.value) || 0);
      if (curBW !== Math.round(origBW)) {
        changes.borderWidth = { original: Math.round(origBW) + 'px', value: curBW + 'px' };
        changes.borderStyle = { original: origBS, value: curBW > 0 ? 'solid' : 'none' };
      }
      if (curBR !== Math.round(origBR)) changes.borderRadius = { original: Math.round(origBR) + 'px', value: curBR + 'px' };

      // Colors
      if (colorState.backgroundColor.value !== colorState.backgroundColor.orig) {
        const entry = { original: colorState.backgroundColor.orig, value: colorState.backgroundColor.value };
        if (colorState.backgroundColor.variable) entry.variable = colorState.backgroundColor.variable;
        changes.backgroundColor = entry;
      }
      if (colorState.borderColor.value !== colorState.borderColor.orig) {
        const entry = { original: colorState.borderColor.orig, value: colorState.borderColor.value };
        if (colorState.borderColor.variable) entry.variable = colorState.borderColor.variable;
        changes.borderColor = entry;
      }

      return Object.keys(changes).length ? changes : null;
    };
  }

  // --- Sizing toolbar ---

  const SIZING_PROPS = ['width','minWidth','maxWidth','height','minHeight','maxHeight'];
  const SIZING_UNSET = { width: 'auto', minWidth: '0px', maxWidth: 'none', height: 'auto', minHeight: '0px', maxHeight: 'none' };

  function formatSizingVal(val, prop) {
    if (!val || val === SIZING_UNSET[prop]) return '';
    return val;
  }

  function buildSizingToolbarHTML(pc, s) {
    const vals = {};
    for (const p of SIZING_PROPS) {
      const raw = pc?.[p] ? pc[p].value : (s[p] || '');
      vals[p] = formatSizingVal(raw, p);
    }

    return {
      sizing: `
      <div class="waypoint-section-header"><span class="waypoint-section-label">Width</span></div>
      <div class="waypoint-sizing-row">
        <div class="waypoint-sizing-pair">
          <span class="waypoint-design-icon-label waypoint-scrubbable-label" data-scrub-target="width" title="Drag to change width">W</span>
          <div class="waypoint-stepper waypoint-stepper-sm">
            <input class="waypoint-stepper-text waypoint-sizing-input" data-sizing="width" type="text" value="${vals.width}" placeholder="Default">
          </div>
        </div>
        <div class="waypoint-sizing-pair">
          <span class="waypoint-design-icon-label waypoint-scrubbable-label" data-scrub-target="minWidth" title="Drag to change minimum width">Min</span>
          <div class="waypoint-stepper waypoint-stepper-sm">
            <input class="waypoint-stepper-text waypoint-sizing-input" data-sizing="minWidth" type="text" value="${vals.minWidth}" placeholder="—">
          </div>
        </div>
        <div class="waypoint-sizing-pair">
          <span class="waypoint-design-icon-label waypoint-scrubbable-label" data-scrub-target="maxWidth" title="Drag to change maximum width">Max</span>
          <div class="waypoint-stepper waypoint-stepper-sm">
            <input class="waypoint-stepper-text waypoint-sizing-input" data-sizing="maxWidth" type="text" value="${vals.maxWidth}" placeholder="—">
          </div>
        </div>
      </div>
      <div class="waypoint-section-header"><span class="waypoint-section-label">Height</span></div>
      <div class="waypoint-sizing-row">
        <div class="waypoint-sizing-pair">
          <span class="waypoint-design-icon-label waypoint-scrubbable-label" data-scrub-target="height" title="Drag to change height">H</span>
          <div class="waypoint-stepper waypoint-stepper-sm">
            <input class="waypoint-stepper-text waypoint-sizing-input" data-sizing="height" type="text" value="${vals.height}" placeholder="Default">
          </div>
        </div>
        <div class="waypoint-sizing-pair">
          <span class="waypoint-design-icon-label waypoint-scrubbable-label" data-scrub-target="minHeight" title="Drag to change minimum height">Min</span>
          <div class="waypoint-stepper waypoint-stepper-sm">
            <input class="waypoint-stepper-text waypoint-sizing-input" data-sizing="minHeight" type="text" value="${vals.minHeight}" placeholder="—">
          </div>
        </div>
        <div class="waypoint-sizing-pair">
          <span class="waypoint-design-icon-label waypoint-scrubbable-label" data-scrub-target="maxHeight" title="Drag to change maximum height">Max</span>
          <div class="waypoint-stepper waypoint-stepper-sm">
            <input class="waypoint-stepper-text waypoint-sizing-input" data-sizing="maxHeight" type="text" value="${vals.maxHeight}" placeholder="—">
          </div>
        </div>
      </div>`,
      spacing: buildSpacingToolbarHTML(pc, s)
    };
  }

  function buildSpacingToolbarHTML(pc, s) {
    // Padding
    const origPT = pc?.paddingTop ? parseFloat(pc.paddingTop.original) : (parseFloat(s.paddingTop) || 0);
    const origPR = pc?.paddingRight ? parseFloat(pc.paddingRight.original) : (parseFloat(s.paddingRight) || 0);
    const origPB = pc?.paddingBottom ? parseFloat(pc.paddingBottom.original) : (parseFloat(s.paddingBottom) || 0);
    const origPL = pc?.paddingLeft ? parseFloat(pc.paddingLeft.original) : (parseFloat(s.paddingLeft) || 0);
    const curPT = pc?.paddingTop ? parseFloat(pc.paddingTop.value) : origPT;
    const curPR = pc?.paddingRight ? parseFloat(pc.paddingRight.value) : origPR;
    const curPB = pc?.paddingBottom ? parseFloat(pc.paddingBottom.value) : origPB;
    const curPL = pc?.paddingLeft ? parseFloat(pc.paddingLeft.value) : origPL;
    const padNeedsSplit = (curPT !== curPB) || (curPL !== curPR);
    const padV = curPT === curPB ? `${Math.round(curPT)}` : `${Math.round(curPT)}, ${Math.round(curPB)}`;
    const padH = curPL === curPR ? `${Math.round(curPL)}` : `${Math.round(curPL)}, ${Math.round(curPR)}`;

    // Margin
    const origMT = pc?.marginTop ? parseFloat(pc.marginTop.original) : (parseFloat(s.marginTop) || 0);
    const origMR = pc?.marginRight ? parseFloat(pc.marginRight.original) : (parseFloat(s.marginRight) || 0);
    const origMB = pc?.marginBottom ? parseFloat(pc.marginBottom.original) : (parseFloat(s.marginBottom) || 0);
    const origML = pc?.marginLeft ? parseFloat(pc.marginLeft.original) : (parseFloat(s.marginLeft) || 0);
    const curMT = pc?.marginTop ? parseFloat(pc.marginTop.value) : origMT;
    const curMR = pc?.marginRight ? parseFloat(pc.marginRight.value) : origMR;
    const curMB = pc?.marginBottom ? parseFloat(pc.marginBottom.value) : origMB;
    const curML = pc?.marginLeft ? parseFloat(pc.marginLeft.value) : origML;
    const marNeedsSplit = (curMT !== curMB) || (curML !== curMR);
    const marV = curMT === curMB ? `${Math.round(curMT)}` : `${Math.round(curMT)}, ${Math.round(curMB)}`;
    const marH = curML === curMR ? `${Math.round(curML)}` : `${Math.round(curML)}, ${Math.round(curMR)}`;

    return `
      <div class="waypoint-section-header"><span class="waypoint-section-label">Padding</span></div>
      <div class="waypoint-spacing-row waypoint-padding-vh-row" ${padNeedsSplit ? 'style="display:none"' : ''}>
        <div class="waypoint-spacing-inputs">
          <span class="waypoint-design-icon waypoint-scrubbable-label" data-scrub-target="paddingVertical" data-scrub-min="0" title="Drag to change vertical padding">${ICONS.paddingV}</span>
          <div class="waypoint-stepper waypoint-stepper-grow">
            <input class="waypoint-stepper-text waypoint-pad-v" data-scrub-value="paddingVertical" type="text" value="${padV}" title="Top, Bottom">
            <span class="waypoint-stepper-unit">px</span>
          </div>
          <div class="waypoint-prop-spacer"></div>
          <span class="waypoint-design-icon waypoint-scrubbable-label" data-scrub-target="paddingHorizontal" data-scrub-min="0" title="Drag to change horizontal padding">${ICONS.paddingH}</span>
          <div class="waypoint-stepper waypoint-stepper-grow">
            <input class="waypoint-stepper-text waypoint-pad-h" data-scrub-value="paddingHorizontal" type="text" value="${padH}" title="Left, Right">
            <span class="waypoint-stepper-unit">px</span>
          </div>
        </div>
        <button class="waypoint-split-btn waypoint-pad-split-btn ${padNeedsSplit ? 'active' : ''}" type="button" title="Split padding">${padNeedsSplit ? ICONS.merge : ICONS.split}</button>
      </div>
      <div class="waypoint-spacing-row waypoint-padding-split-row" ${padNeedsSplit ? '' : 'style="display:none"'}>
        <div class="waypoint-spacing-inputs">
          <span class="waypoint-design-icon-label waypoint-scrubbable-label" data-scrub-target="paddingTop" data-scrub-min="0" title="Drag to change top padding">T</span>
          <div class="waypoint-stepper waypoint-stepper-sm">
            <input class="waypoint-stepper-input" data-prop="paddingTop" data-scrub-value="paddingTop" type="number" min="0" max="999" value="${Math.round(curPT)}">
          </div>
          <span class="waypoint-design-icon-label waypoint-scrubbable-label" data-scrub-target="paddingRight" data-scrub-min="0" title="Drag to change right padding">R</span>
          <div class="waypoint-stepper waypoint-stepper-sm">
            <input class="waypoint-stepper-input" data-prop="paddingRight" data-scrub-value="paddingRight" type="number" min="0" max="999" value="${Math.round(curPR)}">
          </div>
          <span class="waypoint-design-icon-label waypoint-scrubbable-label" data-scrub-target="paddingBottom" data-scrub-min="0" title="Drag to change bottom padding">B</span>
          <div class="waypoint-stepper waypoint-stepper-sm">
            <input class="waypoint-stepper-input" data-prop="paddingBottom" data-scrub-value="paddingBottom" type="number" min="0" max="999" value="${Math.round(curPB)}">
          </div>
          <span class="waypoint-design-icon-label waypoint-scrubbable-label" data-scrub-target="paddingLeft" data-scrub-min="0" title="Drag to change left padding">L</span>
          <div class="waypoint-stepper waypoint-stepper-sm">
            <input class="waypoint-stepper-input" data-prop="paddingLeft" data-scrub-value="paddingLeft" type="number" min="0" max="999" value="${Math.round(curPL)}">
          </div>
        </div>
        <button class="waypoint-split-btn waypoint-pad-split-btn active" type="button" title="Merge padding">${ICONS.merge}</button>
      </div>
      <div class="waypoint-section-header"><span class="waypoint-section-label">Margin</span></div>
      <div class="waypoint-spacing-row waypoint-margin-vh-row" ${marNeedsSplit ? 'style="display:none"' : ''}>
        <div class="waypoint-spacing-inputs">
          <span class="waypoint-design-icon waypoint-scrubbable-label" data-scrub-target="marginVertical" data-scrub-min="-999" title="Drag to change vertical margin">${ICONS.marginV}</span>
          <div class="waypoint-stepper waypoint-stepper-grow">
            <input class="waypoint-stepper-text waypoint-mar-v" data-scrub-value="marginVertical" type="text" value="${marV}" title="Top, Bottom">
            <span class="waypoint-stepper-unit">px</span>
          </div>
          <div class="waypoint-prop-spacer"></div>
          <span class="waypoint-design-icon waypoint-scrubbable-label" data-scrub-target="marginHorizontal" data-scrub-min="-999" title="Drag to change horizontal margin">${ICONS.marginH}</span>
          <div class="waypoint-stepper waypoint-stepper-grow">
            <input class="waypoint-stepper-text waypoint-mar-h" data-scrub-value="marginHorizontal" type="text" value="${marH}" title="Left, Right">
            <span class="waypoint-stepper-unit">px</span>
          </div>
        </div>
        <button class="waypoint-split-btn waypoint-mar-split-btn ${marNeedsSplit ? 'active' : ''}" type="button" title="Split margin">${marNeedsSplit ? ICONS.merge : ICONS.split}</button>
      </div>
      <div class="waypoint-spacing-row waypoint-margin-split-row" ${marNeedsSplit ? '' : 'style="display:none"'}>
        <div class="waypoint-spacing-inputs">
          <span class="waypoint-design-icon-label waypoint-scrubbable-label" data-scrub-target="marginTop" data-scrub-min="-999" title="Drag to change top margin">T</span>
          <div class="waypoint-stepper waypoint-stepper-sm">
            <input class="waypoint-stepper-input" data-prop="marginTop" data-scrub-value="marginTop" type="number" min="-999" max="999" value="${Math.round(curMT)}">
          </div>
          <span class="waypoint-design-icon-label waypoint-scrubbable-label" data-scrub-target="marginRight" data-scrub-min="-999" title="Drag to change right margin">R</span>
          <div class="waypoint-stepper waypoint-stepper-sm">
            <input class="waypoint-stepper-input" data-prop="marginRight" data-scrub-value="marginRight" type="number" min="-999" max="999" value="${Math.round(curMR)}">
          </div>
          <span class="waypoint-design-icon-label waypoint-scrubbable-label" data-scrub-target="marginBottom" data-scrub-min="-999" title="Drag to change bottom margin">B</span>
          <div class="waypoint-stepper waypoint-stepper-sm">
            <input class="waypoint-stepper-input" data-prop="marginBottom" data-scrub-value="marginBottom" type="number" min="-999" max="999" value="${Math.round(curMB)}">
          </div>
          <span class="waypoint-design-icon-label waypoint-scrubbable-label" data-scrub-target="marginLeft" data-scrub-min="-999" title="Drag to change left margin">L</span>
          <div class="waypoint-stepper waypoint-stepper-sm">
            <input class="waypoint-stepper-input" data-prop="marginLeft" data-scrub-value="marginLeft" type="number" min="-999" max="999" value="${Math.round(curML)}">
          </div>
        </div>
        <button class="waypoint-split-btn waypoint-mar-split-btn active" type="button" title="Merge margin">${ICONS.merge}</button>
      </div>`;
  }


  function wireSizingToolbar(popover, targetElement, pc, s, resetBtn) {
    // --- Sizing inputs (width/height/min/max) ---
    const sizingInputs = popover.querySelectorAll('.waypoint-sizing-input');
    const sizingOriginals = {};
    for (const p of SIZING_PROPS) {
      sizingOriginals[p] = pc?.[p] ? pc[p].original : (s[p] || SIZING_UNSET[p]);
    }

    sizingInputs.forEach(input => {
      const prop = input.dataset.sizing;
      input.addEventListener('input', () => {
        const val = input.value.trim();
        targetElement.style[prop] = val === '' ? '' : (/^\d+(\.\d+)?$/.test(val) ? val + 'px' : val);
        popover._updateResetVisibility?.();
        popover._updateSave?.();
      });
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        const cur = input.value.trim();
        const num = parseFloat(cur);
        if (isNaN(num)) return;
        const step = e.shiftKey ? 10 : 1;
        const delta = e.key === 'ArrowUp' ? step : -step;
        const unit = cur.replace(/^[\d.-]+/, '') || 'px';
        const newVal = Math.max(0, num + delta);
        input.value = newVal + unit;
        targetElement.style[prop] = newVal + unit;
        popover._updateResetVisibility?.();
        popover._updateSave?.();
      });
    });

    // --- Padding/Margin ---
    const origPT = pc?.paddingTop ? parseFloat(pc.paddingTop.original) : (parseFloat(s.paddingTop) || 0);
    const origPR = pc?.paddingRight ? parseFloat(pc.paddingRight.original) : (parseFloat(s.paddingRight) || 0);
    const origPB = pc?.paddingBottom ? parseFloat(pc.paddingBottom.original) : (parseFloat(s.paddingBottom) || 0);
    const origPL = pc?.paddingLeft ? parseFloat(pc.paddingLeft.original) : (parseFloat(s.paddingLeft) || 0);
    const origMT = pc?.marginTop ? parseFloat(pc.marginTop.original) : (parseFloat(s.marginTop) || 0);
    const origMR = pc?.marginRight ? parseFloat(pc.marginRight.original) : (parseFloat(s.marginRight) || 0);
    const origMB = pc?.marginBottom ? parseFloat(pc.marginBottom.original) : (parseFloat(s.marginBottom) || 0);
    const origML = pc?.marginLeft ? parseFloat(pc.marginLeft.original) : (parseFloat(s.marginLeft) || 0);

    wireStepperInputs(popover, targetElement, {
      paddingTop:    { step: 1, shiftStep: 10, min: 0, max: 999, unit: 'px', orig: origPT },
      paddingRight:  { step: 1, shiftStep: 10, min: 0, max: 999, unit: 'px', orig: origPR },
      paddingBottom: { step: 1, shiftStep: 10, min: 0, max: 999, unit: 'px', orig: origPB },
      paddingLeft:   { step: 1, shiftStep: 10, min: 0, max: 999, unit: 'px', orig: origPL },
      marginTop:     { step: 1, shiftStep: 10, min: -999, max: 999, unit: 'px', orig: origMT },
      marginRight:   { step: 1, shiftStep: 10, min: -999, max: 999, unit: 'px', orig: origMR },
      marginBottom:  { step: 1, shiftStep: 10, min: -999, max: 999, unit: 'px', orig: origMB },
      marginLeft:    { step: 1, shiftStep: 10, min: -999, max: 999, unit: 'px', orig: origML },
    });

    const notify = () => { popover._updateResetVisibility?.(); popover._updateSave?.(); };
    let padSplit = popover.querySelector('.waypoint-padding-split-row')?.style.display !== 'none';
    let marSplit = popover.querySelector('.waypoint-margin-split-row')?.style.display !== 'none';

    const padVInput = popover.querySelector('.waypoint-pad-v');
    const padHInput = popover.querySelector('.waypoint-pad-h');
    const padVHRow = popover.querySelector('.waypoint-padding-vh-row');
    const padSplitRow = popover.querySelector('.waypoint-padding-split-row');
    const padSplitBtns = popover.querySelectorAll('.waypoint-pad-split-btn');
    const marVInput = popover.querySelector('.waypoint-mar-v');
    const marHInput = popover.querySelector('.waypoint-mar-h');
    const marVHRow = popover.querySelector('.waypoint-margin-vh-row');
    const marSplitRow = popover.querySelector('.waypoint-margin-split-row');
    const marSplitBtns = popover.querySelectorAll('.waypoint-mar-split-btn');

    if (padVInput) {
      const applyPadVH = () => {
        const v = parsePaddingInput(padVInput.value);
        const h = parsePaddingInput(padHInput.value);
        if (v) { targetElement.style.paddingTop = v.a + 'px'; targetElement.style.paddingBottom = v.b + 'px'; }
        if (h) { targetElement.style.paddingLeft = h.a + 'px'; targetElement.style.paddingRight = h.b + 'px'; }
        notify();
      };
      padVInput.addEventListener('input', applyPadVH);
      padHInput.addEventListener('input', applyPadVH);
      wireVHArrowKeys(padVInput, applyPadVH, 0, 999);
      wireVHArrowKeys(padHInput, applyPadVH, 0, 999);

      const togglePadSplit = () => {
        padSplit = !padSplit;
        padSplitBtns.forEach(b => b.classList.toggle('active', padSplit));
        padVHRow.style.display = padSplit ? 'none' : '';
        padSplitRow.style.display = padSplit ? '' : 'none';
        if (padSplit) {
          const v = parsePaddingInput(padVInput.value) || { a: 0, b: 0 };
          const h = parsePaddingInput(padHInput.value) || { a: 0, b: 0 };
          setInputVal(popover, 'paddingTop', Math.round(v.a));
          setInputVal(popover, 'paddingBottom', Math.round(v.b));
          setInputVal(popover, 'paddingLeft', Math.round(h.a));
          setInputVal(popover, 'paddingRight', Math.round(h.b));
        } else {
          const pt = getInputVal(popover, 'paddingTop'); const pr = getInputVal(popover, 'paddingRight');
          const pb = getInputVal(popover, 'paddingBottom'); const pl = getInputVal(popover, 'paddingLeft');
          padVInput.value = pt === pb ? `${Math.round(pt)}` : `${Math.round(pt)}, ${Math.round(pb)}`;
          padHInput.value = pl === pr ? `${Math.round(pl)}` : `${Math.round(pl)}, ${Math.round(pr)}`;
        }
        notify();
      };
      padSplitBtns.forEach(b => b.addEventListener('click', togglePadSplit));
    }

    if (marVInput) {
      const applyMarVH = () => {
        const v = parsePaddingInput(marVInput.value);
        const h = parsePaddingInput(marHInput.value);
        if (v) { targetElement.style.marginTop = v.a + 'px'; targetElement.style.marginBottom = v.b + 'px'; }
        if (h) { targetElement.style.marginLeft = h.a + 'px'; targetElement.style.marginRight = h.b + 'px'; }
        notify();
      };
      marVInput.addEventListener('input', applyMarVH);
      marHInput.addEventListener('input', applyMarVH);
      wireVHArrowKeys(marVInput, applyMarVH, -999, 999);
      wireVHArrowKeys(marHInput, applyMarVH, -999, 999);

      const toggleMarSplit = () => {
        marSplit = !marSplit;
        marSplitBtns.forEach(b => b.classList.toggle('active', marSplit));
        marVHRow.style.display = marSplit ? 'none' : '';
        marSplitRow.style.display = marSplit ? '' : 'none';
        if (marSplit) {
          const v = parsePaddingInput(marVInput.value) || { a: 0, b: 0 };
          const h = parsePaddingInput(marHInput.value) || { a: 0, b: 0 };
          setInputVal(popover, 'marginTop', Math.round(v.a));
          setInputVal(popover, 'marginBottom', Math.round(v.b));
          setInputVal(popover, 'marginLeft', Math.round(h.a));
          setInputVal(popover, 'marginRight', Math.round(h.b));
        } else {
          const mt = getInputVal(popover, 'marginTop'); const mr = getInputVal(popover, 'marginRight');
          const mb = getInputVal(popover, 'marginBottom'); const ml = getInputVal(popover, 'marginLeft');
          marVInput.value = mt === mb ? `${Math.round(mt)}` : `${Math.round(mt)}, ${Math.round(mb)}`;
          marHInput.value = ml === mr ? `${Math.round(ml)}` : `${Math.round(ml)}, ${Math.round(mr)}`;
        }
        notify();
      };
      marSplitBtns.forEach(b => b.addEventListener('click', toggleMarSplit));
    }

    // --- Reset ---
    resetBtn.addEventListener('click', () => {
      sizingInputs.forEach(input => {
        const prop = input.dataset.sizing;
        input.value = formatSizingVal(sizingOriginals[prop], prop);
        targetElement.style[prop] = '';
      });
      if (padVInput) {
        padVInput.value = origPT === origPB ? `${Math.round(origPT)}` : `${Math.round(origPT)}, ${Math.round(origPB)}`;
        padHInput.value = origPL === origPR ? `${Math.round(origPL)}` : `${Math.round(origPL)}, ${Math.round(origPR)}`;
        setInputVal(popover, 'paddingTop', Math.round(origPT));
        setInputVal(popover, 'paddingRight', Math.round(origPR));
        setInputVal(popover, 'paddingBottom', Math.round(origPB));
        setInputVal(popover, 'paddingLeft', Math.round(origPL));
        targetElement.style.paddingTop = ''; targetElement.style.paddingRight = '';
        targetElement.style.paddingBottom = ''; targetElement.style.paddingLeft = '';
      }
      if (marVInput) {
        marVInput.value = origMT === origMB ? `${Math.round(origMT)}` : `${Math.round(origMT)}, ${Math.round(origMB)}`;
        marHInput.value = origML === origMR ? `${Math.round(origML)}` : `${Math.round(origML)}, ${Math.round(origMR)}`;
        setInputVal(popover, 'marginTop', Math.round(origMT));
        setInputVal(popover, 'marginRight', Math.round(origMR));
        setInputVal(popover, 'marginBottom', Math.round(origMB));
        setInputVal(popover, 'marginLeft', Math.round(origML));
        targetElement.style.marginTop = ''; targetElement.style.marginRight = '';
        targetElement.style.marginBottom = ''; targetElement.style.marginLeft = '';
      }
    });

    // --- buildPendingChanges ---
    return function buildPendingChanges() {
      const changes = {};
      // Sizing
      sizingInputs.forEach(input => {
        const prop = input.dataset.sizing;
        const val = input.value.trim();
        const orig = sizingOriginals[prop];
        const applied = val === '' ? SIZING_UNSET[prop] : (/^\d+(\.\d+)?$/.test(val) ? val + 'px' : val);
        if (applied !== orig) changes[prop] = { original: orig, value: applied };
      });
      // Padding
      if (padVInput) {
        let pt, pr, pb, pl;
        if (padSplit) {
          pt = getInputVal(popover, 'paddingTop'); pr = getInputVal(popover, 'paddingRight');
          pb = getInputVal(popover, 'paddingBottom'); pl = getInputVal(popover, 'paddingLeft');
        } else {
          const v = parsePaddingInput(padVInput.value) || { a: origPT, b: origPB };
          const h = parsePaddingInput(padHInput.value) || { a: origPL, b: origPR };
          pt = v.a; pb = v.b; pl = h.a; pr = h.b;
        }
        if (Math.round(pt) !== Math.round(origPT)) changes.paddingTop = { original: Math.round(origPT) + 'px', value: Math.round(pt) + 'px' };
        if (Math.round(pr) !== Math.round(origPR)) changes.paddingRight = { original: Math.round(origPR) + 'px', value: Math.round(pr) + 'px' };
        if (Math.round(pb) !== Math.round(origPB)) changes.paddingBottom = { original: Math.round(origPB) + 'px', value: Math.round(pb) + 'px' };
        if (Math.round(pl) !== Math.round(origPL)) changes.paddingLeft = { original: Math.round(origPL) + 'px', value: Math.round(pl) + 'px' };
      }
      // Margin
      if (marVInput) {
        let mt, mr, mb, ml;
        if (marSplit) {
          mt = getInputVal(popover, 'marginTop'); mr = getInputVal(popover, 'marginRight');
          mb = getInputVal(popover, 'marginBottom'); ml = getInputVal(popover, 'marginLeft');
        } else {
          const v = parsePaddingInput(marVInput.value) || { a: origMT, b: origMB };
          const h = parsePaddingInput(marHInput.value) || { a: origML, b: origMR };
          mt = v.a; mb = v.b; ml = h.a; mr = h.b;
        }
        if (Math.round(mt) !== Math.round(origMT)) changes.marginTop = { original: Math.round(origMT) + 'px', value: Math.round(mt) + 'px' };
        if (Math.round(mr) !== Math.round(origMR)) changes.marginRight = { original: Math.round(origMR) + 'px', value: Math.round(mr) + 'px' };
        if (Math.round(mb) !== Math.round(origMB)) changes.marginBottom = { original: Math.round(origMB) + 'px', value: Math.round(mb) + 'px' };
        if (Math.round(ml) !== Math.round(origML)) changes.marginLeft = { original: Math.round(origML) + 'px', value: Math.round(ml) + 'px' };
      }
      return Object.keys(changes).length ? changes : null;
    };
  }

  function wireScrubbableSizingLabels(popover) {
    popover.querySelectorAll('.waypoint-scrubbable-label').forEach(label => {
      const input = popover.querySelector(`[data-scrub-value="${label.dataset.scrubTarget}"]`)
        || popover.querySelector(`.waypoint-sizing-input[data-sizing="${label.dataset.scrubTarget}"]`);
      if (!input) return;
      label.addEventListener('pointerdown', event => {
        event.preventDefault();
        const startX = event.clientX;
        const parsed = parseFloat(input.value);
        const startValue = Number.isFinite(parsed) ? parsed : 0;
        const unit = input.value.trim().match(/[a-z%]+$/i)?.[0] || 'px';
        const minimum = Number.isFinite(Number(label.dataset.scrubMin)) ? Number(label.dataset.scrubMin) : 0;
        const keepsUnit = input.classList.contains('waypoint-sizing-input');
        label.setPointerCapture(event.pointerId);
        label.classList.add('scrubbing');

        const move = moveEvent => {
          const multiplier = moveEvent.shiftKey ? 10 : 1;
          const next = Math.round((startValue + (moveEvent.clientX - startX) * multiplier) * 100) / 100;
          const value = Math.max(minimum, next);
          input.value = keepsUnit ? `${value}${unit}` : `${value}`;
          input.dispatchEvent(new Event('input', { bubbles: true }));
        };
        const finish = () => {
          label.classList.remove('scrubbing');
          label.removeEventListener('pointermove', move);
          label.removeEventListener('pointerup', finish);
          label.removeEventListener('pointercancel', finish);
        };
        label.addEventListener('pointermove', move);
        label.addEventListener('pointerup', finish);
        label.addEventListener('pointercancel', finish);
      });
    });
  }

  // Helpers for split-mode input reads
  function getInputVal(popover, prop) {
    return parseFloat(popover.querySelector(`[data-prop="${prop}"]`)?.value) || 0;
  }
  function setInputVal(popover, prop, val) {
    const el = popover.querySelector(`[data-prop="${prop}"]`);
    if (el) el.value = val;
  }
  function wireNumArrowKeys(input, applyFn, min, max) {
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const delta = e.key === 'ArrowUp' ? step : -step;
        input.value = Math.max(min, Math.min(max, (parseInt(input.value) || 0) + delta));
        applyFn();
      }
    });
  }

  function wireVHArrowKeys(input, applyFn, min, max) {
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const delta = e.key === 'ArrowUp' ? step : -step;
        const parts = input.value.split(',').map(s => parseFloat(s.trim())).filter(n => !isNaN(n));
        if (parts.length === 0) parts.push(0);
        const stepped = parts.map(v => Math.max(min, Math.min(max, v + delta)));
        input.value = stepped.length === 1 ? `${stepped[0]}` : `${stepped[0]}, ${stepped[1]}`;
        applyFn();
      }
    });
  }

  // --- Shared: wire stepper inputs ---

  function wireStepperInputs(popover, targetElement, PROP_CONFIG) {
    popover.querySelectorAll('.waypoint-stepper-input').forEach(input => {
      const prop = input.dataset.prop;
      const cfg = PROP_CONFIG[prop];
      if (!cfg) return;

      const handler = () => {
        const val = parseFloat(input.value);
        if (!isNaN(val) && val >= cfg.min && val <= cfg.max) {
          targetElement.style[prop] = val + cfg.unit;
        }
        popover._updateResetVisibility?.();
        popover._updateSave?.();
      };
      input._waypointInputHandler = handler;
      input.addEventListener('input', handler);

      input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const step = e.shiftKey ? cfg.shiftStep : cfg.step;
          const delta = e.key === 'ArrowUp' ? step : -step;
          input.value = Math.max(cfg.min, Math.min(cfg.max, (parseFloat(input.value) || 0) + delta));
          input.dispatchEvent(new Event('input'));
        }
      });
    });
  }

  // --- Shared: color picker ---

  function wireColorPicker(popover, targetElement, colorState, prop) {
    const swatch = popover.querySelector(`.waypoint-color-swatch[data-color-prop="${prop}"]`);
    const hexInput = popover.querySelector(`.waypoint-color-input[data-color-prop="${prop}"]`);
    if (!swatch || !hexInput) return;

    // Hex input → apply live
    hexInput.addEventListener('input', () => {
      const val = hexInput.value.trim();
      if (/^#[0-9a-fA-F]{3,8}$/.test(val)) {
        targetElement.style[prop] = val;
        swatch.style.background = val;
        colorState[prop].value = val;
        colorState[prop].variable = null;
        popover._updateResetVisibility?.();
        popover._updateSave?.();
      }
    });

    hexInput.addEventListener('blur', () => {
      // Normalize on blur
      const val = hexInput.value.trim();
      if (val && !/^#/.test(val)) hexInput.value = '#' + val;
    });

    // Swatch click → open palette
    swatch.addEventListener('click', (e) => {
      e.stopPropagation();
      // Close any existing palette
      const existing = popover.querySelector('.waypoint-color-palette');
      if (existing) { existing.remove(); return; }

      const vars = WaypointElementContext.scanPageColorVariables();
      const palette = document.createElement('div');
      palette.className = 'waypoint-color-palette';

      if (vars.length === 0) {
        palette.innerHTML = '<span class="waypoint-color-palette-empty">No CSS variables detected</span>';
      } else {
        vars.forEach(v => {
          const btn = document.createElement('button');
          btn.className = 'waypoint-color-palette-swatch';
          if (colorState[prop].variable === v.name) btn.classList.add('active');
          btn.style.background = v.value;
          btn.title = v.name;
          btn.type = 'button';
          btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            targetElement.style[prop] = v.value;
            swatch.style.background = v.value;
            hexInput.value = v.value;
            colorState[prop].value = v.value;
            colorState[prop].variable = v.name;
            palette.remove();
            popover._updateResetVisibility?.();
            popover._updateSave?.();
          });
          palette.appendChild(btn);
        });
      }

      swatch.style.position = 'relative';
      swatch.appendChild(palette);

      // Close on outside click — use composedPath to cross shadow DOM boundary
      const closePalette = (ev) => {
        const path = ev.composedPath();
        if (!path.includes(palette) && !path.includes(swatch)) {
          palette.remove();
          document.removeEventListener('pointerdown', closePalette, true);
        }
      };
      setTimeout(() => document.addEventListener('pointerdown', closePalette, true), 0);
    });
  }

  function resetColorPicker(popover, targetElement, colorState, prop, origValue) {
    colorState[prop].value = origValue;
    colorState[prop].variable = null;
    targetElement.style[prop] = '';
    const swatch = popover.querySelector(`.waypoint-color-swatch[data-color-prop="${prop}"]`);
    const hexInput = popover.querySelector(`.waypoint-color-input[data-color-prop="${prop}"]`);
    const hex = toHex(origValue);
    if (swatch) swatch.style.background = hex;
    if (hexInput) hexInput.value = hex;
  }

  // --- Dismiss ---

  function dismiss(reEnableInspection = false, saved = false) {
    const hadPopover = !!currentPopover;

    // Revert design changes on cancel (not on save)
    if (hadPopover && !saved && activeElement) {
      // Restore original inline styles
      activeElement.style.cssText = activeOriginalCssText || '';
      // Revert text content change (only if user actually edited it)
      if (activeTextDirty && activeOriginalText !== null) {
        activeElement.textContent = activeOriginalText;
      }
      // Re-apply existing pending_changes if editing an annotation that had them
      const apc = activeExistingAnnotation?.pending_changes;
      if (apc) {
        for (const prop of ALL_DESIGN_PROPS) {
          if (apc[prop]) activeElement.style[prop] = apc[prop].value;
        }
        // Re-apply copy change
        if (apc.copyChange) activeElement.textContent = apc.copyChange.value;
      }
    }

    // Remove CSS rules preview style tag (always — on save the badge manager takes over)
    if (activeCssRulesStyleEl) {
      activeCssRulesStyleEl.remove();
      activeCssRulesStyleEl = null;
    }

    if (currentPopover) { currentPopover.remove(); currentPopover = null; }
    stopHighlightRAF();
    currentTargetHighlights.forEach(entry => entry.highlight.remove());
    currentTargetHighlights = [];
    if (escHandler) { document.removeEventListener('keydown', escHandler); escHandler = null; }
    activeElement = null;
    activeExistingAnnotation = null;
    activeElType = null;
    activeRawCssOriginals = null;
    activeOriginalText = null;
    activeTextDirty = false;
    activeOriginalCssText = null;
    if (hadPopover && !saved) WaypointEvents.emit('popover:cancelled');
    if (reEnableInspection) WaypointInspectionMode.reEnable();
  }

  // --- Drag handle ---

  function wireDragHandle(handle, popover) {
    if (!handle) return;
    let startX, startY, startLeft, startTop;

    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      startX = e.clientX;
      startY = e.clientY;
      startLeft = parseFloat(popover.style.left) || 0;
      startTop = parseFloat(popover.style.top) || 0;
      handle.setPointerCapture(e.pointerId);
      popover.classList.add('dragging');

      const onMove = (ev) => {
        popover.style.left = `${startLeft + ev.clientX - startX}px`;
        popover.style.top = `${startTop + ev.clientY - startY}px`;
      };
      const onUp = () => {
        handle.removeEventListener('pointermove', onMove);
        handle.removeEventListener('pointerup', onUp);
        popover.classList.remove('dragging');
      };
      handle.addEventListener('pointermove', onMove);
      handle.addEventListener('pointerup', onUp);
    });
  }

  // --- Positioning ---

  function positionPopover(anchor, targetElement, clickX, clickY) {
    const gap = 10;
    const popoverWidth = 340;
    const popover = anchor.querySelector('.waypoint-popover');
    if (!popover) return;

    // Measure actual rendered height
    popover.style.position = 'fixed';
    popover.style.left = '-9999px';
    popover.style.top = '0';
    const popoverHeight = popover.offsetHeight || 300;

    // Use click position as anchor; fall back to element center (edit mode)
    let anchorX = clickX, anchorY = clickY;
    if (anchorX == null || anchorY == null) {
      const rect = targetElement.getBoundingClientRect();
      anchorX = rect.left + rect.width / 2;
      anchorY = rect.top + rect.height / 2;
    }

    let top, left;

    // Prefer below click point, then above, then pin to bottom
    if (anchorY + gap + popoverHeight < window.innerHeight) {
      top = anchorY + gap;
    } else if (anchorY - gap - popoverHeight > 0) {
      top = anchorY - gap - popoverHeight;
    } else {
      top = Math.max(10, window.innerHeight - popoverHeight - 10);
    }

    left = anchorX - popoverWidth / 2;
    left = Math.max(10, Math.min(left, window.innerWidth - popoverWidth - 10));

    popover.style.position = 'fixed';
    popover.style.top = `${top}px`;
    popover.style.left = `${left}px`;
  }

  function positionTargetHighlights(elements, focusedIndex = 0) {
    const root = WaypointShadowHost.getRoot();
    if (!root) return;
    currentTargetHighlights = elements.map((element, index) => {
      const highlight = document.createElement('div');
      highlight.className = `waypoint-target-highlight${index === focusedIndex ? ' waypoint-target-highlight-focused' : ''}`;
      root.appendChild(highlight);
      return { element, highlight };
    });
    const update = () => {
      if (!currentTargetHighlights.length) return;
      for (const entry of currentTargetHighlights) {
        if (!entry.element?.isConnected) {
          entry.highlight.style.display = 'none';
          continue;
        }
        const rect = entry.element.getBoundingClientRect();
        entry.highlight.style.display = '';
        entry.highlight.style.top = `${rect.top - 2}px`;
        entry.highlight.style.left = `${rect.left - 2}px`;
        entry.highlight.style.width = `${rect.width + 4}px`;
        entry.highlight.style.height = `${rect.height + 4}px`;
      }
      highlightRafId = requestAnimationFrame(update);
    };
    update();
  }

  function stopHighlightRAF() {
    if (highlightRafId) {
      cancelAnimationFrame(highlightRafId);
      highlightRafId = null;
    }
  }

  // --- Confirm dialog ---

  function showConfirm(root, title, message) {
    return new Promise(resolve => {
      const backdrop = document.createElement('div');
      backdrop.className = 'waypoint-confirm-backdrop';
      backdrop.innerHTML = `
        <div class="waypoint-confirm">
          <div class="waypoint-confirm-title">${escapeHTML(title)}</div>
          <div class="waypoint-confirm-msg">${escapeHTML(message)}</div>
          <label class="waypoint-confirm-skip" style="display:flex;align-items:center;gap:6px;margin:8px 0 4px;font-size:12px;color:var(--waypoint-text-secondary,#6b7280);cursor:pointer;user-select:none;">
            <input type="checkbox" class="waypoint-confirm-skip-cb" style="margin:0;">
            Don't ask again
          </label>
          <div class="waypoint-confirm-actions">
            <button class="waypoint-btn waypoint-btn-secondary waypoint-confirm-no">Cancel</button>
            <button class="waypoint-btn waypoint-btn-danger waypoint-confirm-yes">Delete</button>
          </div>
        </div>
      `;
      root.appendChild(backdrop);

      backdrop.querySelector('.waypoint-confirm-no').addEventListener('click', () => {
        backdrop.remove();
        resolve(false);
      });
      backdrop.querySelector('.waypoint-confirm-yes').addEventListener('click', () => {
        const skipCb = backdrop.querySelector('.waypoint-confirm-skip-cb');
        if (skipCb && skipCb.checked) {
          WaypointAPI.saveSkipDeleteConfirm(true);
        }
        backdrop.remove();
        resolve(true);
      });
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) { backdrop.remove(); resolve(false); }
      });
    });
  }

  // --- Build annotation data ---

  function buildTarget({ context, element, clientX, clientY }) {
    const target = {
      selector: context.selector,
      viewport: context.viewport,
      element_context: {
        tag: context.tag,
        classes: context.classes,
        text: context.text,
        styles: context.styles,
        position: context.position,
      },
      source_file_path: context.source_mapping?.source_file_path || null,
      source_line_range: context.source_mapping?.source_line_range || null,
      component_name: context.source_mapping?.component_name || null,
      project_area: context.source_mapping?.project_area || 'unknown',
      source_map_available: context.source_mapping?.source_map_available || false,
      context_hints: context.source_mapping?.context_hints || null,
      screenshot: context.screenshot || null,
      parent_chain: context.parent_chain || null,
    };
    if (clientX != null && element) {
      const rect = element.getBoundingClientRect();
      target.badge_offset = { x: clientX - rect.left, y: clientY - rect.top };
    }
    return target;
  }

  function buildAnnotation(context, comment, pendingChanges, targetInputs) {
    const annotation = {
      id: WaypointAnnotationId.create(),
      url: window.location.href,
      targets: targetInputs.map(buildTarget),
      comment,
      url_path: context.source_mapping?.url_path || `${window.location.pathname}${window.location.search}${window.location.hash}`,
      status: 'pending',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    if (pendingChanges) annotation.pending_changes = pendingChanges;
    return annotation;
  }

  // --- Helpers ---

  function getDeviceIcon(width) {
    if (width <= 480) return ICONS.phone;
    if (width <= 1024) return ICONS.tablet;
    return ICONS.monitor;
  }

  function normalizeTextAlign(val) {
    if (val === 'start') return 'left';
    if (val === 'end') return 'right';
    return val || 'left';
  }

  function normalizeDisplay(val) {
    if (val === 'flex' || val === 'inline-flex') return 'flex';
    if (val === 'grid' || val === 'inline-grid') return 'grid';
    return 'block';
  }

  function parsePaddingInput(val) {
    const parts = val.split(',').map(s => parseFloat(s.trim())).filter(n => !isNaN(n));
    if (parts.length === 0) return null;
    if (parts.length === 1) return { a: parts[0], b: parts[0] };
    return { a: parts[0], b: parts[1] };
  }

  // Parse "repeat(3, 1fr)" or "1fr 1fr 1fr" into a count number
  function parseGridCount(val) {
    if (!val || val === 'none' || val === 'auto') return 1;
    const repeatMatch = val.match(/repeat\(\s*(\d+)/);
    if (repeatMatch) return parseInt(repeatMatch[1]);
    // Count space-separated tracks
    const tracks = val.trim().split(/\s+/).filter(t => t.length > 0);
    return Math.max(1, tracks.length);
  }

  // Build "repeat(n, 1fr)" from a count
  function gridCountToTemplate(n) {
    n = Math.max(1, Math.min(24, n));
    return n === 1 ? '1fr' : `repeat(${n}, 1fr)`;
  }

  function toHex(color) {
    if (!color) return '#000000';
    // Already hex
    if (/^#[0-9a-fA-F]{3,8}$/.test(color)) return color;
    try {
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.fillStyle = color;
      return ctx.fillStyle;
    } catch {
      return '#000000';
    }
  }

  function escapeHTML(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  return { init, dismiss };
})();
