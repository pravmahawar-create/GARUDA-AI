const express = require('express');
const { sharedMarketingOs, isStartupRecoveryDone, getLastRecoveryResult } = require('../services/marketingOs/runtimeManager');
const { AcquisitionPipelineService, getChannelReadiness } = require('../services/marketingOs/acquisitionPipelineService');
const { FounderSalesCockpitService } = require('../services/marketingOs/founderSalesCockpitService');

const router = express.Router();
const marketingOs = sharedMarketingOs;
const pipeline = new AcquisitionPipelineService(marketingOs);
const salesCockpit = new FounderSalesCockpitService();

function resolveTenantId(req) {
  return String(
    req.auth?.tenantId ||
    req.headers['x-tenant-id'] ||
    req.body?.tenantId ||
    req.query?.tenantId ||
    'default'
  );
}

router.get('/dashboard', async (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    res.json({
      success: true,
      ...(await marketingOs.getDashboardSummaryAsync(tenantId)),
      readiness: getChannelReadiness(),
      startupRecoveryDone: isStartupRecoveryDone(),
      revenue: pipeline.getRevenueSummary(tenantId)
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

router.get('/readiness', (_req, res) => {
  res.json({
    success: true,
    startupRecoveryDone: isStartupRecoveryDone(),
    lastRecovery: getLastRecoveryResult(),
    readiness: getChannelReadiness()
  });
});

router.get('/revenue', (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    res.json({ success: true, revenue: pipeline.getRevenueSummary(tenantId) });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

router.post('/revenue/record', (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    const record = pipeline.recordProposalAndRevenue({ ...req.body, tenantId });
    res.status(201).json({ success: true, record, revenue: pipeline.getRevenueSummary(tenantId) });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
});

router.post('/pilot/10-contact-dry-run', async (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    const pilot = await pipeline.runTenContactDryRunPilot({ tenantId });
    res.json({ success: true, ...pilot });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
});

router.get('/sales-cockpit', (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    res.json({
      success: true,
      metrics: salesCockpit.getSalesCockpitMetrics(tenantId),
      prospects: salesCockpit.listProspects(tenantId)
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

router.post('/sales-cockpit/discover', (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    const prospects = salesCockpit.discoverAndQualifyProspects({ tenantId, customProspects: req.body?.prospects || null });
    res.json({ success: true, prospects, metrics: salesCockpit.getSalesCockpitMetrics(tenantId) });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
});

router.post('/sales-cockpit/:prospectId/proposal', (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    const prospect = salesCockpit.generateProposalDraft(req.params.prospectId, { tenantId });
    res.json({ success: true, prospect });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
});

router.post('/sales-cockpit/:prospectId/advance', (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    const prospect = salesCockpit.advanceStage(req.params.prospectId, { ...req.body, tenantId });
    res.json({ success: true, prospect, metrics: salesCockpit.getSalesCockpitMetrics(tenantId) });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
});

router.post('/sales-cockpit/:prospectId/approve', (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    const prospect = salesCockpit.approveIndividualProspect(req.params.prospectId, {
      tenantId,
      founderApprovalToken: req.body?.founderApprovalToken
    });
    res.json({ success: true, prospect, metrics: salesCockpit.getSalesCockpitMetrics(tenantId) });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
});

router.post('/sales-cockpit/:prospectId/reject', (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    const prospect = salesCockpit.rejectIndividualProspect(req.params.prospectId, {
      tenantId,
      reason: req.body?.reason
    });
    res.json({ success: true, prospect, metrics: salesCockpit.getSalesCockpitMetrics(tenantId) });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
});

router.post('/sales-cockpit/:prospectId/dispatch', (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    const prospect = salesCockpit.dispatchApprovedOutreach(req.params.prospectId, {
      tenantId,
      dryRun: req.body?.dryRun !== false
    });
    res.json({ success: true, prospect, metrics: salesCockpit.getSalesCockpitMetrics(tenantId) });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
});

router.get('/campaigns', async (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    res.json({ success: true, campaigns: await marketingOs.listCampaignsAsync(tenantId) });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

router.post('/campaigns', async (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    const campaign = await marketingOs.createCampaignAsync({ ...req.body, tenantId });
    res.status(201).json({ success: true, campaign });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
});

router.post('/campaigns/:id/transition', async (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    const campaign = await marketingOs.transitionCampaignAsync(req.params.id, {
      tenantId,
      nextStatus: req.body?.nextStatus,
      founderApprovalToken: req.body?.founderApprovalToken
    });
    res.json({ success: true, campaign });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
});

router.get('/leads', async (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    const leads = await marketingOs.listLeadsAsync(tenantId, req.query?.channel || null);
    res.json({ success: true, leads });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

router.post('/leads/import', async (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    const imported = await marketingOs.importLeadsAsync({ tenantId, leads: req.body?.leads || [] });
    res.status(201).json({ success: true, importedCount: imported.length, leads: imported });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
});

router.post('/campaigns/:id/run', async (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    const result = await marketingOs.runCampaignQueue({ tenantId, campaignId: req.params.id });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
});

router.get('/campaigns/:id/analytics', async (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    const analytics = await marketingOs.getCampaignAnalyticsAsync(req.params.id, tenantId);
    if (!analytics) return res.status(404).json({ success: false, error: 'CAMPAIGN_NOT_FOUND' });
    res.json({ success: true, analytics });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

router.post('/campaigns/:id/schedule', async (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    const queued = await marketingOs.scheduleCampaignJobsAsync(req.params.id, {
      tenantId,
      recipients: req.body?.recipients || [],
      templateName: req.body?.templateName || null,
      message: req.body?.message || ''
    });
    res.json({ success: true, queuedCount: queued.length, jobs: queued });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
});

router.get('/jobs', async (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    const jobs = await marketingOs.listJobsAsync({ tenantId, campaignId: req.query?.campaignId });
    const events = await marketingOs.listDeliveryEventsAsync({ tenantId, campaignId: req.query?.campaignId });
    res.json({ success: true, jobs, events });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

router.post('/queue/process-next', async (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    const result = await marketingOs.executeNextJob({ tenantId });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

router.post('/queue/:jobId/retry', async (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    const job = await marketingOs.retryFailedJobAsync(req.params.jobId, tenantId);
    res.json({ success: true, job });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
});

router.post('/consent', async (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    const entry = await marketingOs.recordConsentAsync({ ...req.body, tenantId });
    res.status(201).json({ success: true, entry });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
});

router.post('/opt-out', async (req, res) => {
  try {
    const tenantId = resolveTenantId(req);
    const entry = await marketingOs.recordOptOutAsync({ ...req.body, tenantId });
    res.status(201).json({ success: true, entry });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
});

module.exports = router;
