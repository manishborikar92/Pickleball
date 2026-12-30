import { mkdir, writeFile, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createOpenApiSpec } from './openapi.spec.js';

const methodNames = ['get', 'post', 'put', 'patch', 'delete'];

const extractPathVariables = (path) => {
  const matches = path.match(/\{([^}]+)\}/g);
  if (!matches) return undefined;
  return matches.map((m) => ({
    key: m.slice(1, -1),
    value: '',
  }));
};

const pathToUrl = (path, apiPrefix = '', parameters = []) => {
  const isRoot = path === '/';
  const prefix = isRoot ? '' : apiPrefix;
  const cleanPath = path.replace(/\{([^}]+)\}/g, ':$1');
  const hasPrefix = prefix && cleanPath.startsWith(prefix);
  const fullPath = hasPrefix ? cleanPath : `${prefix}${cleanPath}`;
  const variables = extractPathVariables(path)?.map((variable) => {
    const example = parameters.find(({ name, in: location }) => location === 'path' && name === variable.key)?.schema?.example;
    return typeof example === 'string' && example.startsWith('{{') ? { ...variable, value: example } : variable;
  });
  const query = parameters.filter(({ in: location, required, example }) => location === 'query' && (required || example !== undefined))
    .map(({ name, example, required }) => ({
      key: name, value: typeof example === 'number' ? String(example) : example,
      ...(!required && { disabled: true }),
    })).filter(({ value }) => typeof value === 'string');
  const queryString = query.filter(({ disabled }) => !disabled).map(({ key, value }) => `${key}=${value}`).join('&');
  return {
    raw: `{{baseUrl}}${fullPath}${queryString ? `?${queryString}` : ''}`,
    host: ['{{baseUrl}}'],
    path: fullPath.replace(/^\//, '').split('/'),
    ...(variables ? { variable: variables } : {}),
    ...(query.length ? { query } : {}),
  };
};

const buildBody = (operation) => {
  const jsonContent = operation.requestBody?.content?.['application/json'];
  if (!jsonContent) {
    return undefined;
  }

  const properties = jsonContent.schema?.properties || {};
  const example = jsonContent.example ?? Object.fromEntries(
    Object.entries(properties).map(([key, value]) => [key, value.example ?? '']),
  );

  return {
    mode: 'raw',
    raw: JSON.stringify(example, null, 2),
    options: {
      raw: { language: 'json' },
    },
  };
};

const buildRequest = ({ path, method, operation, apiPrefix = '' }) => {
  const body = buildBody(operation);
  const headers = operation.parameters?.filter(({ in: location, required }) => location === 'header' && required)
    .map(({ name, schema }) => ({ key: name, value: schema?.example ?? '', type: 'text' })) || [];
  
  // Automatic extraction of JWT access token upon successful auth callback
  const isOtpSend = path.endsWith('/auth/otp/send') && method.toLowerCase() === 'post';
  const isOtpVerify = path.endsWith('/auth/otp/verify') && method.toLowerCase() === 'post';
  const isAuthCallback =
    isOtpVerify ||
    (path.endsWith('/auth/admin/login') && method.toLowerCase() === 'post') ||
    (path.endsWith('/auth/admin/change-password') && method.toLowerCase() === 'post') ||
    (path.endsWith('/auth/refresh') && method.toLowerCase() === 'post');

  const tests = [];
  if (isOtpSend) tests.push(
    'if (pm.response.code === 200) {',
    '    pm.test("OTP resend cooldown is 30 seconds", function () {',
    '        pm.expect(pm.response.json().data.resend_after_seconds).to.eql(30);',
    '    });',
    '}',
  );
  if (isOtpVerify) tests.push(
    'if (pm.response.code === 200) {',
    '    pm.test("OTP creates a customer-scoped session", function () {',
    '        var data = pm.response.json().data;',
    '        pm.expect(data.user.role).to.eql("customer");',
    '        pm.expect(data.user.permissions).to.deep.eql(["view_own_bookings"]);',
    '        pm.expect(data.next_step).to.be.oneOf(["complete_onboarding", "resume_booking"]);',
    '    });',
    '}',
  );
  if (isAuthCallback) tests.push(
    'if (pm.response.code === 200) {',
    '    var jsonData = pm.response.json();',
    '    if (jsonData.success && jsonData.data && jsonData.data.access_token) {',
    '        pm.environment.set("accessToken", jsonData.data.access_token);',
    '        console.log("Automatically saved new access_token to accessToken env variable");',
    '    }',
    '}',
  );
  if (path.endsWith('/venues/{venueId}/availability') && method === 'get') tests.push(
    'if (pm.response.code === 200) {',
    '    pm.test("Availability exposes public schedule status", function () {',
    '        const data = pm.response.json().data;',
    '        pm.expect(data.venue_closed).to.be.a("boolean");',
    '        data.courts.forEach(({ schedule }) => {',
    '            pm.expect(schedule).to.have.all.keys("status", "effective_hours", "unavailable_reason");',
    '            pm.expect(schedule.status).to.be.oneOf(["regular", "modified_hours", "closed", "unavailable"]);',
    '        });',
    '    });',
    '}',
  );
  const testEvent = tests.length ? [
    {
      listen: 'test',
      script: {
        exec: tests,
        type: 'text/javascript'
      }
    }
  ] : undefined;

  return {
    name: operation.summary || `${method.toUpperCase()} ${path}`,
    request: {
      method: method.toUpperCase(),
      header: [...(body ? [
        {
          key: 'Content-Type',
          value: 'application/json',
          type: 'text',
        },
      ] : []), ...headers],
      url: pathToUrl(path, apiPrefix, operation.parameters),
      ...(body ? { body } : {}),
      ...(operation.security?.length && operation.security.every((item) => item.bearerAuth) ? {
        auth: {
          type: 'bearer',
          bearer: [{ key: 'token', value: '{{accessToken}}', type: 'string' }],
        },
      } : {}),
    },
    ...(testEvent ? { event: testEvent } : {}),
  };
};

