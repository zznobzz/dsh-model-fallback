/**
 * Browser half of the model-fallback bundle.
 *
 * The Host plugin declares every policy field `.volatile()`, so this card binds
 * the `model-fallback` profile entry through the `configForms` client service
 * and writes only those fields. Controls and styles are local to this plugin:
 * no Harness Client package is imported as a module, and the markup follows the
 * host's settings rows and theme tokens.
 */
window.__ModuleLoader__.load({
  id: '@zznobzz/dsh-model-fallback',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const NS = 'settings.modelFailover';
    const NAMESPACE = 'model-fallback';
    const SELF = '@zznobzz/dsh-model-fallback';

    /** Codes the harness publishes as retry-policy choices. */
    const KNOWN_CODES = ['EMPTY_RESPONSE', 'MALFORMED_RESPONSE', 'QUOTA', 'RATE_LIMIT', 'SERVER', 'STREAM_CLOSED', 'TIMEOUT', 'TRANSPORT'];

    const en = {
      title: 'Model failover',
      description: 'Repeats a failed model request on another model instead of ending the step.',
      enabled: 'Take over when the main model fails',
      enabledHint: 'Turn off to keep every request on the route its session selected.',
      mode: 'Switch over on',
      modeAny: 'Any provider error',
      modeTransient: 'Only the selected errors',
      codes: 'Errors that may switch over',
      codesHint: 'Keep at least one. A code another provider raises can be added here as well.',
      threshold: 'Failures before switch-over',
      thresholdHint: 'Consecutive qualifying failures on the main route before its requests move to the fallback model.',
      probe: 'Try the main route again after, ms',
      probeHint: 'While this window is open the fallback model answers without asking the main route. 60000 is one minute.',
      noOutput: 'Only before the answer starts',
      noOutputHint: 'Keep on: once an attempt has streamed text, the agent loop owns that recovery.',
      effort: 'Reuse reasoning effort',
      effortHint: 'Send the request’s reasoning level to the fallback model when it offers the same level.',
      fallback: 'Fallback route',
      primary: 'Guarded route',
      provider: 'Provider',
      model: 'Model',
      primaryHint: 'Leave the guarded provider empty to guard every route except the fallback one; leave its model empty to guard the whole provider.',
      save: 'Save',
      saving: 'Saving…',
      reset: 'Reset',
      readOnly: 'This deployment stores settings read-only.',
      unavailable: 'The failover plugin is not loaded, so it cannot be configured right now.',
      saveFailed: 'The deployment did not accept these values; they were left for you to correct.',
      invalidNumber: 'Enter a whole number inside the range.',
      invalidCodes: 'Select at least one error.',
      invalidRoute: 'Fill in both the fallback provider and the fallback model.',
      customCode: 'Add another code',
      add: 'Add',
    };

    const ru = {
      title: 'Model failover',
      description: 'Повторяет неудачный запрос к модели на другой модели вместо завершения шага с ошибкой.',
      enabled: 'Переключать при сбое основной модели',
      enabledHint: 'Выключите, чтобы каждый запрос оставался на маршруте, выбранном в сессии.',
      mode: 'Переключать при',
      modeAny: 'Любой ошибке провайдера',
      modeTransient: 'Только выбранных ошибках',
      codes: 'Ошибки, при которых переключать',
      codesHint: 'Оставьте хотя бы одну. Код другого провайдера можно добавить здесь же.',
      threshold: 'Ошибок до переключения',
      thresholdHint: 'Сколько ошибок подряд на основном маршруте нужно, чтобы его запросы ушли на резервную модель.',
      probe: 'Снова пробовать основной маршрут через, мс',
      probeHint: 'Пока это окно открыто, резервная модель отвечает без обращения к основному маршруту. 60000 — одна минута.',
      noOutput: 'Только до начала ответа',
      noOutputHint: 'Оставьте включённым: если попытка уже отдала текст, восстановлением занимается цикл агента.',
      effort: 'Переносить уровень рассуждений',
      effortHint: 'Передавать уровень рассуждений резервной модели, если она предлагает тот же уровень.',
      fallback: 'Резервный маршрут',
      primary: 'Защищаемый маршрут',
      provider: 'Провайдер',
      model: 'Модель',
      primaryHint: 'Оставьте провайдера пустым, чтобы защищать все маршруты, кроме резервного; пустая модель защищает весь провайдер.',
      save: 'Сохранить',
      saving: 'Сохранение…',
      reset: 'Сбросить',
      readOnly: 'В этой сборке настройки сохраняются только для чтения.',
      unavailable: 'Плагин failover не загружен, настроить его сейчас нельзя.',
      saveFailed: 'Сборка не приняла эти значения; они оставлены для исправления.',
      invalidNumber: 'Введите целое число в допустимом диапазоне.',
      invalidCodes: 'Выберите хотя бы одну ошибку.',
      invalidRoute: 'Заполните резервный провайдер и модель.',
      customCode: 'Добавить другой код',
      add: 'Добавить',
    };

    const STYLES = `
.mfb-card{display:flex;flex-direction:column;gap:14px;padding:16px 18px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}
.mfb-title{font-size:14px;font-weight:600}
.mfb-lead,.mfb-hint{font-size:12px;line-height:1.45;color:var(--dsw-alias-label-secondary)}
.mfb-row{display:flex;flex-direction:column;gap:6px}
.mfb-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}
.mfb-check{display:flex;align-items:center;gap:7px;font-size:13px}
.mfb-chip{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.mfb-chips{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:4px 12px}
.mfb-label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.mfb-input,.mfb-select{box-sizing:border-box;width:100%;padding:6px 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px}
.mfb-foot{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.mfb-button{padding:6px 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-brand-primary);color:#fff;font:inherit;font-size:13px;cursor:pointer}
.mfb-button.plain{background:transparent;color:var(--dsw-alias-label-primary)}
.mfb-button:disabled{opacity:.5;cursor:default}
.mfb-error{font-size:12px;color:var(--dsw-alias-state-error-primary)}
`;

    function Hint(props) {
      return h('span', { className: 'mfb-hint' }, props.children);
    }

    function Check(props) {
      return h('div', { className: 'mfb-row' },
        h('label', { className: 'mfb-check' },
          h('input', { type: 'checkbox', checked: props.checked, disabled: props.disabled, onChange: (event) => props.onChange(event.target.checked) }),
          h('span', null, props.label),
        ),
        props.hint === undefined ? null : Hint({ children: props.hint }),
      );
    }

    function NumberField(props) {
      return h('label', { className: 'mfb-label' }, h('span', null, props.label),
        h('input', {
          className: 'mfb-input', type: 'number', min: props.min, max: props.max, step: 1,
          value: props.value, disabled: props.disabled,
          onChange: (event) => props.onChange(event.target.value),
        }),
      );
    }

    function TextField(props) {
      return h('label', { className: 'mfb-label' }, h('span', null, props.label),
        h('input', {
          className: 'mfb-input', type: 'text', value: props.value, placeholder: props.placeholder,
          disabled: props.disabled, onChange: (event) => props.onChange(event.target.value),
        }),
      );
    }

    function Card(props) {
      const { t, failover } = props;
      const snapshot = failover((state) => state);
      const [draft, setDraft] = React.useState(null);
      const [busy, setBusy] = React.useState(false);
      const [refused, setRefused] = React.useState(false);
      const [extraCode, setExtraCode] = React.useState('');

      const ready = snapshot?.status === 'ready' && typeof snapshot.value === 'object' && snapshot.value !== null;
      const editable = ready && snapshot.writable !== false;
      const stored = snapshot.value ?? {};
      const view = draft ?? stored;

      // The Plugins page asks a configuration entry for a one-line summary
      // beside its title; the full form arrives only in the page view.
      if (props.view === 'summary') {
        if (snapshot?.status === 'unavailable') return h('span', { className: 'mfb-lead' }, t('unavailable'));
        if (!ready) return null;
        return h('span', { className: 'mfb-lead' }, [
          view.mode === 'any' ? t('modeAny') : `${t('modeTransient')} (${(view.codes ?? []).length})`,
          `${t('threshold')}: ${String(view.failureThreshold ?? 1)}`,
          `${t('fallback')}: ${String(view.fallback?.provider ?? '')}/${String(view.fallback?.model ?? '')}`,
        ].join(' · '));
      }

      if (snapshot?.status === 'unavailable') {
        return h('section', { className: 'mfb-card' }, h('style', null, STYLES),
          h('div', { className: 'mfb-title' }, t('title')),
          Hint({ children: t('unavailable') }),
        );
      }
      if (!ready) {
        return h('section', { className: 'mfb-card' }, h('style', null, STYLES), h('div', { className: 'mfb-title' }, t('title')));
      }

      const codes = Array.isArray(view.codes) ? view.codes : [];
      const choices = [...KNOWN_CODES, ...codes.filter((code) => !KNOWN_CODES.includes(code))];
      const threshold = String(view.failureThreshold ?? 1);
      const probe = String(view.probeIntervalMs ?? 60000);
      const fallbackRoute = view.fallback ?? {};
      const primaryRoute = view.primary ?? {};
      const numberValid = /^\d+$/.test(threshold) && Number(threshold) >= 1 && Number(threshold) <= 1000
        && /^\d+$/.test(probe) && Number(probe) >= 1000 && Number(probe) <= 86_400_000;
      const codesValid = view.mode !== 'transient' || codes.length > 0;
      const routesValid = typeof fallbackRoute.provider === 'string' && fallbackRoute.provider !== ''
        && typeof fallbackRoute.model === 'string' && fallbackRoute.model !== '';
      const problem = !numberValid ? 'invalidNumber' : !codesValid ? 'invalidCodes' : !routesValid ? 'invalidRoute' : null;
      const dirty = JSON.stringify(view) !== JSON.stringify(stored);

      const patch = (changes) => setDraft({ ...view, ...changes });
      const patchRoute = (key, part, value) => {
        const route = { ...(view[key] ?? {}) };
        if (value === '') delete route[part];
        else route[part] = value;
        patch({ [key]: Object.keys(route).length > 0 ? route : undefined });
      };
      const addCode = () => {
        const code = extraCode.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '');
        if (!code) return;
        if (!codes.includes(code)) patch({ codes: [...codes, code] });
        setExtraCode('');
      };

      const save = async () => {
        setBusy(true);
        setRefused(false);
        const ops = [
          { op: 'set', path: ['enabled'], value: view.enabled !== false },
          { op: 'set', path: ['mode'], value: view.mode === 'any' ? 'any' : 'transient' },
          { op: 'set', path: ['codes'], value: codes },
          { op: 'set', path: ['failureThreshold'], value: Number(threshold) },
          { op: 'set', path: ['probeIntervalMs'], value: Number(probe) },
          { op: 'set', path: ['requireNoOutput'], value: view.requireNoOutput !== false },
          { op: 'set', path: ['keepReasoningEffort'], value: view.keepReasoningEffort !== false },
          { op: 'set', path: ['fallback'], value: { provider: fallbackRoute.provider, model: fallbackRoute.model } },
        ];
        if (primaryRoute.provider) {
          const route = { provider: primaryRoute.provider };
          if (primaryRoute.model) route.model = primaryRoute.model;
          ops.push({ op: 'set', path: ['primary'], value: route });
        } else {
          ops.push({ op: 'unset', path: ['primary'] });
        }
        const ok = await props.mutate(ops, snapshot.revision);
        setBusy(false);
        if (ok) {
          setDraft(null);
          setRefused(false);
        } else {
          setRefused(true);
        }
      };

      return h('section', { className: 'mfb-card' },
        h('style', null, STYLES),
        h('div', { className: 'mfb-row' },
          h('div', { className: 'mfb-title' }, t('title')),
          h('div', { className: 'mfb-lead' }, t('description')),
        ),
        editable ? null : Hint({ children: t('readOnly') }),
        Check({
          label: t('enabled'),
          hint: t('enabledHint'),
          checked: view.enabled !== false,
          disabled: !editable,
          onChange: (value) => patch({ enabled: value }),
        }),
        h('div', { className: 'mfb-grid' },
          NumberField({
            label: t('threshold'), value: threshold, min: 1, max: 1000,
            disabled: !editable, onChange: (value) => patch({ failureThreshold: value }),
          }),
          NumberField({
            label: t('probe'), value: probe, min: 1000, max: 86400000,
            disabled: !editable, onChange: (value) => patch({ probeIntervalMs: value }),
          }),
        ),
        Hint({ children: `${t('thresholdHint')} ${t('probeHint')}` }),
        h('div', { className: 'mfb-row' },
          h('label', { className: 'mfb-label' }, h('span', null, t('mode')),
            h('select', {
              className: 'mfb-select', value: view.mode === 'any' ? 'any' : 'transient', disabled: !editable,
              onChange: (event) => patch({ mode: event.target.value }),
            },
            h('option', { value: 'any' }, t('modeAny')),
            h('option', { value: 'transient' }, t('modeTransient')),
            ),
          ),
          view.mode === 'transient' ? h('div', { className: 'mfb-chips' }, choices.map((code) => h('label', { key: code, className: 'mfb-chip' },
            h('input', {
              type: 'checkbox',
              checked: codes.includes(code),
              disabled: !editable,
              onChange: (event) => patch({
                codes: event.target.checked ? [...codes, code] : codes.filter((entry) => entry !== code),
              }),
            }),
            h('span', null, code),
          ))) : null,
          view.mode === 'transient' ? h('div', { className: 'mfb-foot' },
            h('input', {
              className: 'mfb-input', style: { maxWidth: 220 }, type: 'text', value: extraCode,
              placeholder: t('customCode'), disabled: !editable,
              onChange: (event) => setExtraCode(event.target.value),
              onKeyDown: (event) => { if (event.key === 'Enter') { event.preventDefault(); addCode(); } },
            }),
            h('button', { className: 'mfb-button plain', disabled: !editable || !extraCode.trim(), onClick: addCode }, t('add')),
          ) : null,
          Hint({ children: t('codesHint') }),
        ),
        h('div', { className: 'mfb-grid' },
          TextField({
            label: t('fallback'), part: 'provider',
            value: fallbackRoute.provider ?? '', disabled: !editable,
            onChange: (value) => patchRoute('fallback', 'provider', value),
          }),
          TextField({
            label: '\u00a0',
            value: fallbackRoute.model ?? '', disabled: !editable,
            onChange: (value) => patchRoute('fallback', 'model', value),
          }),
        ),
        h('div', { className: 'mfb-grid' },
          TextField({
            label: t('primary'),
            value: primaryRoute.provider ?? '', placeholder: t('anyRoute'), disabled: !editable,
            onChange: (value) => patchRoute('primary', 'provider', value),
          }),
          TextField({
            label: '\u00a0',
            value: primaryRoute.model ?? '', disabled: !editable || !primaryRoute.provider,
            onChange: (value) => patchRoute('primary', 'model', value),
          }),
        ),
        Hint({ children: t('primaryHint') }),
        Check({
          label: t('noOutput'),
          hint: t('noOutputHint'),
          checked: view.requireNoOutput !== false,
          disabled: !editable,
          onChange: (value) => patch({ requireNoOutput: value }),
        }),
        Check({
          label: t('effort'),
          hint: t('effortHint'),
          checked: view.keepReasoningEffort !== false,
          disabled: !editable,
          onChange: (value) => patch({ keepReasoningEffort: value }),
        }),
        h('div', { className: 'mfb-foot' },
          h('button', { className: 'mfb-button', disabled: !editable || busy || problem !== null || !dirty, onClick: save },
            busy ? t('saving') : t('save')),
          h('button', {
            className: 'mfb-button plain',
            disabled: !editable || busy,
            onClick: () => { setDraft(null); setRefused(false); setExtraCode(''); },
          }, t('reset')),
        ),
        problem === null ? null : h('div', { className: 'mfb-error' }, t(problem)),
        refused ? h('div', { className: 'mfb-error' }, t('saveFailed')) : null,
      );
    }

    return {
      inject: ['slots', 'locale', 'configForms'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en, ru }), 'model-fallback: dictionaries');
        const t = ctx.locale.bind(NS);
        const form = ctx.configForms.get(NAMESPACE);

        // The form controller is the source of truth; the subscription only
        // wakes the rendered component.
        const listeners = new Set();
        const stopForm = form.subscribe(() => { for (const fn of listeners) fn(); });
        const failover = (selector) => React.useSyncExternalStore(
          (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
          () => selector(form.getSnapshot()),
          () => selector(form.getSnapshot()),
        );
        const Panel = (props) => h(Card, {
          ...props,
          t: props.t ?? t,
          failover,
          mutate: (ops, revision) => form.mutate(ops, revision),
        });

        ctx.effect(() => () => { stopForm(); listeners.clear(); }, 'model-fallback: form subscription');
        // Two canonical entry points on the Plugins page: the bundle's own
        // configuration section, and a Configure control on the plugin row.
        // The Models page footer keeps the policy beside the provider rows.
        // Every registration exists only while the Host serves this profile
        // entry's volatile fields, which is exactly when they are editable.
        ctx.effect(
          () => ctx.configForms.whileServed([NAMESPACE], () => {
            const seats = [
              ctx.slots.inject('plugins.bundle.config', () =>
                ctx.slots.register({ name: 'plugins.bundle.config', key: SELF, locale: NS }, Panel)),
              ctx.slots.inject('plugins.row.config', () =>
                ctx.slots.register({ name: 'plugins.row.config', key: `${SELF}#${NAMESPACE}`, locale: NS }, Panel)),
              ctx.slots.inject('settings.models.footer', () =>
                ctx.slots.register({ name: 'settings.models.footer', id: NAMESPACE, order: 40, label: () => t('title') }, Panel)),
            ];
            return () => { for (const off of seats) off(); };
          }),
          'model-fallback: configuration surfaces',
        );
      },
    };
  },
});
