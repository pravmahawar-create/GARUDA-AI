/**
 * 🦅 GARUDA CLI — VERIFIED FOUNDER REMOTE BRIDGE (PHASE P3)
 *
 * Authenticates incoming remote commands (WhatsApp / Telegram / Remote CLI)
 * strictly against Founder Praveen's configured allowlist:
 *   - FOUNDER_WHATSAPP_ID
 *   - FOUNDER_TELEGRAM_ID
 *   - GARUDA_REMOTE_ALLOWLIST
 *
 * Fail-closed: empty allowlists or unrecognized senders are rejected.
 * Authorized commands route through dispatchCommand -> runAgentTurn with full
 * Gatekeeper & CONFIRM_REQUIRED protections intact.
 */

function normalizeSenderId(raw) {
  let s = String(raw || "").trim().toLowerCase();
  if (!s) return "";
  // Strip channel prefixes like whatsapp:, telegram:, tg:, wa:
  s = s.replace(/^(whatsapp|telegram|wa|tg):/i, "");
  // Strip WhatsApp JID suffix
  s = s.replace(/@s\.whatsapp\.net$/i, "").replace(/@c\.us$/i, "");
  // Normalize leading + and spaces/hyphens for phone-like IDs (e.g. "+91 98XXXXXXXX" -> digits only)
  if (/^\+?[\d\s-]{7,20}$/.test(s)) {
    const digits = s.replace(/[\s+-]/g, "");
    if (/^\d{7,15}$/.test(digits)) {
      s = digits;
    }
  }
  return s.trim();
}

function parseAllowlistFromEnv(env = process.env, explicitList = null) {
  const entries = [];
  const pushItems = (raw, channelTag) => {
    if (!raw) return;
    const parts = Array.isArray(raw) ? raw : String(raw).split(",");
    for (const part of parts) {
      const trimmed = String(part || "").trim();
      if (!trimmed || trimmed === "*") continue; // Never allow wildcard
      const norm = normalizeSenderId(trimmed);
      if (norm) {
        entries.push({ raw: trimmed, normalized: norm, channel: channelTag });
      }
    }
  };

  pushItems(env.FOUNDER_WHATSAPP_ID, "whatsapp");
  pushItems(env.FOUNDER_TELEGRAM_ID, "telegram");
  pushItems(env.GARUDA_REMOTE_ALLOWLIST, "any");
  if (explicitList) {
    pushItems(explicitList, "explicit");
  }
  return entries;
}

class RemoteBridge {
  constructor(options = {}) {
    this.env = options.env || process.env;
    this.explicitAllowlist = options.allowlist || null;
    this.dispatchCommandFn = options.dispatchCommandFn || null;
    this.runAgentTurnFn = options.runAgentTurnFn || null;
    this.onLog = typeof options.onLog === "function" ? options.onLog : () => {};
    this.auditLog = [];
  }

  getAllowlist() {
    return parseAllowlistFromEnv(this.env, this.explicitAllowlist);
  }

  isAuthorizedSender(senderId, channel = "unknown") {
    const allowlist = this.getAllowlist();
    if (allowlist.length === 0) {
      return {
        authorized: false,
        normalizedSender: normalizeSenderId(senderId),
        reason: "UNAUTHORIZED_EMPTY_ALLOWLIST: Configure FOUNDER_WHATSAPP_ID, FOUNDER_TELEGRAM_ID, or GARUDA_REMOTE_ALLOWLIST."
      };
    }

    const normSender = normalizeSenderId(senderId);
    if (!normSender) {
      return {
        authorized: false,
        normalizedSender: "",
        reason: "UNAUTHORIZED_EMPTY_SENDER: Sender identity is missing."
      };
    }

    const normChannel = String(channel || "unknown").toLowerCase().trim();
    const matched = allowlist.find((entry) => {
      if (entry.normalized !== normSender) return false;
      if (entry.channel === "any" || entry.channel === "explicit" || normChannel === "unknown") return true;
      return entry.channel === normChannel;
    });

    if (!matched) {
      return {
        authorized: false,
        normalizedSender: normSender,
        reason: `UNAUTHORIZED_SENDER: '${senderId}' (${normChannel}) is not in Founder allowlist.`
      };
    }

    return {
      authorized: true,
      normalizedSender: normSender,
      matchedChannel: matched.channel,
      reason: "Founder identity verified."
    };
  }

