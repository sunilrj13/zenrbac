<script setup>
import { ref, computed } from 'vue';
import { ZenEngine } from '../../../dist/index.mjs';

const presets = {
  saas: {
    name: 'Multi-Tenant SaaS (Stripe / GitHub Style)',
    rules: [
      { action: 'read', resource: 'project', effect: 'ALLOW', tenantId: 'org_acme' },
      { action: 'create', resource: 'deployment', effect: 'ALLOW', tenantId: 'org_acme', condition: { 'user.role': 'lead_engineer' } },
      { action: 'delete', resource: 'billing_method', effect: 'DENY', condition: { 'resource.isDefault': true } },
      { action: '*', resource: 'audit_log', effect: 'ALLOW', tenantId: 'org_acme', condition: { 'user.isSecurityAuditor': true } }
    ],
    action: 'delete',
    resource: 'billing_method',
    context: {
      user: { id: 'usr_sarah', role: 'finance_admin', tenantId: 'org_acme' },
      tenantId: 'org_acme',
      resource: { id: 'card_9482', isDefault: true, last4: '4242' }
    }
  },
  ecommerce: {
    name: 'E-Commerce Marketplace (Vendor & Buyer Isolation)',
    rules: [
      { action: 'read', resource: 'product', effect: 'ALLOW' },
      { action: 'update', resource: 'product', effect: 'ALLOW', condition: { 'resource.vendorId': '$user.id', 'resource.status_ne': 'ARCHIVED' } },
      { action: 'refund', resource: 'order', effect: 'ALLOW', condition: { 'user.role': 'support_lead', 'resource.amount_lte': 25000 } }
    ],
    action: 'update',
    resource: 'product',
    context: {
      user: { id: 'vendor_nike', role: 'seller' },
      resource: { id: 'prod_airmax', vendorId: 'vendor_nike', status: 'ACTIVE', price: 160 }
    }
  },
  healthcare: {
    name: 'Healthcare Patient Portal (HIPAA / Doctor-Patient)',
    rules: [
      { action: 'read', resource: 'medical_record', effect: 'ALLOW', condition: { 'resource.assignedDoctorId': '$user.id' } },
      { action: 'export', resource: 'medical_record', effect: 'DENY', condition: { 'resource.containsPHI': true, 'user.mfaVerified': false } }
    ],
    action: 'export',
    resource: 'medical_record',
    context: {
      user: { id: 'doc_jones', mfaVerified: false },
      resource: { id: 'rec_491', assignedDoctorId: 'doc_jones', containsPHI: true }
    }
  }
};

const selectedPreset = ref('saas');

const rulesInput = ref(JSON.stringify(presets.saas.rules, null, 2));
const actionInput = ref(presets.saas.action);
const resourceInput = ref(presets.saas.resource);
const contextInput = ref(JSON.stringify(presets.saas.context, null, 2));
const isSuperAdmin = ref(false);

function applyPreset(key) {
  selectedPreset.value = key;
  const p = presets[key];
  rulesInput.value = JSON.stringify(p.rules, null, 2);
  actionInput.value = p.action;
  resourceInput.value = p.resource;
  contextInput.value = JSON.stringify(p.context, null, 2);
  isSuperAdmin.value = false;
  runEvaluation();
}

const evaluationResult = ref(null);

function runEvaluation() {
  try {
    const rules = JSON.parse(rulesInput.value);
    const context = JSON.parse(contextInput.value || '{}');
    const engine = new ZenEngine(rules, isSuperAdmin.value);
    const start = performance.now();
    const outcome = engine.explain(actionInput.value, resourceInput.value, context);
    const duration = (performance.now() - start).toFixed(3);
    evaluationResult.value = { ...outcome, duration };
  } catch (err) {
    evaluationResult.value = {
      allowed: false,
      decision: 'ERROR',
      reason: 'Syntax error in JSON: ' + err.message,
      duration: '0.000'
    };
  }
}

runEvaluation();
</script>

