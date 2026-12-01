// Exercise the screen with synthetic accounts and mocked native/network APIs.
// This never connects to Supabase or sends notifications.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const source = fs.readFileSync(require.resolve('../src/screens/PipouScreen.tsx'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true,
  target: ts.ScriptTarget.ES2022,
} }).outputText;

async function harness(tablet = false) {
  const values = [], deps = [], effects = [], calls = [], store = new Map();
  let cursor = 0, session = null, tree, pushResolve, failPunch = false, employeeNumber = 0;
  let route = { params: {} };
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState(initial) {
      const i = cursor++;
      if (!(i in values)) values[i] = initial;
      return [values[i], value => { values[i] = value; }];
    },
    useEffect(fn, next) {
      const i = cursor++;
      if (!deps[i] || next.some((v, n) => v !== deps[i][n])) effects.push(fn);
      deps[i] = next;
    },
  };
  const client = {
    auth: {
      getSession: async () => ({ data: { session } }),
      setSession: async s => { session = s; return { error: null }; },
      signInWithPassword: async () => {
        session = { access_token: 'test-session-' + ++employeeNumber };
        return { data: { session }, error: null };
      },
      signOut: async options => { calls.push({ logout: options }); session = null; return {}; },
    },
    rpc: async (name, body) => {
      calls.push({ name, body, session });
      return { error: failPunch ? Error('Falha simulada') : null };
    },
  };
  const fetch = async (url, options) => {
    calls.push({ url, options });
    let body;
    if (url.endsWith('/config')) body = { url: 'https://nasvczssqtuasudpvkum.supabase.co', key: 'synthetic-key' };
    else if (url.endsWith('/tablet/login')) {
      const submitted = JSON.parse(options.body);
      assert.equal(submitted.tabletToken, 'test-tablet');
      employeeNumber++;
      body = { session: { access_token: 'test-session-' + employeeNumber }, employee: { id: 'test-employee-' + employeeNumber, nome: 'Teste' } };
    } else body = { employee: { id: 'test-employee-' + employeeNumber, nome: 'Teste' }, employee_inbox_messages: [{ id: 'test-message', title: 'Comunicado de teste', body: 'Somente teste' }] };
    return { ok: true, json: async () => body };
  };
  const native = Object.fromEntries(['View','Text','TextInput','TouchableOpacity','ScrollView','ActivityIndicator'].map(n => [n,n]));
  const mocks = {
    react: React,
    'react-native': { ...native, StyleSheet: { create: v => v }, Platform: { OS: 'android' }, Linking: {} },
    '@supabase/supabase-js': { createClient: () => client },
    'expo-secure-store': {
      getItemAsync: async () => tablet ? 'test-tablet' : null,
      setItemAsync: async (k,v) => store.set(k,v),
    },
    'expo-document-picker': {},
    '../services/notifications': { registerForPushNotifications: () => new Promise(r => { pushResolve = r; }) },
  };
  const module = { exports: {} };
  vm.runInNewContext(compiled, { require: n => { assert.ok(n in mocks, n); return mocks[n]; }, exports: module.exports, module, fetch });
  function render() {
    cursor = 0;
    tree = module.exports.default({ route });
    effects.splice(0).forEach(fn => fn());
  }
  async function settle() {
    for (let i=0;i<12;i++) { await new Promise(r => setImmediate(r)); render(); }
  }
  function walk(node) {
    if (!node || typeof node !== 'object') return [];
    if (Array.isArray(node)) return node.flatMap(n => walk(n));
    return [node, ...walk(node.children)];
  }
  const nodes = () => walk(tree);
  const text = n => typeof n === 'string' ? n : Array.isArray(n) ? n.map(text).join('') : n ? text(n.children) : '';
  async function press(label) {
    const node = nodes().find(n => n.type === 'TouchableOpacity' && text(n) === label);
    assert.ok(node, 'Botão ausente: ' + label);
    assert.equal(node.props.disabled, false);
    node.props.onPress(); await settle();
  }
  function input(placeholder, value) {
    const node = nodes().find(n => n.props.placeholder === placeholder);
    assert.ok(node, placeholder); node.props.onChangeText(value); render();
  }
  render(); await settle();
  return { calls, store, press, input, settle, nodes, text: () => text(tree),
    failPunch: () => { failPunch = true; },
    resolvePush: () => pushResolve('synthetic-push-token'),
    navigate: async params => { route = { params }; render(); await settle(); },
  };
}

(async () => {
  const tablet = await harness(true);
  for (const [cpf, failure] of [['11111111111', false], ['22222222222', true]]) {
    tablet.input('CPF', cpf); tablet.input('Senha individual', 'test-only');
    await tablet.press('Entrar');
    if (failure) tablet.failPunch();
    await tablet.press('Entrada');
    assert.match(tablet.text(), /Use a conta individual/);
    assert.equal(tablet.nodes().find(n => n.props.placeholder === 'CPF').props.value, '');
    assert.equal(tablet.nodes().find(n => n.props.placeholder === 'Senha individual').props.value, '');
  }
  const punches = tablet.calls.filter(c => c.name === 'insert_web_punch_v2');
  assert.equal(punches[0].body.p_employee_id, 'test-employee-1');
  assert.equal(punches[1].body.p_employee_id, 'test-employee-2');
  assert.equal(tablet.store.get('pipou-tablet'), 'test-tablet');
  assert.ok(tablet.calls.filter(c => c.logout).every(c => c.logout.scope === 'local'));
  console.log('PASS: tablet keeps activation, uses each employee, clears credentials on successful and failed punch, local logout');

  const mobile = await harness();
  mobile.input('E-mail da conta Pipou', 'test@example.invalid');
  mobile.input('Senha individual', 'test-only'); await mobile.press('Entrar');
  await mobile.navigate({ tab: 'Mensagens' });
  assert.match(mobile.text(), /Comunicado de teste/);
  await mobile.press('Ponto');
  await mobile.navigate({ tab: 'Mensagens' });
  assert.match(mobile.text(), /Comunicado de teste/);
  await mobile.press('Sair da conta');
  mobile.resolvePush(); await mobile.settle();
  assert.equal(mobile.calls.filter(c => c.options?.body && JSON.parse(c.options.body).action === 'push').length, 0);
  console.log('PASS: repeated push navigation opens Messages; delayed push permission cannot register after logout');

  const loggedIn = await harness();
  loggedIn.input('E-mail da conta Pipou', 'test@example.invalid');
  loggedIn.input('Senha individual', 'test-only'); await loggedIn.press('Entrar');
  loggedIn.resolvePush(); await loggedIn.settle();
  const registration = loggedIn.calls.find(c => c.options?.body && JSON.parse(c.options.body).action === 'push');
  assert.equal(registration.options.headers.Authorization, 'Bearer test-session-1');
  console.log('PASS: active employee registers synthetic token with the login session');
})().catch(e => { console.error(e); process.exitCode = 1; });