  getStatusSummary() {
    const list = this.getAllowlist();
    const masked = list.map((e) => {
      const n = e.normalized;
      const tail = n.length > 4 ? `***${n.slice(-4)}` : "***";
      return `${e.channel}:${tail}`;
    });
    return {
      configuredEntries: list.length,
      channels: [...new Set(list.map((e) => e.channel))],
      maskedAllowlist: masked,
      gatekeeperEnforced: true,
      auditEventsCount: this.auditLog.length
    };
  }

  async handleIncomingCommand(payload = {}) {
    const {
      senderId,
      channel = "unknown",
      command,
      conversationHistory = [],
      approveCommand,
      agentOptions = {}
    } = payload;

    const auth = this.isAuthorizedSender(senderId, channel);
    if (!auth.authorized) {
      this.auditLog.push({
        timestamp: new Date().toISOString(),
        senderId: String(senderId || ""),
        channel,
        status: "REJECTED",
        reason: auth.reason
      });
      return {
        accepted: false,
        status: "UNAUTHORIZED",
        senderId: String(senderId || ""),
        channel,
        reason: auth.reason
      };
    }

    const cleanCmd = String(command || "").trim();
    if (!cleanCmd) {
      return {
        accepted: false,
        status: "EMPTY_COMMAND",
        senderId: String(senderId || ""),
        channel,
        reason: "Remote command text cannot be empty."
      };
    }

    let route = "agent";
    let response = "";
    let executed = false;

    if (typeof this.dispatchCommandFn === "function") {
      const dispatched = this.dispatchCommandFn(cleanCmd);
      if (dispatched) {
        route = "dispatch";
        if (dispatched.type === "print") {
          response = dispatched.output;
          executed = true;
        } else {
          this.auditLog.push({
            timestamp: new Date().toISOString(),
            senderId: auth.normalizedSender,
            channel,
            status: "NOT_IMPLEMENTED",
            route
          });
          return {
            accepted: false,
            executed: false,
            status: "NOT_IMPLEMENTED",
            route,
            senderId: auth.normalizedSender,
            channel,
            reason: `Remote execution for local command type '${dispatched.type}' is not implemented.`,
            response: `Local command '${dispatched.type}' cannot be executed via remote bridge.`
          };
        }
      }
    }

    if (!executed) {
      if (typeof this.runAgentTurnFn === "function") {
        route = "agent";
        // Remote mode defaults to fail-closed CONFIRM_REQUIRED approval unless explicit callback is supplied
        const safeApprove = typeof approveCommand === "function"
          ? approveCommand
          : async () => false;

        response = await this.runAgentTurnFn(cleanCmd, conversationHistory, this.onLog, {
          ...agentOptions,
          approveCommand: safeApprove
        });
        executed = true;
      } else {
        this.auditLog.push({
          timestamp: new Date().toISOString(),
          senderId: auth.normalizedSender,
          channel,
          status: "QUEUED_UNSUPPORTED",
          route
        });
        return {
          accepted: false,
          executed: false,
          status: "QUEUED_UNSUPPORTED",
          route,
          senderId: auth.normalizedSender,
          channel,
          reason: "No agent executor is configured on RemoteBridge.",
          response: `Authorized remote command received but not executed: ${cleanCmd}`
        };
      }
    }

    this.auditLog.push({
      timestamp: new Date().toISOString(),
      senderId: auth.normalizedSender,
      channel,
      status: "EXECUTED",
      route
    });

    return {
      accepted: true,
      executed,
      status: "EXECUTED",
      route,
      senderId: auth.normalizedSender,
      channel,
      response
    };
  }
}

module.exports = {
  RemoteBridge,
  normalizeSenderId,
  parseAllowlistFromEnv
};