<template>
  <div class="playground-wrapper">
    <!-- Presets bar -->
    <div class="presets-header">
      <span class="preset-label">Load Enterprise Scenario:</span>
      <div class="preset-buttons">
        <button
          v-for="(preset, key) in presets"
          :key="key"
          :class="['preset-btn', { active: selectedPreset === key }]"
          @click="applyPreset(key)"
        >
          {{ preset.name.split(' (')[0] }}
        </button>
      </div>
    </div>

    <div class="playground-grid">
      <!-- Left Column: Config -->
      <div class="config-col">
        <div class="field-group">
          <div class="field-header">
            <label class="label">Assigned Permission Rules</label>
            <span class="subtext">Rule array format</span>
          </div>
          <textarea
            v-model="rulesInput"
            class="code-editor"
            rows="10"
            @input="runEvaluation"
          />
        </div>

        <div class="inputs-row">
          <div class="field-group flex-1">
            <label class="label">Action</label>
            <input
              v-model="actionInput"
              type="text"
              class="text-input"
              @input="runEvaluation"
            />
          </div>
          <div class="field-group flex-1">
            <label class="label">Resource</label>
            <input
              v-model="resourceInput"
              type="text"
              class="text-input"
              @input="runEvaluation"
            />
          </div>
        </div>

        <div class="field-group">
          <div class="field-header">
            <label class="label">Live Request & Resource Context</label>
            <span class="subtext">user, tenantId, resource payload</span>
          </div>
          <textarea
            v-model="contextInput"
            class="code-editor"
            rows="8"
            @input="runEvaluation"
          />
        </div>

        <div class="toggle-row">
          <label class="toggle-label">
            <input
              v-model="isSuperAdmin"
              type="checkbox"
              @change="runEvaluation"
            />
            <span>Enable Root Superadmin Bypass</span>
          </label>
        </div>
      </div>

      <!-- Right Column: Live Audit Card -->
      <div class="output-col">
        <div class="audit-card" :class="evaluationResult?.allowed ? 'allowed-border' : 'denied-border'">
          <div class="audit-header">
            <span class="status-badge" :class="evaluationResult?.allowed ? 'badge-allowed' : 'badge-denied'">
              {{ evaluationResult?.allowed ? 'ACCESS GRANTED' : 'ACCESS DENIED' }}
            </span>
            <span class="duration-badge">Evaluated in {{ evaluationResult?.duration }} ms</span>
          </div>

          <div class="audit-body">
            <div class="info-block">
              <span class="info-key">Decision Strategy:</span>
              <code class="info-val decision-code">{{ evaluationResult?.decision }}</code>
            </div>

            <div class="info-block">
              <span class="info-key">Audit Explanation:</span>
              <p class="explanation-text">{{ evaluationResult?.reason }}</p>
            </div>

            <div v-if="evaluationResult?.matchedRule" class="matched-rule-box">
              <span class="rule-box-title">Matched Security Rule:</span>
              <pre class="rule-json">{{ JSON.stringify(evaluationResult.matchedRule, null, 2) }}</pre>
            </div>
          </div>
        </div>

        <div class="quick-tips">
          <h4 class="tips-title">How evaluation works:</h4>
          <ol class="tips-list">
            <li><strong>Superadmin Bypass:</strong> Immediate pass if root flag is active.</li>
            <li><strong>Strict DENY Priority:</strong> Evaluates DENY conditions before any ALLOW.</li>
            <li><strong>ABAC Path Matching:</strong> Evaluates dynamic variables like <code>$user.id</code>.</li>
            <li><strong>Multi-Tenancy:</strong> Enforces workspace tenant matching when defined.</li>
          </ol>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.playground-wrapper {
  margin: 1.5rem 0;
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.presets-header {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
  padding: 0.85rem 1rem;
  background: var(--vp-c-bg-alt);
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
}

.preset-label {
  font-weight: 600;
  font-size: 0.88rem;
  color: var(--vp-c-text-2);
}

.preset-buttons {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.preset-btn {
  padding: 0.35rem 0.85rem;
  font-size: 0.82rem;
  font-weight: 600;
  border-radius: 6px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  cursor: pointer;
  transition: all 0.2s ease;
}

.preset-btn:hover {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1);
}

.preset-btn.active {
  background: var(--vp-c-brand-1);
  border-color: var(--vp-c-brand-1);
  color: #fff;
}

.playground-grid {
  display: grid;
  grid-template-columns: 1.15fr 0.85fr;
  gap: 1.5rem;
}

@media (max-width: 900px) {
  .playground-grid {
    grid-template-columns: 1fr;
  }
}

.config-col {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.field-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.label {
  font-size: 0.88rem;
  font-weight: 600;
  color: var(--vp-c-text-1);
}

.subtext {
  font-size: 0.78rem;
  color: var(--vp-c-text-3);
}

.code-editor {
  width: 100%;
  font-family: var(--vp-font-family-mono);
  font-size: 0.84rem;
  line-height: 1.45;
  padding: 0.75rem;
  border-radius: 8px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-alt);
  color: var(--vp-c-text-1);
  resize: vertical;
}

.inputs-row {
  display: flex;
  gap: 1rem;
}

.flex-1 {
  flex: 1;
}

.text-input {
  width: 100%;
  padding: 0.6rem 0.75rem;
  font-size: 0.9rem;
  font-family: var(--vp-font-family-mono);
  border-radius: 8px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-alt);
  color: var(--vp-c-text-1);
}