const extractRequestsByTag = (spec) => {
  const groups = new Map();
  const apiPrefix = spec.servers?.[0]?.url || '';

  for (const [path, pathItem] of Object.entries(spec.paths || {})) {
    for (const method of methodNames) {
      const operation = pathItem[method];
      if (!operation) continue;
      const tag = operation.tags?.[0] || 'Default';
      if (!groups.has(tag)) {
        groups.set(tag, []);
      }
      groups.get(tag).push(buildRequest({ path, method, operation, apiPrefix }));
    }
  }

  return groups;
};

export const createPostmanCollection = (spec, { baseUrl = 'http://localhost:5000' } = {}) => {
  const groups = extractRequestsByTag(spec);
  const sortedEntries = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));

  return {
    info: {
      name: spec.info?.title || 'API',
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
      description: spec.info?.description || '',
    },
    item: sortedEntries.map(([name, item]) => ({ name, item })),
    variable: [
      { key: 'baseUrl', value: baseUrl },
      { key: 'accessToken', value: '' },
    ],
  };
};

export const createPostmanCollections = (spec, { baseUrl = 'http://localhost:5000' } = {}) => {
  const groups = extractRequestsByTag(spec);
  const sortedEntries = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));

  return sortedEntries.map(([tag, requests]) => ({
    info: {
      name: tag,
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
      description: `${tag} endpoints.`,
    },
    item: requests,
    variable: [
      { key: 'baseUrl', value: baseUrl },
      { key: 'accessToken', value: '' },
    ],
  }));
};

const createPostmanEnvironment = ({
  name = 'Baseline Arena Local',
  baseUrl = 'http://localhost:5000',
} = {}) => ({
  name,
  values: [
    { key: 'baseUrl', value: baseUrl, type: 'default', enabled: true },
    { key: 'accessToken', value: '', type: 'secret', enabled: true },
    { key: 'adminEmail', value: '', type: 'default', enabled: true },
    { key: 'venueId', value: '', type: 'default', enabled: true },
    { key: 'mechanismId', value: '', type: 'default', enabled: true },
    { key: 'instanceId', value: '', type: 'default', enabled: true },
    { key: 'courtId', value: '', type: 'default', enabled: true },
    ...['schedule', 'exception', 'baseRate', 'pricingRule', 'coupon', 'mechanism'].map(key => ({ key: key + 'UpdatedAt', value: '', type: 'default', enabled: true })),
    { key: 'courtUpdatedAt', value: '', type: 'default', enabled: true },
    { key: 'scheduleId', value: '', type: 'default', enabled: true },
    { key: 'exceptionId', value: '', type: 'default', enabled: true },
    { key: 'couponId', value: '', type: 'default', enabled: true },
    { key: 'pricingRuleId', value: '', type: 'default', enabled: true },
    { key: 'slotDate', value: '', type: 'default', enabled: true },
    { key: 'idempotencyKey', value: '', type: 'default', enabled: true },
    { key: 'adminPassword', value: '', type: 'secret', enabled: true },
    { key: 'newAdminPassword', value: '', type: 'secret', enabled: true },
    { key: 'adminLifecycleToken', value: '', type: 'secret', enabled: true },
    { key: 'adminAccountId', value: '', type: 'default', enabled: true },
    { key: 'customerId', value: '', type: 'default', enabled: true },
    { key: 'customerPhone', value: '', type: 'default', enabled: true },
    { key: 'replacementPhone', value: '', type: 'default', enabled: true },
    { key: 'bookingId', value: '', type: 'default', enabled: true },
    { key: 'phoneChallengeId', value: '', type: 'default', enabled: true },
    { key: 'phoneVerificationCode', value: '', type: 'secret', enabled: true },
  ],
});

export const generatePostman = async ({ config }) => {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const outputDir = resolve(__dirname, '..', '..', '..', 'postman');

  const spec = createOpenApiSpec({ config });
  const baseUrl = `http://localhost:${config.app.port}`;
  const collections = createPostmanCollections(spec, { baseUrl });
  const environment = createPostmanEnvironment({ baseUrl });

  await rm(outputDir, { recursive: true, force: true });
  await mkdir(outputDir, { recursive: true });

  await writeFile(
    resolve(outputDir, 'baseline-arena.local.postman_environment.json'),
    `${JSON.stringify(environment, null, 2)}\n`,
  );

  for (const collection of collections) {
    const sanitizedTag = collection.info.name
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '-')
      .replace(/-+/g, '-');
    const fileName = `${sanitizedTag}.postman_collection.json`;
    await writeFile(
      resolve(outputDir, fileName),
      `${JSON.stringify(collection, null, 2)}\n`,
    );
  }
};
