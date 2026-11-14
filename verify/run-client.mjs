/**
 * Offline check of the Client half: a stub module table, a stub React, and a
 * stub settings form. Verifies the Models-page card registers, renders the
 * served policy, and writes only volatile field paths. No browser, no profile.
 */
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const bundle = path.join(here, '..');
const results = [];

function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : ` — ${detail}`}`);
}

/* ---------- stub module table and React ---------- */

let definition;
globalThis.window = { __ModuleLoader__: { load(spec) { definition = spec; } } };
const imported = [];
function requireModule(name) {
  imported.push(name);
  if (name === 'react') return React;
  throw new Error(`unexpected client import "${name}"`);
}

let frame = null;
let collecting = false;
const elements = [];
/** Hook slots survive renders per component function; the index restarts. */
const frames = new Map();

const React = {
  createElement(type, props, ...children) {
    const flat = children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false);
    const element = { type, props: props ?? {}, children: flat };
    if (typeof type === 'function') {
      if (!collecting) return element;
      let store = frames.get(type);
      if (store === undefined) frames.set(type, (store = { hooks: [] }));
      const outer = frame;
      frame = { store, index: 0 };
      try {
        return type({ ...props, children: flat.length > 0 ? flat : props?.children });
      } finally {
        frame = outer;
      }
    }
    if (collecting) elements.push(element);
    return element;
  },
  useState(initial) {
    const slot = frame.store.hooks[frame.index] ??= { value: typeof initial === 'function' ? initial() : initial };
    frame.index += 1;
    return [slot.value, (next) => { slot.value = typeof next === 'function' ? next(slot.value) : next; }];
  },
  useEffect(effect) {
    frame.store.hooks[frame.index] ??= {};
    frame.index += 1;
    effect();
  },
  useSyncExternalStore(_subscribe, getSnapshot) {
    frame.store.hooks[frame.index] ??= {};
    frame.index += 1;
    return getSnapshot();
  },
};

/** Render a component to the flat list of host elements it produced. */
function render(component, props = {}) {
  elements.length = 0;
  collecting = true;
  try {
    component(props);
  } finally {
    collecting = false;
  }
  return elements.slice();
}

/* ---------- load the client module ---------- */

await import(pathToFileURL(path.join(bundle, 'client.js')).href);
check('the client registers under the package name', definition?.id === '@zznobzz/dsh-model-fallback', String(definition?.id));

const moduleExports = definition.factory(requireModule);
check('the client imports nothing but React', imported.length === 1 && imported[0] === 'react', imported.join(','));
check('the client injects only client-realm services', moduleExports.inject?.join(',') === 'slots,locale,configForms', String(moduleExports.inject));

/* ---------- stub host context ---------- */

const FORM_VALUE = {
  enabled: true,
  mode: 'transient',
  codes: ['RATE_LIMIT', 'SERVER'],
  failureThreshold: 2,
  probeIntervalMs: 30000,
  requireNoOutput: true,
  keepReasoningEffort: false,
  fallback: { provider: 'fallback-provider', model: 'fallback-model' },
  primary: { provider: 'main-provider' },
};

const writes = [];
let snapshot = { status: 'ready', writable: true, revision: 7, value: structuredClone(FORM_VALUE) };
const storeListeners = new Set();
/** Replace the served snapshot and wake the client store, as the settings mirror does. */
function setSnapshot(next) {
  snapshot = next;
  for (const listener of [...storeListeners]) listener();
}
const form = {
  getSnapshot: () => snapshot,
  subscribe(listener) {
    storeListeners.add(listener);
    return () => storeListeners.delete(listener);
  },
  mutate(ops, revision) {
    writes.push({ ops, revision });
    return Promise.resolve(true);
  },
};

const ctx = {
  configForms: {
    get(ns) { ctx.configForms.bound = ns; return form; },
    whileServed(namespaces, register) { ctx.configForms.served = namespaces; register(); return () => {}; },
  },
  locale: {
    register(ns, dicts) { ctx.locale.registered = [ns, Object.keys(dicts).sort().join(',')]; return () => {}; },
    bind() { return (key) => key; },
  },
  slots: {
    inject(key, install) { (ctx.slots.seats ??= []).push(key); install(); return () => {}; },
    register(options, component) { (ctx.slots.registrations ??= []).push([options, component]); return () => {}; },
  },
  effect(setup) {
    const cleanup = setup();
    if (typeof cleanup === 'function') (ctx.effect.cleanups ??= []).push(cleanup);
  },
};

moduleExports.apply(ctx);
check('the form binds the model-fallback namespace', ctx.configForms.bound === 'model-fallback', String(ctx.configForms.bound));
check('the card waits for that namespace to be served', String(ctx.configForms.served) === 'model-fallback', String(ctx.configForms.served));
check('the dictionary covers English and Russian', ctx.locale.registered?.join(':') === 'settings.modelFailover:en,ru', String(ctx.locale.registered));

const seat = (ctx.slots.registrations ?? []).find(([options]) => options.name === 'plugins.row.config');
check('the configuration entry names this bundle row', seat !== undefined
  && seat[0].key === '@zznobzz/dsh-model-fallback#model-fallback' && seat[0].locale === 'settings.modelFailover',
  seat ? JSON.stringify({ key: seat[0].key, locale: seat[0].locale }) : 'none');
check('the bundle page carries the same configuration', (ctx.slots.registrations ?? []).some(([options]) =>
  options.name === 'plugins.bundle.config' && options.key === '@zznobzz/dsh-model-fallback'));
check('the Models page keeps the card below the provider rows', (ctx.slots.registrations ?? []).some(([options]) =>
  options.name === 'settings.models.footer' && options.id === 'model-fallback'));
check('every surface is contributed through a slot injection',
  ['plugins.bundle.config', 'plugins.row.config', 'settings.models.footer'].every((seatName) => ctx.slots.seats?.includes(seatName)),
  String(ctx.slots.seats));
check('one component serves all three surfaces', new Set((ctx.slots.registrations ?? []).map(([, component]) => component)).size === 1,
  String(new Set((ctx.slots.registrations ?? []).map(([, component]) => component)).size));

/** The save action is the card button labelled "save"; the chips add button comes first. */
const saveRow = (list) => list.filter((element) => element.type === 'button').find((element) => element.children.includes('save'));

/* ---------- render the served policy ---------- */

check('the card view renders the summary line', render(seat[1], { view: 'summary' })
  .some((element) => String(element.children.join('')).includes('fallback-provider/fallback-model')));
const tree = render(seat[1], { view: 'page' });
const selects = tree.filter((element) => element.type === 'select');
const boxes = tree.filter((element) => element.type === 'input' && element.props.type === 'checkbox');
const numbers = tree.filter((element) => element.type === 'input' && element.props.type === 'number');
const texts = tree.filter((element) => element.type === 'input' && element.props.type === 'text');
const buttons = tree.filter((element) => element.type === 'button');
// DOM order inside the card: the enable switch, the eight code chips, the
// no-output and effort switches; the route fields follow the custom-code input.
const codeBoxes = boxes.slice(1, 9);
const routeFields = texts.filter((element) => element.props.placeholder !== 'customCode');

check('the policy switches reflect the stored values', boxes.length === 11
  && boxes[0].props.checked === true && boxes[9].props.checked === true && boxes[10].props.checked === false,
JSON.stringify(boxes.map((box) => box.props.checked)));
check('the mode select shows the stored mode', selects.length === 1 && selects[0].props.value === 'transient', selects.map((select) => select.props.value).join(','));
check('the stored error codes are the checked ones', codeBoxes.filter((box) => box.props.checked).length === 2, JSON.stringify(codeBoxes.map((box) => box.props.checked)));
check('the threshold and window carry the stored numbers', numbers.length === 2
  && numbers[0].props.value === '2' && numbers[1].props.value === '30000', numbers.map((field) => `${field.props.value}@${field.props.min}-${field.props.max}`).join(' '));
check('both routes are editable', routeFields.length === 4
  && routeFields[0].props.value === 'fallback-provider' && routeFields[1].props.value === 'fallback-model'
  && routeFields[2].props.value === 'main-provider' && routeFields[3].props.value === '', routeFields.map((field) => field.props.value).join(','));
check('the guarded model input follows its provider', routeFields[3].props.disabled === false, String(routeFields[3].props.disabled));
routeFields[2].props.onChange({ target: { value: '' } });
{
  const cleared = render(seat[1], { view: 'page' }).filter((element) => element.type === 'input' && element.props.type === 'text')
    .filter((element) => element.props.placeholder !== 'customCode');
  check('clearing the guarded provider disables and empties its model', cleared[3].props.disabled === true && cleared[3].props.value === '',
    `${String(cleared[3].props.disabled)}:${cleared[3].props.value}`);
  const saveRow = (list) => list.filter((element) => element.type === 'button').find((button) => button.children.includes('save'));
  check('clearing the guarded provider is a valid unset, not a broken draft', cleared[0].props.value === 'fallback-provider'
    && saveRow(render(seat[1], { view: 'page' })).props.disabled === false);
}
check('the save action starts disabled', saveRow(tree).props.disabled === true, buttons.map((button) => String(button.props.disabled)).join(','));

/* ---------- edits reach the wire ---------- */

frames.clear();
setSnapshot({ status: 'ready', writable: true, revision: 7, value: structuredClone(FORM_VALUE) });
let stage = render(seat[1], { view: 'page' });
stage.filter((element) => element.props.type === 'number')[0].props.onChange({ target: { value: '3' } });
stage = render(seat[1], { view: 'page' });
stage.filter((element) => element.type === 'select')[0].props.onChange({ target: { value: 'any' } });
stage = render(seat[1], { view: 'page' });
const saveButton = stage.filter((element) => element.type === 'button').find((button) => button.children.includes('save'));
check('edits enable the save action', saveButton.props.disabled === false, String(saveButton.props.disabled));
form.mutate = (ops, revision) => { writes.push({ ops, revision }); return Promise.resolve(false); };
await saveButton.props.onClick();
const written = writes[writes.length - 1];
const paths = (written?.ops ?? []).map((op) => `${op.op}:${op.path.join('.')}`);
check('save writes the live fields of this policy', ['set:enabled', 'set:mode', 'set:codes', 'set:failureThreshold',
  'set:probeIntervalMs', 'set:requireNoOutput', 'set:keepReasoningEffort', 'set:fallback', 'set:primary'].every((p) => paths.includes(p)), paths.join(','));
check('the edited values reach the wire', written?.ops?.find((op) => op.path.join('.') === 'failureThreshold')?.value === 3
  && written?.ops?.find((op) => op.path.join('.') === 'mode')?.value === 'any',
JSON.stringify(written?.ops?.filter((op) => ['failureThreshold', 'mode'].includes(op.path[0]))?.map((op) => [op.path[0], op.value])));
check('the fallback route travels as one pair', JSON.stringify(written?.ops?.find((op) => op.path.join('.') === 'fallback')?.value)
  === JSON.stringify(FORM_VALUE.fallback), JSON.stringify(written?.ops?.find((op) => op.path.join('.') === 'fallback')?.value));
check('save guards the revision it read', written?.revision === 7, String(written?.revision));
{
  const refusedTree = render(seat[1]);
  check('a refused write keeps the draft and reports it', refusedTree.some((element) => element.children.includes('saveFailed'))
    && refusedTree.some((element) => element.props.type === 'number' && element.props.value === '3'),
  refusedTree.filter((element) => element.props.type === 'number').map((element) => element.props.value).join(','));
}

/* ---------- validation ---------- */
{
  const saveRow = (list) => list.filter((element) => element.type === 'button').find((button) => button.children.includes('save'));
  const fresh = () => {
    frames.clear();
    setSnapshot({ status: 'ready', writable: true, revision: 12, value: structuredClone(FORM_VALUE) });
    return render(seat[1], { view: 'page' });
  };
  let bad = fresh();
  bad.filter((element) => element.props.type === 'number')[0].props.onChange({ target: { value: '0' } });
  bad = render(seat[1], { view: 'page' });
  check('an out-of-range threshold blocks the save and explains it',
    saveRow(bad).props.disabled === true && bad.some((element) => element.children.includes('invalidNumber')));

  bad = fresh();
  // One checkbox per render: each change must read the draft the previous one wrote.
  for (let index = 0; index < 8; index += 1) {
    const box = bad.filter((element) => element.props.type === 'checkbox').slice(1, 9)[index];
    if (box?.props.checked) {
      box.props.onChange({ target: { checked: false } });
      bad = render(seat[1], { view: 'page' });
    }
  }
  check('an empty error selection blocks the save', bad.some((element) => element.children.includes('invalidCodes')) && saveRow(bad).props.disabled === true,
    bad.filter((element) => element.type === 'div' && typeof element.children[0] === 'string').map((element) => element.children[0]).join('/'));

  const extra = bad.find((element) => element.props.placeholder === 'customCode');
  extra.props.onChange({ target: { value: 'http_499' } });
  let afterExtra = render(seat[1], { view: 'page' });
  afterExtra.find((element) => element.children.includes('add')).props.onClick();
  afterExtra = render(seat[1], { view: 'page' });
  check('a custom code is admitted, upper-cased, and selectable', afterExtra.some((element) => element.children?.includes('HTTP_499'))
    && afterExtra.some((element) => element.props.type === 'checkbox' && element.props.checked));

  bad = fresh();
  bad.filter((element) => element.props.type === 'text').filter((element) => element.props.placeholder !== 'customCode')[1]
    .props.onChange({ target: { value: '' } });
  bad = render(seat[1], { view: 'page' });
  check('an incomplete fallback route blocks the save', bad.some((element) => element.children.includes('invalidRoute')) && saveRow(bad).props.disabled === true);
}

/* ---------- offline and read-only postures ---------- */
{
  setSnapshot({ status: 'unavailable', writable: false, revision: 9, value: undefined });
  frames.clear();
  const offline = render(seat[1]);
  check('an unloaded plugin is reported instead of an empty form', offline.some((element) => element.children.includes('unavailable')));
  setSnapshot({ status: 'ready', writable: false, revision: 10, value: structuredClone(FORM_VALUE) });
  const readOnly = render(seat[1]);
  check('a read-only deployment says so and disables every input',
    readOnly.some((element) => element.children.includes('readOnly'))
    && readOnly.filter((element) => element.props.disabled === true).length > 8
    && readOnly.filter((element) => element.type === 'button').every((button) => button.props.disabled === true),
  String(readOnly.filter((element) => element.props.disabled === true).length));
}

/* ---------- disposal ---------- */
{
  const cleanups = ctx.effect.cleanups ?? [];
  check('the plugin owns a cleanup for each effect', cleanups.length >= 3, String(cleanups.length));
  cleanups.forEach((cleanup) => cleanup());
  check('the card stops listening when the plugin unloads', storeListeners.size === 0, String(storeListeners.size));
}

const failed = results.filter((entry) => !entry.ok);
console.log(`\n${results.length - failed.length}/${results.length} client checks passed`);
process.exit(failed.length ? 1 : 0);