.toggle-row {
  padding: 0.5rem 0;
}

.toggle-label {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.88rem;
  font-weight: 500;
  cursor: pointer;
}

.output-col {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.audit-card {
  padding: 1.25rem;
  border-radius: 12px;
  border: 2px solid;
  background: var(--vp-c-bg-alt);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.05);
}

.allowed-border {
  border-color: #2e7d32;
}

.denied-border {
  border-color: var(--vp-c-brand-1);
}

.audit-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 1rem;
  padding-bottom: 0.75rem;
  border-bottom: 1px solid var(--vp-c-divider);
}

.status-badge {
  font-weight: 700;
  font-size: 0.85rem;
  padding: 0.35rem 0.75rem;
  border-radius: 6px;
  letter-spacing: 0.5px;
}

.badge-allowed {
  background: rgba(46, 125, 50, 0.15);
  color: #2e7d32;
}

.badge-denied {
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}

.duration-badge {
  font-size: 0.75rem;
  color: var(--vp-c-text-3);
  font-family: var(--vp-font-family-mono);
}

.audit-body {
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}

.info-block {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.info-key {
  font-size: 0.78rem;
  font-weight: 600;
  text-transform: uppercase;
  color: var(--vp-c-text-3);
}

.decision-code {
  font-family: var(--vp-font-family-mono);
  font-weight: 600;
  font-size: 0.88rem;
  color: var(--vp-c-text-1);
}

.explanation-text {
  margin: 0;
  font-size: 0.9rem;
  line-height: 1.5;
  color: var(--vp-c-text-1);
}

.matched-rule-box {
  margin-top: 0.5rem;
  padding: 0.75rem;
  background: var(--vp-c-bg);
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
}

.rule-box-title {
  display: block;
  font-size: 0.78rem;
  font-weight: 600;
  margin-bottom: 0.35rem;
  color: var(--vp-c-text-2);
}

.rule-json {
  margin: 0;
  font-size: 0.78rem;
  font-family: var(--vp-font-family-mono);
  line-height: 1.4;
  color: var(--vp-c-text-2);
  white-space: pre-wrap;
  word-break: break-all;
}

.quick-tips {
  padding: 1rem;
  background: var(--vp-c-bg-alt);
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
}

.tips-title {
  margin: 0 0 0.5rem 0;
  font-size: 0.88rem;
  font-weight: 600;
}

.tips-list {
  margin: 0;
  padding-left: 1.25rem;
  font-size: 0.82rem;
  line-height: 1.55;
  color: var(--vp-c-text-2);
}
</style>
