/**
 * 🦅 GARUDA MARKETING OS — UNIFIED CHANNEL ADAPTERS (WHATSAPP CLOUD, EMAIL, SOCIAL)
 * - WhatsAppCloudAdapter: Official Meta Cloud API ONLY (template + text).
 *   Puppeteer browser fallback (scripts/whatsapp-autonomous-driver.js) is strictly ISOLATED
 *   and NEVER invoked from Marketing OS campaigns.
 * - DRY_RUN is true by default across all adapters.
 */

const whatsappCloudService = require('../whatsappCloudService');

class ChannelAdapter {
  async send(_params) { throw new Error('NOT_IMPLEMENTED'); }
}

class WhatsAppCloudAdapter extends ChannelAdapter {
  async send({ recipient, templateName, languageCode = 'en', components = [], bodyText = '', dryRun = true }) {
    if (!recipient) throw new Error('MISSING_RECIPIENT');
    if (dryRun !== false) {
      return {
        status: 'DRY_RUN_SIMULATED',
        channel: 'whatsapp',
        provider: 'whatsapp_cloud_official',
        templateName: templateName || null,
        recipient,
        simulatedAt: new Date().toISOString()
      };
    }

    if (!whatsappCloudService.isCloudConfigured()) {
      throw new Error('MISSING_WHATSAPP_CLOUD_CREDENTIALS: WHATSAPP_CLOUD_API_TOKEN and WHATSAPP_PHONE_NUMBER_ID required');
    }

    const token = process.env.WHATSAPP_CLOUD_API_TOKEN;
    const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
    const cleanPhone = String(recipient).replace(/[^0-9]/g, '');
    const to = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
    const url = `https://graph.facebook.com/v20.0/${phoneId}/messages`;

    const payload = templateName
      ? {
          messaging_product: 'whatsapp',
          to,
          type: 'template',
          template: {
            name: templateName,
            language: { code: languageCode },
            ...(components.length ? { components } : {})
          }
        }
      : {
          messaging_product: 'whatsapp',
          to,
          type: 'text',
          text: { body: String(bodyText || '').slice(0, 4096) }
        };

    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(`WHATSAPP_CLOUD_HTTP_${res.status}: ${JSON.stringify(data).slice(0, 250)}`);
    }
    return {
      status: 'SENT',
      channel: 'whatsapp',
      provider: 'whatsapp_cloud_official',
      messageId: data.messages?.[0]?.id || null,
      to
    };
  }
}

class EmailZohoAdapter extends ChannelAdapter {
  async send({ recipient, subject, text, dryRun = true }) {
    if (!recipient || !subject) throw new Error('MISSING_EMAIL_FIELDS');
    if (dryRun !== false) {
      return {
        status: 'DRY_RUN_SIMULATED',
        channel: 'email',
        provider: 'zoho_smtp',
        recipient,
        subject,
        simulatedAt: new Date().toISOString()
      };
    }
    const emailRelay = require('../emailRelayService');
    const res = await emailRelay.sendEmail({ to: recipient, subject, text: text || '' });
    return { status: 'SENT', channel: 'email', provider: 'zoho_smtp', result: res };
  }
}

class SocialMetaAdapter extends ChannelAdapter {
  async send({ recipient = 'page_feed', message, dryRun = true }) {
    if (!message) throw new Error('MISSING_SOCIAL_MESSAGE');
    if (dryRun !== false) {
      return {
        status: 'DRY_RUN_SIMULATED',
        channel: 'social',
        provider: 'meta_graph',
        recipient,
        simulatedAt: new Date().toISOString()
      };
    }
    if (!process.env.META_ACCESS_TOKEN) {
      throw new Error('MISSING_META_ACCESS_TOKEN');
    }
    const metaPush = require('../metaDirectPushService');
    const res = await metaPush.publishPost({ message });
    return { status: 'SENT', channel: 'social', provider: 'meta_graph', result: res };
  }
}

function getChannelAdapter(channel) {
  const ch = String(channel || '').toLowerCase();
  if (ch === 'whatsapp') return new WhatsAppCloudAdapter();
  if (ch === 'email') return new EmailZohoAdapter();
  if (ch === 'social') return new SocialMetaAdapter();
  throw new Error(`UNSUPPORTED_CHANNEL: ${channel}`);
}

module.exports = {
  ChannelAdapter,
  WhatsAppCloudAdapter,
  EmailZohoAdapter,
  SocialMetaAdapter,
  getChannelAdapter
};
